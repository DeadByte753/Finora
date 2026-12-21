import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { textSearchFilter, todayIn, type Debt, type RecurringRule, type TransactionFilters, type Bill, type Budget, type Category, type Goal, type Transaction, type Wallet } from '@finora/core';
import { createClient } from './supabase/server';

export interface Transfer {
  id: string;
  from: string;
  to: string;
  amount: number;
  note: string | null;
  occurredOn: string;
}

export interface GoalEntry {
  id: string;
  goalId: string;
  amount: number;
  label: string;
  occurredOn: string;
}

export interface Profile {
  fullName: string;
  school: string;
  timeZone: string;
  nextAllowanceOn: string | null;
  allowanceLabel: string;
}

export interface Finances {
  userId: string;
  profile: Profile;
  today: string;
  wallets: (Wallet & { openingBalance: number })[];
  transactions: Transaction[];
  transfers: Transfer[];
  budgets: Budget[];
  goals: (Goal & { reachedOn: string | null })[];
  goalEntries: GoalEntry[];
  bills: Bill[];
  recurring: RecurringRule[];
  /** Set when the recurring_rules migration hasn't been applied yet, so the page can say so. */
  recurringError: string | null;
  /** Everyone's shares of expenses you paid for them, open and settled. */
  debts: Debt[];
  /** Set when the debts migration hasn't been applied yet. */
  debtsError: string | null;
}

/** Everything the signed-in user's pages need, fetched once per request. */
export const loadFinances = cache(async (): Promise<Finances> => {
  const supabase = await createClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  // Create any recurring transactions that have come due before reading, so they show up in this load.
  // A failure (for example the migration isn't applied yet) must never stop the page.
  try {
    await supabase.rpc('run_recurring_rules');
  } catch {
    /* ignore */
  }

  const [profile, wallets, txs, transfers, budgets, goals, entries, bills, rules, debtRows] = await Promise.all([
    supabase.from('profiles').select('*').eq('user_id', user.id).maybeSingle(),
    supabase.from('wallets').select('*').order('created_at'),
    supabase.from('transactions').select('*').order('occurred_on', { ascending: false }).order('created_at', { ascending: false }).limit(1000),
    supabase.from('transfers').select('*').order('occurred_on', { ascending: false }).limit(200),
    supabase.from('budgets').select('*').order('created_at'),
    supabase.from('goals').select('*').order('created_at'),
    supabase.from('goal_entries').select('*').order('occurred_on', { ascending: false }),
    supabase.from('bills').select('*').order('due_on'),
    supabase.from('recurring_rules').select('*').order('created_at'),
    supabase.from('debts').select('*').order('created_at')
  ]);

  // The expense each debt came from, for its title and date. Not fatal if the debts table is missing.
  const debtList = debtRows.error ? [] : debtRows.data;
  const parents = new Map<string, { title: string; occurred_on: string }>();
  if (debtList.length) {
    const { data } = await supabase
      .from('transactions')
      .select('id, title, occurred_on')
      .in('id', [...new Set(debtList.map((d) => d.transaction_id))]);
    for (const t of data ?? []) parents.set(t.id, t);
  }

  const firstError = [profile, wallets, txs, transfers, budgets, goals, entries, bills].find((r) => r.error)?.error;
  if (firstError) throw new Error(firstError.message);

  const p = profile.data;
  const timeZone = p?.time_zone ?? 'Asia/Manila';

  return {
    userId: user.id,
    today: todayIn(timeZone),
    profile: {
      fullName: p?.full_name || user.email?.split('@')[0] || 'Student',
      school: p?.school ?? '',
      timeZone,
      nextAllowanceOn: p?.next_allowance_on ?? null,
      allowanceLabel: p?.allowance_label ?? 'Allowance'
    },
    wallets: (wallets.data ?? []).map((w) => ({
      id: w.id,
      name: w.name,
      kind: w.kind,
      balance: Number(w.balance),
      openingBalance: Number(w.opening_balance),
      spendable: w.spendable
    })),
    transactions: (txs.data ?? []).map((t) => ({
      id: t.id,
      walletId: t.wallet_id,
      kind: t.kind,
      category: t.category as Category,
      amount: Number(t.amount),
      title: t.title,
      note: t.note,
      occurredOn: t.occurred_on
    })),
    transfers: (transfers.data ?? []).map((t) => ({
      id: t.id,
      from: t.from_wallet,
      to: t.to_wallet,
      amount: Number(t.amount),
      note: t.note,
      occurredOn: t.occurred_on
    })),
    budgets: (budgets.data ?? []).map((b) => ({
      id: b.id,
      category: b.category as Category,
      period: b.period,
      limit: Number(b.limit_amount)
    })),
    goals: (goals.data ?? []).map((g) => ({
      id: g.id,
      name: g.name,
      target: Number(g.target),
      saved: Number(g.saved),
      targetDate: g.target_date,
      reachedOn: g.reached_on
    })),
    goalEntries: (entries.data ?? []).map((e) => ({
      id: e.id,
      goalId: e.goal_id,
      amount: Number(e.amount),
      label: e.label,
      occurredOn: e.occurred_on
    })),
    bills: (bills.data ?? []).map((b) => ({ id: b.id, name: b.name, amount: Number(b.amount), dueOn: b.due_on })),
    recurring: (rules.data ?? []).map((r) => ({
      id: r.id,
      walletId: r.wallet_id,
      kind: r.kind,
      category: r.category as Category,
      amount: Number(r.amount),
      title: r.title,
      frequency: r.frequency,
      nextRunOn: r.next_run_on,
      active: r.active
    })),
    recurringError: rules.error?.message ?? null,
    debts: debtList.map((d) => ({
      id: d.id,
      transactionId: d.transaction_id,
      person: d.person,
      amount: Number(d.amount),
      settledOn: d.settled_on,
      expenseTitle: parents.get(d.transaction_id)?.title ?? 'Expense',
      expenseOn: parents.get(d.transaction_id)?.occurred_on ?? d.created_at.slice(0, 10)
    })),
    debtsError: debtRows.error?.message ?? null
  };
});

/** "Oct 31, 2026" from YYYY-MM-DD without time-zone shifts. */
export function formatDate(iso: string, opts: Intl.DateTimeFormatOptions = { month: 'short', day: '2-digit', year: 'numeric' }) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { ...opts, timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** One page of transactions matching the filters, filtered and counted by Postgres. */
export async function searchTransactions(filters: TransactionFilters, page: number, pageSize: number) {
  const supabase = await createClient();
  const run = (pageNo: number) => {
    let query = supabase.from('transactions').select('*', { count: 'exact' });
    if (filters.kind) query = query.eq('kind', filters.kind);
    if (filters.category) query = query.eq('category', filters.category);
    if (filters.walletId) query = query.eq('wallet_id', filters.walletId);
    if (filters.from) query = query.gte('occurred_on', filters.from);
    if (filters.to) query = query.lte('occurred_on', filters.to);
    const text = textSearchFilter(filters.q);
    if (text) query = query.or(text);
    return query
      .order('occurred_on', { ascending: false })
      .order('created_at', { ascending: false })
      .range((pageNo - 1) * pageSize, pageNo * pageSize - 1);
  };

  let pageNo = page;
  let res = await run(pageNo);
  // A stale ?page= past the end: show the last page instead of an empty one.
  if (!res.error && !res.data?.length && (res.count ?? 0) > 0 && pageNo > 1) {
    pageNo = Math.ceil((res.count ?? 0) / pageSize);
    res = await run(pageNo);
  }
  if (res.error) throw new Error(res.error.message);

  const rows: Transaction[] = (res.data ?? []).map((t) => ({
    id: t.id,
    walletId: t.wallet_id,
    kind: t.kind,
    category: t.category as Category,
    amount: Number(t.amount),
    title: t.title,
    note: t.note,
    occurredOn: t.occurred_on
  }));
  const count = res.count ?? rows.length;
  return { rows, count, page: pageNo, pages: Math.max(1, Math.ceil(count / pageSize)) };
}
