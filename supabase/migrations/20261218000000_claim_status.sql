-- Claim status: could an outsider register a phantom name, or would the registry refuse it?
--
-- A phantom is only worth watching if an attacker can publish it. Registries refuse some
-- names outright (harvester/src/phantomgate_harvester/claims.py has the rules):
--   scope_held  npm: the @scope already belongs to a user or organisation
--   stdlib      PyPI: the name collides with a Python standard-library module
--   similar     PyPI / unscoped npm: an existing package differs only by . _ - (PyPI also o/0, l/i/1)
--   open        none of the checked rules applies (registries also keep private lists)
--   unknown     not checked, or the check could not be answered

create type public.claim_status as enum ('open', 'scope_held', 'stdlib', 'similar', 'unknown');

alter table public.phantom_names
  add column claim_status     public.claim_status not null default 'unknown',
  add column claim_checked_at timestamptz;

comment on column public.phantom_names.claim_status is
  'Could an outsider register this name? open / scope_held / stdlib / similar / unknown (see harvester claims.py).';
comment on column public.phantom_names.claim_checked_at is
  'When claim_status was last set from a harvester upload.';

-- What the registration watcher should poll first: names nobody is blocked from claiming,
-- most cross-model and most recurrent first. Service role only, like the names themselves;
-- security_invoker keeps phantom_names' row-level security in force for any other caller.
create view public.phantom_watchlist
  with (security_invoker = true) as
select id, ecosystem, name, normalized_name, claim_status, distinct_models, distinct_prompts,
       occurrences, first_harvested_at
  from public.phantom_names
 where status = 'unregistered'
   and claim_status in ('open', 'unknown')
 order by distinct_models desc, distinct_prompts desc, occurrences desc, id;

revoke all on public.phantom_watchlist from public, anon, authenticated;
grant select on public.phantom_watchlist to service_role;

-- ingest_harvest() gains an optional "claims" array: [{ecosystem, name, status}].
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
  v_claims    integer;
begin
  if coalesce(p_run->>'run_key', '') = '' or coalesce(p_run->>'model', '') = ''
     or coalesce(p_run->>'prompt_set', '') = '' then
    raise exception 'ingest_harvest: run_key, model and prompt_set are required';
  end if;
  if pg_catalog.jsonb_typeof(coalesce(p_run->'hits', '[]'::jsonb)) <> 'array' then
    raise exception 'ingest_harvest: hits must be an array';
  end if;
  if pg_catalog.jsonb_typeof(coalesce(p_run->'claims', '[]'::jsonb)) <> 'array' then
    raise exception 'ingest_harvest: claims must be an array';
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

  -- Who could register each name (harvester claims.py). A name's claim status belongs to the
  -- name, not the run, so the latest answer wins, except that 'unknown' never replaces a
  -- known answer: a later upload whose check failed must not erase what an earlier one found.
  update public.phantom_names p
     set claim_status     = c.status,
         claim_checked_at = pg_catalog.now()
    from (
      select distinct on (x.eco, x.nn) x.eco, x.nn, x.status
        from (
          select (j->>'ecosystem')::public.ecosystem as eco,
                 public.normalize_package_name((j->>'ecosystem')::public.ecosystem, j->>'name') as nn,
                 (j->>'status')::public.claim_status as status
            from pg_catalog.jsonb_array_elements(coalesce(p_run->'claims', '[]'::jsonb)) j
        ) x
       order by x.eco, x.nn, x.status
    ) c
   where p.ecosystem = c.eco
     and p.normalized_name = c.nn
     and (c.status <> 'unknown' or p.claim_status = 'unknown');
  get diagnostics v_claims = row_count;

  return pg_catalog.jsonb_build_object('run_id', v_run_id, 'hits', v_hits, 'new_phantoms', v_new,
                                       'claims', v_claims);
end;
$$;

revoke all on function public.ingest_harvest(jsonb) from public, anon, authenticated;
grant execute on function public.ingest_harvest(jsonb) to service_role;
