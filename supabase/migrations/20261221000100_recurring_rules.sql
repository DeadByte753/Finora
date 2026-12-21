-- Recurring transactions (weekly allowance, daily fare, monthly subscriptions).
-- Nothing runs on a schedule: the apps call run_recurring_rules() each time they load, which
-- inserts every transaction that has come due and moves next_run_on forward.

create table public.recurring_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  wallet_id uuid not null references public.wallets (id) on delete cascade,
  kind text not null check (kind in ('income', 'expense')),
  category text not null,
  amount bigint not null check (amount > 0),
  title text not null check (length(title) between 1 and 80),
  frequency text not null check (frequency in ('daily', 'weekly', 'monthly')),
  -- The next date a transaction is due. It moves forward each time one is created.
  next_run_on date not null,
  -- The first due date. Monthly rules count months from here, so a rule that starts on the 31st
  -- runs on Feb 28 and then goes back to Mar 31 instead of drifting to the 28th for good.
  start_on date not null,
  -- Paused rules keep their place but create nothing.
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index recurring_rules_user_idx on public.recurring_rules (user_id, next_run_on);

alter table public.recurring_rules enable row level security;
create policy "own rows" on public.recurring_rules for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- start_on always equals the first next_run_on, so clients only send next_run_on.
create function public.recurring_set_start() returns trigger language plpgsql as $$
begin
  new.start_on := new.next_run_on;
  return new;
end $$;
create trigger recurring_start before insert on public.recurring_rules
  for each row execute function public.recurring_set_start();

-- A rule may only use the caller's own wallet.
create function public.assert_own_rule_wallet() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.wallets where id = new.wallet_id and user_id = new.user_id) then
    raise exception 'wallet not found';
  end if;
  return new;
end $$;
create trigger recurring_own_wallet before insert or update on public.recurring_rules
  for each row execute function public.assert_own_rule_wallet();

-- The due date after from_on.
create function public.recurring_next(freq text, start_on date, from_on date) returns date
language sql immutable as $$
  select case freq
    when 'daily' then from_on + 1
    when 'weekly' then from_on + 7
    else (
      start_on + (
        ((extract(year from from_on)::int - extract(year from start_on)::int) * 12
          + extract(month from from_on)::int - extract(month from start_on)::int + 1)
        * interval '1 month'
      )
    )::date
  end
$$;

-- Resuming a paused rule skips the occurrences that fell while it was paused instead of
-- back-filling them. An occurrence due today still runs.
create function public.recurring_resume() returns trigger language plpgsql as $$
declare
  today date;
begin
  if new.active and not old.active then
    select (now() at time zone coalesce(time_zone, 'Asia/Manila'))::date into today from public.profiles where user_id = new.user_id;
    today := coalesce(today, (now() at time zone 'Asia/Manila')::date);
    while new.next_run_on < today loop
      new.next_run_on := public.recurring_next(new.frequency, new.start_on, new.next_run_on);
    end loop;
  end if;
  return new;
end $$;
create trigger recurring_resume before update of active on public.recurring_rules
  for each row execute function public.recurring_resume();

-- Creates every transaction that is due for the signed-in user and advances each rule.
-- Returns how many transactions were created. Safe to call on every page load, and from two
-- devices at once: the row locks make the second call wait and then find nothing due.
create function public.run_recurring_rules() returns integer
language plpgsql security invoker set search_path = public as $$
declare
  uid uuid := auth.uid();
  today date;
  r public.recurring_rules;
  run date;
  made integer := 0;
  steps integer;
begin
  if uid is null then return 0; end if;

  select (now() at time zone coalesce(time_zone, 'Asia/Manila'))::date into today from profiles where user_id = uid;
  today := coalesce(today, (now() at time zone 'Asia/Manila')::date);

  for r in
    select * from recurring_rules
    where user_id = uid and active and next_run_on <= today
    order by next_run_on
    for update
  loop
    run := r.next_run_on;
    steps := 0;
    -- Catches up on days the app wasn't opened. The cap keeps a rule that sat idle for years
    -- from creating thousands of rows at once; the rest follow on the next load.
    while run <= today and steps < 366 loop
      insert into transactions (wallet_id, kind, category, amount, title, note, occurred_on)
      values (r.wallet_id, r.kind, r.category, r.amount, r.title, 'Recurring', run);
      made := made + 1;
      steps := steps + 1;
      run := public.recurring_next(r.frequency, r.start_on, run);
    end loop;
    update recurring_rules set next_run_on = run where id = r.id;
  end loop;

  return made;
end $$;

grant execute on function public.run_recurring_rules() to authenticated;
