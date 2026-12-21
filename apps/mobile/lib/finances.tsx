import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { todayIn, type Debt, type RecurringRule, type Bill, type Budget, type Category, type Goal, type Transaction, type Wallet } from '@finora/core';
import { supabase } from './supabase';

export interface Finances {
  fullName: string;
  today: string;
  nextAllowanceOn: string | null;
  allowanceLabel: string;
  wallets: Wallet[];
  transactions: Transaction[];
  transfers: { id: string; from: string; to: string; amount: number; note: string | null; occurredOn: string }[];
  budgets: Budget[];
  goals: Goal[];
  /** Every deposit and withdrawal on your goals, newest first. */
  goalEntries: { id: string; goalId: string; amount: number; label: string; occurredOn: string }[];
  bills: Bill[];
  recurring: RecurringRule[];
  recurringError: string | null;
  debts: Debt[];
  debtsError: string | null;
}

interface Ctx {
  data: Finances | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

const FinCtx = createContext<Ctx | null>(null);

async function fetchAll(): Promise<Finances> {
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Signed out');

  // Create any recurring transactions that have come due before reading. Never blocks loading.
  try {
    await supabase.rpc('run_recurring_rules');
  } catch {
    /* ignore */
  }

  const [profile, wallets, txs, transfers, budgets, goals, entries, bills, rules, debtRows] = await Promise.all([
    supabase.from('profiles').select('*').eq('user_id', user.id).maybeSingle(),
    supabase.from('wallets').select('*').order('created_at'),
    supabase.from('transactions').select('*').order('occurred_on', { ascending: false }).order('created_at', { ascending: false }).limit(500),
    supabase.from('transfers').select('*').order('occurred_on', { ascending: false }).limit(50),
    supabase.from('budgets').select('*').order('created_at'),
    supabase.from('goals').select('*').order('created_at'),
    supabase.from('goal_entries').select('*').order('occurred_on', { ascending: false }),
    supabase.from('bills').select('*').order('due_on'),
    supabase.from('recurring_rules').select('*').order('created_at'),
    supabase.from('debts').select('*').order('created_at')
  ]);

  // The expense each debt came from. Not fatal if the debts table is missing.
  const debtList = debtRows.error ? [] : debtRows.data;
  const parents = new Map<string, { title: string; occurred_on: string }>();
  if (debtList.length) {
    const { data: found } = await supabase
      .from('transactions')
      .select('id, title, occurred_on')
      .in('id', [...new Set(debtList.map((d) => d.transaction_id))]);
    for (const t of found ?? []) parents.set(t.id, t);
  }
  const err = [profile, wallets, txs, transfers, budgets, goals, entries, bills].find((r) => r.error)?.error;
  if (err) throw new Error(err.message);

  const p = profile.data;
  return {
    fullName: p?.full_name || user.email?.split('@')[0] || 'Student',
    today: todayIn(p?.time_zone ?? 'Asia/Manila'),
    nextAllowanceOn: p?.next_allowance_on ?? null,
    allowanceLabel: p?.allowance_label ?? 'Allowance',
    wallets: (wallets.data ?? []).map((w) => ({ id: w.id, name: w.name, kind: w.kind, balance: Number(w.balance), spendable: w.spendable })),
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
    transfers: (transfers.data ?? []).map((t) => ({ id: t.id, from: t.from_wallet, to: t.to_wallet, amount: Number(t.amount), note: t.note, occurredOn: t.occurred_on })),
    budgets: (budgets.data ?? []).map((b) => ({ id: b.id, category: b.category as Category, period: b.period, limit: Number(b.limit_amount) })),
    goals: (goals.data ?? []).map((g) => ({ id: g.id, name: g.name, target: Number(g.target), saved: Number(g.saved), targetDate: g.target_date })),
    goalEntries: (entries.data ?? []).map((e) => ({ id: e.id, goalId: e.goal_id, amount: Number(e.amount), label: e.label, occurredOn: e.occurred_on })),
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
}

export function FinancesProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<Finances | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchAll());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return <FinCtx.Provider value={{ data, loading, error, refresh }}>{children}</FinCtx.Provider>;
}

export function useFinances() {
  const v = useContext(FinCtx);
  if (!v) throw new Error('useFinances must be used inside FinancesProvider');
  return v;
}

export function shortDate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}
