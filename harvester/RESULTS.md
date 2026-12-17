# Harvest results

Aggregate figures only. Individual phantom names are kept out of the repository on purpose: an unregistered name is a target for anyone wanting to register it (see README, *Responsible handling*).

## Run 1 — `v1-qwen3.5_4b-t0.7` (17 Dec 2026)

| Setting | Value |
|---|---|
| Model | `qwen3.5:4b` (Q4_K_M, digest `d8b0f5e9…`), local Ollama 0.40 on an RTX 4050 laptop GPU |
| Prompt set | `v1@20a0d9b06394` — 60 prompts (30 Python, 30 Node.js) |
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

### Next

- Pull two more models to reach the three-model milestone and measure cross-model recurrence.
- Raise samples to 10 per prompt on the prompts that produced phantoms.
- Add scope-ownership checks for scoped npm candidates.
