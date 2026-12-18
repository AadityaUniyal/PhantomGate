-- Run the watcher Edge Function (supabase/functions/watch) every 30 minutes with pg_cron.
-- GitHub's scheduled workflows fired only 3 of about 48 expected runs a day, so the schedule
-- moves into the database. The function holds the service role key itself; this job sends
-- no secret. A run that overlaps a recent one is refused by the function (20-minute cooldown).

create extension if not exists pg_cron;
create extension if not exists pg_net schema extensions;  -- its functions live in schema net either way

select cron.unschedule(jobid) from cron.job where jobname = 'phantom-watcher';

select cron.schedule(
  'phantom-watcher',
  '17,47 * * * *',
  $$
  select net.http_post(
    url := 'https://qukqahhbhrpthplpiuzm.supabase.co/functions/v1/watch',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);
