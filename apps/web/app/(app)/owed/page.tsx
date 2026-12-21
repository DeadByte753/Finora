import type { Metadata } from 'next';
import Link from 'next/link';
import { formatPeso, owedByPerson } from '@finora/core';
import { formatDate, loadFinances } from '@/lib/data';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Empty, PageHeader } from '@/components/ui';
import { ActionForm, ConfirmButton } from '@/components/forms';
import { deleteDebt, settleDebts } from '../actions';

export const metadata: Metadata = { title: 'Who owes me' };

export default async function Owed() {
  const f = await loadFinances();
  const people = owedByPerson(f.debts);
  const total = people.reduce((s, p) => s + p.total, 0);
  const items = people.reduce((s, p) => s + p.debts.length, 0);
  const settled = f.debts.filter((d) => d.settledOn !== null).sort((a, b) => b.settledOn!.localeCompare(a.settledOn!));
  const defaultWallet = f.wallets.find((w) => w.spendable)?.id ?? f.wallets[0]?.id;

  return (
    <>
      <PageHeader title="Who owes me" sub="Money friends owe you for bills you paid. Mark it settled when they pay you back.">
        <ThemeToggle />
        <Link href="/transactions?new=expense#new" className="px-btn px-btn-primary">+ Add expense</Link>
      </PageHeader>

      {f.debtsError && (
        <div role="alert" className="border-2 border-line bg-over-bg p-4 text-over">
          Split bills aren&apos;t set up yet. Run the latest Supabase migration, <code>20261221000200_debts.sql</code>, then reload. ({f.debtsError})
        </div>
      )}

      <section className="stagger grid gap-5 sm:grid-cols-3">
        <div className="px-hero"><p className="text-[#B8C2D9]">Owed to you</p><p className="px-money mt-2 text-[22px]">{formatPeso(total)}</p></div>
        <div className="px-card"><p className="text-muted">People</p><p className="px-money mt-2 text-[22px]">{people.length}</p></div>
        <div className="px-card"><p className="text-muted">Open items</p><p className="px-money mt-2 text-[22px]">{items}</p></div>
      </section>

      {people.length === 0 ? (
        <Empty>
          Nobody owes you right now. When you pay for friends, tick &ldquo;I paid for others&rdquo; while adding the expense.{' '}
          <Link href="/transactions?new=expense#new" className="text-positive underline">Add an expense</Link>
        </Empty>
      ) : (
        <section className="stagger grid gap-5 lg:grid-cols-2">
          {people.map((p) => (
            <div key={p.person.toLowerCase()} className="px-card flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-[13px]">{p.person}</h2>
                  <p className="mt-1 text-muted">{p.debts.length} {p.debts.length === 1 ? 'item' : 'items'}</p>
                </div>
                <span className="px-money text-[16px]">{formatPeso(p.total)}</span>
              </div>

              <ActionForm key={p.debts.map((d) => d.id).join('|')} action={settleDebts} className="flex flex-col gap-3">
                {p.debts.map((d) => (
                  <div key={d.id} className="flex items-center gap-3 border-b-2 border-dashed border-track py-2">
                    <input type="checkbox" id={`debt-${d.id}`} name="debtId" value={d.id} defaultChecked className="h-5 w-5 flex-none accent-[#10B981]" />
                    <label htmlFor={`debt-${d.id}`} className="min-w-0 flex-1">
                      <span className="block truncate text-[20px]">{d.expenseTitle}</span>
                      <span className="text-muted">{formatDate(d.expenseOn)}</span>
                    </label>
                    <span className="px-money text-[11px]">{formatPeso(d.amount)}</span>
                    <ConfirmButton
                      action={deleteDebt.bind(null, d.id)}
                      label={`Remove ${p.person}'s share of ${d.expenseTitle}`}
                      className="min-h-[44px] text-over underline"
                      message={`Stop tracking ${p.person}'s ${formatPeso(d.amount)} for "${d.expenseTitle}"? Your wallets and the expense stay as they are.`}
                    >
                      Remove
                    </ConfirmButton>
                  </div>
                ))}
                {f.wallets.length === 0 ? (
                  <Empty>Add a wallet to record the money coming back.</Empty>
                ) : (
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="min-w-[180px] flex-1">
                      <label htmlFor={`wallet-${p.person}`} className="px-label">Paid into</label>
                      <select id={`wallet-${p.person}`} name="walletId" defaultValue={defaultWallet} className="px-input">
                        {f.wallets.map((w) => <option key={w.id} value={w.id}>{w.name} · {formatPeso(w.balance)}</option>)}
                      </select>
                    </div>
                    <button type="submit" className="px-btn px-btn-mint">Mark settled</button>
                  </div>
                )}
                <p className="text-muted">Ticked items are marked settled and recorded as one income in that wallet.</p>
              </ActionForm>
            </div>
          ))}
        </section>
      )}

      {settled.length > 0 && (
        <details className="px-card">
          <summary className="cursor-pointer text-[13px]">Paid back ({settled.length})</summary>
          <div className="mt-3">
            {settled.slice(0, 30).map((d) => (
              <div key={d.id} className="flex items-center gap-3 border-b-2 border-dashed border-track py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{d.person} · {d.expenseTitle}</span>
                  <span className="text-muted">Paid back {formatDate(d.settledOn!)}</span>
                </span>
                <span className="px-money text-[11px] text-positive">{formatPeso(d.amount)}</span>
              </div>
            ))}
          </div>
        </details>
      )}
    </>
  );
}
