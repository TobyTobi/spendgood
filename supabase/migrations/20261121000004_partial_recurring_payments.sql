-- Part payments for recurring transactions.
-- Run this once in the Supabase SQL Editor (it is safe to run twice).

alter table public.recurring_transactions
  add column if not exists paid_so_far numeric(14,2) not null default 0 check (paid_so_far >= 0);

-- Confirming an occurrence now also resets the part-payment counter.
create or replace function public.complete_recurring(
  p_recurring_id uuid, p_occurrence date, p_amount numeric, p_next_due date, p_date date default null
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  r public.recurring_transactions;
  v_id uuid;
begin
  select * into r from public.recurring_transactions where id = p_recurring_id for update;
  if r.id is null then raise exception 'Schedule not found'; end if;
  if r.status not in ('active','paused') then raise exception 'Schedule is %', r.status; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Amount must be positive'; end if;

  insert into public.transactions (user_id, account_id, category_id, type, amount, description, date,
                                   payment_method, notes, recurring_id, recurring_occurrence, is_demo)
  values (r.user_id, r.account_id, r.category_id, r.type, round(p_amount, 2), r.name,
          coalesce(p_date, p_occurrence), r.payment_method, r.notes, r.id, p_occurrence, r.is_demo)
  returning id into v_id;

  update public.recurring_transactions
     set next_due_date = p_next_due,
         paid_so_far = 0,
         status = case when p_next_due is null then 'completed' else status end
   where id = r.id;
  return v_id;
end $$;

-- Records a part payment as a normal transaction (recurring_occurrence stays null, so the
-- one-transaction-per-occurrence rule still applies to the final payment) and keeps the
-- schedule due until the rest is paid.
create or replace function public.pay_recurring_part(
  p_recurring_id uuid, p_occurrence date, p_amount numeric, p_date date default null
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  r public.recurring_transactions;
  v_id uuid;
begin
  select * into r from public.recurring_transactions where id = p_recurring_id for update;
  if r.id is null then raise exception 'Schedule not found'; end if;
  if r.status not in ('active','paused') then raise exception 'Schedule is %', r.status; end if;
  if r.next_due_date is distinct from p_occurrence then
    raise exception 'This payment is no longer the next one due. Refresh and try again.';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Amount must be positive'; end if;
  if r.paid_so_far + round(p_amount, 2) >= r.amount then
    raise exception 'A part payment must be less than the amount still owed. Use Paid in full instead.';
  end if;

  insert into public.transactions (user_id, account_id, category_id, type, amount, description, date,
                                   payment_method, notes, recurring_id, recurring_occurrence, is_demo)
  values (r.user_id, r.account_id, r.category_id, r.type, round(p_amount, 2), left(r.name || ' (part payment)', 200),
          coalesce(p_date, current_date), r.payment_method, r.notes, r.id, null, r.is_demo)
  returning id into v_id;

  update public.recurring_transactions set paid_so_far = paid_so_far + round(p_amount, 2) where id = r.id;
  return v_id;
end $$;
