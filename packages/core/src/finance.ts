import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from './types.ts';
import type { Bill, Budget, BudgetPeriod, Category, Centavos, Debt, Goal, ISODate, Transaction, TxKind, Wallet } from './types.ts';

/* ---------- money ---------- */

const MINUS = '−'; // typographic minus, matches the designs

/** 74100 -> "₱741.00"; with sign: "+₱1,500.00" / "−₱95.00". */
export function formatPeso(amount: Centavos, opts: { sign?: boolean; decimals?: boolean } = {}): string {
  if (!Number.isInteger(amount)) throw new TypeError('formatPeso expects whole centavos');
  const neg = amount < 0;
  const abs = Math.abs(amount);
  const pesos = Math.floor(abs / 100);
  const cents = abs % 100;
  let body = '₱' + pesos.toLocaleString('en-US');
  if (opts.decimals !== false) body += '.' + String(cents).padStart(2, '0');
  if (neg) return MINUS + body;
  if (opts.sign && amount > 0) return '+' + body;
  return body;
}

/** "1,500.5" -> 150050. Returns null for anything that is not a valid non-negative peso amount. */
export function parsePeso(input: string): Centavos | null {
  const clean = input.replace(/[₱,\s]/g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(clean)) return null;
  const [whole, frac = ''] = clean.split('.');
  const value = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return Number.isSafeInteger(value) ? value : null;
}

/** Whether a category is income or expense, or null if it is neither. Income and expense categories never overlap. */
export function kindOfCategory(category: string): TxKind | null {
  if ((INCOME_CATEGORIES as readonly string[]).includes(category)) return 'income';
  if ((EXPENSE_CATEGORIES as readonly string[]).includes(category)) return 'expense';
  return null;
}

/** Sign-aware amount for a transaction (+income, -expense). */
export function signed(tx: Pick<Transaction, 'kind' | 'amount'>): Centavos {
  return tx.kind === 'income' ? tx.amount : -tx.amount;
}

/* ---------- dates (UTC math on calendar days, no time-zone drift) ---------- */

const DAY = 86_400_000;

function toUTC(d: ISODate): number {
  const [y, m, day] = d.split('-').map(Number);
  return Date.UTC(y, m - 1, day);
}

function fromUTC(ms: number): ISODate {
  return new Date(ms).toISOString().slice(0, 10);
}

export function daysBetween(from: ISODate, to: ISODate): number {
  return Math.round((toUTC(to) - toUTC(from)) / DAY);
}

export function addDays(d: ISODate, n: number): ISODate {
  return fromUTC(toUTC(d) + n * DAY);
}

/** Today's date in a given IANA time zone (default Asia/Manila). */
export function todayIn(timeZone = 'Asia/Manila', now: Date = new Date()): ISODate {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Inclusive start/end of the budget period containing `day`. Weeks run Monday to Sunday. */
export function periodRange(period: BudgetPeriod, day: ISODate): { start: ISODate; end: ISODate } {
  if (period === 'monthly') {
    const [y, m] = day.split('-').map(Number);
    const start = fromUTC(Date.UTC(y, m - 1, 1));
    const end = fromUTC(Date.UTC(y, m, 0));
    return { start, end };
  }
  const weekday = new Date(toUTC(day)).getUTCDay(); // 0 = Sunday
  const back = (weekday + 6) % 7;
  const start = addDays(day, -back);
  return { start, end: addDays(start, 6) };
}

function inRange(d: ISODate, start: ISODate, end: ISODate): boolean {
  return d >= start && d <= end;
}

/* ---------- safe to spend ---------- */

export interface SafeToSpend {
  /** Sum of spendable wallets right now. */
  spendable: Centavos;
  /** Bills due from today until the day before the next allowance. */
  billsReserved: Centavos;
  bills: Bill[];
  /** Spendable money at the start of today, before today's spending and income. */
  startOfDay: Centavos;
  /** Days the money must last, counting today (minimum 1). */
  days: number;
  /** Daily amount fixed at the start of today. */
  dailyAllowance: Centavos;
  spentToday: Centavos;
  leftToday: Centavos;
  /** Share of today's amount already spent, 0-100 (can exceed 100). */
  usedPct: number;
}

/**
 * The daily amount is based on what you had at the start of today, so spending
 * during the day lowers "left today" without shrinking the daily amount itself.
 */
export function safeToSpend(input: {
  wallets: Wallet[];
  transactions: Transaction[];
  bills: Bill[];
  today: ISODate;
  nextAllowanceOn: ISODate;
}): SafeToSpend {
  const { wallets, transactions, bills, today, nextAllowanceOn } = input;
  const spendableIds = new Set(wallets.filter((w) => w.spendable).map((w) => w.id));
  const spendable = wallets.filter((w) => w.spendable).reduce((s, w) => s + w.balance, 0);

  const todays = transactions.filter((t) => t.occurredOn === today && spendableIds.has(t.walletId));
  const spentToday = todays.filter((t) => t.kind === 'expense').reduce((s, t) => s + t.amount, 0);
  const incomeToday = todays.filter((t) => t.kind === 'income').reduce((s, t) => s + t.amount, 0);

  const due = bills.filter((b) => b.dueOn >= today && b.dueOn < nextAllowanceOn);
  const billsReserved = due.reduce((s, b) => s + b.amount, 0);

  const days = Math.max(1, daysBetween(today, nextAllowanceOn));
  const startOfDay = spendable + spentToday - incomeToday;
  const dailyAllowance = Math.max(0, Math.floor((startOfDay - billsReserved) / days));
  const leftToday = dailyAllowance - spentToday;
  const usedPct = dailyAllowance === 0 ? (spentToday > 0 ? 100 : 0) : (spentToday / dailyAllowance) * 100;

  return { spendable, billsReserved, bills: due, startOfDay, days, dailyAllowance, spentToday, leftToday, usedPct };
}

/* ---------- allowance planner ---------- */

export type PlanStatus = 'on-track' | 'tight' | 'run-out' | 'no-history';

export interface AllowancePlan {
  nextAllowanceOn: ISODate;
  /** Days the money must last, counting today. */
  days: number;
  /** Money to cover those days: spendable at the start of today minus bills due before the allowance. */
  pool: Centavos;
  /** What you can spend each day to make it last. Same figure as "Safe to spend today". */
  perDay: Centavos;
  /** Average daily spending over recent complete days, or null with no history. */
  avgDailySpend: Centavos | null;
  /** How many complete days that average covers (0 to the window size). */
  historyDays: number;
  status: PlanStatus;
  /** First day the money won't cover your usual spending, when status is 'run-out'. */
  runOutOn: ISODate | null;
  /** Days between running out and the allowance arriving (0 unless status is 'run-out'). */
  daysShort: number;
  /** Money left the day before the allowance at your usual pace; negative means short. Null with no history. */
  projectedLeft: Centavos | null;
  /** Usual daily spending minus the daily amount; positive means you spend more than the plan. Null with no history. */
  paceDiff: Centavos | null;
}

/** Spending at or above this share of the daily amount is flagged as tight. */
export const TIGHT_RATIO = 0.85;

/**
 * Compares the daily amount that makes your money last until the next allowance with what you
 * actually spend per day. History is the complete days before today (today is still in progress),
 * up to `windowDays`, on spendable wallets only; a newer account averages over the days it has.
 */
export function allowancePlan(input: {
  wallets: Wallet[];
  transactions: Transaction[];
  bills: Bill[];
  today: ISODate;
  nextAllowanceOn: ISODate;
  windowDays?: number;
}): AllowancePlan {
  const { wallets, transactions, today, nextAllowanceOn, windowDays = 14 } = input;
  const safe = safeToSpend(input);
  const pool = safe.startOfDay - safe.billsReserved;
  const { days } = safe;
  const perDay = safe.dailyAllowance;

  const first = transactions.reduce<ISODate | null>((min, t) => (min === null || t.occurredOn < min ? t.occurredOn : min), null);
  const historyDays = first === null ? 0 : Math.min(windowDays, Math.max(0, daysBetween(first, today)));

  let avgDailySpend: Centavos | null = null;
  if (historyDays > 0) {
    const windowStart = addDays(today, -historyDays);
    const spendableIds = new Set(wallets.filter((w) => w.spendable).map((w) => w.id));
    const spent = transactions
      .filter((t) => t.kind === 'expense' && spendableIds.has(t.walletId) && t.occurredOn >= windowStart && t.occurredOn < today)
      .reduce((sum, t) => sum + t.amount, 0);
    avgDailySpend = Math.floor(spent / historyDays);
  }

  const projectedLeft = avgDailySpend === null ? null : pool - avgDailySpend * days;
  const paceDiff = avgDailySpend === null ? null : avgDailySpend - perDay;
  const base = { nextAllowanceOn, days, pool, perDay, avgDailySpend, historyDays, projectedLeft, paceDiff };

  const runsOut = (on: ISODate): AllowancePlan => ({
    ...base,
    status: 'run-out',
    runOutOn: on,
    daysShort: Math.max(0, daysBetween(on, nextAllowanceOn))
  });

  // Bills alone already take more than you have.
  if (pool <= 0) return runsOut(today);
  if (avgDailySpend === null) return { ...base, status: 'no-history', runOutOn: null, daysShort: 0 };

  if (avgDailySpend * days > pool) return runsOut(addDays(today, Math.floor(pool / avgDailySpend)));

  const status = avgDailySpend * days >= pool * TIGHT_RATIO ? 'tight' : 'on-track';
  return { ...base, status, runOutOn: null, daysShort: 0 };
}

/* ---------- budgets ---------- */

/** ok under 80%, warning from 80%, limit at exactly 100%, over above 100%. */
export type BudgetState = 'ok' | 'warning' | 'limit' | 'over';

export interface BudgetStatus {
  budget: Budget;
  start: ISODate;
  end: ISODate;
  spent: Centavos;
  remaining: Centavos;
  /** 0-100+, unrounded. For display only: thresholds use exact integer math. */
  pct: number;
  state: BudgetState;
}

/** Alerts fire when spending first reaches these percentages of a budget's limit. */
export const BUDGET_ALERTS = [80, 100] as const;
export type BudgetAlertLevel = (typeof BUDGET_ALERTS)[number];

/** True when `spent` is at least `percent`% of `limit`, with no floating-point rounding. */
function reaches(spent: Centavos, limit: Centavos, percent: number): boolean {
  return limit === 0 ? spent > 0 : spent * 100 >= limit * percent;
}

function statusFor(budget: Budget, start: ISODate, end: ISODate, spent: Centavos): BudgetStatus {
  const pct = budget.limit === 0 ? (spent > 0 ? 100 : 0) : (spent / budget.limit) * 100;
  const state: BudgetState =
    budget.limit === 0
      ? spent > 0 ? 'over' : 'ok'
      : spent > budget.limit ? 'over' : spent === budget.limit ? 'limit' : reaches(spent, budget.limit, 80) ? 'warning' : 'ok';
  return { budget, start, end, spent, remaining: budget.limit - spent, pct, state };
}

export function budgetStatus(budget: Budget, transactions: Transaction[], today: ISODate): BudgetStatus {
  const { start, end } = periodRange(budget.period, today);
  const spent = transactions
    .filter((t) => t.kind === 'expense' && t.category === budget.category && inRange(t.occurredOn, start, end))
    .reduce((s, t) => s + t.amount, 0);
  return statusFor(budget, start, end, spent);
}

/** Highest alert threshold newly crossed by adding `amount` (80 or 100), or null. */
export function crossedAlert(before: BudgetStatus, amount: Centavos): BudgetAlertLevel | null {
  const { limit } = before.budget;
  const after = before.spent + amount;
  const crossed = BUDGET_ALERTS.filter((level) => !reaches(before.spent, limit, level) && reaches(after, limit, level));
  return crossed.length ? crossed[crossed.length - 1] : null;
}

export interface BudgetAlert {
  status: BudgetStatus;
  /** The highest threshold reached. */
  level: BudgetAlertLevel;
  /** near: 80-99%, limit: exactly 100%, over: above 100%. */
  kind: 'near' | 'limit' | 'over';
  title: string;
  message: string;
}

/** The alert for a budget's current spending, or null while it is under 80%. */
export function budgetAlert(status: BudgetStatus): BudgetAlert | null {
  if (status.state === 'ok') return null;
  const { budget, spent, remaining } = status;
  const when = budget.period === 'weekly' ? 'this week' : 'this month';
  if (status.state === 'over') {
    return {
      status, level: 100, kind: 'over',
      title: `Over your ${budget.category} budget`,
      message: `${formatPeso(spent)} spent against a ${formatPeso(budget.limit)} ${budget.period} limit, ${formatPeso(-remaining)} over.`
    };
  }
  if (status.state === 'limit') {
    return {
      status, level: 100, kind: 'limit',
      title: `${budget.category} budget limit reached`,
      message: `You've used all ${formatPeso(budget.limit)} of your ${budget.period} budget ${when}.`
    };
  }
  return {
    status, level: 80, kind: 'near',
    title: `${budget.category} budget at ${Math.floor(status.pct)}%`,
    message: `${formatPeso(spent)} of ${formatPeso(budget.limit)} used, ${formatPeso(remaining)} left ${when}.`
  };
}

const ALERT_RANK = { over: 3, limit: 2, near: 1 } as const;

/** Alerts for every budget at 80% or more, most serious first. */
export function activeBudgetAlerts(statuses: BudgetStatus[]): BudgetAlert[] {
  return statuses
    .map(budgetAlert)
    .filter((a): a is BudgetAlert => a !== null)
    .sort((x, y) => ALERT_RANK[y.kind] - ALERT_RANK[x.kind] || y.status.pct - x.status.pct);
}

/**
 * Alerts to show right after adding an expense: budgets for its category, in the current week or
 * month, that the expense pushes across 80% or 100%. `transactions` must not include the new expense.
 */
export function expenseAlerts(
  budgets: Budget[],
  transactions: Transaction[],
  expense: { category: string; amount: Centavos; occurredOn: ISODate },
  today: ISODate
): BudgetAlert[] {
  const alerts: BudgetAlert[] = [];
  for (const budget of budgets) {
    if (budget.category !== expense.category) continue;
    const { start, end } = periodRange(budget.period, today);
    if (!inRange(expense.occurredOn, start, end)) continue; // back-dated outside this week or month
    const before = budgetStatus(budget, transactions, today);
    if (crossedAlert(before, expense.amount) === null) continue;
    const alert = budgetAlert(statusFor(budget, start, end, before.spent + expense.amount));
    if (alert) alerts.push(alert);
  }
  return alerts.sort((x, y) => ALERT_RANK[y.kind] - ALERT_RANK[x.kind]);
}

/* ---------- split bills ---------- */

export const MAX_PERSON_LENGTH = 40;

export interface Split {
  person: string;
  amount: Centavos;
}

/**
 * Validates the "who owes me" rows entered with an expense. Rows left completely blank are ignored.
 * The shares may add up to at most the expense (you can have paid it all for others).
 */
export function parseSplits(rows: { person: string; amount: string }[], expenseAmount: Centavos): { error: string } | { splits: Split[] } {
  const filled = rows.filter((r) => r.person.trim() || r.amount.trim());
  if (filled.length === 0) return { error: 'Add who owes you and how much.' };

  const splits: Split[] = [];
  for (const [i, row] of filled.entries()) {
    const person = row.person.trim().replace(/\s+/g, ' ');
    if (!person) return { error: `Add a name for person ${i + 1}.` };
    if (person.length > MAX_PERSON_LENGTH) return { error: `Keep ${person.slice(0, 12)}… under ${MAX_PERSON_LENGTH} characters.` };
    const amount = parsePeso(row.amount);
    if (!amount) return { error: `Enter how much ${person} owes, above ₱0.` };
    splits.push({ person, amount });
  }

  const total = splits.reduce((s, x) => s + x.amount, 0);
  if (total > expenseAmount) {
    return { error: `That's ${formatPeso(total)} owed, more than the ${formatPeso(expenseAmount)} you paid.` };
  }
  return { splits };
}

export interface PersonOwed {
  /** Spelled the way it was most recently entered. */
  person: string;
  total: Centavos;
  /** Open debts, oldest expense first. */
  debts: Debt[];
}

const personKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** What each person still owes, biggest amount first. "Mia" and "mia " count as one person. Settled debts are ignored. */
export function owedByPerson(debts: Debt[]): PersonOwed[] {
  const open = debts.filter((d) => d.settledOn === null).sort((a, b) => a.expenseOn.localeCompare(b.expenseOn) || a.id.localeCompare(b.id));
  const people = new Map<string, PersonOwed>();
  for (const d of open) {
    const key = personKey(d.person);
    const entry = people.get(key) ?? { person: '', total: 0, debts: [] };
    entry.person = d.person.trim().replace(/\s+/g, ' '); // debts run oldest to newest, so the latest spelling wins
    entry.total += d.amount;
    entry.debts.push(d);
    people.set(key, entry);
  }
  return [...people.values()].sort((a, b) => b.total - a.total || a.person.localeCompare(b.person));
}

/* ---------- goals ---------- */

export interface GoalPace {
  goal: Goal;
  remaining: Centavos;
  pct: number;
  reached: boolean;
  daysLeft: number | null;
  /** Centavos per week needed to finish on time, or null when there is no target date. */
  perWeek: Centavos | null;
}

export function goalPace(goal: Goal, today: ISODate): GoalPace {
  const remaining = Math.max(0, goal.target - goal.saved);
  const pct = goal.target === 0 ? 100 : Math.min(100, (goal.saved / goal.target) * 100);
  const reached = remaining === 0;
  if (!goal.targetDate) return { goal, remaining, pct, reached, daysLeft: null, perWeek: null };
  const daysLeft = Math.max(0, daysBetween(today, goal.targetDate));
  const weeks = Math.max(1, daysLeft / 7);
  return { goal, remaining, pct, reached, daysLeft, perWeek: reached ? 0 : Math.round(remaining / weeks) };
}

/* ---------- goal projections ---------- */

/** A deposit (positive) or withdrawal (negative) on a savings goal. */
export interface SavingsEntry {
  amount: Centavos;
  label?: string;
  occurredOn: ISODate;
}

export type GoalOutlook = 'reached' | 'overdue' | 'no-pace' | 'ahead' | 'on-track' | 'behind' | 'no-target';

/** Pace comes from this many recent days (4 weeks). */
export const PACE_WINDOW_DAYS = 28;
/** Projections further out than this (about 10 years) are shown as "too slow". */
export const MAX_PROJECTION_DAYS = 3650;
/** Finishing within this many days of the target date, either side, counts as on track. */
export const ON_TRACK_DAYS = 6;

export interface GoalProjection {
  goal: Goal;
  outlook: GoalOutlook;
  remaining: Centavos;
  /** Net amount saved per week at the recent pace; 0 when there is none. */
  paceWeekly: Centavos;
  /** How many days of history the pace is based on (7 to 28); 0 when there is no pace. */
  paceDays: number;
  /** When the goal is reached at the current pace, or null (no pace, or more than about 10 years away). */
  projectedOn: ISODate | null;
  /** Days between the projected finish and the target date: positive is early, negative is late. */
  daysAhead: number | null;
  /** Per week needed to reach the target date; null without a target date. Same figure as goalPace. */
  neededWeekly: Centavos | null;
  /** How much more per week than the current pace is needed (0 if the pace is enough). */
  extraWeekly: Centavos | null;
}

/** The opening balance entered when a goal is created is not a savings habit, so it doesn't count toward the pace. */
const isStartingAmount = (label?: string) => label?.trim().toLowerCase() === 'starting amount';

/**
 * Estimates when a goal is reached at the current pace. The pace is the net amount saved over the last
 * 28 days, divided by the days it covers: a newer goal uses the days since its first deposit, but never
 * fewer than 7, so one deposit doesn't look like a huge weekly habit. Pass only this goal's entries.
 */
export function goalProjection(goal: Goal, entries: SavingsEntry[], today: ISODate): GoalProjection {
  const pace = goalPace(goal, today);
  const { remaining } = pace;

  const counted = entries.filter((e) => !isStartingAmount(e.label) && e.occurredOn <= today);
  const first = counted.reduce<ISODate | null>((min, e) => (min === null || e.occurredOn < min ? e.occurredOn : min), null);
  const windowStart = addDays(today, -(PACE_WINDOW_DAYS - 1));
  const net = counted.filter((e) => e.occurredOn >= windowStart).reduce((sum, e) => sum + e.amount, 0);

  const hasPace = first !== null && net > 0;
  const paceDays = hasPace ? Math.min(PACE_WINDOW_DAYS, Math.max(7, daysBetween(first, today) + 1)) : 0;
  const paceWeekly = hasPace ? Math.round((net * 7) / paceDays) : 0;

  let projectedOn: ISODate | null = null;
  if (hasPace && remaining > 0) {
    const days = Math.ceil((remaining * paceDays) / net);
    if (days <= MAX_PROJECTION_DAYS) projectedOn = addDays(today, days);
  }
  const daysAhead = projectedOn && goal.targetDate ? daysBetween(projectedOn, goal.targetDate) : null;

  const neededWeekly = pace.perWeek;
  const extraWeekly = neededWeekly === null ? null : Math.max(0, neededWeekly - paceWeekly);
  const base = { goal, remaining, paceWeekly, paceDays, projectedOn, daysAhead, neededWeekly, extraWeekly };

  if (pace.reached) return { ...base, outlook: 'reached' };
  if (goal.targetDate && goal.targetDate < today) return { ...base, outlook: 'overdue' };
  if (projectedOn === null) return { ...base, outlook: 'no-pace' };
  if (daysAhead === null) return { ...base, outlook: 'no-target' };
  if (daysAhead > ON_TRACK_DAYS) return { ...base, outlook: 'ahead' };
  if (daysAhead < -ON_TRACK_DAYS) return { ...base, outlook: 'behind' };
  return { ...base, outlook: 'on-track' };
}

function spanText(days: number): string {
  if (days < 14) return `${days} ${days === 1 ? 'day' : 'days'}`;
  const weeks = Math.round(days / 7);
  return weeks < 9 ? `${weeks} weeks` : `${Math.round(days / 30)} months`;
}

/** Plain-language lines for a goal card. `fmt` formats a date the way the platform shows dates. */
export function describeProjection(p: GoalProjection, fmt: (d: ISODate) => string): { headline: string; detail: string; need: string | null } {
  const target = p.goal.targetDate;
  const weekly = (n: number) => `${formatPeso(n)} a week`;

  let need: string | null = null;
  if (p.outlook !== 'reached' && target && p.neededWeekly !== null && p.neededWeekly > 0) {
    need =
      p.outlook === 'overdue'
        ? `${formatPeso(p.remaining)} still to go.`
        : `To hit ${fmt(target)} you'd need ${weekly(p.neededWeekly)}${p.paceWeekly > 0 && p.extraWeekly ? `, ${formatPeso(p.extraWeekly)} more than you save now` : ''}.`;
  }

  switch (p.outlook) {
    case 'reached':
      return { headline: 'Goal reached', detail: 'You saved it all. Nice one!', need: null };
    case 'overdue':
      return {
        headline: 'Past your target date',
        detail: p.projectedOn ? `At your pace you'd finish ${fmt(p.projectedOn)}.` : 'Add a deposit to get it moving again.',
        need
      };
    case 'no-pace':
      return p.paceWeekly > 0
        ? { headline: 'Too slow to finish soon', detail: `At ${weekly(p.paceWeekly)} this would take over 10 years.`, need }
        : { headline: 'No deposits lately', detail: 'Deposit regularly and Finora will estimate when you will reach it.', need };
    case 'no-target':
      return { headline: `On pace for ${fmt(p.projectedOn!)}`, detail: `Saving ${weekly(p.paceWeekly)}. Set a target date to see if you're on time.`, need };
    case 'ahead':
      return { headline: `On pace for ${fmt(p.projectedOn!)}`, detail: `${spanText(p.daysAhead!)} ahead of your target date. Saving ${weekly(p.paceWeekly)}.`, need };
    case 'on-track':
      return { headline: `On pace for ${fmt(p.projectedOn!)}`, detail: `About on your target date. Saving ${weekly(p.paceWeekly)}.`, need };
    case 'behind':
      return { headline: `On pace for ${fmt(p.projectedOn!)}`, detail: `${spanText(-p.daysAhead!)} behind your target date. Saving ${weekly(p.paceWeekly)}.`, need };
  }
}

/* ---------- reports ---------- */

export interface CategorySlice {
  category: Category;
  amount: Centavos;
  /** Whole-number share, largest-remainder rounded so slices sum to 100. */
  pct: number;
}

export function spendingByCategory(transactions: Transaction[], from: ISODate, to: ISODate): CategorySlice[] {
  const totals = new Map<Category, number>();
  for (const t of transactions) {
    if (t.kind !== 'expense' || !inRange(t.occurredOn, from, to)) continue;
    totals.set(t.category, (totals.get(t.category) ?? 0) + t.amount);
  }
  const sum = [...totals.values()].reduce((a, b) => a + b, 0);
  if (sum === 0) return [];
  const slices = [...totals].map(([category, amount]) => {
    const exact = (amount / sum) * 100;
    return { category, amount, exact, pct: Math.floor(exact) };
  });
  let left = 100 - slices.reduce((s, r) => s + r.pct, 0);
  const byRemainder = [...slices].sort((a, b) => b.exact - b.pct - (a.exact - a.pct));
  for (const s of byRemainder) {
    if (left <= 0) break;
    s.pct += 1;
    left -= 1;
  }
  return slices
    .map(({ category, amount, pct }) => ({ category, amount, pct }))
    .sort((a, b) => b.amount - a.amount);
}

export function totals(transactions: Transaction[], from?: ISODate, to?: ISODate) {
  let income = 0;
  let expenses = 0;
  for (const t of transactions) {
    if (from && to && !inRange(t.occurredOn, from, to)) continue;
    if (t.kind === 'income') income += t.amount;
    else expenses += t.amount;
  }
  return { income, expenses, balance: income - expenses };
}

/** Percentage change vs. a previous figure, rounded; null when there is nothing to compare. */
export function changePct(current: Centavos, previous: Centavos): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}
