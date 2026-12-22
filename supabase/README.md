# Supabase

PhantomGate's database: Postgres 17 on Supabase (project **PhantomGate**, region `eu-west-1`).

## Migrations

| File | What it does |
|---|---|
| `20261217000000_init_schema.sql` | Tables, enums, triggers, k-anonymous lookup RPC, job queue functions, RLS policies, Realtime for `alerts` |
| `20261217000100_harden_privileges.sql` | Removes API access to Supabase's `rls_auto_enable()` event-trigger function; documents service-role-only tables |
| `20261217000200_least_privilege_grants.sql` | Replaces Supabase's default ALL grants with explicit least-privilege grants, so access holds even without RLS |
| `20261217000300_harvest_ingest.sql` | `harvest_runs.run_key`, and the service-role-only `ingest_harvest()` upload that replaces a re-uploaded run and recomputes recurrence |
| `20261218000000_claim_status.sql` | `phantom_names.claim_status` (could an outsider register the name?), `ingest_harvest()` claims, and the service-role view `phantom_watchlist` |
| `20261218000100_watchtower.sql` | `record_watch()` for the watcher (promotes registered phantoms: package, signal, provisional verdict, static job, critical alert), `phantom_names.watch_checked_at`, public `watch_runs` log |
| `20261218000200_static_analysis.sql` | `record_analysis()` for the static analyzer (version row, signals, verdict, `verdict_block` alert, completes the job); job-queue functions restricted to `service_role` |
| `20261218000300_public_stats.sql` | `public_stats()` for the website: aggregate counts only (harvest, phantom totals by ecosystem and claim status, watcher, analysis, alerts). It is `SECURITY DEFINER` and callable by `anon` on purpose, so the Supabase linter's warning about it is expected; it never returns a phantom name |
| `20261218000400_public_watch_history.sql` | `public_watch_history(p_limit)` for the website's watcher heartbeat: the latest runs (at most 500) with timestamps and counts only. `SECURITY DEFINER` and callable by `anon` for the same reason as `public_stats()`; it never returns a name |
| `20261218000500_schedule_watcher.sql` | Enables `pg_cron` and `pg_net` and schedules the `watch` Edge Function at :17 and :47 every hour. The job sends no secret; the function refuses a run within 20 minutes of the last one |
| `20261218000600_dispatch_analyzer.sql` | `private.dispatch_analyzer()` (schema `private` is not exposed through the API), scheduled by pg_cron at :27 and :57: requeues stale jobs and, only when a `static` job is ready, starts the analyzer workflow through GitHub's `workflow_dispatch` API with a token read from Vault (`github_dispatch_token`) |

All are applied to the hosted project. To apply to a new project, run them in order — with the Supabase CLI (`supabase db push`), the Supabase MCP server's `apply_migration`, or the dashboard SQL editor.

## Access model

| Data | anon / signed-in users | Workers (service role) |
|---|---|---|
| packages, versions, signals, verdicts, sandbox reports, alerts, harvest runs | read | read / write |
| phantom names | read **only once registered** | read / write |
| watch runs (counts only) | read | read / write |
| harvest hits, analysis jobs, `phantom_watchlist` view | none | read / write |
| profiles, projects, policies, scans, scan items | owner only | read / write |

## Security advisor status

After these migrations the advisor reports only expected notices:

- `analysis_jobs` and `harvest_hits` have RLS enabled with no policies. This is intentional: only the service role uses them.
- `public_stats()` and `public_watch_history()` are `SECURITY DEFINER` functions callable by `anon`. They return counts and timestamps only, pin `search_path`, and clamp their limits.
- Unused-index notices, until the database receives more traffic.

## Secrets

Never commit the `service_role` key or the database password. Workers read them from GitHub Actions secrets; the web app and CLI use only the public (publishable/anon) key.

## Edge Functions

| Function | What it does |
|---|---|
| `functions/watch` | The scheduled watcher (TypeScript port of `watcher/`): reads `phantom_watchlist`, looks each name up on PyPI or npm, sends the result to `record_watch()`. Deployed with JWT verification off; it uses the injected service role key and returns counts only |
