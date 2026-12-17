# PhantomGate harvester

Finds package names that LLMs tell developers to install but that **do not exist** on PyPI or npm — the names an attacker would register for a slopsquatting attack. It builds the *Phantom Registry* that the watcher monitors (DESIGN.md §F3–F4).

Standard library only (Python 3.11+). Models run locally through [Ollama](https://ollama.com); nothing is sent to a hosted LLM.

## How it works

```mermaid
flowchart LR
    P[prompts/v1.jsonl<br/>60 tasks] --> G[run: N seeded samples<br/>per prompt per model]
    G --> R[(out/&lt;run&gt;/responses.jsonl<br/>raw responses)]
    R --> E[extract package names]
    E --> X[HEAD PyPI / npm<br/>cached]
    X --> S[report: phantom rate,<br/>recurrence]
    S --> U[upload → ingest_harvest()]
```

1. **Prompts** — `prompts/v1.jsonl` holds 60 realistic tasks (30 Python, 30 Node.js), weighted toward niche needs where models are more likely to invent a package. The set is identified as `v1@<hash of its content>`, so any edit produces a new id. The prompts were written for this project; they are not sampled from real Q&A traffic.
2. **Generation** — each prompt is run `--samples` times per model at `--temperature` (default 0.7), with a seed derived from the prompt id and sample number, a neutral system prompt, `--max-tokens` 1024, and thinking switched off for models that support the switch. Every raw response is stored. Runs are **resumable**: rerunning skips stored samples, and raising `--samples` adds new ones. A run refuses to resume with different settings.
3. **Extraction** (`extract.py`) — only what following the answer would download counts as evidence:

   | Evidence | Strength | Examples |
   |---|---|---|
   | Install command in a code block or inline code | strong | `pip install`, `python -m pip`, `uv add`, `poetry add`, `npm i`, `yarn add`, `pnpm add`, `bun add`, `npx` |
   | Dependency manifest block | strong | requirements block, `package.json` dependencies, `pyproject.toml` dependencies |
   | `require` / `import` in JavaScript | weak | the specifier is the package name, but may be a local alias |
   | `import` in Python | weak | module ≠ distribution (`cv2` → `opencv-python`), often a local module |

   Prose is ignored ("you can pip install it…"), as are other package managers (`apt`, `brew`, `conda`). Placeholders (`<package>`, `your-package`), paths, URLs and Git specs are skipped. Truncated responses still count.
4. **Existence** — a `HEAD` request to `pypi.org/simple/<name>/` or `registry.npmjs.org/<name>`; 404 means missing. Results are cached in `out/existence-cache.json` (found: 7 days; missing: 6 hours, because a missing name can be registered at any time). A name the registry could not answer for is never counted as a phantom. For scoped npm candidates the harvester also asks who holds the scope (`HEAD registry.npmjs.org/-/org/<scope>/package`: 200 = held by a user or organisation, 404 = nobody), cached with the same rules and checked with fewer workers because that endpoint rate-limits sooner.
5. **Report** — per model: responses, package mentions, phantom mentions, phantom rate (phantom mentions ÷ strong mentions) and responses containing a phantom. Per phantom: responses, distinct prompts, distinct models, *max repeat* (most samples of one prompt that produced it), and for scoped npm names whether the scope is `held`, `unclaimed` or `unknown`. Names in held scopes cannot be published by outsiders, so they are ranked last and counted separately; they are still uploaded, because they are still invented names. Reports re-extract from the stored responses, so extractor improvements apply to old runs without regenerating them.

## Usage

```bash
cd harvester
export PYTHONPATH=src          # or: pip install -e .

# smoke test: 2 prompts, 1 sample
python -m phantomgate_harvester run --models qwen3.5:4b --samples 1 --limit 2

# full run, several models
python -m phantomgate_harvester run --models qwen3.5:4b,llama3.2:3b --samples 3

# re-analyse stored runs (add --json for machine-readable output)
python -m phantomgate_harvester report out/v1-qwen3.5_4b-t0.7 out/v1-llama3.2_3b-t0.7

# upload phantom candidates
python -m phantomgate_harvester upload out/v1-qwen3.5_4b-t0.7 --dry-run
python -m phantomgate_harvester upload out/v1-qwen3.5_4b-t0.7 --sql     # paste into the SQL editor
SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… python -m phantomgate_harvester upload out/v1-qwen3.5_4b-t0.7
```

Tests: `PYTHONPATH=src python -m unittest discover -s tests`

## Uploading

`upload` calls `public.ingest_harvest(jsonb)`, which only the service role may execute. One call per run, applied in a single transaction; uploading the same run again (for example after adding samples) **replaces** it rather than double-counting. Only names with strong evidence are uploaded unless `--include-imports` is given (which adds npm import-only names). The database recomputes `occurrences`, `distinct_prompts` and `distinct_models` across all runs.

The service key is read from the environment and never written to disk. Never commit it.

## Responsible handling

An unregistered phantom name is a ready-made target list. Therefore:

- `out/` is git-ignored; do not paste run output into issues, chats or posts.
- In the database, names stay `unregistered` and are hidden from the public API by row-level security until someone registers them — at which point the watcher raises an alert.
- Aggregate statistics (rates, counts) are fine to publish; individual unregistered names are not.

## Limits

- **Small local models.** A 3–4B model on a laptop GPU is not the model most developers use; rates here are not comparable to hosted assistants. The design target is at least three models.
- **Truncation.** At 1024 tokens many answers are cut off. Install instructions usually come first, so the effect on install evidence is small, but late manifest blocks can be lost.
- **Existence is a snapshot.** "Missing" means missing when checked. Names removed by the registry (for example for malware) also return 404 and appear as phantoms.
- **Existence is not safety.** A name can exist and still be the wrong thing: `fitz`, `docx` and `PIL` all exist on PyPI, yet `pip install` on those names does not give you PyMuPDF, python-docx or Pillow, which is what those imports usually mean. Judging an existing package is the static analyser's job, not the harvester's.
- **Prompt set.** 60 hand-written prompts cannot represent real demand; treat results as a reproducible sample, not a population estimate.
