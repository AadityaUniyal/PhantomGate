# PhantomGate — Design Document

| | |
|---|---|
| **Status** | Draft v0.1 — design phase |
| **Owner** | Aaditya Uniyal |
| **Scope** | Product, system architecture, data model, security, evaluation, interface design |
| **Ecosystems** | PyPI first, npm second |

> **One-line summary.** PhantomGate predicts which package names AI coding tools will hallucinate, watches for attackers registering them, analyses suspicious packages, and blocks risky installs at the point where developers and AI agents actually run `install`.

---

## Contents

1. [Problem](#1-problem)
2. [Users](#2-users)
3. [Goals, non-goals and success metrics](#3-goals-non-goals-and-success-metrics)
4. [Features and workflows](#4-features-and-workflows)
5. [Verdict model](#5-verdict-model)
6. [MVP and milestones](#6-mvp-and-milestones)
7. [System architecture](#7-system-architecture)
8. [Data model](#8-data-model)
9. [Interfaces: API, CLI, MCP](#9-interfaces-api-cli-mcp)
10. [Security, privacy and threat model](#10-security-privacy-and-threat-model)
11. [Reliability and performance](#11-reliability-and-performance)
12. [Evaluation plan](#12-evaluation-plan)
13. [Interface design system](#13-interface-design-system)
14. [Engineering workflow](#14-engineering-workflow)
15. [Risks and open questions](#15-risks-and-open-questions)
16. [References](#16-references)

---

## 1. Problem

### 1.1 Background

AI coding assistants now suggest — and increasingly *install* — dependencies on a developer's behalf. Sometimes the package they name does not exist. Spracklen et al. generated 576,000 code samples with 16 LLMs across Python and JavaScript and showed that these **package hallucinations** form a new variant of package-confusion attack ([USENIX Security 2025](https://www.usenix.org/conference/usenixsecurity25/presentation/spracklen)).

The attack chain:

```mermaid
sequenceDiagram
    autonumber
    participant M as LLM
    participant A as Attacker
    participant R as Registry (PyPI / npm)
    participant D as Developer or AI agent
    M->>A: Repeatedly suggests "fastjson-utils" (does not exist)
    A->>R: Registers "fastjson-utils" with a malicious install hook
    M->>D: Suggests "pip install fastjson-utils"
    D->>R: Installs it
    R-->>D: Malicious code runs at install time
```

What makes this exploitable is **repeatability**: if a model invents the same name again and again, an attacker can predict it. Secondary reporting on the research describes a large share of hallucinated names recurring across repeated runs of the same prompt. *We will measure this ourselves (§12) rather than rely on the reported figure.*

### 1.2 Why existing approaches fall short

| Approach | What it catches | Where it fails |
|---|---|---|
| "Does the package exist?" checkers (e.g. slopcheck, SlopGuard) | Names that are still unregistered | Fails the moment an attacker registers the name — the exact attack case |
| Typosquat detectors (edit distance to popular names) | `reqeusts` vs `requests` | Hallucinated names are often *plausible new names*, not typos |
| Malware scanners on new uploads | Known-bad patterns | Reactive; no notion of which names are *being suggested by AI* |
| Human review of dependencies | Anything, in theory | Does not scale to autonomous agents installing packages unattended |

### 1.3 Problem statement

> Developers and autonomous coding agents install dependencies suggested by LLMs without a reliable way to know whether the package is a **hallucination that an attacker has weaponised**. Existence checks are not enough, and existing malware scanning does not know which names AI tools are steering people toward.

PhantomGate combines three things no single existing tool does together: **prediction** (which names will be hallucinated), **detection** (when those names get registered and how they behave), and **enforcement** (blocking the install where it happens, including inside AI agents).

---

## 2. Users

### 2.1 Personas

| Persona | Context | Pain today | What PhantomGate gives them |
|---|---|---|---|
| **P1 — Developer using an AI assistant** *(primary, MVP)* | Uses Copilot, Cursor, Claude Code or similar daily; installs what the assistant suggests | No quick way to tell a real, healthy package from a fresh lookalike | `phantomgate check`, the web checker, and a pre-install warning |
| **P2 — Team lead / OSS maintainer** *(primary, MVP)* | Owns a repository with CI; reviews pull requests from humans and bots | Risky dependencies slip into PRs unnoticed | `phantomgate scan` in CI, failing or annotating the PR |
| **P3 — AI agent builder** *(v1)* | Runs autonomous coding agents with tool access | Agents install packages with nobody watching | MCP tool + install proxy the agent cannot bypass |
| **P4 — Security researcher** *(v1)* | Studies supply-chain attacks | No open data on *which* names AI tools hallucinate | Phantom Registry dataset (registered names only), benchmark, alerts |

### 2.2 Jobs to be done

- *When my assistant suggests a package I have never heard of, I want to know in seconds whether it is safe, so I can keep coding without a security detour.*
- *When a pull request adds a dependency, I want CI to tell me if it is new, suspicious or non-existent, so I don't have to research every name myself.*
- *When my agent decides to install something, I want a policy that decides for it, so a hallucination can't become a compromise.*

### 2.3 Not our users (for now)

- Enterprises needing SSO, SLAs and private registries — out of scope for a student project.
- Ecosystems beyond PyPI and npm (crates.io, Maven, Go) — designed for, not built in v1.

---

## 3. Goals, non-goals and success metrics

### 3.1 Goals

1. Give a **trustworthy, explainable verdict** for any PyPI or npm package in under a second from the CLI.
2. **Predict** hallucinated names before attackers register them, and **detect** registration quickly when they do.
3. Enforce policy **where installs happen**: terminal, CI, proxy, and AI agents.
4. Publish an **honest evaluation** — precision, recall, false-positive rate and latency — on a reproducible benchmark.

### 3.2 Non-goals

- Replacing full malware analysis platforms or antivirus.
- Guaranteeing detection of every malicious package; the goal is measurable risk reduction.
- Scanning private/internal registries in v1.

### 3.3 Success metrics

All targets below are **hypotheses to validate**, not results.

| Metric | Target | How measured |
|---|---|---|
| False-positive rate on top 10,000 PyPI packages | ≤ 1% flagged *caution* or worse; 0 *block* | Benchmark negative set (§12) |
| Recall on known-malicious packages | Report honestly; aim ≥ 80% *caution* or worse | Benchmark positive set |
| Phantom registration detection delay | ≤ 1 hour from registration to alert | Watcher timestamps vs registry upload time |
| `check` latency, cached verdict | p99 ≤ 150 ms | CLI timing over 1,000 lookups |
| Proxy overhead per install | p99 ≤ 300 ms added | Proxied vs direct install timing |
| Real usage | ≥ 10 developers or 3 repositories using it for a month | Opt-in scan counts, GitHub Action installs |

---

## 4. Features and workflows

Each feature lists what it is, how it flows, where it appears, and its release.

### F1 — Package Check · `MVP`

An explainable verdict for one package.

**Surfaces:** CLI `phantomgate check`, web `/check`, MCP tool.

```mermaid
flowchart TD
    A[User enters ecosystem + name] --> B[Normalize name<br/>PEP 503 / npm rules]
    B --> C{Local cache hit<br/>and fresh?}
    C -- yes --> V[Show verdict]
    C -- no --> D[k-anonymous lookup<br/>send 5-char hash prefix]
    D --> E{Verdict known?}
    E -- yes --> F[Verify signature] --> V
    E -- no --> G[Query registry directly]
    G --> H{Exists?}
    H -- no --> P[PHANTOM verdict<br/>offer to report]
    H -- yes --> I[Run local metadata signals<br/>+ enqueue full analysis]
    I --> V
```

**Output:** verdict level, 0–100 risk score, and the 3–5 signals that drove it, each in plain language ("Registered 2 days ago", "Runs code at install time", "Name matches a known AI hallucination").

### F2 — Manifest Scan + CI Gate · `MVP`

Checks every dependency in `requirements.txt`, `pyproject.toml`, `package.json` or a lockfile.

**Workflow:**
1. `phantomgate scan` parses manifests and deduplicates names.
2. Batch lookup (one prefix request per unique prefix).
3. Applies the project policy (`warn` or `block`; which levels block; minimum package age; allowlist).
4. Prints a table; exits non-zero when policy says block.
5. In GitHub Actions, writes annotations on the changed lines of the manifest and a job summary.

**Key design decision:** only *new* dependencies in a PR are evaluated strictly by default, so existing projects aren't buried in warnings on day one.

**Status (Dec 2026):** steps 1, 4 and 5 are built — `phantomgate scan` reads requirements files (with `-r` includes), pyproject.toml (PEP 621, PEP 735, build requirements, Poetry, `tool.uv.sources`), uv.lock, poetry.lock, package.json, package-lock v1–v3, yarn.lock (Yarn 1 and 2+) and pnpm-lock.yaml (v5, v6, v9, 13.0), checks packages concurrently and lists non-registry references as *not checked*. The GitHub Action (`action.yml` at the repository root) runs `scan --format github`: an annotation on the manifest line of each risky package, a job summary and step outputs. On pull requests it checks out the base commit as a Git worktree and passes it as `--baseline`, so only packages the pull request adds are checked (matched by normalized name across all scanned manifests). It builds the CLI from its own source, so pinning the action to a commit pins the code that runs. Not yet done: lookups are still one per package (step 2), there is no project policy file (step 3) or SARIF output, and an existing package's version bump is not re-checked.

### F3 — Phantom Harvester · `MVP`

Builds the Phantom Registry by asking models the questions developers actually ask.

**Workflow:**
1. Prompt set: realistic tasks ("parse PDF tables in Python", "rate-limit an Express API"), drawn from public Q&A topics and library categories; versioned in the repo.
2. Each prompt runs N times across several local open models (via Ollama) at realistic temperatures.
3. Extract package names from code (`import`, `require`, `pip install`, `npm i`) and prose.
4. Resolve each name against the registry; unresolved names become **phantom candidates**.
5. Score each candidate by recurrence: occurrences, distinct prompts, distinct models.
6. Store run metadata (model, digest, temperature, prompt-set version) for reproducibility.

**Status (Dec 2026):** built in `harvester/` (see its README) — 60-prompt set `v1`, seeded and resumable runs, raw responses kept so extraction can be re-run, cached HEAD existence checks, and an idempotent service-role `ingest_harvest()` upload. Two deliberate departures from the workflow above: names are **not** taken from prose (too noisy — "pip install *it*"), and Python `import` names are weak evidence only, because module and distribution names differ. Three local models (qwen3.5:4b, llama3.2:3b, gemma3:4b) have been run on `v1`; figures are in `harvester/RESULTS.md`. Cross-model overlap turned out to be very low, and most scoped npm candidates sit in scopes an organisation already owns, so the watcher should rank names by recurrence. The harvester and the CLI verdict (`metadata-v2`) now also check which names a registry would refuse to an outsider (held npm scope, PyPI standard-library name, a name too similar to an existing package): 15 of 75 candidates. Each name's result is stored in `phantom_names.claim_status`, and the service-role view `phantom_watchlist` lists the names the watcher should poll.

### F4 — Watchtower · `MVP`

Detects when a phantom name gets registered.

**Workflow:**
1. Scheduled job polls the registry for every phantom on the watchlist (direct name lookups: simple, cheap and independent of bulk feeds).
2. Also consumes the PyPI new-packages feed to catch fresh registrations broadly.
3. On a match: mark the phantom `registered`, create the package, enqueue *static* then *sandbox* analysis at high priority, and emit a **critical alert**.
4. Alerts stream to the dashboard live (Supabase Realtime).

*npm's replication API changed in 2025; the watcher uses per-name lookups for npm and treats bulk feeds as an optional adapter.*

**Status (Dec 2026):** built in `watcher/`, and runs every 30 minutes as a Supabase Edge Function (`supabase/functions/watch`, a TypeScript port) called by pg_cron, after GitHub's cron fired only 3 of about 48 expected runs in a day. It works over `phantom_watchlist` (names an outsider could register: claim status `open` or `unknown`) with direct lookups: the PyPI simple index, which answers even for a project with no files, and the npm registry document. `record_watch()` does step 3 in one transaction and only for names still `unregistered`, so a retried run never alerts twice. It also adds a `phantom_match` signal and a provisional `caution` verdict (engine `watchtower-v1`, score 69) that the CLI's service lookup returns until static analysis replaces it. Each run is logged in the public `watch_runs` table, which holds counts only. Not yet done: the PyPI new-packages feed (step 2). The static job it queues is handled by the analyzer (F5). Because the repository's Actions logs are public, the watcher prints counts and newly registered names only; the Edge Function follows the same rule.

### F5 — Static Analyzer · `MVP`

Cheap, safe analysis that never executes package code.

Downloads the artifact (sdist/wheel/tarball) into a scratch directory and extracts signals: install hooks (`setup.py` code, `postinstall` scripts), obfuscation (long base64/hex blobs, `exec`/`eval` of decoded data), network or credential-path references, registry metadata (age, maintainers, repository link, download counts), and name similarity to popular packages.

**Status (Dec 2026):** built in `analyzer/`. It reads archives in memory instead of a scratch directory (nothing is extracted, so traversal and link tricks have nowhere to write), checks each download against the registry digest, and scores install hooks, `.pth` startup files, decode-and-run code, credential paths, exfiltration hosts and environment dumps, each weighted higher when found in install-time code. `block` requires one decisive pattern in install-time code; anything else is capped at `caution`. Registry metadata and name similarity stay with the CLI and watcher. GitHub Actions drains the `static` jobs the watcher queues, started by pg_cron through `workflow_dispatch` only when a job is ready (GitHub's own cron proved unreliable), and stores results through `record_analysis()`. Measured: 0 of 40 popular packages blocked, 4 cautioned; recall on real malware is not measured yet (benchmark milestone). Details in [analyzer/README.md](../analyzer/README.md).

### F6 — Sandbox Analyzer · `v1`

Behavioural evidence for packages static analysis marks suspicious.

**Workflow:** install the package inside a throwaway container with networking disabled, read-only root filesystem, dropped capabilities and a syscall-filtering runtime; record attempted connections, file writes outside the package directory, process launches, and reads of credential paths (`~/.ssh`, `~/.aws`, browser profiles). Produce a behaviour report and feed it into the verdict.

### F7 — Install Firewall Proxy · `v1`

A local proxy implementing the PyPI Simple API and npm registry API. `pip` and `npm` point at it. Every package request is checked against policy before it is forwarded; blocked packages return a clear error message explaining why. Because enforcement happens at the network layer, it also covers tools and agents that never call the CLI.

### F8 — Agent Guard (MCP server) · `v1`

An MCP tool, `check_package`, that coding agents call before adding a dependency. Returns a structured verdict plus a short instruction for the agent ("Do not install. Suggest an established alternative such as …"). Paired with F7, an agent that skips the tool is still stopped at the proxy.

### F9 — Dashboard and public intelligence · `MVP (read-only) → v1 (accounts)`

- **Public:** live threat feed, package report pages, registered-phantom registry, benchmark results.
- **Signed-in (v1):** projects, scan history, policy editor, alert subscriptions.

**Status (Dec 2026):** the public read-only part is built in `web/` (Next.js 16, Tailwind 4): `/`, `/feed` (Realtime), `/phantoms` and `/p/[ecosystem]/[...name]`, reading Supabase with the publishable key only. Live counts come from `public_stats()`, which returns totals and never a name. A package that was never analysed gets a live existence check against its registry, not a verdict. Since then: an app shell with section navigation, the home page told as a four-chapter story, `/check` (paste a manifest or AI answer; stored verdict or live existence per package, via `POST /api/check`), `/research` and `/docs`; then a split into a marketing site and an app (`/dashboard` Overview with a watcher heartbeat from `public_watch_history()`, live feed, registry, Check), and a landing page with an animated hero, a scroll-driven attack story, a per-model chart and a tabbed product tour. Not built yet: the command palette and `/benchmark`. Deployed on Vercel at https://phantomgate.vercel.app (root directory `web`; a root `.vercelignore` uploads only `web/`; every push to `main` deploys to production).

### Feature map

| Feature | MVP | v1 | Later |
|---|:-:|:-:|:-:|
| F1 Package Check | ● | | |
| F2 Manifest Scan + CI Gate | ● | PR annotations | |
| F3 Phantom Harvester | ● | more models | hosted runs |
| F4 Watchtower | ● | | more ecosystems |
| F5 Static Analyzer | ● | | ML scoring |
| F6 Sandbox Analyzer | | ● | |
| F7 Install Proxy | | ● | |
| F8 Agent Guard (MCP) | | ● | |
| F9 Dashboard | public read-only | accounts + policies | |
| Signed verdict bundles | | ● | |

---

## 5. Verdict model

### 5.1 Levels

| Level | Meaning | Default action |
|---|---|---|
| `safe` | Established package, no risk signals | Allow |
| `caution` | Some risk signals; human judgment needed | Warn |
| `block` | Strong evidence of malicious or weaponised package | Block |
| `phantom` | Does not exist on the registry | Block, and suggest alternatives |
| `unknown` | Not yet analysed and registry unreachable | Policy decides (fail-open or fail-closed) |

### 5.2 Signals (initial set)

| Signal | Example evidence | Direction |
|---|---|---|
| `phantom_match` | Name is in the Phantom Registry, recurring across models | ↑ strong |
| `young_package` | First release < 14 days ago | ↑ |
| `install_hook` | `setup.py` runs code; `postinstall` script present | ↑ |
| `obfuscation` | Encoded blobs decoded and executed | ↑ strong |
| `credential_access` | References to `~/.ssh`, `~/.aws`, browser profiles | ↑ strong |
| `network_at_install` | Sandbox saw outbound connection attempts | ↑ strong |
| `name_similarity` | Close to a top-5,000 package name | ↑ |
| `sparse_metadata` | No repository link, no description, single new maintainer | ↑ weak |
| `version_regression` | New version adds install hooks or network code absent before | ↑ strong |
| `established` | Old, widely downloaded, many releases | ↓ strong |
| `scope_owned` | Missing npm name in a scope someone already holds (only they can publish it) | ↓ |
| `stdlib_name` | Missing PyPI name that PyPI refuses because it is a standard-library module | ↓ strong |
| `too_similar` | Missing name the registry refuses because an existing package differs only by `.` `_` `-` | ↓ strong |

### 5.3 Scoring

**v0 (MVP):** a transparent weighted sum clipped to 0–100, with hard rules for decisive evidence (e.g. sandbox-confirmed credential exfiltration → `block` regardless of score). Thresholds: `< 30` safe, `30–69` caution, `≥ 70` block.

**v1:** replace hand weights with a logistic-regression model trained on the benchmark — still explainable, because each signal's contribution is shown — and calibrate thresholds to the false-positive target.

Every verdict records the `engine_version` that produced it, so changes to scoring are traceable and reproducible.

---

## 6. MVP and milestones

### 6.1 MVP definition

> **The MVP is done when** a developer can run `phantomgate check` and `phantomgate scan` against PyPI and npm packages and get explainable verdicts; a GitHub Action can fail a PR on a phantom or blocked dependency; the harvester has produced a real Phantom Registry from at least three local models; the watcher alerts on registrations; and a public site shows live alerts and package reports — with a first benchmark published.

**In the MVP:** F1, F2, F3, F4, F5, F9 (public, read-only).
**Cut line (v1):** sandbox (F6), install proxy (F7), MCP server (F8), accounts and policies, signed verdicts.

### 6.2 Milestones

| Week | Milestone | Deliverable you can demo |
|---|---|---|
| 1 | Foundations | Monorepo, CI, Supabase schema + RLS, design doc |
| 2 | Registry clients | Go client for PyPI JSON / npm registry with name normalization and caching |
| 3 | `check` v0 | CLI verdicts from metadata signals; local cache |
| 4 | Harvester v0 | First phantom dataset from 3 models; recurrence statistics |
| 5 | Static analyzer | Install-hook, obfuscation and credential-path signals; job queue |
| 6 | Watcher + alerts | Scheduled watcher; critical alerts in Realtime |
| 7 | `scan` + GitHub Action | Manifest parsing, policy, annotations |
| 8 | Web v0 | Landing, check page, report page, live feed |
| 9 | Benchmark v0 | Precision / recall / FPR published on the site |
| 10–12 | v1 | Sandbox, proxy, MCP server, signed verdicts, adversarial evaluation |

Each milestone ends with a tagged release and a short changelog entry.

---

## 7. System architecture

### 7.1 Overview

```mermaid
flowchart TB
    subgraph Edge["Where installs happen"]
        CLI["phantomgate CLI (Go)<br/>check · scan · proxy · mcp"]
        CACHE[("Local verdict cache<br/>JSON file")]
        GHA["GitHub Action"]
        AGENT["AI coding agent"]
        CLI --- CACHE
        GHA --> CLI
        AGENT -- MCP --> CLI
    end

    subgraph Platform["Supabase (free tier)"]
        PG[("Postgres<br/>packages · verdicts · phantoms<br/>alerts · jobs")]
        RPC["PostgREST + RPC<br/>RLS-protected"]
        RT["Realtime<br/>alerts channel"]
        AUTH["Auth (v1)"]
        PG --- RPC
        PG --- RT
    end

    subgraph Workers["Workers (Python)"]
        HARV["Harvester<br/>Ollama · local models"]
        WATCH["Watcher<br/>PyPI · npm"]
        STATIC["Static analyzer"]
        SBX["Sandbox runner<br/>isolated host only"]
    end

    WEB["Web app (Next.js on Vercel)"]

    CLI -- "k-anonymous prefix lookup" --> RPC
    WEB --> RPC
    WEB -- subscribe --> RT
    HARV --> PG
    WATCH --> PG
    STATIC -- "claim_jobs (SKIP LOCKED)" --> PG
    SBX -- "claim_jobs" --> PG
    WATCH -. "PyPI / npm APIs" .-> REG[(Public registries)]
    STATIC -. download artifacts .-> REG
```

**Design principle:** the expensive, risky work (LLM harvesting, downloading and executing untrusted packages) happens in workers; the hot path (a developer checking a package) is a single indexed lookup plus a local cache.

### 7.2 Components

| Component | Language | Responsibility | Runs on |
|---|---|---|---|
| CLI / proxy / MCP | Go | Name normalization, manifest parsing, policy evaluation, lookups, local cache, install proxy, MCP server | Developer machine, CI |
| Harvester | Python | Prompt runs, name extraction, recurrence statistics | Local machine with Ollama |
| Watcher | Python, TypeScript port | Watchlist polling, new-package feed, alert creation | Supabase Edge Function on pg_cron; GitHub Actions by hand |
| Static analyzer | Python | Artifact download and parsing — never executes code | GitHub Actions or local |
| Sandbox runner | Python + container runtime | Executes installs under isolation, records behaviour | Dedicated isolated Linux host/VM only |
| Database + API | SQL | Storage, RLS, RPC functions, job queue, Realtime | Supabase |
| Web | TypeScript | Landing, reports, feed, benchmark, dashboard | Vercel |

**Why Go for the client:** a single static binary for Windows, macOS and Linux, fast startup (important for a pre-install hook), and a strong standard library for HTTP proxies. **Why Python for workers:** package-format tooling, parsing, and the ML/LLM ecosystem.

### 7.3 Key flows

**Check (hot path)**

```mermaid
sequenceDiagram
    participant U as Developer
    participant C as CLI
    participant L as Local cache
    participant S as Supabase RPC
    participant R as Registry
    U->>C: phantomgate check pypi:foo-bar
    C->>C: normalize → "foo-bar", h = sha256("pypi:foo-bar")
    C->>L: get(h)
    alt fresh hit
        L-->>C: verdict
    else miss
        C->>S: lookup_verdicts_by_prefix(pypi, h[0:5])
        S-->>C: all verdicts whose hash starts with prefix
        C->>C: match h locally · verify signature (v1)
        opt not found
            C->>R: GET package metadata
            C->>C: metadata signals → provisional verdict
        end
        C->>L: put(h, verdict, ttl)
    end
    C-->>U: verdict + reasons
```

**Harvest → watch → analyse → alert**

```mermaid
flowchart LR
    H[Harvester run] -->|unresolved names| PH[(phantom_names<br/>status: unregistered)]
    PH --> W{Watcher:<br/>name registered?}
    W -- no --> PH
    W -- yes --> PK[(packages)]
    PK --> J1[[job: static]]
    J1 --> SIG[(signals)]
    SIG --> D{suspicious?}
    D -- yes --> J2[[job: sandbox]] --> SBX[(sandbox_reports)] --> V
    D -- no --> V[(verdicts)]
    V --> A[(alerts)] -->|Realtime| UI[Dashboard feed]
```

### 7.4 Job queue

Postgres is the queue — no extra infrastructure. Workers call `claim_jobs(worker, kinds, n)`, which selects ready jobs with `FOR UPDATE SKIP LOCKED` so many workers can poll concurrently without double-processing. Failures retry with exponential backoff up to `max_attempts`, then land in `failed` for inspection. A `dedupe_key` prevents duplicate jobs for the same artifact, and a reaper re-queues jobs whose worker died mid-run.

### 7.5 Technology and hosting decisions (all free)

| Need | Choice | Why | Free-tier notes |
|---|---|---|---|
| Database, API, Realtime, Auth | **Supabase** | Postgres + auto-generated REST + RLS + Realtime in one place | 500 MB DB per project; free projects pause after a week of inactivity, so regular activity (or the scheduled watcher) keeps it awake |
| Web hosting | **Vercel (Hobby)** | First-class Next.js support | Hobby is for non-commercial use — fits a student project |
| Scheduled workers | **GitHub Actions** | Cron schedules, secrets, logs | Free for public repositories; scheduled workflows are disabled after 60 days without repository activity |
| LLM harvesting | **Ollama + open models** | Local, reproducible, no API cost | Small coder models run on CPU; slower but adequate for batch runs |
| Sandbox | **Docker with gVisor (runsc)** on an isolated Linux VM | Syscall-level isolation beyond plain containers | Never on the main development machine or on GitHub-hosted runners |
| Client distribution | **GitHub Releases** + `go install` | Zero cost | — |

**Backend decision: Supabase, not AWS, as the core.** New AWS accounts (opened on or after 15 July 2025) get a credit-based Free plan that closes after six months or when credits run out. A project that should still be live when recruiters look at it in a year should not depend on that. **AWS credits are reserved for an optional, disposable sandbox VM** during evaluation runs, created and torn down by script.

---

## 8. Data model

The full schema, with RLS policies and functions, lives in [`supabase/migrations`](../supabase/migrations). Summary:

```mermaid
erDiagram
    packages ||--o{ package_versions : has
    packages ||--o{ signals : has
    packages ||--o{ verdicts : has
    packages |o--|| verdicts : "current_verdict"
    package_versions ||--o{ sandbox_reports : has
    phantom_names |o--o| packages : "registered as"
    harvest_runs ||--o{ harvest_hits : produces
    phantom_names ||--o{ harvest_hits : "found in"
    packages ||--o{ alerts : raises
    projects ||--|| policies : has
    projects ||--o{ scans : has
    scans ||--o{ scan_items : contains
```

| Table | Purpose | Visibility |
|---|---|---|
| `packages` | One row per (ecosystem, normalized name); registry metadata; pointer to current verdict | Public read |
| `package_versions` | Versions seen, artifact hashes, install-hook flag | Public read |
| `signals` | Evidence items produced by analyzers | Public read |
| `verdicts` | Append-only verdict history with engine version and signature | Public read |
| `phantom_names` | Harvested hallucinations with recurrence stats | Public read **only once registered** |
| `harvest_runs`, `harvest_hits` | Reproducibility metadata for harvesting | Public read (runs); hits restricted |
| `sandbox_reports` | Behaviour captured during isolated installs | Public read |
| `alerts` | Feed events; published over Realtime | Public read |
| `analysis_jobs` | Work queue | Service role only |
| `profiles`, `projects`, `policies`, `scans`, `scan_items` | User data (v1) | Owner only |

Names are stored both as published and **normalized** (PEP 503 for PyPI: lowercase, runs of `-`, `_`, `.` collapsed to `-`; lowercase for npm), plus a SHA-256 of `ecosystem:normalized_name` for private lookups.

---

## 9. Interfaces: API, CLI, MCP

### 9.1 Database API (Supabase)

| Call | Who | Purpose |
|---|---|---|
| `rpc/lookup_verdicts_by_prefix(ecosystem, prefix)` | Anyone | k-anonymous verdict lookup; returns hashes + verdicts for a 5-hex-char prefix |
| `GET /packages?ecosystem=eq.pypi&normalized_name=eq.…` | Anyone | Package report page (public names only) |
| `GET /alerts?order=created_at.desc` + Realtime | Anyone | Live feed |
| `rpc/claim_jobs`, `rpc/complete_job`, `rpc/fail_job` | Service role | Worker queue |

### 9.2 CLI

```text
phantomgate check <eco>:<name>[@version]     Verdict for one package
phantomgate scan [paths...]                  Scan manifests / lockfiles
      --fail-on caution|block|phantom   --json   --verbose        (built)
      --format text|json|github   --baseline DIR                  (built, used by the GitHub Action)
      --policy warn|block   --format sarif                        (planned)
phantomgate proxy --listen 127.0.0.1:7878    Local install firewall (v1)
phantomgate mcp                              MCP server over stdio (v1)
phantomgate cache clear|stats
```

Exit codes: `0` allowed, `1` blocked by policy, `2` usage error, `3` service unreachable with fail-closed policy.

### 9.3 MCP tool (v1)

```json
{
  "name": "check_package",
  "description": "Check whether a PyPI or npm package exists and is safe to install before adding it as a dependency.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "ecosystem": { "type": "string", "enum": ["pypi", "npm"] },
      "name": { "type": "string" },
      "version": { "type": "string" }
    },
    "required": ["ecosystem", "name"]
  }
}
```

Response: `{ level, score, reasons[], agent_instruction }`.

---

## 10. Security, privacy and threat model

### 10.1 Assets

Developer machines and CI secrets (what we protect); verdict integrity (what users trust); the Phantom Registry (could help attackers if leaked); user dependency lists (private).

### 10.2 Threats and mitigations

| # | Threat | Mitigation |
|---|---|---|
| T1 | Attacker registers a hallucinated name | Harvester predicts names; watcher alerts; `phantom_match` signal |
| T2 | Attacker "ages" a package before weaponising it | `version_regression` signal: diff each new version against the previous one |
| T3 | Payload delayed or hidden from sandboxes (time bombs, environment checks) | Static signals don't rely on execution; sandbox fakes common environment markers; documented as a known limit |
| T4 | **Our dataset becomes a target list** | Unregistered phantoms are never public (RLS); shared only with registry security teams |
| T5 | Leaking which private packages a user checks | k-anonymous lookups: only a 5-char hash prefix leaves the machine; scans stored only when signed in and opted in |
| T6 | Tampering with verdicts (compromised API or network) | v1: verdicts signed with Ed25519; CLI ships the public key and rejects unsigned or invalid verdicts |
| T7 | Poisoning via fake reports | Verdicts come only from analysis; user reports create *jobs*, never verdicts |
| T8 | Sandbox escape | gVisor + no network + read-only rootfs + dropped capabilities + non-root + time/memory limits, on a disposable VM that holds no secrets |
| T9 | Abuse of public API (scraping, DoS) | RLS-limited columns, row limits in RPCs, Supabase rate limits, cached responses |
| T10 | Service outage blocks every install | Per-project `fail_mode`: `open` (warn and allow) by default, `closed` for strict environments; local cache serves recent verdicts |

### 10.3 Handling malware responsibly

Samples are downloaded only by workers, stored outside the repository (git-ignored paths), executed only in the sandbox VM, and deleted after analysis. Confirmed malicious packages are reported through the registry's official malware-reporting process.

---

## 11. Reliability and performance

- **Hot path budget:** cache lookup (~1 ms) → one RPC (indexed on hash prefix) → local match. No joins over history: each package row points directly at its current verdict.
- **Local cache:** a JSON file in the user cache directory with TTL by level (`safe` 24 h, `caution` 6 h, `block`/`phantom` 1 h; `unknown` never cached) so new evidence propagates quickly where it matters. Writes are atomic (temp file + rename). A plain file keeps the CLI free of third-party dependencies; SQLite is the upgrade path if the cache outgrows it.
- **Graceful degradation:** registry or API unreachable → cached verdict → local metadata signals → policy `fail_mode`.
- **Idempotent workers:** jobs keyed by `dedupe_key`; retries are safe; stale locks are reclaimed.
- **Observability:** structured JSON logs from workers; job-queue depth, failure counts and detection delay shown on an internal status page.

---

## 12. Evaluation plan

| Dataset | Contents | Use |
|---|---|---|
| **Negatives** | Top 10,000 PyPI and top 10,000 npm packages by downloads | False-positive rate |
| **Known malicious** | Public research datasets of malicious packages (licence and access terms checked before use; samples never committed) | Recall |
| **Phantoms** | Our harvested names, with recurrence statistics | Reproduce the repeatability finding; measure watcher coverage |
| **Adversarial set** | Synthetic packages we build ourselves: aged packages, benign-then-malicious versions, payloads hidden behind environment checks — **inert payloads only** | Robustness against an attacker who knows our signals |

**Metrics reported:** precision, recall and FPR per level; ROC curve for the score; detection delay; CLI and proxy latency percentiles; harvester statistics (unique phantoms, recurrence rate per model).

**Rules:** fixed dataset versions, engine version recorded per run, results regenerated in CI from scripts, failures and misses discussed — not hidden.

---

## 13. Interface design system

### 13.1 Direction: *the checkpoint*

PhantomGate is an inspection post for packages, so the interface borrows from one: paper and ink, ruled forms, ink-stamp verdicts and hazard tape. It replaced an earlier dark "precision instrument" look (violet accent, glows, glass) that, in practice, read as the default style of AI-generated SaaS pages and gave the project no identity of its own.

**Principles**

1. **Data is the decoration.** Real package names, real scores, real timestamps carry the visual interest. No stock photos, padlock illustrations, hooded figures or glowing globes.
2. **One signal colour.** Hazard yellow marks what needs attention: the active page, the primary action, the gate. Everything else is ink on paper.
3. **Forms have structure.** Heavy ink rules, square corners, numbered sections and stencilled labels; depth comes from hard offset shadows, never blur.
4. **Motion explains, never performs.** A verdict lands like a stamp; panels arrive where they came from. If it doesn't clarify, it goes.
5. **Trust through honesty.** Every verdict shows its evidence. Uncertain states look uncertain. Empty states say what's missing.
6. **Keyboard-first, accessible by default.** WCAG 2.2 AA is a requirement, not a polish item.

**What we will not do:** gradients, glows, glassmorphism, aurora blobs, emoji in UI, auto-playing carousels, parallax for its own sake, fake metrics or placeholder testimonials.

### 13.2 Colour

Dark ("the post at night") is the default, because that is how developer and security tooling usually looks and terminal output reads natively in it; light ("paper") is fully supported and a visitor's choice is remembered. Tokens are CSS custom properties in `web/app/globals.css`, consumed by Tailwind.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#EFEBE0` | `#121110` | Page (paper) |
| `--surface-1` | `#F8F5EC` | `#1B1A17` | Cards, sheets (card stock) |
| `--surface-2` | `#E5E0D2` | `#25231F` | Raised elements, hover |
| `--border` / `--border-strong` | `#D4CDB9` / `#A69D85` | `#2F2C27` / `#4D483F` | Hairlines; inputs and cards |
| `--ink` | `#16140F` | `#ECE6D8` | Heavy rules (1.5 px) |
| `--text` | `#16140F` | `#ECE6D8` | Primary text |
| `--text-muted` / `--text-subtle` | `#57513F` / `#665F4B` | `#AAA394` / `#938C7D` | Secondary and label text; both reach AA |
| `--signal` | `#F5C400` | `#F5C400` | Hazard yellow, **fills only**; text on it is `#16140F` (11.2:1) |
| `--accent` / `--phantom` | `#7A5800` | `#F5C400` | The signal as text (deep ochre on paper); also the *phantom* verdict |
| `--safe` | `#1D6B3A` | `#5CC184` | Safe |
| `--caution` | `#A34300` | `#FF9A4A` | Caution |
| `--block` | `#B3261E` | `#FF6A5C` | Block |
| `--unknown` | `#625C4F` | `#9A9488` | Unknown / pending |

Each semantic colour also has a 13% tint for backgrounds (`--safe-bg`, …). **Colour never carries meaning alone:** every verdict pairs colour with an icon and a text label. Every text colour above reaches at least 4.5:1 on its theme's background and both surfaces, enforced by `web/tests/contrast.test.mjs`.

### 13.3 Typography

| Role | Typeface | Notes |
|---|---|---|
| Display: headings, numbers, stamps | **Archivo**, width 72, weight 800 | Condensed industrial type; page titles in capitals, section titles in sentence case |
| UI and body | **IBM Plex Sans** | Plain and legible, with an engineering-document character |
| Code, package names, labels | **IBM Plex Mono** | Every package name is *always* set in mono; small capitals-and-tracking labels mark form fields and section codes |

All three are free under the SIL Open Font License, self-hosted via `next/font` (no layout shift, no third-party requests at runtime).

Numbers in stats, tables and scores use `font-variant-numeric: tabular-nums`.

### 13.4 Space, grid and shape

- **Spacing:** 4 px base; scale `4, 8, 12, 16, 24, 32, 48, 64, 96, 128`.
- **Grid:** 1200 px max content width; the app uses a 244 px ruled sidebar + fluid content.
- **Radius:** 1–3 px everywhere. Forms have corners.
- **Elevation:** hard offset shadows in ink (`5px 5px 0`) on sheets and the primary button; no blur.
- **Texture:** a fixed paper grain over the page, graph paper behind the hero and empty states, hazard tape at the top of the header and around the closing call to action.
- **Verdicts:** inline as square ruled labels; at the moment of decision as a rotated ink stamp with a speckled mask.
- **Icons:** Lucide, 1.75–2 px stroke, 16/20 px sizes.

### 13.5 Motion system

**Tokens**

| Token | Value | Use |
|---|---|---|
| `--dur-instant` | 80 ms | Hover colour, press feedback |
| `--dur-fast` | 140 ms | Tooltips, small toggles |
| `--dur-base` | 220 ms | Panels, list items, tabs |
| `--dur-slow` | 360 ms | Page and layout transitions |
| `--dur-deliberate` | 600 ms | Signature moments only (verdict reveal, hero) |
| `--ease-out` | `cubic-bezier(0.16, 1, 0.3, 1)` | Entrances — fast start, soft landing |
| `--ease-in-out` | `cubic-bezier(0.65, 0, 0.35, 1)` | Movement between two states |
| `--ease-in` | `cubic-bezier(0.7, 0, 0.84, 0)` | Exits (shorter than entrances) |
| Spring (layout) | stiffness 400, damping 34 | Reordering, shared-element moves |

**Rules**

- Animate only `transform` and `opacity` (and `clip-path` for reveals) to stay on the compositor at 60 fps.
- Exits are ~30% faster than entrances.
- Stagger lists at 30 ms per item, capped at 8 items.
- No infinite loops except the live-status pulse.
- `prefers-reduced-motion: reduce` → all movement becomes 120 ms cross-fades; counters show final values immediately.

**Implementation:** the native View Transitions API for route changes and shared elements (with a plain cross-fade where unsupported), and Motion (the library formerly called Framer Motion) for component-level choreography.

### 13.6 Signature interactions

These five moments define the product's feel. Everything else stays quiet so they stand out.

1. **The Intercept (landing hero).** A real terminal session plays: an AI assistant suggests a package → `pip install` begins → PhantomGate intercepts → a verdict card slides out of the terminal and settles beside it. Text is real CLI output rendered as live DOM (selectable, accessible), not a video. Pauses when off-screen; static final frame under reduced motion.
2. **Verdict reveal.** On a check: a 1px scan line sweeps the card once (600 ms, `--ease-in-out`); signals resolve one by one (30 ms stagger) each with its icon; the score counts up in tabular mono; the verdict badge settles with a gentle spring. The whole sequence is under one second, and the final result is announced once to screen readers via `aria-live="polite"`.
3. **Live feed arrival.** New alerts slide in from the top with height animation; the row's left border flashes the severity colour and fades over 1.2 s. If the user has scrolled down, a "3 new alerts" pill appears instead of shifting content under them.
4. **Shared-element navigation.** Clicking a package in the feed morphs its mono name into the report page header (View Transitions shared element), so the user never loses their place.
5. **Command palette (⌘K / Ctrl K).** Instant fuzzy search across packages, pages and actions; typing `pypi:` or `npm:` scopes the ecosystem; Enter runs a check in place.

### 13.7 Core components

| Component | Description |
|---|---|
| `VerdictBadge` | Icon + label + colour; sizes `sm`/`md`/`lg`; never colour-only |
| `RiskMeter` | Segmented horizontal bar (0–100) with threshold ticks at 30 and 70 — deliberately *not* a speedometer gauge |
| `SignalList` | Evidence items: icon, plain-language sentence, weight, expandable raw evidence in mono |
| `PackageName` | Mono name with ecosystem chip; copy-to-clipboard; truncates from the middle |
| `Timeline` | Harvested → registered → analysed → verdict, with relative and absolute times |
| `TerminalBlock` | Syntax-tinted CLI output with copy button and prompt-aware selection |
| `DataTable` | Sticky header, keyboard row navigation, column sort, tabular numbers |
| `LiveIndicator` | Pulsing dot + "Live" — the only looping animation in the product |
| `EmptyState` | States what's missing and the single next action; no illustrations |

Built on Radix primitives via shadcn/ui (accessible behaviour) and styled with Tailwind CSS against the tokens above.

### 13.8 Pages

| Route | Purpose | Layout notes |
|---|---|---|
| `/` | Landing | Hero (headline + *The Intercept*) → the problem, with the cited research → *Predict · Watch · Analyze · Enforce* as a sticky-scroll sequence → live feed preview (real data) → integrations in code tabs (CLI, Action, Proxy, MCP) → benchmark snapshot (only measured numbers) → footer |
| `/check` | Check any package | Centred input with ecosystem toggle; result card animates in below |
| `/p/[ecosystem]/[name]` | Package report | Header (name, badge, score) · RiskMeter · SignalList · Timeline · versions · sandbox behaviour |
| `/feed` | Live threat feed | Filterable table; severity and ecosystem filters; Realtime updates |
| `/phantoms` | Phantom registry | Registered phantoms only; recurrence statistics per model |
| `/benchmark` | Evaluation results | Metrics table, ROC curve, methodology, dataset versions, known failures |
| `/docs` | Documentation | Install, CLI reference, Action, proxy, MCP, policy |
| `/app/*` (v1) | Dashboard | Projects, scans, policy editor, alert subscriptions |

**Hero copy draft:**
> *Your AI suggested a package.*
> **Does it exist — and should it?**
> PhantomGate stops hallucinated and weaponised dependencies before `install` runs.

### 13.9 Accessibility and quality bar

- WCAG 2.2 AA: contrast, visible 2 px focus rings (accent, 2 px offset), full keyboard operation, target sizes ≥ 24 px.
- Semantic HTML first; Radix for complex widgets; screen-reader labels on every icon-only control.
- Performance budget: LCP ≤ 2.0 s, CLS ≤ 0.05, INP ≤ 200 ms on a mid-range phone; JavaScript for the landing page ≤ 120 KB gzipped.
- Every page tested in dark, light, reduced-motion and 200% zoom before release.

---

## 14. Engineering workflow

- **Monorepo:** `cli/`, `workers/`, `web/`, `supabase/`, `bench/`, `docs/`.
- **Commits:** [Conventional Commits](https://www.conventionalcommits.org/) (`feat(cli): …`, `fix(workers): …`, `docs(design): …`). One coherent change per commit; pushed at the end of every working session so progress is visible and recoverable.
- **Branches:** commit to `main` while the project is in early development; move to short-lived feature branches with pull requests once CI is in place (PRs then show review history).
- **CI (GitHub Actions):** lint + test per package, schema migration check, contrast test, benchmark regeneration on tagged releases.
- **Releases:** tagged per milestone, with changelog and prebuilt CLI binaries.
- **Secrets:** never committed; Supabase service-role key only in GitHub Actions secrets and worker hosts.

---

## 15. Risks and open questions

| Risk / question | Plan |
|---|---|
| Hallucination recurrence may be lower for current models than reported | Measure it (§12); if low, weight the product towards detection and enforcement rather than prediction |
| False positives would make developers uninstall the tool | FPR target gates releases; default policy is `warn`; allowlists |
| Supabase free project pauses when idle | Scheduled watcher keeps it active; document recovery |
| Registry API changes (npm replication changes in 2025) | Per-name lookups as the primary path; feed adapters are optional |
| Ethics of publishing phantom names | Registered-only publication (T4); coordinate with registry security teams |
| Sandbox evasion | Documented limitation; static and version-diff signals don't depend on execution |
| Open: licence choice | To decide before the first release (Apache-2.0 or MIT are common for tools like this) |

---

## 16. References

- J. Spracklen et al., *We Have a Package for You! A Comprehensive Analysis of Package Hallucinations by Code Generating LLMs*, USENIX Security 2025 — [paper page](https://www.usenix.org/conference/usenixsecurity25/presentation/spracklen), [arXiv:2406.10279](https://arxiv.org/abs/2406.10279)
- PEP 503 — Simple Repository API (name normalization) — <https://peps.python.org/pep-0503/>
- GitHub Changelog, *Changes and deprecation notice for npm replication APIs* (Feb 2025) — <https://github.blog/changelog/2025-02-27-changes-and-deprecation-notice-for-npm-replication-apis/>
- Supabase, *Do Supabase projects pause when they're inactive?* — <https://supabase.com/kb/faqs/platform/free-project-pausing>
- AWS, *AWS Free Tier now offers $200 in credits and 6-month free plan* (Jul 2025) — <https://aws.amazon.com/about-aws/whats-new/2025/07/aws-free-tier-credits-month-free-plan>
- Existing tools reviewed: [slopcheck](https://pypi.org/project/slopcheck/), [SlopGuard](https://pypi.org/project/slopguard-cli/)
