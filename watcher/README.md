# PhantomGate watcher

Notices when someone registers a package name that AI models invented (DESIGN.md, F4).

The harvester finds names that models recommend but the registries don't have. Most of
them stay unregistered. The attack starts when someone registers one, so the watcher polls
every name an outsider *could* register and raises an alert the moment one appears.

## How it works

1. Reads `phantom_watchlist` from Supabase: unregistered names whose claim status is `open`
   or `unknown` (names a registry would refuse to outsiders are left out; see
   `harvester/src/phantomgate_harvester/claims.py`).
2. Looks each name up directly:
   - **PyPI:** `pypi.org/simple/<name>/` (answers even for a project with no files yet), then
     the JSON API for version, first upload time and source link.
   - **npm:** the registry document (latest version, creation time, maintainers, repository).
   - Retries transient errors (longer pauses on HTTP 429). A name the registry does not answer
     for is counted as an error, never as "missing" or "registered".
3. Sends the results to `record_watch()` (service role only). For each newly registered
   phantom, in one transaction:
   - marks the phantom `registered`, which makes it public;
   - creates the package row with the registry's metadata;
   - adds a `phantom_match` signal and a provisional `caution` verdict (engine `watchtower-v1`),
     which `phantomgate check` returns from the service until static analysis replaces it;
   - queues a high-priority `static` analysis job;
   - inserts a critical `phantom_registered` alert. Alerts are on Supabase Realtime.

   It only promotes names that are still `unregistered`, so running twice never alerts twice.
   Every run adds a row to `watch_runs` with counts only.

## Logs are public

This repository is public, so its GitHub Actions logs are too. The watcher prints counts and
the names that have just been registered (public from that moment), and nothing else. Error
messages carry HTTP status codes, never names or response bodies. A test checks this.

## Running it

The schedule (`.github/workflows/watcher.yml`, every 30 minutes) needs two repository secrets,
set under *Settings → Secrets and variables → Actions*:

| Secret | Value |
|---|---|
| `SUPABASE_URL` | `https://<project>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | the project's secret (`sb_secret_…`) or legacy `service_role` key |

Without them the scheduled job prints a notice and exits successfully. It can also be started
by hand from the Actions tab (*Run workflow*).

Locally:

```bash
cd watcher
PYTHONPATH=src python -m phantomgate_watcher --dry-run          # needs the two variables; writes nothing
PYTHONPATH=src python -m phantomgate_watcher --watchlist-file names.json   # no Supabase at all
PYTHONPATH=src python -m unittest discover -s tests
```

Standard library only, Python 3.11+.

## Limits

- Direct lookups only. The PyPI new-packages feed (DESIGN.md F4, step 2) is not used yet, so a
  phantom that is registered and then deleted between two runs is missed.
- Detection delay is up to the schedule interval plus GitHub's scheduling delay, which can be
  several minutes for scheduled workflows. Each alert records the registry's creation time, so
  the delay can be measured once registrations happen.
- GitHub disables scheduled workflows in a repository with no activity for 60 days.
- The queued static-analysis job has no worker yet.
