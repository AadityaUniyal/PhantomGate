-- Static analyzer (DESIGN.md F5): store one analysis of a package release.
--
-- The analyzer worker (analyzer/) claims 'static' jobs with claim_jobs(), reads the release's
-- archives as data, and reports here. One transaction: version row, signals, verdict, an
-- alert when the verdict is 'block', and the job marked done. Re-analysing the same version
-- with the same engine replaces its earlier signals instead of piling them up.

-- p: {job_id, package_id?, ecosystem, name, version, published_at, has_install_hooks,
--     artifact_sha256, artifacts, engine_version,
--     signals: [{kind, weight, evidence}], verdict: {level, score, reasons}}
create or replace function public.record_analysis(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_eco      public.ecosystem := (p->>'ecosystem')::public.ecosystem;
  v_engine   text := coalesce(nullif(p->>'engine_version', ''), 'static-v1');
  v_level    public.verdict_level := (p->'verdict'->>'level')::public.verdict_level;
  v_pkg      bigint;
  v_ver      bigint;
  v_verdict  bigint;
  v_alert    bigint;
begin
  if coalesce(p->>'name', '') = '' or coalesce(p->>'version', '') = '' or v_level is null then
    raise exception 'record_analysis: ecosystem, name, version and verdict.level are required';
  end if;
  if pg_catalog.jsonb_typeof(coalesce(p->'signals', '[]'::jsonb)) <> 'array'
     or pg_catalog.jsonb_array_length(coalesce(p->'signals', '[]'::jsonb)) > 500 then
    raise exception 'record_analysis: signals must be an array of at most 500 entries';
  end if;

  v_pkg := (p->>'package_id')::bigint;
  if v_pkg is null or not exists (select 1 from public.packages where id = v_pkg) then
    insert into public.packages as pk (ecosystem, name, exists_on_registry, latest_version, last_checked_at)
    values (v_eco, p->>'name', true, p->>'version', pg_catalog.now())
    on conflict (ecosystem, normalized_name) do update set last_checked_at = pg_catalog.now()
    returning id into v_pkg;
  else
    update public.packages set last_checked_at = pg_catalog.now() where id = v_pkg;
  end if;

  insert into public.package_versions as pv (package_id, version, published_at, has_install_hooks, artifact_sha256)
  values (v_pkg, p->>'version', (p->>'published_at')::timestamptz,
          (p->>'has_install_hooks')::boolean, nullif(p->>'artifact_sha256', ''))
  on conflict (package_id, version) do update
    set published_at      = coalesce(excluded.published_at, pv.published_at),
        has_install_hooks = excluded.has_install_hooks,
        artifact_sha256   = coalesce(excluded.artifact_sha256, pv.artifact_sha256)
  returning id into v_ver;

  delete from public.signals where package_version_id = v_ver and engine_version = v_engine;
  insert into public.signals (package_id, package_version_id, kind, weight, evidence, engine_version)
  select v_pkg, v_ver, left(s->>'kind', 64),
         least(greatest(coalesce((s->>'weight')::numeric, 0), -100), 100),
         coalesce(s->'evidence', '{}'::jsonb) || pg_catalog.jsonb_build_object('artifacts', p->'artifacts'),
         v_engine
    from pg_catalog.jsonb_array_elements(coalesce(p->'signals', '[]'::jsonb)) s;

  insert into public.verdicts (package_id, package_version_id, level, score, reasons, engine_version)
  values (v_pkg, v_ver, v_level,
          least(greatest(coalesce((p->'verdict'->>'score')::numeric, 0), 0), 100),
          coalesce(p->'verdict'->'reasons', '[]'::jsonb), v_engine)
  returning id into v_verdict;

  if v_level = 'block' and not exists (
       select 1 from public.alerts
        where kind = 'verdict_block' and package_id = v_pkg and details->>'version' = p->>'version') then
    insert into public.alerts (severity, kind, title, package_id, phantom_id, details)
    values ('critical', 'verdict_block',
            pg_catalog.format('Malicious install-time code in %s package %s %s',
                              case v_eco when 'pypi' then 'PyPI' else 'npm' end, p->>'name', p->>'version'),
            v_pkg,
            (select id from public.phantom_names where package_id = v_pkg limit 1),
            pg_catalog.jsonb_build_object('ecosystem', v_eco, 'name', p->>'name', 'version', p->>'version',
                                          'score', p->'verdict'->'score', 'engine', v_engine))
    returning id into v_alert;
  end if;

  if (p->>'job_id') is not null then
    perform public.complete_job((p->>'job_id')::bigint);
  end if;

  return pg_catalog.jsonb_build_object('package_id', v_pkg, 'version_id', v_ver,
                                       'verdict_id', v_verdict, 'alert_id', v_alert);
end;
$$;

revoke all on function public.record_analysis(jsonb) from public, anon, authenticated;
grant execute on function public.record_analysis(jsonb) to service_role;

-- The job-queue functions run with the caller's rights and only the service role can touch
-- analysis_jobs, but they were still executable by API roles by default. Make that explicit.
revoke all on function public.claim_jobs(text, text[], integer) from public, anon, authenticated;
revoke all on function public.complete_job(bigint) from public, anon, authenticated;
revoke all on function public.fail_job(bigint, text) from public, anon, authenticated;
revoke all on function public.requeue_stale_jobs(interval) from public, anon, authenticated;
grant execute on function public.claim_jobs(text, text[], integer) to service_role;
grant execute on function public.complete_job(bigint) to service_role;
grant execute on function public.fail_job(bigint, text) to service_role;
grant execute on function public.requeue_stale_jobs(interval) to service_role;
