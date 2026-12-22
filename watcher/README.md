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

**On a schedule (production):** `supabase/functions/watch` is a TypeScript port of this
package that runs as a Supabase Edge Function. pg_cron calls it at :17 and :47 every hour
(`supabase/migrations/20261218000500_schedule_watcher.sql`). It uses the service role key
that Supabase injects into Edge Functions, so no secret is stored in GitHub or in the cron job.
The endpoint needs no auth, but it refuses to start a run within 20 minutes of the last one,
so calling it cannot hammer the registries. Its response and logs carry counts only.

The schedule moved there because GitHub's scheduled workflows fired only 3 of about 48
expected runs in a day. Keep the two implementations in step: same registry lookups, same
`record_watch()` payload.

**By hand (fallback):** `.github/workflows/watcher.yml` runs this Python package from the
Actions tab (*Run workflow*). It needs two repository secrets, set under *Settings → Secrets
and variables → Actions*:

| Secret | Value |
|---|---|
| `SUPABASE_URL` | `https://<project>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | the project's secret (`sb_secret_…`) or legacy `service_role` key |

Without them the job prints a notice and exits successfully.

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
- Detection delay is up to the 30-minute schedule. Each alert records the registry's creation
  time, so the delay can be measured once registrations happen.
- The queued static-analysis job is picked up by the analyzer (`analyzer/`), which Supabase
  starts through GitHub's `workflow_dispatch` API. That needs the `github_dispatch_token`
  secret in Supabase Vault; without it, jobs wait until the workflow is run by hand.
