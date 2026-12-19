-- Start the static analyzer when there is work, instead of relying on GitHub's cron.
--
-- GitHub's scheduled workflows fire unreliably (the watcher's got 3 of ~48 runs a day), but a
-- workflow_dispatch API call starts a run straight away. So the decision of *when* moves into
-- the database and the analyzer itself stays the one Python implementation in analyzer/:
-- every 30 minutes pg_cron calls private.dispatch_analyzer(), which requeues stale jobs and,
-- only if a static job is ready, asks GitHub to run .github/workflows/analyzer.yml.
--
-- It needs a GitHub fine-grained token (this repository only, permission "Actions: write")
-- stored in Supabase Vault under the name 'github_dispatch_token'. The owner adds it in the
-- SQL editor; it is never in this repository. Without it the function does nothing.

create schema if not exists private;  -- not exposed through the Data API
revoke all on schema private from public, anon, authenticated;

create or replace function private.dispatch_analyzer()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text;
  v_ready integer;
begin
  perform public.requeue_stale_jobs();

  select count(*) into v_ready
    from public.analysis_jobs
   where kind = 'static' and status = 'queued' and run_after <= pg_catalog.now();
  if v_ready = 0 then
    return 'no work';
  end if;

  select decrypted_secret into v_token
    from vault.decrypted_secrets
   where name = 'github_dispatch_token';
  if v_token is null then
    return 'work queued, but no github_dispatch_token in Vault';
  end if;

  perform net.http_post(
    url := 'https://api.github.com/repos/AadityaUniyal/PhantomGate/actions/workflows/analyzer.yml/dispatches',
    headers := pg_catalog.jsonb_build_object(
      'Authorization', 'Bearer ' || v_token,
      'Accept', 'application/vnd.github+json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'phantomgate-dispatcher',
      'Content-Type', 'application/json'),
    body := '{"ref": "main"}'::jsonb,
    timeout_milliseconds := 30000
  );
  return 'dispatched for ' || v_ready || ' job(s)';
end;
$$;

revoke all on function private.dispatch_analyzer() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'phantom-analyzer';

select cron.schedule('phantom-analyzer', '27,57 * * * *', 'select private.dispatch_analyzer()');
