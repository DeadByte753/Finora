import type { Metadata } from 'next';
import Link from 'next/link';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, formatPeso, type Frequency } from '@finora/core';
import { formatDate, loadFinances } from '@/lib/data';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Empty, PageHeader } from '@/components/ui';
import { ActionButton, ActionForm, ConfirmButton } from '@/components/forms';
import { addRecurring, deleteRecurring, setRecurringActive } from '../actions';

export const metadata: Metadata = { title: 'Recurring' };

const EVERY: Record<Frequency, string> = { daily: 'Every day', weekly: 'Every week', monthly: 'Every month' };

export default async function Recurring() {
  const f = await loadFinances();
  const wallet = new Map(f.wallets.map((w) => [w.id, w.name]));
  const running = f.recurring.filter((r) => r.active);
  const monthly = (r: (typeof f.recurring)[number]) => (r.frequency === 'daily' ? r.amount * 30 : r.frequency === 'weekly' ? Math.round((r.amount * 52) / 12) : r.amount);
  const incoming = running.filter((r) => r.kind === 'income').reduce((s, r) => s + monthly(r), 0);
  const outgoing = running.filter((r) => r.kind === 'expense').reduce((s, r) => s + monthly(r), 0);

  return (
    <>
      <PageHeader title="Recurring" sub="Things that repeat, like your weekly allowance, daily fare or a monthly subscription. Finora adds each one on its date.">
        <ThemeToggle />
      </PageHeader>

      {f.recurringError && (
        <div role="alert" className="border-2 border-line bg-over-bg p-4 text-over">
          Recurring transactions aren&apos;t set up yet. Run the latest Supabase migration, <code>20261221000100_recurring_rules.sql</code>, then reload. ({f.recurringError})
        </div>
      )}

      <section className="stagger grid gap-5 sm:grid-cols-3">
        <div className="px-card"><p className="text-muted">Active rules</p><p className="px-money mt-2 text-[17px]">{running.length}</p></div>
        <div className="px-card"><p className="text-muted">About in, per month</p><p className="px-money mt-2 text-[17px] text-positive">{formatPeso(incoming)}</p></div>
        <div className="px-card"><p className="text-muted">About out, per month</p><p className="px-money mt-2 text-[17px]">{formatPeso(outgoing)}</p></div>
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        <div className="px-card">
          <h2 className="mb-4 text-[13px]">Add a recurring transaction</h2>
          {f.wallets.length === 0 ? (
            <Empty>Add a wallet first. <Link href="/wallets" className="text-positive underline">Go to Wallets</Link></Empty>
          ) : (
            <ActionForm action={addRecurring} className="grid gap-4">
              <div>
                <label htmlFor="r-title" className="px-label">What is it?</label>
                <input id="r-title" name="title" required maxLength={80} placeholder="Weekly allowance, Jeepney fare, Spotify…" className="px-input" />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="r-amount" className="px-label">Amount (₱)</label>
                  <input id="r-amount" name="amount" required inputMode="decimal" placeholder="1,500.00" className="px-input" />
                </div>
                <div>
                  <label htmlFor="r-category" className="px-label">Category</label>
                  <select id="r-category" name="category" className="px-input">
                    <optgroup label="Income">{INCOME_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</optgroup>
                    <optgroup label="Expense">{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</optgroup>
                  </select>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="r-wallet" className="px-label">Wallet</label>
                  <select id="r-wallet" name="walletId" className="px-input">{f.wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
                </div>
                <div>
                  <label htmlFor="r-frequency" className="px-label">Repeats</label>
                  <select id="r-frequency" name="frequency" defaultValue="weekly" className="px-input">
                    <option value="daily">Every day</option>
                    <option value="weekly">Every week</option>
                    <option value="monthly">Every month</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="r-start" className="px-label">First date</label>
                  <input id="r-start" name="startOn" type="date" required defaultValue={f.today} min={f.today} className="px-input" />
                </div>
              </div>
              <p className="text-muted">Starting today adds the first one right away. Monthly rules that start on the 29th–31st run on the last day of shorter months.</p>
              <button type="submit" disabled={!!f.recurringError} className="px-btn px-btn-primary">Save recurring</button>
            </ActionForm>
          )}
        </div>

        <div className="px-card">
          <h2 className="mb-4 text-[13px]">Your recurring transactions</h2>
          {f.recurring.length === 0 ? (
            <Empty>Nothing repeating yet. Add your allowance or daily fare so you don&apos;t have to log it every time.</Empty>
          ) : (
            f.recurring.map((r) => (
              <div key={r.id} className={`border-b-2 border-dashed border-track py-3 ${r.active ? '' : 'opacity-70'}`}>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="min-w-[160px] flex-1">
                    <span className="block text-[20px]">{r.title}{!r.active && <span className="text-muted"> · paused</span>}</span>
                    <span className="text-muted">
                      {EVERY[r.frequency]} · {r.category} · {wallet.get(r.walletId) ?? 'Unknown wallet'}
                    </span>
                    <span className="block text-muted">
                      {r.active ? `Next: ${formatDate(r.nextRunOn, { weekday: 'short', month: 'short', day: 'numeric' })}` : 'Not running'}
                    </span>
                  </span>
                  <span className={`px-money text-[11px] ${r.kind === 'income' ? 'text-positive' : ''}`}>
                    {formatPeso(r.kind === 'income' ? r.amount : -r.amount, { sign: true })}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-3">
                  <ActionButton action={setRecurringActive.bind(null, r.id, !r.active)} label={`${r.active ? 'Pause' : 'Resume'} ${r.title}`} className="min-h-[44px] text-positive underline">
                    {r.active ? 'Pause' : 'Resume'}
                  </ActionButton>
                  <ConfirmButton
                    action={deleteRecurring.bind(null, r.id)}
                    label={`Delete ${r.title}`}
                    className="min-h-[44px] text-over underline"
                    message={`Delete "${r.title}"? It stops repeating. Transactions it already added stay in your history.`}
                  >
                    Delete
                  </ConfirmButton>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </>
  );
}
