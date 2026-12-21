import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  activeBudgetAlerts,
  allowancePlan,
  budgetAlert,
  budgetStatus,
  changePct,
  crossedAlert,
  expenseAlerts,
  formatPeso,
  goalPace,
  kindOfCategory,
  owedByPerson,
  parseSplits,
  parsePeso,
  periodRange,
  safeToSpend,
  spendingByCategory,
  todayIn
} from '../src/finance.ts';
import type { Bill, Debt, Transaction, Wallet } from '../src/types.ts';

const wallets: Wallet[] = [
  { id: 'cash', name: 'Cash', kind: 'cash', balance: 107100, spendable: true },
  { id: 'gcash', name: 'GCash', kind: 'ewallet', balance: 70000, spendable: true },
  { id: 'bpi', name: 'BPI Savings', kind: 'bank', balance: 3849100, spendable: false }
];

const tx = (id: string, title: string, category: Transaction['category'], walletId: string, occurredOn: string, amount: number, kind: Transaction['kind'] = 'expense'): Transaction =>
  ({ id, title, category, walletId, occurredOn, amount, kind });

const transactions: Transaction[] = [
  tx('1', 'Iced coffee', 'Food', 'cash', '2026-10-31', 9500),
  tx('2', 'Lunch at canteen', 'Food', 'cash', '2026-10-31', 9500),
  tx('3', 'Grab ride home', 'Transportation', 'gcash', '2026-10-30', 18500),
  tx('4', 'Jeepney fare', 'Transportation', 'cash', '2026-10-29', 5200),
  tx('5', 'Weekly allowance', 'Allowance', 'gcash', '2026-10-26', 150000, 'income'),
  tx('6', 'Jeepney fare', 'Transportation', 'cash', '2026-10-25', 2600),
  tx('7', 'Lab manual', 'Education', 'gcash', '2026-10-25', 45000)
];

const bills: Bill[] = [{ id: 'b1', name: 'Phone load', amount: 9900, dueOn: '2026-11-01' }];

test('formatPeso matches the design copy', () => {
  assert.equal(formatPeso(74100), '₱741.00');
  assert.equal(formatPeso(3849100), '₱38,491.00');
  assert.equal(formatPeso(-9500), '−₱95.00');
  assert.equal(formatPeso(150000, { sign: true }), '+₱1,500.00');
  assert.equal(formatPeso(520700, { decimals: false }), '₱5,207');
  assert.throws(() => formatPeso(1.5));
});

test('parsePeso accepts typed amounts and rejects junk', () => {
  assert.equal(parsePeso('1,500.5'), 150050);
  assert.equal(parsePeso('₱ 95'), 9500);
  assert.equal(parsePeso('0.07'), 7);
  assert.equal(parsePeso('-5'), null);
  assert.equal(parsePeso('1.234'), null);
  assert.equal(parsePeso('abc'), null);
});

test('safe to spend reproduces the dashboard: ₱931 a day, ₱741 left', () => {
  const s = safeToSpend({ wallets, transactions, bills, today: '2026-10-31', nextAllowanceOn: '2026-11-02' });
  assert.equal(s.spendable, 177100);
  assert.equal(s.billsReserved, 9900);
  assert.equal(s.days, 2);
  assert.equal(s.spentToday, 19000);
  assert.equal(s.dailyAllowance, 93100);
  assert.equal(s.leftToday, 74100);
  assert.equal(Math.round(s.usedPct), 20);
});

test('safe to spend ignores savings wallets and bills after the allowance', () => {
  const later: Bill[] = [...bills, { id: 'b2', name: 'Rent', amount: 100000, dueOn: '2026-11-05' }];
  const s = safeToSpend({ wallets, transactions, bills: later, today: '2026-10-31', nextAllowanceOn: '2026-11-02' });
  assert.equal(s.billsReserved, 9900);
  assert.equal(s.bills.length, 1);
});

test('safe to spend never goes below zero per day and handles allowance today', () => {
  const broke: Wallet[] = [{ id: 'cash', name: 'Cash', kind: 'cash', balance: 1000, spendable: true }];
  // ₱10 left but a ₱99 bill due before the allowance: daily amount floors at zero.
  const s = safeToSpend({ wallets: broke, transactions: [], bills, today: '2026-10-31', nextAllowanceOn: '2026-11-02' });
  assert.equal(s.dailyAllowance, 0);
  assert.equal(s.leftToday, 0);
  // Allowance arriving today still counts as one day to cover.
  const t = safeToSpend({ wallets: broke, transactions: [], bills: [], today: '2026-10-31', nextAllowanceOn: '2026-10-31' });
  assert.equal(t.days, 1);
  assert.equal(t.dailyAllowance, 1000);
});

test('weekly budgets run Monday to Sunday', () => {
  assert.deepEqual(periodRange('weekly', '2026-10-31'), { start: '2026-10-26', end: '2026-11-01' });
  assert.deepEqual(periodRange('weekly', '2026-10-26'), { start: '2026-10-26', end: '2026-11-01' });
  assert.deepEqual(periodRange('monthly', '2026-02-10'), { start: '2026-02-01', end: '2026-02-28' });
});

test('budget status: transportation weekly is over (₱237 of ₱220)', () => {
  const b = budgetStatus({ id: 't', category: 'Transportation', period: 'weekly', limit: 22000 }, transactions, '2026-10-31');
  assert.equal(b.spent, 23700);
  assert.equal(b.state, 'over');
  assert.equal(b.remaining, -1700);
});

test('budget alerts fire once per threshold (80% and 100%)', () => {
  const b = budgetStatus({ id: 'f', category: 'Food', period: 'monthly', limit: 26000 }, transactions, '2026-10-31');
  assert.equal(b.spent, 19000); // 73%
  assert.equal(b.state, 'ok');
  assert.equal(crossedAlert(b, 1000), null); // 76.9%: no alert any more at 75
  assert.equal(crossedAlert(b, 2000), 80); // 80.8%
  assert.equal(crossedAlert(b, 7000), 100); // exactly the limit
  assert.equal(crossedAlert(b, 10000), 100); // jumps past both: reports the higher one
  assert.equal(crossedAlert(b, 100), null);
});

test('budget state changes exactly at 80%, 100% and just over', () => {
  const state = (spent: number) =>
    budgetStatus({ id: 'x', category: 'Food', period: 'monthly', limit: 10000 }, [tx('x', 'Meal', 'Food', 'cash', '2026-10-15', spent)], '2026-10-31').state;
  assert.equal(state(7999), 'ok'); // 79.99%
  assert.equal(state(8000), 'warning'); // exactly 80%
  assert.equal(state(9999), 'warning');
  assert.equal(state(10000), 'limit'); // exactly 100%
  assert.equal(state(10001), 'over');
});

test('budgetAlert describes each level and stays quiet under 80%', () => {
  const at = (spent: number, period: 'weekly' | 'monthly' = 'monthly') =>
    budgetAlert(budgetStatus({ id: 'x', category: 'Food', period, limit: 10000 }, [tx('x', 'Meal', 'Food', 'cash', '2026-10-30', spent)], '2026-10-31'));
  assert.equal(at(7900), null);
  const near = at(8500)!;
  assert.equal(near.kind, 'near');
  assert.equal(near.level, 80);
  assert.equal(near.title, 'Food budget at 85%');
  assert.equal(near.message, '₱85.00 of ₱100.00 used, ₱15.00 left this month.');
  assert.equal(at(8500, 'weekly')!.message, '₱85.00 of ₱100.00 used, ₱15.00 left this week.');
  assert.equal(at(9999)!.title, 'Food budget at 99%'); // never rounds up to 100%
  const full = at(10000)!;
  assert.equal(full.kind, 'limit');
  assert.equal(full.level, 100);
  assert.equal(full.title, 'Food budget limit reached');
  const over = at(11000)!;
  assert.equal(over.kind, 'over');
  assert.equal(over.message, '₱110.00 spent against a ₱100.00 monthly limit, ₱10.00 over.');
});

test('active alerts list the most serious first', () => {
  const rows = [
    budgetStatus({ id: 'a', category: 'Food', period: 'monthly', limit: 26000 }, transactions, '2026-10-31'), // 73%: no alert
    budgetStatus({ id: 'b', category: 'Transportation', period: 'weekly', limit: 22000 }, transactions, '2026-10-31'), // 107%: over
    budgetStatus({ id: 'c', category: 'Education', period: 'monthly', limit: 50000 }, transactions, '2026-10-31') // 90%: near
  ];
  const alerts = activeBudgetAlerts(rows);
  assert.deepEqual(alerts.map((a) => [a.status.budget.category, a.kind]), [['Transportation', 'over'], ['Education', 'near']]);
});

test('expense alerts: warns only when the new expense crosses a threshold in the current period', () => {
  const budgets = [
    { id: 'm', category: 'Food' as const, period: 'monthly' as const, limit: 26000 },
    { id: 'w', category: 'Food' as const, period: 'weekly' as const, limit: 20000 },
    { id: 'o', category: 'Education' as const, period: 'monthly' as const, limit: 1000 }
  ];
  const food = (amount: number, occurredOn = '2026-10-31') => expenseAlerts(budgets, transactions, { category: 'Food', amount, occurredOn }, '2026-10-31');
  // Food this month: ₱190 of ₱260 (73%). This week: ₱190 of ₱200 (95%).
  assert.deepEqual(food(500), []); // week 97.5%, month 75.4%: nothing newly crossed
  const week = food(1000); // week reaches exactly 100%; month is 76.9%
  assert.deepEqual(week.map((a) => [a.status.budget.id, a.kind]), [['w', 'limit']]);
  const both = food(2000); // week 105% (over), month 80.8% (near)
  assert.deepEqual(both.map((a) => [a.status.budget.id, a.kind]), [['w', 'over'], ['m', 'near']]);
  assert.deepEqual(food(2000, '2026-09-30'), []); // back-dated to last month: no effect on this period
  assert.deepEqual(expenseAlerts(budgets, transactions, { category: 'Transportation', amount: 99999, occurredOn: '2026-10-31' }, '2026-10-31'), []); // no budget for it
});

test('expense alerts do not repeat once a threshold is already passed', () => {
  const heavy = [...transactions, tx('h', 'Feast', 'Food', 'cash', '2026-10-31', 4000)]; // 23000 of 26000 = 88%
  const budgets = [{ id: 'm', category: 'Food' as const, period: 'monthly' as const, limit: 26000 }];
  assert.deepEqual(expenseAlerts(budgets, heavy, { category: 'Food', amount: 500, occurredOn: '2026-10-31' }, '2026-10-31'), []);
  assert.equal(expenseAlerts(budgets, heavy, { category: 'Food', amount: 3000, occurredOn: '2026-10-31' }, '2026-10-31')[0].kind, 'limit');
});

test('goal pace matches the savings screen', () => {
  const laptop = goalPace({ id: 'l', name: 'New laptop', target: 3500000, saved: 1800000, targetDate: '2027-03-30' }, '2026-10-31');
  assert.equal(laptop.daysLeft, 150);
  assert.equal(laptop.perWeek, 79333);
  const trip = goalPace({ id: 't', name: 'Baguio trip', target: 600000, saved: 420000, targetDate: '2026-11-05' }, '2026-10-31');
  assert.equal(trip.perWeek, 180000);
  const calc = goalPace({ id: 'c', name: 'Graphing calculator', target: 250000, saved: 250000, targetDate: null }, '2026-10-31');
  assert.equal(calc.reached, true);
  assert.equal(calc.perWeek, null);
});

test('category shares always add up to 100', () => {
  const slices = spendingByCategory(transactions, '2026-10-01', '2026-10-31');
  assert.equal(slices.reduce((s, x) => s + x.pct, 0), 100);
  assert.equal(slices[0].category, 'Education');
});

test('changePct and todayIn', () => {
  assert.equal(changePct(520700, 259500), 101);
  assert.equal(changePct(100, 0), null);
  assert.equal(todayIn('Asia/Manila', new Date('2026-10-31T17:30:00Z')), '2026-11-01');
});

const cashOnly = (balance: number): Wallet[] => [{ id: 'cash', name: 'Cash', kind: 'cash', balance, spendable: true }];
const spend = (day: string, amount: number, walletId = 'cash') => tx(`s-${day}-${walletId}`, 'Spend', 'Food', walletId, day, amount);

test('allowance planner: on track with the demo data', () => {
  const p = allowancePlan({ wallets, transactions, bills, today: '2026-10-31', nextAllowanceOn: '2026-11-02' });
  // History starts Oct 25, so 6 complete days (Oct 25-30) count: 18500 + 5200 + 2600 + 45000 = 71300.
  assert.equal(p.historyDays, 6);
  assert.equal(p.avgDailySpend, 11883);
  assert.equal(p.perDay, 93100); // matches Safe to spend today
  assert.equal(p.pool, 186200);
  assert.equal(p.status, 'on-track');
  assert.equal(p.runOutOn, null);
  assert.equal(p.projectedLeft, 186200 - 11883 * 2);
  assert.equal(p.paceDiff, 11883 - 93100);
});

test('allowance planner: tight when spending is near the daily amount', () => {
  // ₱1,000 for 5 days is ₱200 a day; spending ₱180 a day is 90% of it.
  const p = allowancePlan({ wallets: cashOnly(100000), transactions: [spend('2026-10-30', 18000)], bills: [], today: '2026-10-31', nextAllowanceOn: '2026-11-05' });
  assert.equal(p.perDay, 20000);
  assert.equal(p.avgDailySpend, 18000);
  assert.equal(p.status, 'tight');
  assert.equal(p.projectedLeft, 100000 - 18000 * 5);
});

test('allowance planner: says which day the money runs out', () => {
  const history = [spend('2026-10-28', 20000), spend('2026-10-29', 20000), spend('2026-10-30', 20000)];
  const p = allowancePlan({ wallets: cashOnly(30000), transactions: history, bills: [], today: '2026-10-31', nextAllowanceOn: '2026-11-05' });
  assert.equal(p.historyDays, 3);
  assert.equal(p.avgDailySpend, 20000);
  assert.equal(p.perDay, 6000);
  assert.equal(p.status, 'run-out');
  // ₱300 covers one full ₱200 day (Oct 31), so Nov 1 is the first day it falls short.
  assert.equal(p.runOutOn, '2026-11-01');
  assert.equal(p.daysShort, 4);
  assert.equal(p.projectedLeft, 30000 - 20000 * 5);
});

test('allowance planner: the money lasts exactly when usual spending equals the pool', () => {
  const p = allowancePlan({ wallets: cashOnly(100000), transactions: [spend('2026-10-30', 20000)], bills: [], today: '2026-10-31', nextAllowanceOn: '2026-11-05' });
  assert.equal(p.status, 'tight'); // 20000 x 5 days = 100000, not over
  assert.equal(p.runOutOn, null);
  assert.equal(p.projectedLeft, 0);
});

test('allowance planner: no history shows the daily amount without a verdict', () => {
  const p = allowancePlan({ wallets: cashOnly(60000), transactions: [], bills: [], today: '2026-10-31', nextAllowanceOn: '2026-11-03' });
  assert.equal(p.status, 'no-history');
  assert.equal(p.avgDailySpend, null);
  assert.equal(p.historyDays, 0);
  assert.equal(p.perDay, 20000);
  assert.equal(p.projectedLeft, null);
  // Only today's transactions: the day is unfinished, so there is still nothing to average.
  const t = allowancePlan({ wallets: cashOnly(60000), transactions: [spend('2026-10-31', 5000)], bills: [], today: '2026-10-31', nextAllowanceOn: '2026-11-03' });
  assert.equal(t.status, 'no-history');
});

test('allowance planner: bills that exceed your money mean running out today', () => {
  const p = allowancePlan({ wallets: cashOnly(1000), transactions: [], bills, today: '2026-10-31', nextAllowanceOn: '2026-11-02' });
  assert.equal(p.status, 'run-out');
  assert.equal(p.runOutOn, '2026-10-31');
  assert.equal(p.perDay, 0);
});

test('allowance planner: ignores savings wallets, income and spending that is not recent', () => {
  const history = [
    spend('2026-10-30', 500000, 'bpi'), // savings wallet: not daily spending
    tx('inc', 'Allowance', 'Allowance', 'cash', '2026-10-30', 150000, 'income'),
    spend('2026-10-01', 90000) // before the 14-day window
  ];
  const p = allowancePlan({ wallets, transactions: history, bills: [], today: '2026-10-31', nextAllowanceOn: '2026-11-02' });
  assert.equal(p.historyDays, 14); // history is longer than the window
  assert.equal(p.avgDailySpend, 0);
  assert.equal(p.status, 'on-track');
});

test('kindOfCategory tells income from expense categories', () => {
  assert.equal(kindOfCategory('Allowance'), 'income');
  assert.equal(kindOfCategory('Part-time Income'), 'income');
  assert.equal(kindOfCategory('Transportation'), 'expense');
  assert.equal(kindOfCategory('Others'), 'expense');
  assert.equal(kindOfCategory('Nonsense'), null);
});

const debt = (id: string, person: string, amount: number, expenseOn: string, settledOn: string | null = null): Debt =>
  ({ id, transactionId: `t-${id}`, person, amount, settledOn, expenseTitle: 'Samgyup', expenseOn });

test('parseSplits checks every row and the total', () => {
  const ok = parseSplits([{ person: ' Mia ', amount: '200' }, { person: 'Ben', amount: '150.50' }, { person: '', amount: '' }], 60000);
  assert.deepEqual(ok, { splits: [{ person: 'Mia', amount: 20000 }, { person: 'Ben', amount: 15050 }] });
  // paying the whole expense for others is allowed
  assert.deepEqual(parseSplits([{ person: 'Mia', amount: '600' }], 60000), { splits: [{ person: 'Mia', amount: 60000 }] });
  assert.deepEqual(parseSplits([{ person: 'Mia', amount: '600.01' }], 60000), { error: "That's ₱600.01 owed, more than the ₱600.00 you paid." });
  assert.deepEqual(parseSplits([], 60000), { error: 'Add who owes you and how much.' });
  assert.deepEqual(parseSplits([{ person: '', amount: '100' }], 60000), { error: 'Add a name for person 1.' });
  assert.deepEqual(parseSplits([{ person: 'Mia', amount: '' }], 60000), { error: 'Enter how much Mia owes, above ₱0.' });
  assert.deepEqual(parseSplits([{ person: 'Mia', amount: '0' }], 60000), { error: 'Enter how much Mia owes, above ₱0.' });
  assert.deepEqual(parseSplits([{ person: 'Mia', amount: 'abc' }], 60000), { error: 'Enter how much Mia owes, above ₱0.' });
  assert.match((parseSplits([{ person: 'x'.repeat(41), amount: '1' }], 60000) as { error: string }).error, /under 40 characters/);
  // inner spaces are tidied so "Mia   Cruz" is one name
  assert.deepEqual(parseSplits([{ person: 'Mia   Cruz', amount: '1' }], 60000), { splits: [{ person: 'Mia Cruz', amount: 100 }] });
});

test('owedByPerson totals open debts per person, merging spellings and skipping settled ones', () => {
  const list = owedByPerson([
    debt('1', 'Mia', 20000, '2026-10-29'),
    debt('2', 'Ben', 25000, '2026-10-29'),
    debt('3', 'mia ', 15000, '2026-10-20'),
    debt('4', 'Mia', 99999, '2026-10-01', '2026-10-05'), // already paid back
    debt('5', 'Zoe', 25000, '2026-10-30')
  ]);
  assert.deepEqual(list.map((p) => [p.person, p.total, p.debts.map((d) => d.id)]), [
    ['Mia', 35000, ['3', '1']], // newest spelling wins; oldest expense first
    ['Ben', 25000, ['2']],      // ties break alphabetically
    ['Zoe', 25000, ['5']]
  ]);
  assert.deepEqual(owedByPerson([]), []);
  assert.deepEqual(owedByPerson([debt('9', 'Mia', 100, '2026-10-01', '2026-10-02')]), []);
});
