'use server';

import { revalidatePath } from 'next/cache';
import { EXPENSE_CATEGORIES, FREQUENCIES, INCOME_CATEGORIES, expenseAlerts, formatPeso, kindOfCategory, parsePeso, parseSplits, periodRange, todayIn, type Category, type Transaction, type WalletKind } from '@finora/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@finora/core';
import { createClient } from '@/lib/supabase/server';

export type FormState = { error?: string; ok?: string; warning?: string };

const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

function done(message: string, warning?: string): FormState {
  revalidatePath('/', 'layout');
  return warning ? { ok: message, warning } : { ok: message };
}

type TxFields = {
  kind: 'income' | 'expense';
  category: string;
  amount: number;
  title: string;
  note: string | null;
  occurred_on: string;
  wallet_id: string;
};

/** Shared by add and update so both enforce the same rules. */
function readTransaction(f: FormData): { error: string } | { fields: TxFields } {
  const kind = str(f, 'kind') === 'income' ? 'income' : 'expense';
  const category = str(f, 'category');
  const allowed: readonly string[] = kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const amount = parsePeso(str(f, 'amount'));
  const title = str(f, 'title');
  const occurredOn = str(f, 'occurredOn');
  const walletId = str(f, 'walletId');

  if (!title) return { error: 'Give it a short name, like "Lunch at canteen".' };
  if (!amount) return { error: 'Enter an amount above ₱0, like 95 or 1,500.50.' };
  if (!allowed.includes(category)) return { error: 'Pick a category.' };
  if (!walletId) return { error: 'Pick the wallet it came from or went to.' };
  if (!isDate(occurredOn)) return { error: 'Pick a date.' };

  return { fields: { kind, category, amount, title, note: str(f, 'note') || null, occurred_on: occurredOn, wallet_id: walletId } };
}

/** Budget alerts this expense would trigger. Call before inserting it. Never blocks saving. */
async function budgetWarning(supabase: SupabaseClient<Database>, fields: TxFields): Promise<string | undefined> {
  if (fields.kind !== 'expense') return undefined;
  try {
    const { data: rows } = await supabase.from('budgets').select('*').eq('category', fields.category);
    if (!rows?.length) return undefined;
    const { data: profile } = await supabase.from('profiles').select('time_zone').maybeSingle();
    const today = todayIn(profile?.time_zone ?? 'Asia/Manila');
    const budgets = rows.map((b) => ({ id: b.id, category: b.category as Category, period: b.period, limit: Number(b.limit_amount) }));
    const since = budgets.map((b) => periodRange(b.period, today).start).sort()[0];
    const { data: spent } = await supabase.from('transactions').select('*').eq('kind', 'expense').eq('category', fields.category).gte('occurred_on', since);
    const transactions: Transaction[] = (spent ?? []).map((t) => ({
      id: t.id,
      walletId: t.wallet_id,
      kind: t.kind,
      category: t.category as Category,
      amount: Number(t.amount),
      title: t.title,
      note: t.note,
      occurredOn: t.occurred_on
    }));
    const alerts = expenseAlerts(budgets, transactions, { category: fields.category, amount: fields.amount, occurredOn: fields.occurred_on }, today);
    return alerts.length ? alerts.map((a) => `${a.title}. ${a.message}`).join(' ') : undefined;
  } catch {
    return undefined;
  }
}

export async function addTransaction(_p: FormState, f: FormData): Promise<FormState> {
  const parsed = readTransaction(f);
  if ('error' in parsed) return parsed;

  // "I paid for others": who owes how much. Checked before anything is saved.
  let splits: { person: string; amount: number }[] = [];
  if (parsed.fields.kind === 'expense' && f.get('split') === 'on') {
    const names = f.getAll('splitPerson').map(String);
    const owed = f.getAll('splitAmount').map(String);
    const result = parseSplits(names.map((person, i) => ({ person, amount: owed[i] ?? '' })), parsed.fields.amount);
    if ('error' in result) return result;
    splits = result.splits;
  }

  const supabase = await createClient();
  const warning = await budgetWarning(supabase, parsed.fields);
  const { data: saved, error } = await supabase.from('transactions').insert(parsed.fields).select('id').single();
  if (error) return { error: 'Couldn’t save that. ' + error.message };

  if (splits.length) {
    const { error: debtError } = await supabase.from('debts').insert(splits.map((s) => ({ transaction_id: saved.id, person: s.person, amount: s.amount })));
    if (debtError) {
      await supabase.from('transactions').delete().eq('id', saved.id); // don't keep an expense whose split failed
      return { error: 'Couldn’t save who owes you, so nothing was added. ' + debtError.message };
    }
    const owedTotal = splits.reduce((s, x) => s + x.amount, 0);
    const who = splits.length === 1 ? splits[0].person : `${splits.length} people`;
    return done(`Expense added. ${who} owe${splits.length === 1 ? 's' : ''} you ${formatPeso(owedTotal)}.`, warning);
  }
  return done(parsed.fields.kind === 'income' ? 'Income added.' : 'Expense added.', warning);
}

/** Edits a transaction. The tx_balance trigger moves the wallet balances to match. */
export async function updateTransaction(_p: FormState, f: FormData): Promise<FormState> {
  const id = str(f, 'id');
  if (!id) return { error: 'Transaction not found.' };
  const parsed = readTransaction(f);
  if ('error' in parsed) return parsed;

  const supabase = await createClient();
  const { data, error } = await supabase.from('transactions').update(parsed.fields).eq('id', id).select('id');
  if (error) return { error: 'Couldn’t save that. ' + error.message };
  if (!data?.length) return { error: 'That transaction no longer exists.' };
  return done('Transaction updated.');
}

export async function deleteTransaction(id: string) {
  const supabase = await createClient();
  await supabase.from('transactions').delete().eq('id', id);
  revalidatePath('/', 'layout');
}

export async function addWallet(_p: FormState, f: FormData): Promise<FormState> {
  const name = str(f, 'name');
  const kind = str(f, 'kind') as WalletKind;
  const opening = parsePeso(str(f, 'opening') || '0');
  if (!name) return { error: 'Name the wallet, like "Maya".' };
  if (!['cash', 'ewallet', 'bank'].includes(kind)) return { error: 'Pick a wallet type.' };
  if (opening === null) return { error: 'Enter the current balance, or 0.' };

  const supabase = await createClient();
  const { error } = await supabase.from('wallets').insert({
    name,
    kind,
    opening_balance: opening,
    spendable: f.get('spendable') === 'on'
  });
  if (error) return { error: error.message };
  return done('Wallet added.');
}

export async function moveMoney(_p: FormState, f: FormData): Promise<FormState> {
  const from = str(f, 'from');
  const to = str(f, 'to');
  const amount = parsePeso(str(f, 'amount'));
  if (!from || !to || from === to) return { error: 'Pick two different wallets.' };
  if (!amount) return { error: 'Enter an amount above ₱0.' };

  const supabase = await createClient();
  const { error } = await supabase.from('transfers').insert({ from_wallet: from, to_wallet: to, amount, note: str(f, 'note') || null });
  if (error) return { error: error.message };
  return done('Money moved.');
}

export async function setSpendable(id: string, spendable: boolean) {
  const supabase = await createClient();
  await supabase.from('wallets').update({ spendable }).eq('id', id);
  revalidatePath('/', 'layout');
}

export async function addBudget(_p: FormState, f: FormData): Promise<FormState> {
  const category = str(f, 'category');
  const period = str(f, 'period') === 'weekly' ? 'weekly' : 'monthly';
  const limit = parsePeso(str(f, 'limit'));
  if (!(EXPENSE_CATEGORIES as readonly string[]).includes(category)) return { error: 'Pick a category.' };
  if (!limit) return { error: 'Enter a limit above ₱0.' };

  const supabase = await createClient();
  const { error } = await supabase.from('budgets').upsert({ category, period, limit_amount: limit }, { onConflict: 'user_id,category,period' });
  if (error) return { error: error.message };
  return done('Budget saved.');
}

export async function deleteBudget(id: string) {
  const supabase = await createClient();
  await supabase.from('budgets').delete().eq('id', id);
  revalidatePath('/', 'layout');
}

export async function addGoal(_p: FormState, f: FormData): Promise<FormState> {
  const name = str(f, 'name');
  const target = parsePeso(str(f, 'target'));
  const targetDate = str(f, 'targetDate');
  if (!name) return { error: 'Name your goal, like "New laptop".' };
  if (!target) return { error: 'Enter a target above ₱0.' };
  if (targetDate && !isDate(targetDate)) return { error: 'Pick a valid date or leave it empty.' };

  const supabase = await createClient();
  const { error } = await supabase.from('goals').insert({ name, target, target_date: targetDate || null });
  if (error) return { error: error.message };
  return done('Goal created.');
}

export async function goalEntry(_p: FormState, f: FormData): Promise<FormState> {
  const goalId = str(f, 'goalId');
  const amount = parsePeso(str(f, 'amount'));
  const withdraw = str(f, 'direction') === 'withdraw';
  const saved = Number(str(f, 'saved'));
  if (!amount) return { error: 'Enter an amount above ₱0.' };
  if (withdraw && amount > saved) return { error: 'You can’t withdraw more than you’ve saved.' };

  const supabase = await createClient();
  const { error } = await supabase
    .from('goal_entries')
    .insert({ goal_id: goalId, amount: withdraw ? -amount : amount, label: withdraw ? 'Withdrawal' : 'Deposit' });
  if (error) return { error: error.message };
  return done(withdraw ? 'Withdrawn.' : 'Saved! Nice one.');
}

export async function loadDemoData(): Promise<FormState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc('seed_demo_data');
  if (error) return { error: error.message };
  return done('Demo data loaded.');
}

export async function setNextAllowance(_p: FormState, f: FormData): Promise<FormState> {
  const date = str(f, 'nextAllowanceOn');
  if (!isDate(date)) return { error: 'Pick a date.' };
  const supabase = await createClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return { error: 'Sign in again.' };
  const { error } = await supabase.from('profiles').update({ next_allowance_on: date }).eq('user_id', user.id);
  if (error) return { error: error.message };
  return done('Allowance date saved.');
}

export async function addBill(_p: FormState, f: FormData): Promise<FormState> {
  const name = str(f, 'name');
  const amount = parsePeso(str(f, 'amount'));
  const dueOn = str(f, 'dueOn');
  if (!name) return { error: 'Name the bill, like "Phone load".' };
  if (!amount) return { error: 'Enter an amount above ₱0.' };
  if (!isDate(dueOn)) return { error: 'Pick a due date.' };

  const supabase = await createClient();
  const { error } = await supabase.from('bills').insert({ name, amount, due_on: dueOn });
  if (error) return { error: error.message };
  return done('Bill added.');
}

export async function deleteBill(id: string) {
  const supabase = await createClient();
  await supabase.from('bills').delete().eq('id', id);
  revalidatePath('/', 'layout');
}

/** Records the bill as an expense from the chosen wallet, then removes the bill. */
export async function markBillPaid(_p: FormState, f: FormData): Promise<FormState> {
  const billId = str(f, 'billId');
  const walletId = str(f, 'walletId');
  if (!billId) return { error: 'Bill not found.' };
  if (!walletId) return { error: 'Pick the wallet you paid from.' };

  const supabase = await createClient();
  const { data: bill, error: findError } = await supabase.from('bills').select('*').eq('id', billId).maybeSingle();
  if (findError) return { error: findError.message };
  if (!bill) return { error: 'That bill is already gone.' };

  const { data: profile } = await supabase.from('profiles').select('time_zone').maybeSingle();
  const { data: tx, error: txError } = await supabase
    .from('transactions')
    .insert({
      kind: 'expense',
      category: 'Others',
      amount: Number(bill.amount),
      title: bill.name.slice(0, 80),
      note: 'Bill paid',
      occurred_on: todayIn(profile?.time_zone ?? 'Asia/Manila'),
      wallet_id: walletId
    })
    .select('id')
    .single();
  if (txError) return { error: 'Couldn’t record the payment. ' + txError.message };

  const { error: delError } = await supabase.from('bills').delete().eq('id', billId);
  if (delError) {
    await supabase.from('transactions').delete().eq('id', tx.id); // roll back so it isn't paid twice
    return { error: 'Couldn’t clear the bill. ' + delError.message };
  }
  return done('Bill paid and recorded.');
}

const WALLET_KINDS: readonly string[] = ['cash', 'ewallet', 'bank'];

export async function updateWallet(_p: FormState, f: FormData): Promise<FormState> {
  const id = str(f, 'id');
  const name = str(f, 'name');
  const kind = str(f, 'kind');
  if (!id) return { error: 'Wallet not found.' };
  if (!name) return { error: 'Name the wallet, like "Maya".' };
  if (name.length > 40) return { error: 'Keep the name under 40 characters.' };
  if (!WALLET_KINDS.includes(kind)) return { error: 'Pick a wallet type.' };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('wallets')
    .update({ name, kind: kind as WalletKind, spendable: f.get('spendable') === 'on' })
    .eq('id', id)
    .select('id');
  if (error) return { error: error.message };
  if (!data?.length) return { error: 'That wallet no longer exists.' };
  return done('Wallet updated.');
}

/** Deletes the wallet plus, through the foreign keys, every transaction and transfer that touches it. */
export async function deleteWallet(id: string): Promise<FormState> {
  const supabase = await createClient();
  const { data, error } = await supabase.from('wallets').delete().eq('id', id).select('id');
  if (error) return { error: error.message };
  if (!data?.length) return { error: 'That wallet no longer exists.' };
  return done('Wallet deleted.');
}

export async function updateGoal(_p: FormState, f: FormData): Promise<FormState> {
  const id = str(f, 'id');
  const name = str(f, 'name');
  const target = parsePeso(str(f, 'target'));
  const targetDate = str(f, 'targetDate');
  if (!id) return { error: 'Goal not found.' };
  if (!name) return { error: 'Name your goal, like "New laptop".' };
  if (name.length > 60) return { error: 'Keep the name under 60 characters.' };
  if (!target) return { error: 'Enter a target above ₱0.' };
  if (targetDate && !isDate(targetDate)) return { error: 'Pick a valid date or leave it empty.' };

  const supabase = await createClient();
  // The goal_target_edit trigger re-checks whether the goal is reached after a target change.
  const { data, error } = await supabase.from('goals').update({ name, target, target_date: targetDate || null }).eq('id', id).select('id');
  if (error) return { error: error.message };
  if (!data?.length) return { error: 'That goal no longer exists.' };
  return done('Goal updated.');
}

/** Deletes the goal and its deposit history. Goal savings are tracked apart from wallets, so no balance changes. */
export async function deleteGoal(id: string): Promise<FormState> {
  const supabase = await createClient();
  const { data, error } = await supabase.from('goals').delete().eq('id', id).select('id');
  if (error) return { error: error.message };
  if (!data?.length) return { error: 'That goal no longer exists.' };
  return done('Goal deleted.');
}

export async function updateTransfer(_p: FormState, f: FormData): Promise<FormState> {
  const id = str(f, 'id');
  const amount = parsePeso(str(f, 'amount'));
  if (!id) return { error: 'Transfer not found.' };
  if (!amount) return { error: 'Enter an amount above ₱0.' };

  const supabase = await createClient();
  // The transfer_balance trigger reverses the old amount and applies the new one.
  const { data, error } = await supabase.from('transfers').update({ amount, note: str(f, 'note') || null }).eq('id', id).select('id');
  if (error) return { error: error.message };
  if (!data?.length) return { error: 'That transfer no longer exists.' };
  return done('Transfer updated.');
}

/** The transfer_balance trigger puts the money back in the source wallet. */
export async function deleteTransfer(id: string): Promise<FormState> {
  const supabase = await createClient();
  const { data, error } = await supabase.from('transfers').delete().eq('id', id).select('id');
  if (error) return { error: error.message };
  if (!data?.length) return { error: 'That transfer no longer exists.' };
  return done('Transfer deleted. Balances restored.');
}

export async function addRecurring(_p: FormState, f: FormData): Promise<FormState> {
  const title = str(f, 'title');
  const amount = parsePeso(str(f, 'amount'));
  const category = str(f, 'category');
  const kind = kindOfCategory(category);
  const walletId = str(f, 'walletId');
  const frequency = str(f, 'frequency');
  const startOn = str(f, 'startOn');

  if (!title) return { error: 'Give it a short name, like "Weekly allowance".' };
  if (title.length > 80) return { error: 'Keep the name under 80 characters.' };
  if (!amount) return { error: 'Enter an amount above ₱0.' };
  if (!kind) return { error: 'Pick a category.' };
  if (!walletId) return { error: 'Pick the wallet it goes through.' };
  if (!(FREQUENCIES as readonly string[]).includes(frequency)) return { error: 'Pick how often it repeats.' };
  if (!isDate(startOn)) return { error: 'Pick the first date.' };

  const supabase = await createClient();
  const { data: profile } = await supabase.from('profiles').select('time_zone').maybeSingle();
  // A past start date would back-fill every missed occurrence at once, so start today or later.
  if (startOn < todayIn(profile?.time_zone ?? 'Asia/Manila')) return { error: 'Start today or a later date.' };

  const { error } = await supabase
    .from('recurring_rules')
    .insert({ title, amount, category, kind, wallet_id: walletId, frequency: frequency as (typeof FREQUENCIES)[number], next_run_on: startOn });
  if (error) return { error: error.message };
  return done('Saved. It will be added on its due dates.');
}

export async function deleteRecurring(id: string): Promise<FormState> {
  const supabase = await createClient();
  const { data, error } = await supabase.from('recurring_rules').delete().eq('id', id).select('id');
  if (error) return { error: error.message };
  if (!data?.length) return { error: 'That rule no longer exists.' };
  return done('Recurring rule deleted. Transactions it already made are kept.');
}

/** Paused rules create nothing; resuming skips what fell during the pause (the recurring_resume trigger). */
export async function setRecurringActive(id: string, active: boolean): Promise<FormState> {
  const supabase = await createClient();
  const { data, error } = await supabase.from('recurring_rules').update({ active }).eq('id', id).select('id');
  if (error) return { error: error.message };
  if (!data?.length) return { error: 'That rule no longer exists.' };
  return done(active ? 'Resumed.' : 'Paused.');
}

/** Marks the ticked debts of one person settled and records the money as income in the chosen wallet. */
export async function settleDebts(_p: FormState, f: FormData): Promise<FormState> {
  const ids = f.getAll('debtId').map(String).filter(Boolean);
  const walletId = str(f, 'walletId');
  if (ids.length === 0) return { error: 'Tick at least one item to settle.' };
  if (!walletId) return { error: 'Pick the wallet the money went into.' };

  const supabase = await createClient();
  const { data: total, error } = await supabase.rpc('settle_debts', { p_debt_ids: ids, p_wallet_id: walletId });
  if (error) return { error: error.message };
  return done(`Settled. ${formatPeso(Number(total))} added as income.`);
}

/** Stops tracking an open debt (for example one entered by mistake). No wallet changes. */
export async function deleteDebt(id: string): Promise<FormState> {
  const supabase = await createClient();
  const { data, error } = await supabase.from('debts').delete().eq('id', id).is('settled_on', null).select('id');
  if (error) return { error: error.message };
  if (!data?.length) return { error: 'That one is already settled or gone.' };
  return done('Removed.');
}
