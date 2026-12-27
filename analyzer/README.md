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
| `install_hook` | an install script exists, or a setup.py runs because there is no wheel | 30 / 30 |
| `pth_exec` | a `.pth` file with an `import` line | 30 / 30 |
| `obfuscated_exec` | `exec`/`eval` of decoded or decompressed data (always strong) | **25** / **45** |
| `encoded_blob` | a 400+ character base64/hex string next to decode-and-run code | 10 / 20 |
| `obfuscated_js` | machine-obfuscated JavaScript (`_0x…` identifiers) | – / 30 |
| `credential_access` | SSH keys, cloud credentials, `.npmrc`/`.pypirc`, browser profile stores | 0 / **40** |
| `exfil_endpoint` | Discord webhooks, Telegram bots, paste sites, tunnels, interaction-capture hosts (strong unless only the Telegram bot API) | **20** / **45** |
| `env_harvest` | dumping all environment variables | 0 / **35** |
| `raw_ip_url` | a URL with a bare IP address | 0 / 20 |
| `network_at_install`, `shell_at_install` | network calls or shell commands | – / 20, 10 |
| `archive_anomaly` | traversal paths, links, special files, unreadable archive | 15 |
| `recon_at_install` | install-time code that contacts the network or runs commands **and** reads the machine's identity (host name, user name, network interfaces) or uses a bare-IP URL | – / **45** |
| `self_publish` | the package's own code runs `npm publish` or `twine upload` (registry spam); tests and `scripts/`, `tools/`, `ci/` folders excluded | 40 / 40 |

**Verdict (`static-v3`):** weights add up to at most 100. Bold weights are decisive.

- `block` (score at least 85) requires a decisive pattern **in install-time code** (credential
  access, an exfiltration endpoint, decode-and-run, an environment dump, or obfuscated
  JavaScript, or network or shell use together with an identity read or a bare IP), **or a
  strong pattern anywhere**: decode-and-run, or an exfiltration endpoint other
  than the Telegram bot API, in a file that is not a test.
- Registry spam (`self_publish`) reaches `caution` but never `block`: it pollutes the registry
  but doesn't attack the person installing it. Platform and architecture checks don't count as
  identity reads, so binary downloaders such as esbuild stay at `caution`.
- Credential paths, environment dumps and bare-IP URLs outside install-time code score nothing:
  on the benchmark they were far more common in legitimate new packages than in malware.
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
noise if every install were gated on them. With `static-v2`, an install script alone reaches `caution`, so bcrypt, puppeteer,
sqlite3 and core-js join them; still none is blocked. The 40 results are stored as reference reports, so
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

**Detection and false positives (`static-v2`).** On 1,024 known-malicious samples from
Datadog's dataset (the benchmark's dev set), 27.4% reach `block` and 69.2% reach `caution` or
`block` (`static-v1`: 15.4% and 37.0%). On 985 packages first published in September 2026,
1 reaches `block` and 1.4% reach `caution` ([v2 notes](../bench/results/v2-notes.md)). `caution`
is now mostly the install-hook rule, and code that runs on import without contacting a known
exfiltration host is still missed. The benign rate is optimistic because two exceptions were
chosen on that set. On the held-out test set (891 later samples, run once), `static-v2` blocks 25.4% and flags
67.0%, short of the [protocol](../bench/README.md)'s targets of 50% and 80%; PyPI malware that
ships as a wheel and runs on import is the largest gap ([test notes](../bench/results/test-notes.md)). 

**`static-v3` (current).** Designed afterwards on dev and benign only, so its recall is a dev
figure until a new held-out set exists. On dev it blocks 37.2% and flags 88.2%; leaving out the
195 registry-spam samples it now labels, it blocks 46.0% and flags 85.4%. On the benign set it
still blocks only the same 1 release and flags 1.5% ([v3 notes](../bench/results/v3-notes.md)).

The unit tests use only inert synthetic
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
