-- Harvest ingestion: one transactional, idempotent entry point for harvester uploads.
--
-- A harvest run is uploaded as a single JSON document. Re-uploading the same run_key
-- (for example after a resumed run added samples) replaces the earlier upload instead
-- of double-counting it, and recurrence statistics are recomputed from the hits.

alter table public.harvest_runs
  add column run_key text unique,
  add column options jsonb not null default '{}'::jsonb;

comment on column public.harvest_runs.run_key is
  'Stable identifier chosen by the harvester (prompt set, model, temperature); re-uploads replace the run.';
comment on column public.harvest_runs.options is
  'Generation settings (max tokens, thinking mode, system prompt) and extraction policy, for reproducibility.';

-- p_run: {run_key, model, model_digest, prompt_set, temperature, samples, started_at,
--         finished_at, options, hits: [{ecosystem, name, prompt_id, count}]}
-- Each hit says: in this run, `count` responses to prompt `prompt_id` told the user to
-- install `name`, and the registry had no such package when the harvester checked.
create or replace function public.ingest_harvest(p_run jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run_id    bigint;
  v_affected  bigint[];
  v_new       integer;
  v_hits      integer;
begin
  if coalesce(p_run->>'run_key', '') = '' or coalesce(p_run->>'model', '') = ''
     or coalesce(p_run->>'prompt_set', '') = '' then
    raise exception 'ingest_harvest: run_key, model and prompt_set are required';
  end if;
  if pg_catalog.jsonb_typeof(coalesce(p_run->'hits', '[]'::jsonb)) <> 'array' then
    raise exception 'ingest_harvest: hits must be an array';
  end if;
  if pg_catalog.jsonb_array_length(coalesce(p_run->'hits', '[]'::jsonb)) > 20000 then
    raise exception 'ingest_harvest: too many hits in one run';
  end if;

  -- Phantoms touched by an earlier upload of this run need their statistics recomputed.
  select coalesce(pg_catalog.array_agg(distinct h.phantom_id), '{}')
    into v_affected
    from public.harvest_hits h
    join public.harvest_runs r on r.id = h.run_id
   where r.run_key = p_run->>'run_key';

  delete from public.harvest_runs where run_key = p_run->>'run_key';  -- cascades to hits

  insert into public.harvest_runs
    (run_key, model, model_digest, prompt_set, temperature, samples, started_at, finished_at, options)
  values (
    p_run->>'run_key',
    p_run->>'model',
    p_run->>'model_digest',
    p_run->>'prompt_set',
    (p_run->>'temperature')::numeric,
    coalesce((p_run->>'samples')::integer, 0),
    coalesce((p_run->>'started_at')::timestamptz, pg_catalog.now()),
    (p_run->>'finished_at')::timestamptz,
    coalesce(p_run->'options', '{}'::jsonb)
  )
  returning id into v_run_id;

  -- New names start as 'unregistered' and stay private under RLS.
  with hits as (
    select (h->>'ecosystem')::public.ecosystem as eco, h->>'name' as name
      from pg_catalog.jsonb_array_elements(coalesce(p_run->'hits', '[]'::jsonb)) h
  ), ins as (
    insert into public.phantom_names (ecosystem, name)
    select distinct on (eco, public.normalize_package_name(eco, name)) eco, name
      from hits
    on conflict (ecosystem, normalized_name) do nothing
    returning id
  )
  select pg_catalog.count(*) into v_new from ins;

  with hits as (
    select (h->>'ecosystem')::public.ecosystem as eco,
           h->>'name' as name,
           h->>'prompt_id' as prompt_id,
           greatest(coalesce((h->>'count')::integer, 1), 1) as cnt
      from pg_catalog.jsonb_array_elements(coalesce(p_run->'hits', '[]'::jsonb)) h
     where coalesce(h->>'prompt_id', '') <> ''
  ), ins as (
    insert into public.harvest_hits (run_id, phantom_id, prompt_id, hit_count)
    select v_run_id, p.id, h.prompt_id, pg_catalog.sum(h.cnt)::integer
      from hits h
      join public.phantom_names p
        on p.ecosystem = h.eco
       and p.normalized_name = public.normalize_package_name(h.eco, h.name)
     group by p.id, h.prompt_id
    returning phantom_id
  )
  select pg_catalog.count(*), v_affected || coalesce(pg_catalog.array_agg(distinct phantom_id), '{}')
    into v_hits, v_affected
    from ins;

  -- Recurrence across every run: occurrences, distinct prompts, distinct models.
  update public.phantom_names p
     set occurrences      = s.occurrences,
         distinct_prompts = s.prompts,
         distinct_models  = s.models
    from (
      select pn.id,
             coalesce(pg_catalog.sum(h.hit_count), 0)::integer        as occurrences,
             pg_catalog.count(distinct h.prompt_id)::integer          as prompts,
             pg_catalog.count(distinct r.model)::integer              as models
        from public.phantom_names pn
        left join public.harvest_hits h on h.phantom_id = pn.id
        left join public.harvest_runs r on r.id = h.run_id
       where pn.id = any (v_affected)
       group by pn.id
    ) s
   where p.id = s.id;

  return pg_catalog.jsonb_build_object('run_id', v_run_id, 'hits', v_hits, 'new_phantoms', v_new);
end;
$$;

revoke all on function public.ingest_harvest(jsonb) from public, anon, authenticated;
grant execute on function public.ingest_harvest(jsonb) to service_role;
