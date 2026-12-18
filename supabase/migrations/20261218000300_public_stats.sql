-- public_stats(): aggregate counts for the public website.
--
-- Unregistered phantom names stay private (row-level security on phantom_names), but the
-- totals are already published in harvester/RESULTS.md. This function returns those totals,
-- and nothing that identifies a single name, so the site can show them live.

create or replace function public.public_stats()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'harvest', (
      select jsonb_build_object(
        'runs', count(*),
        'models', coalesce(jsonb_agg(distinct r.model), '[]'::jsonb),
        'responses', coalesce(sum(r.samples), 0),
        'last_run_at', max(r.started_at)
      )
      from public.harvest_runs r
    ),
    'phantoms', (
      select jsonb_build_object(
        'total', count(*),
        'occurrences', coalesce(sum(p.occurrences), 0),
        'npm', count(*) filter (where p.ecosystem = 'npm'),
        'pypi', count(*) filter (where p.ecosystem = 'pypi'),
        'multi_model', count(*) filter (where p.distinct_models > 1),
        'registered', count(*) filter (where p.status <> 'unregistered'),
        'open', count(*) filter (where p.claim_status = 'open'),
        'refused', count(*) filter (where p.claim_status in ('scope_held', 'stdlib', 'similar')),
        'watched', count(*) filter (where p.status = 'unregistered' and p.claim_status in ('open', 'unknown'))
      )
      from public.phantom_names p
    ),
    'watch', (
      select jsonb_build_object(
        'runs', (select count(*) from public.watch_runs),
        'last', (
          select jsonb_build_object('finished_at', w.finished_at, 'checked', w.checked,
                                    'registered', w.registered, 'errors', w.errors)
          from public.watch_runs w
          order by w.finished_at desc nulls last
          limit 1
        )
      )
    ),
    'analysis', (
      select jsonb_build_object(
        'packages', count(*),
        'safe', count(*) filter (where v.level = 'safe'),
        'caution', count(*) filter (where v.level = 'caution'),
        'block', count(*) filter (where v.level = 'block'),
        'phantom', count(*) filter (where v.level = 'phantom')
      )
      from public.packages k
      left join public.verdicts v on v.id = k.current_verdict_id
    ),
    'alerts', (select count(*) from public.alerts)
  );
$$;

comment on function public.public_stats() is
  'Aggregate counts for the public site. Returns totals only, never a phantom name.';

revoke all on function public.public_stats() from public;
grant execute on function public.public_stats() to anon, authenticated, service_role;
