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

### F3 — Phantom Harvester · `MVP`

Builds the Phantom Registry by asking models the questions developers actually ask.

**Workflow:**
1. Prompt set: realistic tasks ("parse PDF tables in Python", "rate-limit an Express API"), drawn from public Q&A topics and library categories; versioned in the repo.
2. Each prompt runs N times across several local open models (via Ollama) at realistic temperatures.
3. Extract package names from code (`import`, `require`, `pip install`, `npm i`) and prose.
4. Resolve each name against the registry; unresolved names become **phantom candidates**.
5. Score each candidate by recurrence: occurrences, distinct prompts, distinct models.
6. Store run metadata (model, digest, temperature, prompt-set version) for reproducibility.

### F4 — Watchtower · `MVP`

Detects when a phantom name gets registered.

**Workflow:**
1. Scheduled job polls the registry for every phantom on the watchlist (direct name lookups: simple, cheap and independent of bulk feeds).
2. Also consumes the PyPI new-packages feed to catch fresh registrations broadly.
3. On a match: mark the phantom `registered`, create the package, enqueue *static* then *sandbox* analysis at high priority, and emit a **critical alert**.
4. Alerts stream to the dashboard live (Supabase Realtime).

*npm's replication API changed in 2025; the watcher uses per-name lookups for npm and treats bulk feeds as an optional adapter.*

### F5 — Static Analyzer · `MVP`

Cheap, safe analysis that never executes package code.

Downloads the artifact (sdist/wheel/tarball) into a scratch directory and extracts signals: install hooks (`setup.py` code, `postinstall` scripts), obfuscation (long base64/hex blobs, `exec`/`eval` of decoded data), network or credential-path references, registry metadata (age, maintainers, repository link, download counts), and name similarity to popular packages.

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
