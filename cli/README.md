# phantomgate CLI

Checks PyPI and npm packages before you install them: does the package exist, and does its public metadata look like a fresh lookalike?

## Build

Requires Go 1.24+.

```bash
cd cli
go build -o bin/phantomgate ./cmd/phantomgate
```

## Usage

```bash
phantomgate check pypi:requests npm:@types/node
phantomgate check --json --fail-on caution npm:some-new-package
phantomgate cache stats
phantomgate cache clear
```

| Flag | Default | Meaning |
|---|---|---|
| `--fail-on` | `block` | Exit 1 if any verdict is at least this severe. Severity order: `caution` < `block` < `phantom`, so the default fails on both `block` and `phantom` |
| `--fail-closed` | off | Exit 3 when a registry can't be reached, instead of warning |
| `--json` | off | Machine-readable output |
| `--no-cache` | off | Skip the local verdict cache |
| `--offline` | off | Don't query the PhantomGate service; score registry metadata only |
| `--timeout` | `20s` | Overall timeout |

Exit codes: `0` allowed · `1` blocked by `--fail-on` · `2` usage error · `3` registry unreachable with `--fail-closed`.

## How a check works

1. **Local cache** — recent verdicts are answered instantly.
2. **PhantomGate service** — a private lookup against the hosted verdict database. Only the ecosystem and the first 5 hex characters of `sha256("<ecosystem>:<normalized name>")` are sent; the service returns every verdict sharing that prefix and the CLI picks its match locally, so **the service never learns which package you checked**.
3. **Registry metadata** — if the service has no verdict (or can't be reached), the CLI scores public PyPI/npm metadata itself. A service outage never blocks a check; the JSON output records it in `service_error`.

Each result shows where its verdict came from: `(cached)`, `(PhantomGate analysis)` or `(registry metadata)`.

| Environment variable | Default | Purpose |
|---|---|---|
| `PHANTOMGATE_API_URL` | the public PhantomGate project | Point at another deployment |
| `PHANTOMGATE_API_KEY` | the project's publishable key | Its matching publishable key |

The default key is a Supabase *publishable* key: safe to ship in a client, because grants and row-level security limit it to reading public verdicts and calling the lookup function.

## What the local engine does (`metadata-v0`)

Scores public registry metadata only: package age, release count, install-time code (npm lifecycle scripts, or a PyPI release with no wheel), missing description and repository, single maintainer on a new package, low weekly downloads (npm), and signs of an established package. It never downloads or runs package code.

**Limits:** metadata can only raise a package to `caution`; `block` requires analysis evidence from the PhantomGate service, which is not built yet. A quiet, older package with an innocent-looking profile will score `safe` even if its code is malicious — that is what static and sandbox analysis are for (see [DESIGN.md](../docs/DESIGN.md) §4–5).

## Layout

```
cmd/phantomgate     command-line entry point and output rendering
internal/pkgname    reference parsing, PEP 503 / npm normalization, lookup hash
internal/registry   PyPI and npm clients (retries, size limits, 404 = not found)
internal/service    k-anonymous verdict lookup against the PhantomGate service
internal/verdict    metadata-v0 scoring with explainable reasons
internal/cache      on-disk verdict cache with per-level TTL
```
