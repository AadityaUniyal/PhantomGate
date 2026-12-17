-- PhantomGate — initial schema
-- Public threat intelligence (read-only to everyone), a Postgres-backed job queue
-- (service role only), and user-owned project data (owner only). See docs/DESIGN.md §8.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.ecosystem      as enum ('pypi', 'npm');
create type public.verdict_level  as enum ('safe', 'caution', 'block', 'phantom', 'unknown');
create type public.phantom_status as enum ('unregistered', 'registered', 'reported', 'cleared');
create type public.job_status     as enum ('queued', 'running', 'done', 'failed');
create type public.alert_severity as enum ('info', 'warning', 'critical');

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- PyPI: PEP 503 normalization. npm: names are case-insensitive for lookup purposes.
create or replace function public.normalize_package_name(eco public.ecosystem, raw text)
returns text
language sql
immutable
strict
set search_path = ''
as $$
  select case eco
           when 'pypi' then pg_catalog.regexp_replace(pg_catalog.lower(raw), '[-_.]+', '-', 'g')
           else pg_catalog.lower(raw)
         end;
$$;

-- Fills normalized_name and name_sha256 = sha256("<ecosystem>:<normalized_name>").
-- The hash enables k-anonymous lookups (clients send only a 5-hex-char prefix).
create or replace function public.set_package_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.normalized_name := public.normalize_package_name(new.ecosystem, new.name);
  new.name_sha256 := pg_catalog.encode(
    extensions.digest(new.ecosystem::text || ':' || new.normalized_name, 'sha256'),
    'hex'
  );
  return new;
end;
$$;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Threat intelligence
-- ---------------------------------------------------------------------------
create table public.packages (
  id                   bigint generated always as identity primary key,
  ecosystem            public.ecosystem not null,
  name                 text not null check (char_length(name) between 1 and 214),
  normalized_name      text not null,
  name_sha256          text not null,
  exists_on_registry   boolean not null default false,
  registry_created_at  timestamptz,
  latest_version       text,
  maintainer_count     integer check (maintainer_count >= 0),
  repository_url       text,
  weekly_downloads     bigint check (weekly_downloads >= 0),
  current_verdict_id   bigint,  -- FK added after verdicts exists
  last_checked_at      timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (ecosystem, normalized_name)
);
create index packages_hash_prefix_idx on public.packages (ecosystem, left(name_sha256, 5));

create trigger packages_identity before insert or update of ecosystem, name on public.packages
  for each row execute function public.set_package_identity();
create trigger packages_touch before update on public.packages
  for each row execute function public.touch_updated_at();

create table public.package_versions (
  id                 bigint generated always as identity primary key,
  package_id         bigint not null references public.packages (id) on delete cascade,
  version            text not null,
  published_at       timestamptz,
  has_install_hooks  boolean,
  artifact_sha256    text,
  created_at         timestamptz not null default now(),
  unique (package_id, version)
);

create table public.signals (
  id                  bigint generated always as identity primary key,
  package_id          bigint not null references public.packages (id) on delete cascade,
  package_version_id  bigint references public.package_versions (id) on delete cascade,
  kind                text not null,              -- e.g. young_package, install_hook, phantom_match
  weight              numeric(5, 2) not null,
  evidence            jsonb not null default '{}'::jsonb,
  engine_version      text not null,
  detected_at         timestamptz not null default now()
);
create index signals_package_idx on public.signals (package_id);
create index signals_version_idx on public.signals (package_version_id);

-- Append-only verdict history. packages.current_verdict_id points at the latest row.
create table public.verdicts (
  id                  bigint generated always as identity primary key,
  package_id          bigint not null references public.packages (id) on delete cascade,
  package_version_id  bigint references public.package_versions (id) on delete cascade,
  level               public.verdict_level not null,
  score               numeric(5, 2) not null check (score between 0 and 100),
  reasons             jsonb not null default '[]'::jsonb,
  engine_version      text not null,
  signature           text,                        -- Ed25519 over the canonical payload (v1)
  created_at          timestamptz not null default now()
);
create index verdicts_package_idx on public.verdicts (package_id, created_at desc);
create index verdicts_version_idx on public.verdicts (package_version_id);

alter table public.packages
  add constraint packages_current_verdict_fk
  foreign key (current_verdict_id) references public.verdicts (id) on delete set null;
create index packages_current_verdict_idx on public.packages (current_verdict_id);

create or replace function public.set_current_verdict()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.packages set current_verdict_id = new.id where id = new.package_id;
  return new;
end;
$$;

create trigger verdicts_set_current after insert on public.verdicts
  for each row execute function public.set_current_verdict();

-- Harvested hallucinations. Rows stay private while unregistered (see RLS below):
-- publishing them would hand attackers a target list.
create table public.phantom_names (
  id                      bigint generated always as identity primary key,
  ecosystem               public.ecosystem not null,
  name                    text not null check (char_length(name) between 1 and 214),
  normalized_name         text not null,
  name_sha256             text not null,
  status                  public.phantom_status not null default 'unregistered',
  occurrences             integer not null default 0 check (occurrences >= 0),
  distinct_models         integer not null default 0 check (distinct_models >= 0),
  distinct_prompts        integer not null default 0 check (distinct_prompts >= 0),
  first_harvested_at      timestamptz not null default now(),
  registered_detected_at  timestamptz,
  package_id              bigint references public.packages (id) on delete set null,
  unique (ecosystem, normalized_name)
);
create index phantom_names_status_idx on public.phantom_names (status);
create index phantom_names_package_idx on public.phantom_names (package_id);

create trigger phantom_names_identity before insert or update of ecosystem, name on public.phantom_names
  for each row execute function public.set_package_identity();

create table public.harvest_runs (
  id            bigint generated always as identity primary key,
  model         text not null,
  model_digest  text,
  prompt_set    text not null,                     -- versioned prompt-set identifier
  temperature   numeric(3, 2),
  samples       integer not null default 0 check (samples >= 0),
  started_at    timestamptz not null default now(),
  finished_at   timestamptz
);

create table public.harvest_hits (
  run_id      bigint not null references public.harvest_runs (id) on delete cascade,
  phantom_id  bigint not null references public.phantom_names (id) on delete cascade,
  prompt_id   text not null,
  hit_count   integer not null default 1 check (hit_count > 0),
  primary key (run_id, phantom_id, prompt_id)
);
create index harvest_hits_phantom_idx on public.harvest_hits (phantom_id);

create table public.sandbox_reports (
  id                  bigint generated always as identity primary key,
  package_version_id  bigint not null references public.package_versions (id) on delete cascade,
  sandbox_image       text not null,
  runtime_ms          integer check (runtime_ms >= 0),
  network_attempts    jsonb not null default '[]'::jsonb,
  file_events         jsonb not null default '[]'::jsonb,
  process_events      jsonb not null default '[]'::jsonb,
  summary             text,
  created_at          timestamptz not null default now()
);
create index sandbox_reports_version_idx on public.sandbox_reports (package_version_id);

create table public.alerts (
  id          bigint generated always as identity primary key,
  severity    public.alert_severity not null,
  kind        text not null,                       -- phantom_registered, verdict_block, version_regression
  title       text not null,
  package_id  bigint references public.packages (id) on delete set null,
  phantom_id  bigint references public.phantom_names (id) on delete set null,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index alerts_created_idx on public.alerts (created_at desc);
create index alerts_package_idx on public.alerts (package_id);
create index alerts_phantom_idx on public.alerts (phantom_id);

-- ---------------------------------------------------------------------------
-- Job queue (service role only)
-- ---------------------------------------------------------------------------
create table public.analysis_jobs (
  id            bigint generated always as identity primary key,
  kind          text not null check (kind in ('metadata', 'static', 'sandbox', 'watch')),
  payload       jsonb not null,
  status        public.job_status not null default 'queued',
  priority      smallint not null default 100,     -- lower runs first
  attempts      smallint not null default 0,
  max_attempts  smallint not null default 5,
  run_after     timestamptz not null default now(),
  locked_by     text,
  locked_at     timestamptz,
  last_error    text,
  dedupe_key    text unique,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index analysis_jobs_ready_idx on public.analysis_jobs (priority, run_after) where status = 'queued';
create index analysis_jobs_running_idx on public.analysis_jobs (locked_at) where status = 'running';

create trigger analysis_jobs_touch before update on public.analysis_jobs
  for each row execute function public.touch_updated_at();

-- Claim up to p_limit ready jobs. SKIP LOCKED lets many workers poll without double-claiming.
create or replace function public.claim_jobs(p_worker text, p_kinds text[], p_limit integer default 10)
returns setof public.analysis_jobs
language sql
volatile
set search_path = ''
as $$
  update public.analysis_jobs j
     set status = 'running',
         locked_by = p_worker,
         locked_at = pg_catalog.now(),
         attempts = j.attempts + 1
   where j.id in (
           select q.id
             from public.analysis_jobs q
            where q.status = 'queued'
              and q.run_after <= pg_catalog.now()
              and q.kind = any (p_kinds)
            order by q.priority, q.run_after
            limit least(greatest(p_limit, 1), 100)
            for update skip locked
         )
  returning j.*;
$$;

create or replace function public.complete_job(p_id bigint)
returns void
language sql
volatile
set search_path = ''
as $$
  update public.analysis_jobs
     set status = 'done', locked_by = null, locked_at = null, last_error = null
   where id = p_id and status = 'running';
$$;

-- Retry with exponential backoff (15 s · 2^attempts, capped at 1 h); fail after max_attempts.
create or replace function public.fail_job(p_id bigint, p_error text)
returns void
language sql
volatile
set search_path = ''
as $$
  update public.analysis_jobs
     set status = case when attempts >= max_attempts
                       then 'failed'::public.job_status
                       else 'queued'::public.job_status end,
         run_after = pg_catalog.now()
                     + pg_catalog.make_interval(secs => least(3600, 15 * power(2, attempts))),
         last_error = left(p_error, 2000),
         locked_by = null,
         locked_at = null
   where id = p_id and status = 'running';
$$;

-- Re-queue jobs whose worker died mid-run.
create or replace function public.requeue_stale_jobs(p_older_than interval default interval '15 minutes')
returns integer
language sql
volatile
set search_path = ''
as $$
  with stale as (
    update public.analysis_jobs
       set status = case when attempts >= max_attempts
                         then 'failed'::public.job_status
                         else 'queued'::public.job_status end,
           locked_by = null,
           locked_at = null,
           last_error = coalesce(last_error, 'worker lease expired')
     where status = 'running'
       and locked_at < pg_catalog.now() - p_older_than
    returning 1
  )
  select count(*)::integer from stale;
$$;

-- ---------------------------------------------------------------------------
-- Public lookup (k-anonymous)
-- ---------------------------------------------------------------------------

-- Returns every verdict whose name hash starts with the 5-hex-char prefix.
-- The client matches its full hash locally, so the server never learns the exact name.
create or replace function public.lookup_verdicts_by_prefix(p_ecosystem public.ecosystem, p_prefix text)
returns table (
  name_sha256     text,
  level           public.verdict_level,
  score           numeric,
  reasons         jsonb,
  engine_version  text,
  signature       text,
  verdict_at      timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.name_sha256, v.level, v.score, v.reasons, v.engine_version, v.signature, v.created_at
    from public.packages p
    join public.verdicts v on v.id = p.current_verdict_id
   where p_prefix ~ '^[0-9a-fA-F]{5}$'
     and p.ecosystem = p_ecosystem
     and left(p.name_sha256, 5) = lower(p_prefix)
   limit 500;
$$;

-- ---------------------------------------------------------------------------
-- User data (v1)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  handle      text unique check (handle ~ '^[a-z0-9-]{3,32}$'),
  created_at  timestamptz not null default now()
);

create table public.projects (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  created_at  timestamptz not null default now()
);
create index projects_owner_idx on public.projects (owner_id);

create table public.policies (
  project_id            uuid primary key references public.projects (id) on delete cascade,
  mode                  text not null default 'warn' check (mode in ('warn', 'block')),
  fail_mode             text not null default 'open' check (fail_mode in ('open', 'closed')),
  min_package_age_days  integer not null default 14 check (min_package_age_days between 0 and 365),
  block_levels          public.verdict_level[] not null default '{block,phantom}',
  allowlist             text[] not null default '{}',
  updated_at            timestamptz not null default now()
);

create trigger policies_touch before update on public.policies
  for each row execute function public.touch_updated_at();

create table public.scans (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references public.projects (id) on delete cascade,
  source         text not null check (source in ('cli', 'action', 'web', 'proxy', 'mcp')),
  manifest_kind  text,
  summary        jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now()
);
create index scans_project_idx on public.scans (project_id, created_at desc);

create table public.scan_items (
  id            bigint generated always as identity primary key,
  scan_id       uuid not null references public.scans (id) on delete cascade,
  ecosystem     public.ecosystem not null,
  name          text not null,
  version_spec  text,
  level         public.verdict_level not null,
  score         numeric(5, 2)
);
create index scan_items_scan_idx on public.scan_items (scan_id);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.packages          enable row level security;
alter table public.package_versions  enable row level security;
alter table public.signals           enable row level security;
alter table public.verdicts          enable row level security;
alter table public.phantom_names     enable row level security;
alter table public.harvest_runs      enable row level security;
alter table public.harvest_hits      enable row level security;
alter table public.sandbox_reports   enable row level security;
alter table public.alerts            enable row level security;
alter table public.analysis_jobs     enable row level security;
alter table public.profiles          enable row level security;
alter table public.projects          enable row level security;
alter table public.policies          enable row level security;
alter table public.scans             enable row level security;
alter table public.scan_items        enable row level security;

-- Public threat intelligence: read-only. Writes come only from workers using the
-- service role, which bypasses RLS; no insert/update/delete policies exist.
create policy "Public read" on public.packages         for select to anon, authenticated using (true);
create policy "Public read" on public.package_versions for select to anon, authenticated using (true);
create policy "Public read" on public.signals          for select to anon, authenticated using (true);
create policy "Public read" on public.verdicts         for select to anon, authenticated using (true);
create policy "Public read" on public.harvest_runs     for select to anon, authenticated using (true);
create policy "Public read" on public.sandbox_reports  for select to anon, authenticated using (true);
create policy "Public read" on public.alerts           for select to anon, authenticated using (true);

-- Phantoms are visible only after an attacker (or anyone) has registered the name.
create policy "Public read registered phantoms" on public.phantom_names
  for select to anon, authenticated using (status <> 'unregistered');

-- harvest_hits and analysis_jobs: no policies → service role only.

-- Profiles
create policy "Read own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "Create own profile" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);
create policy "Update own profile" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- Projects
create policy "Owner manages projects" on public.projects
  for all to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

-- Policies, scans, scan items: through project ownership
create policy "Owner manages policies" on public.policies
  for all to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())));

create policy "Owner manages scans" on public.scans
  for all to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())));

create policy "Owner manages scan items" on public.scan_items
  for all to authenticated
  using (exists (
    select 1 from public.scans s join public.projects p on p.id = s.project_id
     where s.id = scan_id and p.owner_id = (select auth.uid())))
  with check (exists (
    select 1 from public.scans s join public.projects p on p.id = s.project_id
     where s.id = scan_id and p.owner_id = (select auth.uid())));

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------
revoke execute on function public.claim_jobs(text, text[], integer)   from public, anon, authenticated;
revoke execute on function public.complete_job(bigint)                from public, anon, authenticated;
revoke execute on function public.fail_job(bigint, text)              from public, anon, authenticated;
revoke execute on function public.requeue_stale_jobs(interval)        from public, anon, authenticated;
grant  execute on function public.claim_jobs(text, text[], integer)   to service_role;
grant  execute on function public.complete_job(bigint)                to service_role;
grant  execute on function public.fail_job(bigint, text)              to service_role;
grant  execute on function public.requeue_stale_jobs(interval)        to service_role;

revoke execute on function public.lookup_verdicts_by_prefix(public.ecosystem, text) from public;
grant  execute on function public.lookup_verdicts_by_prefix(public.ecosystem, text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Realtime: live threat feed
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.alerts;
