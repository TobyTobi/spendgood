-- =====================================================================
-- SpendGood: email notifications
--  * per-type email opt-in (off by default)
--  * delivery tracking on notifications
--  * server-side generation of time-based alerts (due payments, monthly
--    summary) so emails go out even when the user hasn't opened the app
-- Delivery itself is done by the Edge Function `send-notification-emails`
-- (see supabase/functions and supabase/cron/schedule_email_jobs.sql).
-- =====================================================================

alter table public.user_preferences
  add column if not exists email_budget    boolean not null default false,
  add column if not exists email_recurring boolean not null default false,
  add column if not exists email_goals     boolean not null default false,
  add column if not exists email_summary   boolean not null default false;

alter table public.notifications
  add column if not exists emailed_at  timestamptz,           -- set when sent OR deliberately skipped
  add column if not exists email_status text check (email_status in ('sent','skipped','failed')),
  add column if not exists email_error text check (char_length(email_error) <= 500);

create index if not exists notifications_email_queue_idx
  on public.notifications (created_at) where emailed_at is null;

-- Users may not tamper with delivery bookkeeping from the browser:
-- the only column a signed-in user can update is read_at.
-- (A column-level REVOKE would not override the table-level grant, so replace it.)
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- ---------------------------------------------------------------------
-- Time-based notifications, generated daily by cron.
-- Dedupe keys match the ones the web app creates (src/lib/alerts.ts), so a
-- notification is never duplicated whichever side creates it first.
-- ---------------------------------------------------------------------
create or replace function public.generate_scheduled_notifications()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count integer := 0;
  v_rows  integer;
  v_month date := (date_trunc('month', current_date) - interval '1 month')::date;
begin
  -- recurring payments due within 3 days or overdue
  insert into public.notifications (user_id, type, title, body, link, dedupe_key)
  select r.user_id, 'recurring_due',
         case when r.next_due_date < current_date then r.name || ' is overdue'
              when r.next_due_date = current_date then r.name || ' is due today'
              else r.name || ' is due in ' || (r.next_due_date - current_date) || ' day' || case when r.next_due_date - current_date = 1 then '' else 's' end end,
         a.currency || ' ' || to_char(r.amount, 'FM999,999,999,990.00') || ' '
           || case when r.type = 'income' then 'expected' else 'scheduled' end
           || ' on ' || to_char(r.next_due_date, 'Mon FMDD') || '. Confirm it on the Recurring page.',
         '/recurring',
         'recurring:' || r.id || ':' || r.next_due_date
  from public.recurring_transactions r
  join public.accounts a on a.id = r.account_id
  join public.user_preferences p on p.user_id = r.user_id
  where r.status = 'active' and r.next_due_date is not null
    and r.next_due_date <= current_date + 3
    and p.notify_recurring
  on conflict (user_id, dedupe_key) do nothing;
  get diagnostics v_rows = row_count; v_count := v_count + v_rows;

  -- previous month's summary in each user's default currency
  insert into public.notifications (user_id, type, title, body, link, dedupe_key)
  select s.user_id, 'monthly_summary',
         to_char(v_month, 'FMMonth YYYY') || ' summary',
         'Income ' || s.cur || ' ' || to_char(s.income, 'FM999,999,999,990.00')
           || ', expenses ' || s.cur || ' ' || to_char(s.expenses, 'FM999,999,999,990.00')
           || ', net ' || s.cur || ' ' || to_char(s.income - s.expenses, 'FM999,999,999,990.00')
           || case when s.income > 0 then ', savings rate ' || to_char(round((s.income - s.expenses) / s.income * 100, 1), 'FM990.0') || '%' else '' end
           || '.',
         '/reports',
         'summary:' || to_char(v_month, 'YYYY-MM') || ':' || s.cur
  from (
    select p.user_id, p.default_currency as cur,
           coalesce(sum(t.amount) filter (where t.type = 'income'), 0) as income,
           coalesce(sum(t.amount) filter (where t.type = 'expense'), 0)
             - coalesce(sum(t.amount) filter (where t.type = 'refund'), 0) as expenses,
           count(t.id) as n
    from public.user_preferences p
    join public.accounts a on a.user_id = p.user_id and a.currency = p.default_currency
    join public.transactions t on t.account_id = a.id and t.type <> 'transfer'
      and t.date >= v_month and t.date < (v_month + interval '1 month')::date
    where p.notify_summary
    group by p.user_id, p.default_currency
  ) s
  where s.n > 0
  on conflict (user_id, dedupe_key) do nothing;
  get diagnostics v_rows = row_count; v_count := v_count + v_rows;

  return v_count;
end $$;

-- Only the database owner (cron) and the service role may run it.
revoke execute on function public.generate_scheduled_notifications() from public, anon, authenticated;
grant execute on function public.generate_scheduled_notifications() to service_role;
