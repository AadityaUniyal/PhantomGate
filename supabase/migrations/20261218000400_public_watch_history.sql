-- public_watch_history(): the watcher's recent runs, for the site's heartbeat chart.
--
-- Returns one row per run with counts only (how many names were checked, how many turned out
-- registered, how many lookups failed). It never returns a name, so it publishes nothing that
-- watch_runs' totals in public_stats() do not already imply.

create or replace function public.public_watch_history(p_limit integer default 96)
returns table (started_at timestamptz, finished_at timestamptz, checked integer, registered integer, errors integer)
language sql
stable
security definer
set search_path = ''
as $$
  select w.started_at, w.finished_at, w.checked, w.registered, w.errors
  from public.watch_runs w
  where w.finished_at is not null
  order by w.finished_at desc
  limit least(greatest(coalesce(p_limit, 96), 1), 500);
$$;

comment on function public.public_watch_history(integer) is
  'Recent watcher runs for the public site: timestamps and counts only, never a phantom name.';

revoke all on function public.public_watch_history(integer) from public;
grant execute on function public.public_watch_history(integer) to anon, authenticated, service_role;
