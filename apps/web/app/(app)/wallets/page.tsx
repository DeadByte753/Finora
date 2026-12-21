import type { Metadata } from 'next';
import Link from 'next/link';
import { formatPeso, periodRange, signed } from '@finora/core';
import { formatDate, loadFinances } from '@/lib/data';
import { CountUp } from '@/components/CountUp';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Empty, PageHeader } from '@/components/ui';
import { ActionButton, ActionForm, ConfirmButton } from '@/components/forms';
import { addWallet, deleteTransfer, deleteWallet, moveMoney, setSpendable, updateTransfer, updateWallet } from '../actions';

export const metadata: Metadata = { title: 'Wallets' };

const KIND_LABEL = { cash: 'Cash', ewallet: 'E-wallet', bank: 'Bank account' } as const;

export default async function Wallets({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const f = await loadFinances();
  const editingWallet = f.wallets.find((w) => w.id === sp.edit);
  const editingTransfer = f.transfers.find((t) => t.id === sp.transfer);
  const total = f.wallets.reduce((s, w) => s + w.balance, 0);
  const spendable = f.wallets.filter((w) => w.spendable).reduce((s, w) => s + w.balance, 0);
  const opening = f.wallets.reduce((s, w) => s + w.openingBalance, 0);
  const month = periodRange('monthly', f.today);
  const name = new Map(f.wallets.map((w) => [w.id, w.name]));

  return (
    <>
      <PageHeader title="Wallets" sub="Where your money is right now: cash, e-wallets and bank accounts.">
        <ThemeToggle />
      </PageHeader>

      <section className="stagger grid gap-5 sm:grid-cols-2">
        <div className="px-hero">
          <p className="text-[#B8C2D9]">Total in wallets</p>
          <CountUp value={total} className="mt-2 block text-[24px]" />
          {opening > 0 && <p className="mt-2 text-[#B8C2D9]">Includes {formatPeso(opening)} you had before Finora</p>}
        </div>
        <div className="px-card">
          <p className="text-muted">Spendable now</p>
          <p className="px-money mt-2 text-[24px] text-positive">{formatPeso(spendable)}</p>
          <p className="mt-2 text-muted">Counted in Safe to spend today</p>
        </div>
      </section>

      {editingWallet && (
        <section id="edit-wallet" className="px-card">
          <h2 className="mb-4 text-[13px]">Edit {editingWallet.name}</h2>
          <ActionForm key={`${editingWallet.id}|${editingWallet.name}|${editingWallet.kind}|${editingWallet.spendable}`} action={updateWallet} className="grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="id" value={editingWallet.id} />
            <div>
              <label htmlFor="edit-name" className="px-label">Name</label>
              <input id="edit-name" name="name" required maxLength={40} defaultValue={editingWallet.name} className="px-input" />
            </div>
            <div>
              <label htmlFor="edit-kind" className="px-label">Type</label>
              <select id="edit-kind" name="kind" defaultValue={editingWallet.kind} className="px-input">
                <option value="cash">Cash</option>
                <option value="ewallet">E-wallet</option>
                <option value="bank">Bank account</option>
              </select>
            </div>
            <label className="flex min-h-[44px] items-center gap-3 sm:col-span-2">
              <input type="checkbox" name="spendable" defaultChecked={editingWallet.spendable} className="h-5 w-5 accent-[#10B981]" />
              Use for daily spending
            </label>
            <div className="flex flex-wrap gap-3 sm:col-span-2">
              <button type="submit" className="px-btn px-btn-primary">Save changes</button>
              <Link href="/wallets" className="px-btn">Close</Link>
            </div>
          </ActionForm>
        </section>
      )}

      {editingTransfer && (
        <section id="edit-transfer" className="px-card">
          <h2 className="mb-1 text-[13px]">Edit transfer</h2>
          <p className="mb-4 text-muted">{name.get(editingTransfer.from)} → {name.get(editingTransfer.to)} · {formatDate(editingTransfer.occurredOn)}. Wallet balances adjust to the new amount.</p>
          <ActionForm key={`${editingTransfer.id}|${editingTransfer.amount}|${editingTransfer.note ?? ''}`} action={updateTransfer} className="grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="id" value={editingTransfer.id} />
            <div>
              <label htmlFor="edit-t-amount" className="px-label">Amount (₱)</label>
              <input id="edit-t-amount" name="amount" required inputMode="decimal" defaultValue={(editingTransfer.amount / 100).toFixed(2)} className="px-input" />
            </div>
            <div>
              <label htmlFor="edit-t-note" className="px-label">Note</label>
              <input id="edit-t-note" name="note" maxLength={120} defaultValue={editingTransfer.note ?? ''} className="px-input" />
            </div>
            <div className="flex flex-wrap gap-3 sm:col-span-2">
              <button type="submit" className="px-btn px-btn-primary">Save changes</button>
              <Link href="/wallets" className="px-btn">Close</Link>
            </div>
          </ActionForm>
        </section>
      )}

      <section aria-label="Your wallets" className="stagger grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {f.wallets.map((w) => {
          const tx = f.transactions.filter((t) => t.walletId === w.id && t.occurredOn >= month.start && t.occurredOn <= month.end);
          const inflow = tx.filter((t) => t.kind === 'income').reduce((s, t) => s + t.amount, 0);
          const outflow = tx.filter((t) => t.kind === 'expense').reduce((s, t) => s - signed(t), 0);
          return (
            <div key={w.id} className="px-card flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center border-2 border-line bg-ok-bg font-pixel text-[12px] text-positive">{w.name[0]}</span>
                <span className="flex-1"><span className="block text-[22px]">{w.name}</span><span className="text-muted">{KIND_LABEL[w.kind]}</span></span>
              </div>
              <p className="px-money text-[18px]">{formatPeso(w.balance)}</p>
              <p className="text-muted">
                This month <span className="text-positive">{formatPeso(inflow, { sign: true })}</span> · <span className="text-ink">{formatPeso(-outflow)}</span>
              </p>
              <ActionButton action={setSpendable.bind(null, w.id, !w.spendable)} className="px-btn">
                {w.spendable ? 'Used for daily spending ✓' : 'Not for spending · turn on'}
              </ActionButton>
              <div className="flex flex-wrap items-center gap-3">
                <Link href={`/wallets?edit=${w.id}#edit-wallet`} aria-label={`Edit ${w.name}`} className="inline-flex min-h-[44px] items-center text-positive underline">Edit</Link>
                <ConfirmButton
                  action={deleteWallet.bind(null, w.id)}
                  label={`Delete ${w.name}`}
                  className="min-h-[44px] text-over underline"
                  message={`Delete "${w.name}"? This also permanently deletes its ${f.transactions.filter((t) => t.walletId === w.id).length} transaction(s) and every transfer in or out of it. The other wallet in each transfer gets its money back. This can't be undone.`}
                >
                  Delete
                </ConfirmButton>
              </div>
            </div>
          );
        })}
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        <div className="px-card">
          <h2 className="mb-4 text-[13px]">Add a wallet</h2>
          <ActionForm action={addWallet} className="grid gap-4">
            <div>
              <label htmlFor="name" className="px-label">Name</label>
              <input id="name" name="name" required maxLength={40} placeholder="Maya" className="px-input" />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="kind" className="px-label">Type</label>
                <select id="kind" name="kind" className="px-input">
                  <option value="cash">Cash</option>
                  <option value="ewallet">E-wallet</option>
                  <option value="bank">Bank account</option>
                </select>
              </div>
              <div>
                <label htmlFor="opening" className="px-label">Current balance (₱)</label>
                <input id="opening" name="opening" inputMode="decimal" placeholder="0.00" className="px-input" />
              </div>
            </div>
            <label className="flex min-h-[44px] items-center gap-3">
              <input type="checkbox" name="spendable" defaultChecked className="h-5 w-5 accent-[#10B981]" />
              Use for daily spending
            </label>
            <button type="submit" className="px-btn px-btn-primary">Add wallet</button>
          </ActionForm>
        </div>

        <div id="move" className="px-card">
          <h2 className="mb-4 text-[13px]">Move money</h2>
          {f.wallets.length < 2 ? (
            <Empty>Add at least two wallets to move money between them.</Empty>
          ) : (
            <ActionForm action={moveMoney} className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="from" className="px-label">From</label>
                  <select id="from" name="from" className="px-input">{f.wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
                </div>
                <div>
                  <label htmlFor="to" className="px-label">To</label>
                  <select id="to" name="to" defaultValue={f.wallets[1]?.id} className="px-input">{f.wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="move-amount" className="px-label">Amount (₱)</label>
                  <input id="move-amount" name="amount" required inputMode="decimal" className="px-input" />
                </div>
                <div>
                  <label htmlFor="move-note" className="px-label">Note</label>
                  <input id="move-note" name="note" placeholder="Cash-out at 7-Eleven" className="px-input" />
                </div>
              </div>
              <button type="submit" className="px-btn px-btn-primary">Move money</button>
            </ActionForm>
          )}
          <h3 className="mb-2 mt-6 text-[11px]">Recent transfers</h3>
          {f.transfers.length === 0 ? <p className="text-muted">None yet.</p> : f.transfers.slice(0, 6).map((t) => (
            <div key={t.id} className="flex items-center gap-3 border-b-2 border-dashed border-track py-2">
              <span className="flex-1"><span className="block">{name.get(t.from)} → {name.get(t.to)}</span><span className="text-muted">{formatDate(t.occurredOn)}{t.note ? ` · ${t.note}` : ''}</span></span>
              <span className="px-money text-[11px]">{formatPeso(t.amount)}</span>
              <Link href={`/wallets?transfer=${t.id}#edit-transfer`} aria-label={`Edit transfer ${name.get(t.from)} to ${name.get(t.to)}`} className="inline-flex min-h-[44px] items-center text-positive underline">Edit</Link>
              <ConfirmButton
                action={deleteTransfer.bind(null, t.id)}
                label={`Delete transfer ${name.get(t.from)} to ${name.get(t.to)}`}
                className="min-h-[44px] text-over underline"
                message={`Delete this ${formatPeso(t.amount)} transfer from ${name.get(t.from)} to ${name.get(t.to)}? The money goes back to ${name.get(t.from)}.`}
              >
                Delete
              </ConfirmButton>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
