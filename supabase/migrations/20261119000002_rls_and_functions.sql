-- =====================================================================
-- SpendGood: Row Level Security, signup trigger, and RPC functions
-- =====================================================================

-- ---------- Row Level Security ---------------------------------------
alter table public.profiles               enable row level security;
alter table public.user_preferences       enable row level security;
alter table public.accounts               enable row level security;
alter table public.categories             enable row level security;
alter table public.recurring_transactions enable row level security;
alter table public.transactions           enable row level security;
alter table public.budgets                enable row level security;
alter table public.savings_goals          enable row level security;
alter table public.savings_contributions  enable row level security;
alter table public.notifications          enable row level security;

-- Anonymous users get nothing.
revoke all on all tables in schema public from anon;

-- profiles: a user can read and update only their own profile.
-- Inserts happen through the signup trigger; deletes cascade from auth.users.
create policy profiles_select on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy prefs_select on public.user_preferences for select to authenticated using (user_id = (select auth.uid()));
create policy prefs_update on public.user_preferences for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Generic owner policies for all user-owned tables.
do $$
declare t text;
begin
  foreach t in array array['accounts','categories','recurring_transactions','transactions','budgets',
                           'savings_goals','savings_contributions','notifications']
  loop
    execute format('create policy %I on public.%I for select to authenticated using (user_id = (select auth.uid()))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t || '_delete', t);
  end loop;
end $$;

-- Default categories are protected from deletion (they can still be renamed/recoloured).
drop policy categories_delete on public.categories;
create policy categories_delete on public.categories for delete to authenticated
  using (user_id = (select auth.uid()) and is_default = false);

-- ---------- default categories + signup trigger ----------------------
create or replace function public.seed_default_categories(p_user uuid)
returns void language sql security definer set search_path = '' as $$
  insert into public.categories (user_id, name, kind, icon, color, is_default)
  values
    (p_user,'Housing','expense','home','#0f766e',true),
    (p_user,'Groceries','expense','shopping-basket','#16a34a',true),
    (p_user,'Dining','expense','utensils','#ea580c',true),
    (p_user,'Transportation','expense','car','#2563eb',true),
    (p_user,'Utilities','expense','zap','#ca8a04',true),
    (p_user,'Healthcare','expense','heart-pulse','#dc2626',true),
    (p_user,'Entertainment','expense','clapperboard','#9333ea',true),
    (p_user,'Shopping','expense','shopping-bag','#db2777',true),
    (p_user,'Education','expense','graduation-cap','#4f46e5',true),
    (p_user,'Travel','expense','plane','#0891b2',true),
    (p_user,'Subscriptions','expense','repeat','#7c3aed',true),
    (p_user,'Personal Care','expense','sparkles','#e11d48',true),
    (p_user,'Insurance','expense','shield','#475569',true),
    (p_user,'Debt Payments','expense','landmark','#b45309',true),
    (p_user,'Miscellaneous','expense','tag','#64748b',true),
    (p_user,'Salary','income','briefcase','#15803d',true),
    (p_user,'Freelance','income','laptop','#0d9488',true),
    (p_user,'Business Income','income','building-2','#0369a1',true),
    (p_user,'Investments','income','trending-up','#4338ca',true),
    (p_user,'Gifts','income','gift','#be185d',true),
    (p_user,'Bonuses','income','award','#a16207',true),
    (p_user,'Other Income','income','circle-dollar-sign','#525252',true)
  on conflict do nothing;
$$;
revoke execute on function public.seed_default_categories(uuid) from public, anon, authenticated;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)));
  insert into public.user_preferences (user_id) values (new.id);
  perform public.seed_default_categories(new.id);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- RPC: delete a category, optionally reassigning its references
-- SECURITY INVOKER: all statements run under the caller's RLS.
create or replace function public.delete_category(p_category_id uuid, p_reassign_to uuid default null)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_kind text;
  v_target_kind text;
  v_refs int;
begin
  select kind into v_kind from public.categories where id = p_category_id;
  if v_kind is null then raise exception 'Category not found'; end if;

  select (select count(*) from public.transactions where category_id = p_category_id)
       + (select count(*) from public.recurring_transactions where category_id = p_category_id)
       + (select count(*) from public.budgets where category_id = p_category_id)
    into v_refs;

  if v_refs > 0 then
    if p_reassign_to is null then
      raise exception 'Category is in use by % record(s). Choose a category to reassign them to.', v_refs using errcode = '23503';
    end if;
    select kind into v_target_kind from public.categories where id = p_reassign_to;
    if v_target_kind is null or v_target_kind <> v_kind or p_reassign_to = p_category_id then
      raise exception 'Reassignment target must be a different % category', v_kind;
    end if;
    update public.transactions           set category_id = p_reassign_to where category_id = p_category_id;
    update public.recurring_transactions set category_id = p_reassign_to where category_id = p_category_id;
    update public.budgets                set category_id = p_reassign_to where category_id = p_category_id;
  end if;

  delete from public.categories where id = p_category_id;
  if not found then raise exception 'Default categories cannot be deleted'; end if;
end $$;

-- ---------- RPC: confirm a recurring occurrence -----------------------
-- Inserts the transaction and advances the schedule atomically.
-- The unique (recurring_id, recurring_occurrence) constraint rejects duplicates.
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
         status = case when p_next_due is null then 'completed' else status end
   where id = r.id;
  return v_id;
end $$;

-- ---------- RPC: savings goal contribution ----------------------------
-- p_amount > 0 deposit, < 0 withdrawal.
-- If p_from_account is given and the goal is linked to a different account,
-- a TRANSFER transaction moves the money (never an expense), so account
-- balances and goal progress stay consistent and nothing is double counted.
create or replace function public.add_goal_contribution(
  p_goal_id uuid, p_amount numeric, p_date date, p_note text default null, p_from_account uuid default null
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  g public.savings_goals;
  v_tx uuid;
  v_id uuid;
  v_saved numeric;
begin
  select * into g from public.savings_goals where id = p_goal_id for update;
  if g.id is null then raise exception 'Goal not found'; end if;
  if p_amount is null or p_amount = 0 then raise exception 'Amount cannot be zero'; end if;

  select coalesce(sum(amount), 0) into v_saved from public.savings_contributions where goal_id = g.id;
  if v_saved + p_amount < 0 then raise exception 'Withdrawal exceeds the amount saved in this goal'; end if;

  if p_from_account is not null and g.account_id is not null and p_from_account <> g.account_id then
    insert into public.transactions (user_id, account_id, transfer_account_id, type, amount, description, date, notes, is_demo)
    values (g.user_id,
            case when p_amount > 0 then p_from_account else g.account_id end,
            case when p_amount > 0 then g.account_id else p_from_account end,
            'transfer', abs(round(p_amount, 2)),
            case when p_amount > 0 then 'Savings: ' || g.name else 'Withdrawal: ' || g.name end,
            p_date, p_note, g.is_demo)
    returning id into v_tx;
  end if;

  insert into public.savings_contributions (user_id, goal_id, amount, date, note, transaction_id, is_demo)
  values (g.user_id, g.id, round(p_amount, 2), p_date, p_note, v_tx, g.is_demo)
  returning id into v_id;
  return v_id;
end $$;

-- ---------- RPC: remove demo data ------------------------------------
create or replace function public.clear_demo_data()
returns void language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.savings_contributions where is_demo;
  delete from public.transactions          where is_demo;
  delete from public.recurring_transactions where is_demo;
  delete from public.budgets               where is_demo;
  delete from public.savings_goals         where is_demo;
  delete from public.accounts a where a.is_demo
    and not exists (select 1 from public.transactions t where t.account_id = a.id or t.transfer_account_id = a.id);
  delete from public.notifications;
  update public.user_preferences set demo_seeded = false;
end $$;

-- ---------- RPC: delete my account -----------------------------------
-- SECURITY DEFINER is required to delete from auth.users; it only ever
-- deletes the caller's own row. All data cascades from profiles.
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;
  delete from public.transactions where user_id = v_uid;          -- restrict FKs first
  delete from public.recurring_transactions where user_id = v_uid;
  delete from public.budgets where user_id = v_uid;
  delete from auth.users where id = v_uid;
end $$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
grant execute on function public.delete_category(uuid, uuid) to authenticated;
grant execute on function public.complete_recurring(uuid, date, numeric, date, date) to authenticated;
grant execute on function public.add_goal_contribution(uuid, numeric, date, text, uuid) to authenticated;
grant execute on function public.clear_demo_data() to authenticated;
revoke execute on function public.delete_category(uuid, uuid) from anon;
revoke execute on function public.complete_recurring(uuid, date, numeric, date, date) from anon;
revoke execute on function public.add_goal_contribution(uuid, numeric, date, text, uuid) from anon;
revoke execute on function public.clear_demo_data() from anon;
