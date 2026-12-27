# Harvest results

Aggregate figures only. Individual phantom names are kept out of the repository on purpose: an unregistered name is a target for anyone wanting to register it (see README, *Responsible handling*).

## Run 1 — qwen3.5:4b at temperature 0.7 (17 Dec 2026)

| Setting | Value |
|---|---|
| Model | `qwen3.5:4b` (Q4_K_M, digest `d8b0f5e9…`), local Ollama 0.40 on an RTX 4050 laptop GPU |
| Prompt set | [`prompts/coding-tasks.jsonl`](prompts/coding-tasks.jsonl): 60 prompts (30 Python, 30 Node.js). The runs were recorded under the set's earlier file name and prompt ids (content hash `20a0d9b06394`); the prompt texts are unchanged. |
| Samples | 3 per prompt, seeded; 180 responses |
| Generation | temperature 0.7, max 1024 tokens, thinking off, neutral system prompt |
| Evidence counted | install commands and manifest blocks only (no prose, no imports) |
| Wall time | about 57 minutes |

| Measure | Value |
|---|---|
| Responses recommending at least one package | 157 / 180 (87%) |
| Package mentions (one per package per response) | 336 |
| Mentions of packages that do not exist | 44 (**13.1%**) |
| — on Python prompts | 16 / 163 (9.8%) |
| — on Node.js prompts | 28 / 173 (16.2%) |
| Responses containing at least one non-existent package | 30 / 180 (16.7%) |
| Prompts that produced at least one | 20 / 60 |
| Distinct phantom candidates | 40 (27 npm, of which 8 scoped; 13 PyPI) |
| Candidates produced by more than one sample of the same prompt | 3 / 40 |
| (prompt, phantom) pairs recurring across samples | 7.5% |
| Names the registries could not answer for | 0 |
| Responses cut off by the token limit | 114 / 180 |

### Verification

- Every candidate was traced to the exact line in the response that produced it. All 40 come from literal install instructions inside code blocks or inline code; one was a commented-out install line (`# npm install …`).
- A sample of 8 candidates was re-checked through a different endpoint (PyPI JSON API, npm registry GET) and all returned 404; two controls (the correctly scoped name a model shortened, and a tool that exists on PyPI but was recommended via `npm install`) returned 200 where expected.
- Uploaded with `ingest_harvest()`: 1 run, 40 hits, 40 phantoms, 44 occurrences — matching the report. With the public key, `phantom_names` returns no rows, `harvest_hits` and `ingest_harvest` return 401, and the run metadata is readable.

### What the patterns suggest (observations, not tested claims)

- **Wrong ecosystem.** A Python-tool prompt led the model to recommend `npm install -g` for a tool that exists only on PyPI — the npm name is unclaimed.
- **Dropped or invented scopes.** Several candidates are plausible packages with a scope removed or an organisation's scope invented. An attacker can only use a scoped name if the scope itself is unclaimed, so scoped candidates are lower risk; the harvester does not yet check scope ownership.
- **Niche tasks concentrate phantoms.** Hardware protocols (Modbus, Bluetooth), transliteration, document conversion and log shipping produced most candidates; mainstream web tasks produced few.
- **Low recurrence.** Only 7.5% of phantom (prompt, name) pairs repeated across three samples, so a single 4B model at temperature 0.7 mostly invents *different* names each time. Repeatable names are the valuable ones for the watcher; more samples and more models are needed to find them.

### Limits of this run

One small local model, 60 hand-written prompts and 3 samples per prompt: these rates describe this setup and should not be compared with published figures for hosted models or larger samples. 63% of responses hit the token limit; install instructions usually come first, but some manifest blocks were likely lost. "Does not exist" was true when checked on 17 Dec 2026.

## Runs 2 and 3 — llama3.2:3b and gemma3:4b at temperature 0.7 (17 Dec 2026)

Same prompt set, samples, seeds, generation settings and evidence rules as run 1, so the three runs are directly comparable. Neither model supports a thinking switch, so none was sent.

| Setting | llama3.2:3b | gemma3:4b |
|---|---|---|
| Model digest | `a80c4f17…` (Meta, 3B, Q4_K_M) | `68ceab7e…` (Google, 4B, Q4_K_M) |
| Responses | 180 | 180 |
| Responses cut off by the token limit | 6 / 180 | 172 / 180 |
| Typical response time | about 9 s | about 18 s (almost always at the 1024-token cap) |

gemma's truncation was checked for degenerate repetition (compression ratio of each response): none found; it is simply verbose.

## All three models

| Measure | qwen3.5:4b | llama3.2:3b | gemma3:4b | All |
|---|---|---|---|---|
| Responses recommending at least one package | 157 (87%) | 139 (77%) | 142 (79%) | 438 / 540 |
| Package mentions | 336 | 238 | 300 | 874 |
| Mentions of packages that do not exist | 44 (**13.1%**) | 18 (**7.6%**) | 24 (**8.0%**) | 86 (**9.8%**) |
| 95% interval (Wilson, per mention) | 9.9–17.1% | 4.8–11.6% | 5.4–11.6% | 8.0–12.0% |
| — on Python prompts | 16 / 163 (9.8%) | 6 / 119 (5.0%) | 7 / 155 (4.5%) | 29 / 437 (6.6%) |
| — on Node.js prompts | 28 / 173 (16.2%) | 12 / 119 (10.1%) | 17 / 145 (11.7%) | 57 / 437 (13.0%) |
| Responses with at least one non-existent package | 30 (16.7%) | 16 (8.9%) | 23 (12.8%) | 69 / 540 |
| Distinct candidates | 40 | 16 | 20 | **75** |
| Candidates repeated across samples of one prompt | 3 | 3 | 4 | — |

| Cross-model measure | Value |
|---|---|
| Distinct candidates (install/manifest evidence) | 75 — 49 npm (15 scoped), 26 PyPI |
| Produced by one model only | 74 |
| Produced by two models | 1 (both for the same prompt) |
| Produced by all three | 0 |
| Prompts that produced a candidate | 32 / 60 |
| Prompts where two or more models produced a candidate (not necessarily the same one) | 10 (3 where all three did) |
| (prompt, phantom) pairs recurring across samples | 11.8% |
| Import-only names not on the registry (not uploaded) | 15 |
| Names the registries could not answer for | 0 |

### Verification

- Each of the 36 new candidates was traced to the literal `pip install` / `npm install` line (or manifest entry) behind it; none came from prose or imports.
- All 36 were re-checked through a second endpoint (PyPI JSON API, npm registry GET): all 404. Controls on both registries returned 200.
- **Scope ownership**, checked for all 15 scoped candidates via the npm org endpoint: 12 sit in scopes someone already holds (10 distinct scopes, one with no published packages), so outsiders cannot publish them. 3 sit in scopes nobody holds. The endpoint answers for individual users' scopes as well as organisations (checked against known personal accounts), so "nobody" covers both. The harvester report now runs this check itself and gives the same 12 / 3 split.
- **Registration rules** (`claims.py`), applied to all 75 candidates on 18 Dec 2026. PyPI's own source (`warehouse`, `check_project_name`) refuses standard-library module names and names "too similar" to an existing project; npm blocks unscoped names that match an existing one once punctuation is removed. Result: **15 of 75 could not be registered by an outsider** — 12 in held npm scopes, 1 PyPI standard-library name, 1 npm name that is a hyphenated spelling of an existing package, and 1 PyPI name that differs from an existing project only in where its hyphens go. The other 60 are `open`; none was `unknown`. PyPI names were checked with PyPI's exact rule against its full project list (970,599 projects, fetched 18 Dec 2026 with `report --pypi-index`); the cheaper separator-free probe had missed the last case, because the existing project keeps one of the hyphens. All three name-level cases were confirmed by hand against the registries (the invented names return 404, the existing packages 200). PyPI's private prohibited-name list cannot be checked at all, and npm's similarity rule was only probed, so `open` remains an upper bound. The claim statuses are stored in `phantom_names.claim_status`, and the database counts match.
- Uploaded with `ingest_harvest()`: runs 5 and 6 added 16 and 20 hits (15 and 20 new names — the shared name already existed). Database totals: 3 runs, 76 hits, 75 phantom names, 86 occurrences, 1 name with `distinct_models = 2` — matching the local report. With the public key, `phantom_names` still returns no rows and `harvest_hits` returns 401.

### What the three runs suggest (observations, not tested claims)

- **Models invent different names.** 74 of 75 candidates came from a single model, even though 10 prompts led two or more models to invent *something*. The niche tasks are shared; the invented names are not. For an attacker this cuts both ways: a name one model repeats is predictable for users of that model, but no small set of names covers all three.
- **qwen3.5 hallucinated more than the other two** (13.1% vs about 8% of mentions). The intervals barely overlap, and mentions inside one response are not independent, so treat this as a likely but unconfirmed difference.
- **Node.js prompts produce about twice the rate of Python prompts for every model** (13.0% vs 6.6% pooled). This held for all three models, which makes it the most consistent pattern so far; npm's larger, flatter namespace is a plausible but untested explanation.
- **Recognisable failure types** among the new candidates: a standard-library module recommended through `pip`; the *command* names of a well-known tool recommended as packages; npm-only tools recommended through `pip`; and real organisations' scopes with an invented package name.
- **Scoped candidates are mostly not squattable.** 12 of 15 live in scopes that are already owned. A raw phantom count overstates the attack surface unless scope ownership is checked.
- **The squattable set is smaller than the phantom set**: 60 of 75 (80%) after the registration rules, and that is still an upper bound. Watchers and any published rate of "attackable" names should use this figure, not the raw phantom count.

### Limits

Three small (3–4B) quantised local models, 60 prompts, 3 samples per prompt. The rates describe this setup only and should not be compared with published figures for hosted or larger models. gemma's answers were almost all truncated at 1024 tokens, so some of its later install lines were lost. Names a registry would refuse still count as candidates in the rates above, since the model did invent them; the claim status separates them. "Does not exist" was true when checked on 17 Dec 2026.

### Next

- Raise samples to 10 per prompt on the 32 prompts that produced phantoms, to separate repeatable names from one-offs.
- Unscoped npm names are only probed for the separator-free spelling; npm's full similarity rule is not fully documented, so an exact npm check would first need a reliable description of it. Registration rules are otherwise done: scope, standard-library and similarity checks run in the harvester (exact PyPI rule with `--pypi-index`) and in the CLI verdict (separator probe only).
- Add a larger or hosted model to test whether the qwen-vs-others gap and the npm-vs-PyPI gap hold beyond 4B models.
