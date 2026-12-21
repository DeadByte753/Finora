-- Split bills: when you pay for other people, each person's share is tracked as a debt
-- against the expense. Settling debts records the money coming back as income.

create table public.debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- The expense you paid. Deleting it removes the debts that came from it.
  transaction_id uuid not null references public.transactions (id) on delete cascade,
  person text not null check (length(person) between 1 and 40),
  amount bigint not null check (amount > 0),
  -- Null while the person still owes you.
  settled_on date,
  created_at timestamptz not null default now()
);
create index debts_user_idx on public.debts (user_id, settled_on);
create index debts_transaction_idx on public.debts (transaction_id);

alter table public.debts enable row level security;
create policy "own rows" on public.debts for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- A debt must come from the caller's own expense, and the shares can't add up to more than was paid.
create function public.assert_debt_ok() returns trigger language plpgsql as $$
declare
  t public.transactions;
  others bigint;
begin
  select * into t from public.transactions where id = new.transaction_id and user_id = new.user_id;
  if not found then raise exception 'transaction not found'; end if;
  if t.kind <> 'expense' then raise exception 'only an expense can be split'; end if;
  select coalesce(sum(amount), 0) into others
    from public.debts where transaction_id = new.transaction_id and id <> new.id;
  if others + new.amount > t.amount then
    raise exception 'the shares add up to more than the expense';
  end if;
  return new;
end $$;
create trigger debt_check before insert or update of amount, transaction_id on public.debts
  for each row execute function public.assert_debt_ok();

-- Records money coming back: marks the given open debts of one person settled and adds ONE income
-- transaction for their total to the chosen wallet. All or nothing. Returns the total in centavos.
create function public.settle_debts(p_debt_ids uuid[], p_wallet_id uuid) returns bigint
language plpgsql security invoker set search_path = public as $$
declare
  uid uuid := auth.uid();
  today date;
  wanted integer;
  found_n integer;
  people integer;
  who text;
  total bigint;
begin
  if uid is null then raise exception 'sign in first'; end if;
  select count(distinct x) into wanted from unnest(p_debt_ids) as x;
  if wanted = 0 then raise exception 'nothing to settle'; end if;

  -- Lock the rows so settling twice at once can't create two income transactions.
  perform 1 from debts where id = any (p_debt_ids) and user_id = uid and settled_on is null for update;

  select count(*), count(distinct lower(btrim(person))), min(person), coalesce(sum(amount), 0)
    into found_n, people, who, total
    from debts where id = any (p_debt_ids) and user_id = uid and settled_on is null;

  if found_n <> wanted then raise exception 'some of these are already settled'; end if;
  if people <> 1 then raise exception 'settle one person at a time'; end if;

  select (now() at time zone coalesce(time_zone, 'Asia/Manila'))::date into today from profiles where user_id = uid;
  today := coalesce(today, (now() at time zone 'Asia/Manila')::date);

  insert into transactions (wallet_id, kind, category, amount, title, note, occurred_on)
  values (p_wallet_id, 'income', 'Other Income', total, left(who || ' paid you back', 80), 'Split bill settled', today);

  update debts set settled_on = today where id = any (p_debt_ids) and user_id = uid;
  return total;
end $$;

grant execute on function public.settle_debts(uuid[], uuid) to authenticated;
