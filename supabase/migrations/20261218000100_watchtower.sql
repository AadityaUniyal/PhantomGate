-- Watchtower (DESIGN.md F4): notice when someone registers a phantom name.
--
-- A scheduled worker (watcher/) polls the registry for every name in phantom_watchlist and
-- reports what it saw through record_watch(). A newly registered phantom becomes a package
-- with a provisional verdict, a phantom_match signal, a queued static-analysis job and a
-- critical alert, all in one transaction. From then on the name is public: RLS on
-- phantom_names shows any row whose status is no longer 'unregistered'.

alter table public.phantom_names
  add column watch_checked_at timestamptz;

comment on column public.phantom_names.watch_checked_at is
  'When the watcher last confirmed the name is still unregistered.';

-- One row per watcher run: counts only, never names, so it can be public (the web app shows
-- "last checked N minutes ago" from it).
create table public.watch_runs (
  id           bigint generated always as identity primary key,
  started_at   timestamptz not null,
  finished_at  timestamptz not null default now(),
  checked      integer not null check (checked >= 0),
  registered   integer not null default 0 check (registered >= 0),
  errors       integer not null default 0 check (errors >= 0),
  worker       text
);
create index watch_runs_finished_idx on public.watch_runs (finished_at desc);

alter table public.watch_runs enable row level security;
create policy "Public read" on public.watch_runs for select to anon, authenticated using (true);
revoke all on public.watch_runs from public, anon, authenticated;
grant select on public.watch_runs to anon, authenticated;
grant select, insert on public.watch_runs to service_role;

-- Watchlist ordered so the names checked longest ago come first within each priority band.
create or replace view public.phantom_watchlist
  with (security_invoker = true) as
select id, ecosystem, name, normalized_name, claim_status, distinct_models, distinct_prompts,
       occurrences, first_harvested_at, watch_checked_at
  from public.phantom_names
 where status = 'unregistered'
   and claim_status in ('open', 'unknown')
 order by distinct_models desc, distinct_prompts desc, occurrences desc, id;

revoke all on public.phantom_watchlist from public, anon, authenticated;
grant select on public.phantom_watchlist to service_role;

-- p: {started_at, worker, errors,
--     checked:    [{ecosystem, name}]   still missing on the registry,
--     registered: [{ecosystem, name, registry_created_at, latest_version,
--                   maintainer_count, repository_url}]   now present}
-- Idempotent: a phantom is promoted only while it is still 'unregistered', so a retried
-- run never raises a second alert.
create or replace function public.record_watch(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_checked   integer;
  v_new       jsonb := '[]'::jsonb;
  r           record;
  v_pkg       bigint;
  v_eco       public.ecosystem;
  v_reasons   jsonb;
begin
  if pg_catalog.jsonb_typeof(coalesce(p->'checked', '[]'::jsonb)) <> 'array'
     or pg_catalog.jsonb_typeof(coalesce(p->'registered', '[]'::jsonb)) <> 'array' then
    raise exception 'record_watch: checked and registered must be arrays';
  end if;
  if pg_catalog.jsonb_array_length(coalesce(p->'checked', '[]'::jsonb))
     + pg_catalog.jsonb_array_length(coalesce(p->'registered', '[]'::jsonb)) > 20000 then
    raise exception 'record_watch: too many names in one call';
  end if;

  update public.phantom_names pn
     set watch_checked_at = pg_catalog.now()
    from (
      select (j->>'ecosystem')::public.ecosystem as eco,
             public.normalize_package_name((j->>'ecosystem')::public.ecosystem, j->>'name') as nn
        from pg_catalog.jsonb_array_elements(coalesce(p->'checked', '[]'::jsonb)) j
    ) c
   where pn.ecosystem = c.eco and pn.normalized_name = c.nn and pn.status = 'unregistered';
  get diagnostics v_checked = row_count;

  for r in
    select pn.id, pn.ecosystem, pn.name, pn.normalized_name, pn.distinct_models,
           pn.distinct_prompts, pn.occurrences, pn.claim_status, j as obs
      from pg_catalog.jsonb_array_elements(coalesce(p->'registered', '[]'::jsonb)) j
      join public.phantom_names pn
        on pn.ecosystem = (j->>'ecosystem')::public.ecosystem
       and pn.normalized_name = public.normalize_package_name((j->>'ecosystem')::public.ecosystem, j->>'name')
     where pn.status = 'unregistered'
       for update of pn
  loop
    v_eco := r.ecosystem;

    insert into public.packages as pk
      (ecosystem, name, exists_on_registry, registry_created_at, latest_version,
       maintainer_count, repository_url, last_checked_at)
    values (
      v_eco, coalesce(nullif(r.obs->>'name', ''), r.name), true,
      (r.obs->>'registry_created_at')::timestamptz,
      nullif(r.obs->>'latest_version', ''),
      (r.obs->>'maintainer_count')::integer,
      nullif(r.obs->>'repository_url', ''),
      pg_catalog.now()
    )
    on conflict (ecosystem, normalized_name) do update
      set exists_on_registry  = true,
          registry_created_at = coalesce(excluded.registry_created_at, pk.registry_created_at),
          latest_version      = coalesce(excluded.latest_version, pk.latest_version),
          maintainer_count    = coalesce(excluded.maintainer_count, pk.maintainer_count),
          repository_url      = coalesce(excluded.repository_url, pk.repository_url),
          last_checked_at     = pg_catalog.now()
    returning id into v_pkg;

    update public.phantom_names
       set status = 'registered', registered_detected_at = pg_catalog.now(), package_id = v_pkg
     where id = r.id;

    insert into public.signals (package_id, kind, weight, evidence, engine_version)
    values (v_pkg, 'phantom_match', 60,
            pg_catalog.jsonb_build_object('models', r.distinct_models, 'prompts', r.distinct_prompts,
                                          'occurrences', r.occurrences),
            'watchtower-v1');

    -- Provisional verdict until static analysis reports. Metadata-only evidence never
    -- reaches 'block' (DESIGN.md §5), so it stops at the top of 'caution'.
    v_reasons := pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'signal', 'phantom_match', 'weight', 60,
        'message', pg_catalog.format(
          'This name was invented by AI models (%s model(s), %s prompt(s) in PhantomGate''s harvest) and did not exist when harvested. It has now been registered: whoever registered it may be counting on developers who install what an AI suggests.',
          r.distinct_models, r.distinct_prompts)),
      pg_catalog.jsonb_build_object(
        'signal', 'analysis_pending', 'weight', 9,
        'message', 'Code analysis is queued. Until it reports, do not install this package unless you know who published it and why.'));
    insert into public.verdicts (package_id, level, score, reasons, engine_version)
    values (v_pkg, 'caution', 69, v_reasons, 'watchtower-v1');

    insert into public.analysis_jobs (kind, payload, priority, dedupe_key)
    values ('static',
            pg_catalog.jsonb_build_object('package_id', v_pkg, 'ecosystem', v_eco, 'name', r.name,
                                          'version', r.obs->>'latest_version', 'reason', 'phantom_registered'),
            10,
            'static:' || v_eco::text || ':' || r.normalized_name || ':' || coalesce(r.obs->>'latest_version', ''))
    on conflict (dedupe_key) do nothing;

    insert into public.alerts (severity, kind, title, package_id, phantom_id, details)
    values ('critical', 'phantom_registered',
            pg_catalog.format('AI-invented %s name registered: %s', case v_eco when 'pypi' then 'PyPI' else 'npm' end, r.name),
            v_pkg, r.id,
            pg_catalog.jsonb_build_object(
              'ecosystem', v_eco, 'name', r.name,
              'models', r.distinct_models, 'prompts', r.distinct_prompts, 'occurrences', r.occurrences,
              'claim_status', r.claim_status,
              'registry_created_at', r.obs->>'registry_created_at',
              'latest_version', r.obs->>'latest_version'));

    v_new := v_new || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('ecosystem', v_eco, 'name', r.name, 'package_id', v_pkg));
  end loop;

  insert into public.watch_runs (started_at, checked, registered, errors, worker)
  values (coalesce((p->>'started_at')::timestamptz, pg_catalog.now()),
          v_checked, pg_catalog.jsonb_array_length(v_new),
          greatest(coalesce((p->>'errors')::integer, 0), 0),
          left(p->>'worker', 100));

  return pg_catalog.jsonb_build_object('checked', v_checked, 'registered', v_new);
end;
$$;

revoke all on function public.record_watch(jsonb) from public, anon, authenticated;
grant execute on function public.record_watch(jsonb) to service_role;
