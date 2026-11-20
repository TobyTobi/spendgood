-- =====================================================================
-- SpendGood: schedule email delivery with pg_cron + pg_net.
-- Run ONCE in the Supabase SQL editor after:
--   1. applying all migrations
--   2. deploying the Edge Function `send-notification-emails`
--   3. setting its secrets (RESEND_API_KEY, EMAIL_FROM, APP_URL, CRON_SECRET)
-- Replace the two placeholders below before running. They are stored in
-- Supabase Vault (encrypted), not in plain text inside the cron job.
-- =====================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/send-notification-emails', 'spendgood_email_fn_url');
select vault.create_secret('<same value as the CRON_SECRET function secret>', 'spendgood_cron_secret');

-- Every 5 minutes: email any new notifications (budget alerts, milestones, ...).
select cron.schedule('spendgood-send-emails', '*/5 * * * *', $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'spendgood_email_fn_url'),
    headers := jsonb_build_object('Content-Type', 'application/json',
               'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'spendgood_cron_secret')),
    body    := '{}'::jsonb
  );
$$);

-- Daily at 07:00 UTC: create due-payment reminders and the monthly summary, then email them.
select cron.schedule('spendgood-daily-alerts', '0 7 * * *', $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'spendgood_email_fn_url') || '?generate=1',
    headers := jsonb_build_object('Content-Type', 'application/json',
               'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'spendgood_cron_secret')),
    body    := '{}'::jsonb
  );
$$);

-- Inspect:   select * from cron.job;  select * from cron.job_run_details order by start_time desc limit 20;
-- Delivery:  select type, title, email_status, email_error, emailed_at from public.notifications order by created_at desc limit 20;
-- Remove:    select cron.unschedule('spendgood-send-emails'); select cron.unschedule('spendgood-daily-alerts');
