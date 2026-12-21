-- Hourly cleanup schedule (Supabase: pg_cron + pg_net + Vault).
--
-- Secrets are NOT stored here. Before this job can succeed, create two Vault
-- secrets once (SQL editor, as the project owner):
--   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
--   select vault.create_secret('<same value as the CLEANUP_SECRET function secret>', 'cleanup_secret');
-- The job reads them at run time, so rotating a secret needs no migration.
--
-- Skipped automatically on databases without pg_cron / pg_net (e.g. the plain
-- PostgreSQL used by supabase/tests/run.sh).
do $outer$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron')
     or not exists (select 1 from pg_available_extensions where name = 'pg_net') then
    raise notice 'pg_cron / pg_net not available: cleanup schedule not installed';
    return;
  end if;

  create extension if not exists pg_cron;
  create extension if not exists pg_net with schema extensions;

  -- replace any earlier version of the job
  perform cron.unschedule(jobid) from cron.job where jobname = 'viceboard-cleanup';

  perform cron.schedule(
    'viceboard-cleanup',
    '17 * * * *', -- every hour at :17
    $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/cleanup',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cleanup-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cleanup_secret')
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 60000
      );
    $job$
  );
end
$outer$;
