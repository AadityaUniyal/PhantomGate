# phantomgate CLI

Checks PyPI and npm packages before you install them: does the package exist, and does its public metadata look like a fresh lookalike? Check single names an AI assistant suggested, or scan a whole project's manifests.

## Install

Requires Go 1.24+. The binary lands in `$(go env GOPATH)/bin`, which needs to be on your `PATH`.

```bash
go install github.com/AadityaUniyal/PhantomGate/cli/cmd/phantomgate@latest
```

Or build from a checkout:

```bash
cd cli
go build -o bin/phantomgate ./cmd/phantomgate
```

## Usage

```bash
phantomgate check pypi:requests npm:@types/node
phantomgate check --json --fail-on caution npm:some-new-package
phantomgate scan                                  # manifests in the current directory
phantomgate scan requirements.txt web/package-lock.json
phantomgate cache stats
phantomgate cache clear
```

Flags shared by `check` and `scan`:

| Flag | Default | Meaning |
|---|---|---|
| `--fail-on` | `block` | Exit 1 if any verdict is at least this severe. Severity order: `caution` < `block` < `phantom`, so the default fails on both `block` and `phantom` |
| `--fail-closed` | off | Exit 3 when a registry can't be reached, instead of warning |
| `--json` | off | Machine-readable output |
| `--no-cache` | off | Skip the local verdict cache |
| `--offline` | off | Don't query the PhantomGate service; score registry metadata only |
| `--timeout` | `20s` (check), `3m` (scan) | Overall timeout; each package also has a 60s limit |
| `--verbose` | off | `scan` only: also list packages judged safe |
| `--format` | `text` | `scan` only: `text`, `json` (same as `--json`) or `github` — annotations on the manifest line of each risky package, a Markdown job summary and step outputs (`checked`, `unchanged`, `safe`, `caution`, `block`, `phantom`, `unknown`) |
| `--baseline DIR` | none | `scan` only: skip packages that the same manifests under `DIR` already declare, so a pull request is judged on what it adds. Matching is by ecosystem and normalized name across all scanned manifests; a version change of an existing package is not re-checked. Manifest paths must be relative |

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

## Scanning a project

`phantomgate scan` reads these files (directories are searched one level deep, not recursively):

| File | What is read |
|---|---|
| `requirements*.txt`, `requirements*.in` | PEP 508 lines; follows `-r` includes (cycle-safe); exact `==` pins kept as the version |
| `pyproject.toml` | `[project] dependencies` and `optional-dependencies` (PEP 621), `[dependency-groups]` (PEP 735), `[build-system] requires` (installed at build time, so just as exposed), Poetry dependency tables. A requirement that `[tool.uv.sources]` takes from a path, Git, a URL, a workspace member or a named index is listed as not checked |
| `package.json` | `dependencies`, `devDependencies`, `optionalDependencies`, `peerDependencies`; aliases (`npm:real@^1`) are checked under the real name |
| `uv.lock`, `poetry.lock` | every locked package with its exact version. In `uv.lock`, packages the project itself depends on are marked direct; `poetry.lock` does not record that, so scan it together with `pyproject.toml` |
| `package-lock.json`, `npm-shrinkwrap.json` | lockfile v1–v3: every installed package, including transitive ones, with its exact version |
| `yarn.lock` | Yarn 1 (classic) and Yarn 2+ (Berry): every installed package with its exact version; aliases under the real name. Berry records the project's own dependencies, so those are marked direct; for Yarn 1, scan it together with `package.json` |
| `pnpm-lock.yaml` | lockfile v5, v6 and v9 (YAML) and 13.0 (JSON, written by newer pnpm releases after a YAML document for the project's tooling): every installed package with its exact version. Direct dependencies come from `importers` or `projects` (each workspace), with catalog entries and aliases resolved. Checked against the lockfiles of React (Yarn 1), Yarn itself (Yarn 2+) and pnpm itself (13.0) |

Packages are checked concurrently (8 at a time) and de-duplicated across files. The report leads with a count per verdict, lists findings most severe first with the `file:line` that declared each one and whether it is a direct or transitive dependency, and hides safe packages unless `--verbose`.

References that do not come from a registry — local paths, editable installs, Git and URL dependencies, workspace links — are **listed as not checked**, never silently dropped, so a scan can't look cleaner than it is. A malformed manifest is an error (exit 2) naming the file and line.

`--json` prints `{files, summary, results, skipped}`; each result carries `declared_in` and `direct`. With `--baseline`, `baseline` and `summary.unchanged` are added.

**Not read yet:** `Pipfile`, `setup.py`/`setup.cfg`, `bun.lock`. The CLI has no third-party dependencies: pyproject.toml and the Python lockfiles are read by a small built-in TOML reader, and yarn.lock and pnpm-lock.yaml by a small indentation reader. Both cover what these files contain and report anything they cannot parse, with a line number, rather than guessing.

## What the local engine does (`metadata-v2`)

Scores public registry metadata only: package age, release count, install-time code (npm lifecycle scripts, or a PyPI release with no wheel), missing description and repository, single maintainer on a new package, low weekly downloads (npm), and signs of an established package. It never downloads or runs package code.

A name that does not exist is a `phantom`. For a scoped npm name (`@scope/name`) the engine also asks npm who holds the scope (a `HEAD` request to the registry's org endpoint, which answers for users and organisations alike):

- **scope held** (`scope_owned`, risk 60): only the scope's owner can publish under it, so nobody else can squat the name. It is still reported as `phantom`, because the package does not exist and the name was probably invented.
- **scope unclaimed** (`scope_unclaimed`, risk 100): anyone could claim the scope and publish that exact name. This is the dangerous case.
- If npm cannot answer, no reason is added and the risk stays 100.

Some missing names cannot be registered by anyone, and the engine says so (risk 40, still `phantom`):

- **standard-library name** (`stdlib_name`, PyPI): PyPI refuses project names that collide with a Python standard-library module in any Python version. The list is embedded (`internal/registry/pypi_stdlib.txt`, generated by `scripts/gen_pypi_stdlib.py`), so this check needs no request.
- **too similar** (`too_similar`, PyPI and unscoped npm): a package with the same name minus `.`, `_` and `-` exists (one `HEAD` request), so the registry refuses this spelling. The reason names that package, since it is probably what was meant; check it before installing. PyPI's full rule also folds `o`/`0` and `l`/`i`/`1` and needs its whole project list; the harvester can apply it (`--pypi-index`), the CLI does not.

`metadata-v2` added these rules, `metadata-v1` the scope check; `metadata-v0` treated every missing name the same. Cached verdicts from an older `metadata-*` engine are ignored.

**Limits:** metadata alone can only raise a package to `caution`. A `block` comes from the PhantomGate service, where the static analyzer ([analyzer/](../analyzer)) has read the release. A quiet, older package with an innocent-looking profile that the analyzer has not read will score `safe` even if its code is malicious. Sandbox analysis ([DESIGN.md](../docs/DESIGN.md) §5) is designed but not built.

## Layout

```
cmd/phantomgate     command-line entry point and output rendering
internal/pkgname    reference parsing, PEP 503 / npm normalization, lookup hash
internal/manifest   requirements, pyproject.toml, package.json and package-lock parsers
internal/registry   PyPI and npm clients (retries, size limits, 404 = not found)
internal/service    k-anonymous verdict lookup against the PhantomGate service
internal/verdict    metadata-v2 scoring with explainable reasons
internal/cache      on-disk verdict cache with per-level TTL
```
