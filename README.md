<div align="center">

# PhantomGate

**Catches the packages AI coding assistants invent, before someone registers them and you install them.**

`Ecosystems: PyPI, npm` · `License: MIT` · [Live site](https://phantomgate.vercel.app) · [Design document](docs/DESIGN.md) · [Harvest results](harvester/RESULTS.md)

</div>

---

## The problem

AI coding assistants sometimes recommend dependencies that **do not exist**. A study of 576,000 code samples from 16 LLMs found that these *package hallucinations* are a real supply-chain risk in both Python and JavaScript ([Spracklen et al., USENIX Security 2025](https://www.usenix.org/conference/usenixsecurity25/presentation/spracklen)).

The attack, called **slopsquatting**, is simple. An attacker registers a name that models keep inventing, publishes malware under it, and waits for a developer or an autonomous coding agent to run `pip install` or `npm install`.

Most existing checkers only ask *"does this package exist?"*. That check stops working at the moment the attack succeeds, because once the attacker registers the name, it exists. PhantomGate also asks **whether the name was invented by a model, and what the code does when it is installed**.

## How it works

| Stage | Component | What it does |
|---|---|---|
| **Predict** | [`harvester/`](harvester) | Runs 60 realistic coding prompts through local models (Ollama) and records the package names they recommend that do not exist |
| **Watch** | [`watcher/`](watcher), [`supabase/functions/watch`](supabase/functions/watch) | Every 30 minutes, looks up each invented name an outsider could register, and raises an alert when one appears on PyPI or npm |
| **Analyse** | [`analyzer/`](analyzer) | Reads the new release in memory, never installing or running it, and scores what its install-time code does |
| **Enforce** | [`cli/`](cli), [`action.yml`](action.yml), [web app](web) | Checks names and manifests before install: on the command line, in pull requests, and in the browser |

## Results so far

- **Harvest:** 3 local models produced **75** invented package names; **60** of them could be registered by an outsider. Only aggregate figures are published ([RESULTS.md](harvester/RESULTS.md)).
- **Analyzer false positives:** on 40 popular packages (20 npm, 20 PyPI), **0 blocked**, 4 caution, 36 safe ([analyzer/README.md](analyzer/README.md#measured-so-far)).
- **Not measured yet:** detection rate on real malware. That needs a labelled benchmark, which is the next milestone.

## Usage

### Command line

Requires Go 1.24+.

```bash
go install github.com/AadityaUniyal/PhantomGate/cli/cmd/phantomgate@latest

phantomgate check pypi:requests npm:@types/node        # names an assistant suggested
phantomgate scan requirements.txt package-lock.json    # a whole project
```

`scan` reads requirements files, `pyproject.toml`, `uv.lock`, `poetry.lock`, `package.json`, `package-lock.json`, `yarn.lock` and `pnpm-lock.yaml`. The check is private: only a 5-character hash prefix of the name leaves your machine. See [cli/README.md](cli/README.md).

### In CI: the GitHub Action

```yaml
# .github/workflows/dependencies.yml
on: pull_request
permissions:
  contents: read
jobs:
  phantomgate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: AadityaUniyal/PhantomGate@<commit-sha>  # pin a full commit
        with:
          paths: requirements.txt web/package-lock.json   # default: manifests in the repository root
```

On a pull request the action checks only the dependencies the pull request adds. It annotates the manifest line of each risky one, writes a job summary, and fails on `block` or `phantom`.

- **Inputs:** `paths`, `working-directory`, `fail-on` (`caution` · `block` · `phantom`), `new-only` (default `true`), `base-ref`, `fail-closed`.
- **Outputs:** the counts `checked`, `unchanged`, `caution`, `block`, `phantom` and `unknown`.
- **Build:** it builds the CLI from the action's own source (about 20 seconds), so pinning a commit pins all the code that runs.
- **Permissions:** it reads manifests only and needs no secrets, so use `pull_request`, not `pull_request_target`.

### In the browser

[phantomgate.vercel.app](https://phantomgate.vercel.app) offers several pages:

- **Checker:** paste a manifest or install commands to check them.
- **Live alert feed** of invented names that have been registered.
- **Package reports** with file-and-line evidence.
- **Public check API**, documented under [/docs](https://phantomgate.vercel.app/docs#api).

## Status

| Part | State |
|---|---|
| CLI `check` / `scan` | Working: verdicts from PhantomGate's analysis or from registry metadata, scope and naming rules, local cache |
| GitHub Action | Working: checks the dependencies a pull request adds; self-tested on Linux and Windows |
| Harvester | Working: 3 local models, 60 prompts |
| Watcher | Running in production: a Supabase Edge Function scheduled by pg_cron every 30 minutes |
| Static analyzer | Working: runs on GitHub Actions when a newly registered name is queued |
| Web app | Live: landing page, dashboard, checker, alert feed, registered phantoms, analysed packages, package reports, docs |
| Database | Supabase Postgres with row-level security on every table; migrations in [`supabase/`](supabase) |
| Malware benchmark | Not started |
| Sandbox analysis, install proxy, MCP tool for agents, signed verdicts | Designed ([DESIGN.md](docs/DESIGN.md)), not built |

## Architecture

```mermaid
flowchart LR
    subgraph Client["Developer machine / CI"]
        CLI[phantomgate CLI]
        ACT[GitHub Action]
    end
    subgraph Cloud["Supabase + Vercel"]
        DB[(Postgres<br/>verdicts · phantoms · alerts)]
        WEB[Next.js web app]
        WF[watch Edge Function<br/>pg_cron, every 30 min]
    end
    subgraph Workers["Workers"]
        H[Harvester<br/>local LLMs] --> DB
        A[Static analyzer<br/>GitHub Actions] --> DB
    end
    WF -- PyPI · npm lookups --> DB
    DB -- queues a job --> A
    CLI -- k-anonymous lookup --> DB
    ACT --> CLI
    WEB -- Realtime --> DB
```

## Repository layout

```
cli/        Go: the phantomgate CLI (check, scan)
action.yml  GitHub Action that runs the CLI on pull requests
harvester/  Python: runs coding prompts through local models and finds invented names
watcher/    Python: registry watcher (the production copy is supabase/functions/watch)
analyzer/   Python: static analysis of registered releases (never runs them)
web/        Next.js: the public web app
supabase/   Postgres migrations, row-level security, Edge Function
scripts/    Generator for the PyPI standard-library name list
docs/       Design document
```

Each component has its own README with setup, tests and limits.

## Security and responsible use

To report a vulnerability, see [SECURITY.md](SECURITY.md).

- **No secrets in the repository.** Workers read the Supabase service key from GitHub Actions secrets or from the Edge Function environment. The web app and CLI ship only the Supabase *publishable* key, which row-level security limits to public data.
- **Unregistered invented names are never published**, because they would be a ready-made target list. The database hides them from the public API until someone registers them. The harvester's raw output is git-ignored.
- **Packages are never executed.** The analyzer downloads releases into memory, checks their digests, reads files as bytes without extracting them, and never installs, imports or runs them. No package sample is stored or committed.

## Running the tests

```bash
(cd cli && go test ./...)
(cd harvester && PYTHONPATH=src python -m unittest discover -s tests)
(cd watcher && PYTHONPATH=src python -m unittest discover -s tests)
(cd analyzer && PYTHONPATH=src python -m unittest discover -s tests)
(cd web && npm ci && npm test && npm run typecheck)
```

CI runs the same checks on every push (`.github/workflows/`); the CLI is tested on Linux, Windows and macOS.

## License

[MIT](LICENSE). The PyPI standard-library name lists (`pypi_stdlib.txt`) are generated from [pypi/stdlib-list](https://github.com/pypi/stdlib-list), also MIT.
