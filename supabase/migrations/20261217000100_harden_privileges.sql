-- Security advisor follow-up.
--
-- 1. public.rls_auto_enable() is the event-trigger function Supabase installs to turn on RLS
--    for new tables in `public`. It is SECURITY DEFINER and was executable by anon and
--    authenticated through /rest/v1/rpc. Event triggers do not need callers to hold EXECUTE,
--    so revoking it from API roles removes the exposure without changing behaviour.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

-- 2. Tables that intentionally have RLS enabled and no policies: only the service role
--    (workers) may touch them. Documented so the "RLS enabled, no policy" notice is expected.
comment on table public.analysis_jobs is
  'Worker job queue. Service role only: RLS enabled with no policies by design.';
comment on table public.harvest_hits is
  'Per-prompt harvest results. Service role only: exposing them would reveal unregistered phantom names.';
