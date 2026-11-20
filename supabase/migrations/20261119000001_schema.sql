-- =====================================================================
-- SpendGood: core schema
-- Monetary values: numeric(14,2). Never float.
-- Every user-owned row carries user_id; cross-table references use
-- composite foreign keys (id, user_id) so a row can never point at
-- another user's account / category / goal, even if RLS were bypassed.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- helpers ---------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------- profiles --------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text check (char_length(full_name) <= 120),
  email       text check (char_length(email) <= 320),
  avatar_url  text check (char_length(avatar_url) <= 200000), -- small data URL or https URL
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- user_preferences -----------------------------------------
create table public.user_preferences (
  user_id            uuid primary key references public.profiles (id) on delete cascade,
  default_currency   char(3) not null default 'USD' check (default_currency ~ '^[A-Z]{3}$'),
  date_format        text not null default 'MMM d, yyyy'
                     check (date_format in ('MMM d, yyyy','dd/MM/yyyy','MM/dd/yyyy','yyyy-MM-dd')),
  week_starts_on     smallint not null default 1 check (week_starts_on in (0, 1)),
  dashboard_period   text not null default 'month'
                     check (dashboard_period in ('week','month','quarter','year')),
  theme              text not null default 'system' check (theme in ('light','dark','system')),
  notify_budget      boolean not null default true,
  notify_recurring   boolean not null default true,
  notify_goals       boolean not null default true,
  notify_summary     boolean not null default true,
  demo_seeded        boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- ---------- accounts --------------------------------------------------
create table public.accounts (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.profiles (id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 1 and 80),
  type             text not null check (type in ('cash','checking','savings','bank','digital_wallet','credit_card','investment','other')),
  currency         char(3) not null check (currency ~ '^[A-Z]{3}$'),
  opening_balance  numeric(14,2) not null default 0,
  description      text check (char_length(description) <= 500),
  is_archived      boolean not null default false,
  is_demo          boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (id, user_id)
);
create index accounts_user_idx on public.accounts (user_id);

-- ---------- categories ------------------------------------------------
create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  kind        text not null check (kind in ('income','expense')),
  icon        text not null default 'tag' check (char_length(icon) <= 40),
  color       text not null default '#64748b' check (color ~ '^#[0-9a-fA-F]{6}$'),
  is_default  boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, user_id)
);
create unique index categories_user_kind_name_uidx on public.categories (user_id, kind, lower(btrim(name)));

-- ---------- recurring_transactions -----------------------------------
create table public.recurring_transactions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  name            text not null check (char_length(btrim(name)) between 1 and 120),
  amount          numeric(14,2) not null check (amount > 0),
  type            text not null check (type in ('income','expense')),
  category_id     uuid not null,
  account_id      uuid not null,
  frequency       text not null check (frequency in ('daily','weekly','monthly','quarterly','yearly')),
  start_date      date not null,
  end_date        date,
  next_due_date   date,
  status          text not null default 'active' check (status in ('active','paused','cancelled','completed')),
  payment_method  text check (char_length(payment_method) <= 40),
  notes           text check (char_length(notes) <= 1000),
  is_demo         boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, user_id),
  check (end_date is null or end_date >= start_date),
  foreign key (account_id, user_id)  references public.accounts (id, user_id) on delete restrict,
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete restrict
);
create index recurring_user_due_idx on public.recurring_transactions (user_id, next_due_date);

-- ---------- transactions ---------------------------------------------
-- type: income | expense | refund | transfer
--   refund   = money returned against an expense category (reduces expenses)
--   transfer = internal movement account_id -> transfer_account_id (never income/expense)
create table public.transactions (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references public.profiles (id) on delete cascade,
  account_id            uuid not null,
  transfer_account_id   uuid,
  category_id           uuid,
  type                  text not null check (type in ('income','expense','refund','transfer')),
  amount                numeric(14,2) not null check (amount > 0 and amount < 1000000000000),
  description           text not null check (char_length(btrim(description)) between 1 and 200),
  date                  date not null,
  payment_method        text check (char_length(payment_method) <= 40),
  notes                 text check (char_length(notes) <= 1000),
  recurring_id          uuid,
  recurring_occurrence  date,
  is_demo               boolean not null default false,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (id, user_id),
  foreign key (account_id, user_id)          references public.accounts (id, user_id) on delete restrict,
  foreign key (transfer_account_id, user_id) references public.accounts (id, user_id) on delete restrict,
  foreign key (category_id, user_id)         references public.categories (id, user_id) on delete restrict,
  foreign key (recurring_id, user_id)        references public.recurring_transactions (id, user_id) on delete set null (recurring_id),
  constraint transfer_shape check (
    (type = 'transfer' and transfer_account_id is not null and transfer_account_id <> account_id and category_id is null)
    or
    (type <> 'transfer' and transfer_account_id is null and category_id is not null)
  ),
  -- one generated transaction per recurring occurrence (prevents duplicates)
  constraint recurring_occurrence_unique unique (recurring_id, recurring_occurrence)
);
create index transactions_user_date_idx   on public.transactions (user_id, date desc);
create index transactions_account_idx     on public.transactions (account_id);
create index transactions_transfer_idx    on public.transactions (transfer_account_id) where transfer_account_id is not null;
create index transactions_category_idx    on public.transactions (category_id);
create index transactions_user_type_idx   on public.transactions (user_id, type, date);

-- category kind must match transaction type; transfers must be same-currency
create or replace function public.validate_transaction()
returns trigger language plpgsql as $$
declare
  v_kind text;
  v_from char(3);
  v_to   char(3);
begin
  if new.type <> 'transfer' then
    select kind into v_kind from public.categories where id = new.category_id and user_id = new.user_id;
    if new.type = 'income' and v_kind <> 'income' then
      raise exception 'Income transactions require an income category' using errcode = '23514';
    elsif new.type in ('expense','refund') and v_kind <> 'expense' then
      raise exception 'Expense and refund transactions require an expense category' using errcode = '23514';
    end if;
  else
    select currency into v_from from public.accounts where id = new.account_id and user_id = new.user_id;
    select currency into v_to   from public.accounts where id = new.transfer_account_id and user_id = new.user_id;
    if v_from <> v_to then
      raise exception 'Transfers between accounts with different currencies are not supported' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

create trigger transactions_validate before insert or update on public.transactions
  for each row execute function public.validate_transaction();

-- ---------- budgets ---------------------------------------------------
create table public.budgets (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 80),
  category_id  uuid,                -- null = all expense categories
  period       text not null check (period in ('weekly','monthly','custom')),
  amount       numeric(14,2) not null check (amount > 0),
  currency     char(3) not null check (currency ~ '^[A-Z]{3}$'),
  start_date   date not null,
  end_date     date,                -- required for custom; optional end for recurring periods
  description  text check (char_length(description) <= 500),
  is_demo      boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, user_id),
  check (end_date is null or end_date >= start_date),
  check (period <> 'custom' or end_date is not null),
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete restrict
);
create index budgets_user_idx on public.budgets (user_id);

-- ---------- savings goals --------------------------------------------
create table public.savings_goals (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles (id) on delete cascade,
  name           text not null check (char_length(btrim(name)) between 1 and 80),
  target_amount  numeric(14,2) not null check (target_amount > 0),
  currency       char(3) not null check (currency ~ '^[A-Z]{3}$'),
  target_date    date,
  description    text check (char_length(description) <= 500),
  account_id     uuid,
  color          text not null default '#16a34a' check (color ~ '^#[0-9a-fA-F]{6}$'),
  status         text not null default 'active' check (status in ('active','completed','archived')),
  completed_at   timestamptz,
  is_demo        boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, user_id),
  foreign key (account_id, user_id) references public.accounts (id, user_id) on delete set null (account_id)
);
create index goals_user_idx on public.savings_goals (user_id);

-- Contributions are allocations of money toward a goal. They are NOT expenses.
-- If money physically moves between accounts, a 'transfer' transaction is created
-- and linked through transaction_id (see add_goal_contribution()).
create table public.savings_contributions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  goal_id         uuid not null,
  amount          numeric(14,2) not null check (amount <> 0),  -- negative = withdrawal
  date            date not null,
  note            text check (char_length(note) <= 300),
  transaction_id  uuid references public.transactions (id) on delete set null,
  is_demo         boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (goal_id, user_id) references public.savings_goals (id, user_id) on delete cascade
);
create index contributions_goal_idx on public.savings_contributions (goal_id, date);
create index contributions_user_idx on public.savings_contributions (user_id);

-- ---------- notifications --------------------------------------------
create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  type        text not null check (type in ('budget_threshold','budget_exceeded','budget_period_ending','recurring_due','goal_milestone','monthly_summary','system')),
  title       text not null check (char_length(title) <= 160),
  body        text check (char_length(body) <= 1000),
  link        text check (char_length(link) <= 200),
  dedupe_key  text not null check (char_length(dedupe_key) <= 200),
  read_at     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, dedupe_key)   -- an alert for a given threshold/period is only ever created once
);
create index notifications_user_created_idx on public.notifications (user_id, created_at desc);

-- an account's currency is fixed once it has transactions (prevents silent re-denomination)
create or replace function public.lock_account_currency()
returns trigger language plpgsql as $$
begin
  if new.currency <> old.currency and exists (
    select 1 from public.transactions t where t.account_id = old.id or t.transfer_account_id = old.id
  ) then
    raise exception 'Currency cannot be changed after transactions have been recorded' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger accounts_lock_currency before update of currency on public.accounts
  for each row execute function public.lock_account_currency();

-- ---------- updated_at triggers --------------------------------------
do $$
declare t text;
begin
  foreach t in array array['profiles','user_preferences','accounts','categories','recurring_transactions',
                           'transactions','budgets','savings_goals','savings_contributions','notifications']
  loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
  end loop;
end $$;

-- ---------- account balances view ------------------------------------
-- Balance = opening + income + refunds - expenses + transfers in - transfers out
-- security_invoker => RLS of the querying user applies to underlying tables.
create or replace view public.account_balances
with (security_invoker = true) as
select
  a.id as account_id,
  a.user_id,
  a.currency,
  a.opening_balance
  + coalesce(sum(case
      when t.account_id = a.id and t.type in ('income','refund') then t.amount
      when t.account_id = a.id and t.type in ('expense','transfer') then -t.amount
      when t.transfer_account_id = a.id and t.type = 'transfer' then t.amount
      else 0 end), 0) as balance
from public.accounts a
left join public.transactions t
  on t.user_id = a.user_id and (t.account_id = a.id or t.transfer_account_id = a.id)
group by a.id;
