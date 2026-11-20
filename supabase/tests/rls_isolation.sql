-- =====================================================================
-- SpendGood: Row Level Security isolation test
-- Run in the Supabase SQL editor (or psql) AFTER applying the migrations.
-- Everything runs inside a transaction and is rolled back at the end.
-- Each check raises an exception on failure; success prints NOTICEs.
-- =====================================================================
begin;

-- two throwaway users (the signup trigger seeds profiles, prefs, categories)
insert into auth.users (id, email, instance_id, aud, role, raw_user_meta_data)
values ('00000000-0000-0000-0000-00000000000a', 'rls-a@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '{"full_name":"A"}'),
       ('00000000-0000-0000-0000-00000000000b', 'rls-b@example.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', '{"full_name":"B"}');

-- act as user A
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

insert into public.accounts (id, user_id, name, type, currency, opening_balance)
values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'A checking', 'checking', 'USD', 100.00);
insert into public.transactions (user_id, account_id, category_id, type, amount, description, date)
select '00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000a', id, 'expense', 25.50, 'A lunch', current_date
from public.categories where name = 'Dining' limit 1;

do $$ begin
  if (select balance from public.account_balances where account_id = '10000000-0000-0000-0000-00000000000a') <> 74.50 then
    raise exception 'balance view incorrect';
  end if;
  raise notice 'OK: user A sees own balance 74.50';
end $$;

-- A cannot insert rows owned by B
do $$ begin
  begin
    insert into public.accounts (user_id, name, type, currency) values ('00000000-0000-0000-0000-00000000000b', 'spoof', 'cash', 'USD');
    raise exception 'FAIL: inserted a row for another user';
  exception when insufficient_privilege or check_violation then
    raise notice 'OK: insert for another user rejected';
  end;
end $$;

-- act as user B
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);

do $$ begin
  if exists (select 1 from public.accounts where user_id = '00000000-0000-0000-0000-00000000000a') then raise exception 'FAIL: B can read A accounts'; end if;
  if exists (select 1 from public.transactions) then raise exception 'FAIL: B can read A transactions'; end if;
  if exists (select 1 from public.account_balances where account_id = '10000000-0000-0000-0000-00000000000a') then raise exception 'FAIL: B can read A balances'; end if;
  if (select count(*) from public.categories) <> 22 then raise exception 'FAIL: B sees % categories', (select count(*) from public.categories); end if;
  raise notice 'OK: B cannot read A data';
end $$;

-- B cannot update/delete A rows (silently affects 0 rows under RLS)
update public.accounts set name = 'hacked' where id = '10000000-0000-0000-0000-00000000000a';
delete from public.transactions where user_id = '00000000-0000-0000-0000-00000000000a';

-- B cannot reference A's account from B's own transaction (composite FK)
do $$ begin
  begin
    insert into public.transactions (user_id, account_id, category_id, type, amount, description, date)
    select '00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-00000000000a', id, 'expense', 1, 'x', current_date
    from public.categories where name = 'Dining' limit 1;
    raise exception 'FAIL: referenced another user''s account';
  exception when foreign_key_violation then
    raise notice 'OK: cross-user foreign key rejected';
  end;
end $$;

-- back to A: data untouched
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
do $$ begin
  if (select name from public.accounts where id = '10000000-0000-0000-0000-00000000000a') <> 'A checking' then raise exception 'FAIL: B modified A account'; end if;
  if (select count(*) from public.transactions) <> 1 then raise exception 'FAIL: B deleted A transactions'; end if;
  raise notice 'OK: A data intact after B attempts';
end $$;

-- transfer rules
do $$ begin
  begin
    insert into public.transactions (user_id, account_id, transfer_account_id, type, amount, description, date)
    values ('00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000a', 'transfer', 5, 'self', current_date);
    raise exception 'FAIL: self-transfer allowed';
  exception when check_violation then raise notice 'OK: self-transfer rejected';
  end;
end $$;

-- anonymous users see nothing
reset role;
set local role anon;
do $$ begin
  begin
    perform 1 from public.accounts limit 1;
    raise exception 'FAIL: anon can query accounts';
  exception when insufficient_privilege then raise notice 'OK: anon has no access';
  end;
end $$;

-- Reaching this line means every check above passed (any failure stops the script with an ERROR).
-- The Supabase SQL editor does not display NOTICE messages, so this row is the visible result.
select 'PASSED: all 8 RLS isolation checks succeeded (test data rolled back)' as result;

rollback;
