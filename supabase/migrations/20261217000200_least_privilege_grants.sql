-- Least-privilege table grants for API roles.
--
-- Supabase projects grant anon/authenticated ALL privileges on new public tables and rely on
-- RLS to restrict rows. RLS does not govern TRUNCATE, REFERENCES or TRIGGER, and a table whose
-- RLS is ever disabled would become writable. Explicit grants make the access model hold even
-- without RLS, and make this schema portable to projects without those default grants.

revoke all on all tables in schema public from anon, authenticated;

-- Public threat intelligence: read-only for everyone (RLS further hides unregistered phantoms).
grant select on
  public.packages,
  public.package_versions,
  public.signals,
  public.verdicts,
  public.phantom_names,
  public.harvest_runs,
  public.sandbox_reports,
  public.alerts
to anon, authenticated;

-- User-owned data: signed-in users only; RLS limits rows to the owner.
grant select, insert, update, delete on
  public.profiles,
  public.projects,
  public.policies,
  public.scans,
  public.scan_items
to authenticated;

-- analysis_jobs and harvest_hits: no grants to API roles (service role only).
