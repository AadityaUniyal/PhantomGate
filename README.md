<div align="center">

<img src="web/app/icon.svg" width="64" alt="" />

# PhantomGate

**Stops the packages AI coding assistants invent, before someone registers them and you install them.**

[![CLI](https://github.com/AadityaUniyal/PhantomGate/actions/workflows/cli.yml/badge.svg)](https://github.com/AadityaUniyal/PhantomGate/actions/workflows/cli.yml)
[![Web](https://github.com/AadityaUniyal/PhantomGate/actions/workflows/web.yml/badge.svg)](https://github.com/AadityaUniyal/PhantomGate/actions/workflows/web.yml)
[![Analyzer](https://github.com/AadityaUniyal/PhantomGate/actions/workflows/analyzer.yml/badge.svg?event=push)](https://github.com/AadityaUniyal/PhantomGate/actions/workflows/analyzer.yml)
[![Bench](https://github.com/AadityaUniyal/PhantomGate/actions/workflows/bench.yml/badge.svg)](https://github.com/AadityaUniyal/PhantomGate/actions/workflows/bench.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-f5c400)](LICENSE)

[**Live app**](https://phantomgate.vercel.app) · [Docs](https://phantomgate.vercel.app/docs) · [Research](https://phantomgate.vercel.app/research)

<img src="docs/images/landing.png" alt="PhantomGate landing page: does it exist, and should it?" width="900" />

</div>

## Why

AI assistants sometimes recommend packages that were never published. A study of 576,000 code samples from 16 LLMs found these *package hallucinations* in both Python and JavaScript ([Spracklen et al., USENIX Security 2025](https://www.usenix.org/conference/usenixsecurity25/presentation/spracklen)). An attacker can register a name models keep inventing, put malware under it, and wait for someone to run `install`. This attack is called **slopsquatting**.

Asking "does it exist?" stops working the moment the attack succeeds, because by then the name does exist. PhantomGate also asks **whether a model invented the name, and what the code does when it installs**.

## How it works

| | | |
|---|---|---|
| **1. Predict** | [`harvester/`](harvester) | Runs 60 real coding prompts through local models and records the package names they invent |
| **2. Watch** | [`supabase/functions/watch`](supabase/functions/watch) | Every 30 minutes, checks whether anyone has registered one of those names on PyPI or npm |
| **3. Analyse** | [`analyzer/`](analyzer) | Reads a new release as bytes, never installing or running it, and scores what its code would do |
| **4. Enforce** | [`cli/`](cli) · [`action.yml`](action.yml) · [`web/`](web) | Checks names and manifests before install: in the terminal, in pull requests and in the browser |
| **5. Measure** | [`bench/`](bench) | Tests the analyzer on real malware samples and on new legitimate packages |

## The app

<table>
  <tr>
    <td width="60%"><img src="docs/images/dashboard.png" alt="Overview dashboard with live counts and the watcher heartbeat" /></td>
    <td rowspan="2" width="40%" align="center"><img src="docs/images/packages-phone.jpg" alt="Analysed packages on a phone" width="300" /></td>
  </tr>
  <tr>
    <td><img src="docs/images/report.png" alt="Package report for esbuild with file-and-line evidence" /></td>
  </tr>
  <tr>
    <td colspan="2"><sub><b>Overview</b>: live counts and a heartbeat bar for every watcher run. <b>Package report</b>: each finding with its file, line and code. <b>Phone</b>: the same app with a bottom tab bar.</sub></td>
  </tr>
</table>

## Try it

**Terminal.** Requires Go 1.24+.

```bash
go install github.com/AadityaUniyal/PhantomGate/cli/cmd/phantomgate@latest
phantomgate check pypi:requests npm:esbuild
phantomgate scan requirements.txt package-lock.json
```

```text
✓ SAFE     pypi:requests  risk 15/100
  + Collects every environment variable (tokens and keys usually live there).
  + Contains a URL with a bare IP address instead of a host name.

! CAUTION  npm:esbuild  risk 45/100  (PhantomGate analysis)
  + Makes network requests from install-time code.
  + npm runs the `postinstall` script during installation.
  + Runs shell commands from install-time code.

◌ PHANTOM  pypi:phantomgate-selftest-unregistered  risk 100/100  (registry metadata)
  + No package with this name exists on PyPI. It may be an AI hallucination — do not install a lookalike.
```

`scan` reads requirements files, `pyproject.toml`, `uv.lock`, `poetry.lock`, `package.json`, `package-lock.json`, `yarn.lock` and `pnpm-lock.yaml`. Lookups are private: only a 5-character hash prefix of each name leaves your machine.

**Pull requests.** The action checks only the dependencies a pull request adds, annotates the risky lines and fails on `block` or `phantom`.

```yaml
- uses: actions/checkout@v4
- uses: AadityaUniyal/PhantomGate@<commit-sha>
```

Inputs such as `paths`, `fail-on` and `new-only` are listed in [`action.yml`](action.yml) and on the [docs page](https://phantomgate.vercel.app/docs).

**Browser.** Paste a manifest or install command into the [checker](https://phantomgate.vercel.app/check), or call the [public API](https://phantomgate.vercel.app/docs#api).

## Results so far

- **75** package names invented by 3 local models; **60** of them could be registered by anyone. Only totals are published ([harvester results](harvester/RESULTS.md)).
- **Few false alarms:** of 986 random packages first published in October 2026, a month the rules never saw, the analyzer blocks 2 (0.2%) and flags 4 (0.4%), all on PyPI. None of 40 popular packages is blocked.
- **Detection is the weak point:** on 891 held-out malicious packages, run once, it blocked 25% and flagged 67%, short of the 50% and 80% set as targets in advance. Most misses run their code on import or when a function is called, not at install.
- **Against GuardDog** (Datadog's open-source scanner) on the same releases: GuardDog blocks 61% of the held-out malware to our 25%, but it found most of that dataset in the first place, and it blocks 3.1% of legitimate October packages to our 0.2%.
- **Since then** the rules also catch install-time reconnaissance (a beacon that sends the host or user name) and self-publishing registry spam. On the development set they block 37% and flag 88%. That figure needs a new held-out set before it counts.

Method and full numbers: [bench/RESULTS.md](bench/RESULTS.md).

## Built with

Go (CLI) · Python (harvester, analyzer) · Supabase Postgres with row-level security, Edge Functions and pg_cron · Next.js 16, React 19, Tailwind 4 on Vercel · GitHub Actions.

```mermaid
flowchart LR
    H[Harvester<br/>local LLMs] --> DB[(Supabase<br/>Postgres)]
    W[Watcher<br/>every 30 min] --> DB
    DB -- new registration --> A[Analyzer<br/>GitHub Actions] --> DB
    CLI[CLI · Action] -- k-anonymous lookup --> DB
    WEB[Web app] --> DB
```

Each folder has its own README with setup, tests and known limits.

## Safety by design

- **Invented names stay private** until someone registers them, so the project never publishes a target list.
- **Packages are never run.** The analyzer reads archives in memory and never installs, imports or executes them.
- **No secrets in the repo.** The web app and CLI ship only Supabase's public key, which row-level security limits to public data. To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Tests

```bash
(cd cli && go test ./...)
(cd web && npm ci && npm test && npm run typecheck)
(cd analyzer && PYTHONPATH=src python -m unittest discover -s tests)   # same for harvester/, watcher/
(cd bench && python -m unittest discover -s tests)
```

CI runs these on every push; the CLI is tested on Linux, Windows and macOS.

## License

[MIT](LICENSE) © 2026 Aaditya Uniyal
