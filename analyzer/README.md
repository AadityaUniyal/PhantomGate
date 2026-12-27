# PhantomGate static analyzer

Looks inside a PyPI or npm release for code patterns that malicious packages use.
When the watcher sees an AI-invented name get registered, it queues a `static` job; this worker
picks the job up, analyses the release, and replaces the watcher's provisional verdict.

## Safety model

The analyzer handles packages that may be malicious, so it never runs them:

- Archives are downloaded **into memory** from `files.pythonhosted.org` or `registry.npmjs.org`
  only, capped at 50 MB, and checked against the digest the registry publishes (PyPI sha256,
  npm sha512 integrity).
- Members are **read as bytes, never extracted**, so path traversal, absolute paths and links
  have nowhere to write. They are reported as anomalies instead.
- Hard limits stop hostile archives: 20,000 members, 256 MB total declared size (checked before
  reading, which stops decompression bombs), 2 MB read per file, and zip members with extreme
  compression ratios are skipped and flagged.
- Nothing is installed, imported or executed, and no sample is ever saved or committed.

## What it looks for

Where code runs matters more than what it contains. An SSH library may mention `~/.ssh`; a
postinstall script that does is a credential stealer. So every finding records whether it is in
**install-time code**:

- **npm:** the `preinstall`, `install` and `postinstall` scripts, from the registry manifest npm
  actually uses, and the package files those scripts run.
- **PyPI:** `setup.py` when the release has no wheel (pip then runs it), and `.pth` files, which
  Python runs at every interpreter start once installed.

| Signal | Pattern | Weight anywhere / install-time |
|---|---|---|
| `install_hook` | an install script exists, or a setup.py runs because there is no wheel | 15 / 15 |
| `pth_exec` | a `.pth` file with an `import` line | 30 / 30 |
| `obfuscated_exec` | `exec`/`eval` of decoded or decompressed data | 25 / **45** |
| `encoded_blob` | a 400+ character base64/hex string next to decode-and-run code | 10 / 20 |
| `obfuscated_js` | machine-obfuscated JavaScript (`_0x…` identifiers) | – / 30 |
| `credential_access` | SSH keys, cloud credentials, `.npmrc`/`.pypirc`, browser profile stores | 5 / **40** |
| `exfil_endpoint` | Discord/Telegram webhooks, paste sites, tunnels, interaction-capture hosts | 20 / **45** |
| `env_harvest` | dumping all environment variables | 10 / **35** |
| `raw_ip_url` | a URL with a bare IP address | 5 / 20 |
| `network_at_install`, `shell_at_install` | network calls or shell commands | – / 20, 10 |
| `archive_anomaly` | traversal paths, links, special files, unreadable archive | 15 |

**Verdict (`static-v1`):** weights add up to at most 100.

- `block` (score at least 85) requires a *decisive* pattern **in install-time code**: credential
  access, an exfiltration endpoint, decode-and-run, an environment dump, or obfuscated JavaScript.
- Everything else is capped at 69 (`caution` from 30, `safe` below), because these patterns
  alone also appear in legitimate packages.
- A registered phantom name never drops below `caution` 69, even with clean code: the name is
  the warning, and the next version can change.

## Measured so far

**False positives: 40 popular legitimate packages** (20 npm, 20 PyPI, latest versions on
18 Dec 2026). Several were picked because they are hard cases: binary downloaders, SSH/AWS
clients, and packages that ship `.pth` files.

| Result | Count | Packages |
|---|---|---|
| `block` | **0 / 40** | – (95% Wilson upper bound: 8.8%) |
| `caution` | 4 | esbuild (install script downloads a binary and spawns a process), coverage, setuptools and pywin32 (`.pth` startup hooks) |
| `safe` | 36 | react, lodash, express, chalk, commander, axios, typescript, webpack, sharp, bcrypt, node-gyp, puppeteer, husky, electron, sqlite3, dotenv, ws, jsonwebtoken, core-js, requests, django, flask, boto3, paramiko, cryptography, pyyaml, pytest, keyring, virtualenv, urllib3, click, pydantic, sqlalchemy, httpx, rich, awscli |

Re-run on 22 Dec 2026 against the then-latest versions, after the comment fix below. The four
`caution` results describe real install-time behaviour, so they are accurate, but they would be
noise if every install were gated on them. The 40 results are stored as reference reports, so
the web app's package pages show what the analyzer read for these packages.

The runs found three pattern bugs, all fixed and covered by tests:

- `requestbin` matched inside `apiRequestBinary` (typescript).
- `interact.sh` matched inside `interact.ShowInteractiveWindow` (pywin32).
- A pastebin link inside a code comment counted as an exfiltration endpoint (core-js, which
  was `caution` 35 in the first run). Credential paths, exfiltration hosts and bare-IP URLs now
  skip comment-only lines, but only outside install-time code: there, a comment-shaped line can
  sit inside a multi-line string, so nothing is skipped.

It also found that awscli took 289 s because it ships about 70 MB of JSON API models. Large data
JSON is now skipped (code that loads it is still scanned), which brought it to 36 s.

**Detection: first dev-set run.** On 1,024 known-malicious samples from Datadog's dataset,
37.0% reach `caution` and 15.4% reach `block` ([summary](../bench/results/dev-summary.md),
[notes](../bench/results/dev-notes.md)). The main gap is code that runs on import, which
`static-v1` gives no weight. The held-out test set waits until the rules are revised and frozen,
as the [benchmark protocol](../bench/README.md) requires. The unit tests use only inert synthetic
samples. Real samples stay encrypted at rest, are read only by this code path, and are never
committed.

## Usage

```bash
cd analyzer
PYTHONPATH=src python -m phantomgate_analyzer analyze npm:left-pad        # one release, no database
PYTHONPATH=src python -m phantomgate_analyzer analyze pypi:six@1.17.0 --json
PYTHONPATH=src python -m phantomgate_analyzer work                       # process queued jobs
PYTHONPATH=src python -m unittest discover -s tests
```

`analyze` exits with 3 on `block`. `work` needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
It runs on GitHub Actions (`.github/workflows/analyzer.yml`) with the same repository secrets as
the watcher, but Supabase decides when: pg_cron calls `private.dispatch_analyzer()` at :27 and :57
(ten minutes after each watcher run). That function requeues stale jobs and, only if a `static`
job is ready, starts the workflow through GitHub's `workflow_dispatch` API, which runs straight
away, unlike GitHub's own cron. So an empty queue costs no runs. It reads a fine-grained GitHub
token (this repository only, *Actions: write*) from Supabase Vault under the name
`github_dispatch_token`; without it, queued jobs wait until someone runs the workflow by hand.

`record_analysis()` stores everything in one transaction: version row, signals, verdict, and a
critical `verdict_block` alert for `block`. It also completes the job. A failed job goes back to
the queue with exponential backoff (`fail_job`) and fails for good after 5 attempts.

## Limits

- Pattern matching, not program analysis: string building, encryption or a second-stage
  download can hide a payload from every rule here. Sandboxed execution, which is not built, is the answer.
- Only the newest release is analysed when a job names no version.
- For PyPI, one sdist and one wheel are read (a pure-Python wheel when there is one); other
  platform wheels may differ.
- Patterns are English/ASCII-centric and tuned on 40 packages; expect new false positives.
