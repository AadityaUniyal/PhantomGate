<div align="center">

# PhantomGate

**An install-time firewall that stops AI coding agents from pulling in packages that don't exist — or shouldn't.**

`Status: building the MVP` · `Ecosystems: PyPI, npm` · [Live site](https://phantomgate.vercel.app) · [Design document](docs/DESIGN.md)

</div>

---

## The problem

AI coding assistants sometimes recommend dependencies that **do not exist**. Researchers studying 576,000 code samples from 16 LLMs showed that these *package hallucinations* are a real software supply-chain threat in both Python and JavaScript ([Spracklen et al., USENIX Security 2025](https://www.usenix.org/conference/usenixsecurity25/presentation/spracklen)).

The attack is simple: an attacker registers a name that models keep inventing, publishes malware under it, and waits for a developer — or an autonomous coding agent — to run `pip install` or `npm install`. This is now called **slopsquatting**.

Existing open-source checkers mostly ask *"does this package exist?"* That check fails at exactly the moment the attack succeeds: once the attacker registers the name, it exists.

**PhantomGate asks a better question:** *was this package created to exploit AI hallucinations, and does it behave maliciously?*

## What PhantomGate does

| Stage | What happens |
|---|---|
| **Predict** | Runs thousands of realistic coding prompts through local open models and records the package names they invent — the *Phantom Registry*. |
| **Watch** | Monitors PyPI and npm and raises an alert the moment a predicted phantom name gets registered. |
| **Analyze** | Scores packages with explainable static signals and, for suspicious ones, behaviour captured in an isolated sandbox. |
| **Enforce** | Blocks risky installs where they happen: a CLI, a CI action, a local install proxy, and an MCP tool that AI agents call before adding a dependency. |

## Who it is for

- **Developers using AI coding assistants** who want a safety check before an install.
- **Teams and open-source maintainers** who want CI to flag pull requests that add risky dependencies.
- **Builders of autonomous coding agents** who need a policy layer agents cannot skip.
- **Security researchers** who want an open dataset of hallucinated package names and a reproducible benchmark.

## Usage

```bash
# Install the CLI (Go 1.24+)
go install github.com/AadityaUniyal/PhantomGate/cli/cmd/phantomgate@latest

# Check one package before installing it
phantomgate check pypi:requests-toolkit

# Scan a manifest or lockfile
phantomgate scan requirements.txt package-lock.json

# Run the local install firewall (pip / npm point at it)
phantomgate proxy --policy block

# Expose the check as an MCP tool for AI coding agents
phantomgate mcp
```

`check` and `scan` work today (see [cli/README.md](cli/README.md)); `proxy` and `mcp` are planned for v1.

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

On a pull request it checks only the dependencies the pull request adds (compared with the base commit), puts an annotation on the manifest line of each risky one, writes a job summary, and fails on `block` or `phantom`. Inputs: `paths`, `working-directory`, `fail-on` (`caution` · `block` · `phantom`), `new-only` (default `true`; `false` checks everything), `base-ref`, `fail-closed`. Outputs: counts named `checked`, `unchanged`, `caution`, `block`, `phantom`, `unknown`. It builds the CLI from the action's own source with Go (about 20 seconds), so pinning the action to a commit pins all of the code that runs. Use it with `pull_request`, not `pull_request_target`: it only reads manifests and needs no secrets or write permissions.

## Status

| Part | State |
|---|---|
| CLI `check` / `scan` | Working: explainable verdicts from registry metadata, scope and naming rules, local cache |
| Harvester | Working: 3 local models, 75 invented names; results in [harvester/RESULTS.md](harvester/RESULTS.md) |
| Watcher | Built: polls the 60 names an outsider could register and raises alerts; runs every 30 minutes as a Supabase Edge Function scheduled by pg_cron |
| Static analyzer | Built: reads PyPI and npm releases in memory and scores install-time behaviour; 0 of 40 popular packages blocked |
| GitHub Action | Built: checks the dependencies a pull request adds, with annotations and a job summary; self-tested on Linux and Windows |
| Web app | Built: landing page with live counts, live threat feed (Realtime), phantom registry and package reports; live at [phantomgate.vercel.app](https://phantomgate.vercel.app) |
| Database | Supabase schema, row-level security, upload, watch and analysis functions, public counts |
| Benchmark | Not started |

## Architecture at a glance

```mermaid
flowchart LR
    subgraph Client["Developer machine / CI"]
        CLI[phantomgate CLI] --- PROXY[Install proxy]
        CLI --- MCP[MCP tool]
    end
    subgraph Cloud["Free-tier cloud"]
        DB[(Supabase Postgres<br/>verdicts · phantoms · alerts)]
        WEB[Next.js dashboard]
    end
    subgraph Workers["Analysis workers"]
        H[Harvester<br/>local LLMs] --> DB
        W[Watcher<br/>PyPI · npm] --> DB
        S[Static + sandbox<br/>analysis] --> DB
    end
    CLI -- k-anonymous lookup --> DB
    WEB -- Realtime --> DB
```

See [docs/DESIGN.md](docs/DESIGN.md) for the full product, system and interface design.

## Repository layout

```
cli/        Go — CLI (check, scan); later the install proxy and MCP server
harvester/  Python — runs coding prompts through local models, finds invented names
watcher/    Python — polls the registries for watched names, raises alerts
analyzer/   Python — static analysis of registered releases (never executes them)
web/        Next.js — public site: live feed, phantom registry, package reports
supabase/   Postgres schema, RLS policies, migrations
scripts/    Data generators (PyPI standard-library name list)
docs/       Design and research documents
```

Planned: the sandbox analyzer, accounts for the web app, and `bench/` (evaluation harness; no malware is committed).

## Responsible use

PhantomGate handles real malicious packages during analysis. Samples are only executed inside an isolated, network-disabled sandbox, are never committed to this repository, and confirmed malware is reported through each registry's official reporting process. Unregistered phantom names are **not** published, so the dataset cannot be used as a target list.

## License

To be decided.
