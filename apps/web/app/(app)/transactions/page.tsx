import type { Metadata } from 'next';
import Link from 'next/link';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, formatPeso, hasFilters, normalizeFilters, totals } from '@finora/core';
import { formatDate, loadFinances, searchTransactions } from '@/lib/data';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Empty, PageHeader } from '@/components/ui';
import { ActionButton, ActionForm } from '@/components/forms';
import { SplitFields } from '@/components/SplitFields';
import { addTransaction, deleteTransaction, updateTransaction } from '../actions';

export const metadata: Metadata = { title: 'Transactions' };

const PAGE = 20;

export default async function Transactions({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const f = await loadFinances();
  const filters = normalizeFilters(
    { q: sp.q, kind: sp.type, category: sp.category, walletId: sp.wallet, from: sp.from, to: sp.to },
    f.wallets.map((w) => w.id)
  );
  const active = hasFilters(filters);
  const result = await searchTransactions(filters, Math.max(1, Number(sp.page) || 1), PAGE);
  const { rows: shown, count, page, pages } = result;
  const newKind = sp.new === 'income' ? 'income' : 'expense';
  const walletName = new Map(f.wallets.map((w) => [w.id, w.name]));
  const all = totals(f.transactions);
  const editing = f.transactions.find((t) => t.id === sp.edit) ?? shown.find((t) => t.id === sp.edit);

  /** Link that keeps the current filters (so they survive refresh and paging) and applies `patch`. */
  const link = (patch: Record<string, string | number | null> = {}) => {
    const base: Record<string, string | null> = {
      q: filters.q || null,
      type: filters.kind,
      category: filters.category,
      wallet: filters.walletId,
      from: filters.from,
      to: filters.to
    };
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...base, ...patch })) if (v !== null && v !== '') p.set(k, String(v));
    const qs = p.toString();
    return qs ? `/transactions?${qs}` : '/transactions';
  };
  const editHref = (id: string) => `${link({ edit: id })}#edit`;

  return (
    <>
      <PageHeader title="Transactions" sub="Every peso in and out, in one place.">
        <ThemeToggle />
      </PageHeader>

      <section className="stagger grid gap-5 sm:grid-cols-3">
        <div className="px-card"><p className="text-muted">Total income</p><p className="px-money mt-2 text-[17px] text-positive">{formatPeso(all.income)}</p></div>
        <div className="px-card"><p className="text-muted">Total expenses</p><p className="px-money mt-2 text-[17px]">{formatPeso(all.expenses)}</p></div>
        <div className="px-card"><p className="text-muted">Remaining balance</p><p className="px-money mt-2 text-[17px]">{formatPeso(all.balance)}</p></div>
      </section>

      {editing && (
        <section id="edit" className="px-card">
          <h2 className="mb-4 text-[13px]">Edit {editing.kind === 'income' ? 'income' : 'expense'}</h2>
          <ActionForm
            key={`${editing.id}|${editing.title}|${editing.amount}|${editing.category}|${editing.walletId}|${editing.occurredOn}|${editing.note ?? ''}`}
            action={updateTransaction}
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          >
            <input type="hidden" name="id" value={editing.id} />
            <input type="hidden" name="kind" value={editing.kind} />
            <div>
              <label htmlFor="edit-title" className="px-label">What was it?</label>
              <input id="edit-title" name="title" required maxLength={80} defaultValue={editing.title} className="px-input" />
            </div>
            <div>
              <label htmlFor="edit-amount" className="px-label">Amount (₱)</label>
              <input id="edit-amount" name="amount" required inputMode="decimal" defaultValue={(editing.amount / 100).toFixed(2)} className="px-input" />
            </div>
            <div>
              <label htmlFor="edit-category" className="px-label">Category</label>
              <select id="edit-category" name="category" defaultValue={editing.category} className="px-input">
                {(editing.kind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="edit-walletId" className="px-label">Wallet</label>
              <select id="edit-walletId" name="walletId" defaultValue={editing.walletId} className="px-input">
                {f.wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="edit-occurredOn" className="px-label">Date</label>
              <input id="edit-occurredOn" name="occurredOn" type="date" defaultValue={editing.occurredOn} required className="px-input" />
            </div>
            <div>
              <label htmlFor="edit-note" className="px-label">Note (optional)</label>
              <input id="edit-note" name="note" maxLength={120} defaultValue={editing.note ?? ''} className="px-input" />
            </div>
            <div className="flex flex-wrap gap-3 sm:col-span-2 lg:col-span-3">
              <button type="submit" className="px-btn px-btn-primary">Save changes</button>
              <Link href={link({})} className="px-btn">Close</Link>
            </div>
          </ActionForm>
        </section>
      )}

      <section id="new" className="px-card">
        <h2 className="mb-4 text-[13px]">{newKind === 'income' ? 'Add income' : 'Add expense'}</h2>
        {f.wallets.length === 0 ? (
          <Empty>Add a wallet first, then record transactions. <Link href="/wallets" className="text-positive underline">Go to Wallets</Link></Empty>
        ) : (
          <ActionForm action={addTransaction} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <input type="hidden" name="kind" value={newKind} />
            <div>
              <label htmlFor="title" className="px-label">What was it?</label>
              <input id="title" name="title" required maxLength={80} placeholder={newKind === 'income' ? 'Weekly allowance' : 'Lunch at canteen'} className="px-input" />
            </div>
            <div>
              <label htmlFor="amount" className="px-label">Amount (₱)</label>
              <input id="amount" name="amount" required inputMode="decimal" placeholder="95.00" className="px-input" />
            </div>
            <div>
              <label htmlFor="category" className="px-label">Category</label>
              <select id="category" name="category" className="px-input">
                {(newKind === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="walletId" className="px-label">Wallet</label>
              <select id="walletId" name="walletId" className="px-input">
                {f.wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="occurredOn" className="px-label">Date</label>
              <input id="occurredOn" name="occurredOn" type="date" defaultValue={f.today} max={f.today} required className="px-input" />
            </div>
            <div>
              <label htmlFor="note" className="px-label">Note (optional)</label>
              <input id="note" name="note" maxLength={120} className="px-input" />
            </div>
            {newKind === 'expense' && <SplitFields />}
            <div className="flex flex-wrap gap-3 sm:col-span-2 lg:col-span-3">
              <button type="submit" className="px-btn px-btn-primary">{newKind === 'income' ? 'Add income' : 'Add expense'}</button>
              <Link href={`/transactions?new=${newKind === 'income' ? 'expense' : 'income'}#new`} className="px-btn">
                Switch to {newKind === 'income' ? 'expense' : 'income'}
              </Link>
            </div>
          </ActionForm>
        )}
      </section>

      <section className="px-card flex flex-col gap-4">
        <form action="/transactions" method="get" aria-label="Search and filter transactions" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2 lg:col-span-3">
            <label htmlFor="q" className="px-label">Search title or note</label>
            <input id="q" name="q" type="search" defaultValue={filters.q} maxLength={80} placeholder="Search transactions" className="px-input" />
          </div>
          <div>
            <label htmlFor="f-type" className="px-label">Type</label>
            <select id="f-type" name="type" defaultValue={filters.kind ?? ''} className="px-input">
              <option value="">All</option>
              <option value="income">Income</option>
              <option value="expense">Expense</option>
            </select>
          </div>
          <div>
            <label htmlFor="f-category" className="px-label">Category</label>
            <select id="f-category" name="category" defaultValue={filters.category ?? ''} className="px-input">
              <option value="">All categories</option>
              <optgroup label="Expenses">{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</optgroup>
              <optgroup label="Income">{INCOME_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</optgroup>
            </select>
          </div>
          <div>
            <label htmlFor="f-wallet" className="px-label">Wallet</label>
            <select id="f-wallet" name="wallet" defaultValue={filters.walletId ?? ''} className="px-input">
              <option value="">All wallets</option>
              {f.wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="f-from" className="px-label">From date</label>
            <input id="f-from" name="from" type="date" defaultValue={filters.from ?? ''} className="px-input" />
          </div>
          <div>
            <label htmlFor="f-to" className="px-label">To date</label>
            <input id="f-to" name="to" type="date" defaultValue={filters.to ?? ''} className="px-input" />
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <button type="submit" className="px-btn px-btn-primary">Apply filters</button>
            {active && <Link href="/transactions" className="px-btn">Clear</Link>}
          </div>
        </form>

        <p aria-live="polite" className="text-muted">
          {active ? `${count} ${count === 1 ? 'match' : 'matches'}` : `${count} ${count === 1 ? 'transaction' : 'transactions'}`}
        </p>

        {shown.length === 0 ? (
          <Empty>{active ? 'No transactions match these filters.' : 'No transactions yet.'}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse">
              <thead>
                <tr className="text-left text-muted">
                  <th className="border-b-[3px] border-line p-3 font-normal">Transaction</th>
                  <th className="border-b-[3px] border-line p-3 font-normal">Category</th>
                  <th className="border-b-[3px] border-line p-3 font-normal">Wallet</th>
                  <th className="border-b-[3px] border-line p-3 font-normal">Date</th>
                  <th className="border-b-[3px] border-line p-3 text-right font-normal">Amount</th>
                  <th className="border-b-[3px] border-line p-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="stagger">
                {shown.map((t) => (
                  <tr key={t.id} className="hover:bg-ok-bg">
                    <td className="border-b-2 border-dashed border-track p-3"><span className="block text-[21px]">{t.title}</span>{t.note && <span className="text-muted">{t.note}</span>}</td>
                    <td className="border-b-2 border-dashed border-track p-3">{t.category}</td>
                    <td className="border-b-2 border-dashed border-track p-3">{walletName.get(t.walletId)}</td>
                    <td className="whitespace-nowrap border-b-2 border-dashed border-track p-3">{formatDate(t.occurredOn)}</td>
                    <td className={`px-money border-b-2 border-dashed border-track p-3 text-right text-[12px] ${t.kind === 'income' ? 'text-positive' : ''}`}>
                      {formatPeso(t.kind === 'income' ? t.amount : -t.amount, { sign: true })}
                    </td>
                    <td className="whitespace-nowrap border-b-2 border-dashed border-track p-3 text-right">
                      <Link href={editHref(t.id)} aria-label={`Edit ${t.title}`} className="inline-flex min-h-[44px] items-center px-2 text-positive underline">
                        Edit
                      </Link>
                      <ActionButton action={deleteTransaction.bind(null, t.id)} label={`Delete ${t.title}`} className="min-h-[44px] px-2 text-over underline">
                        Delete
                      </ActionButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 text-muted">
          <span>Page {page} of {pages}</span>
          <span className="flex gap-2">
            {page > 1 && <Link href={link({ page: page - 1 })} className="px-btn">Previous</Link>}
            {page < pages && <Link href={link({ page: page + 1 })} className="px-btn">Next</Link>}
          </span>
        </div>
      </section>
    </>
  );
}
