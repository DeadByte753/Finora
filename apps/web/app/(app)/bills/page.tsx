import type { Metadata } from 'next';
import { addDays, formatPeso } from '@finora/core';
import { formatDate, loadFinances } from '@/lib/data';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Empty, PageHeader } from '@/components/ui';
import { ActionButton, ActionForm } from '@/components/forms';
import { addBill, deleteBill, markBillPaid } from '../actions';

export const metadata: Metadata = { title: 'Bills' };

export default async function Bills() {
  const f = await loadFinances();
  const total = f.bills.reduce((s, b) => s + b.amount, 0);
  const overdue = f.bills.filter((b) => b.dueOn < f.today);
  const soon = f.bills.filter((b) => b.dueOn >= f.today && b.dueOn <= addDays(f.today, 7));

  return (
    <>
      <PageHeader title="Bills" sub="Upcoming payments. Finora sets them aside before working out what you can spend today.">
        <ThemeToggle />
      </PageHeader>

      <section className="stagger grid gap-5 sm:grid-cols-3">
        <div className="px-card"><p className="text-muted">Unpaid bills</p><p className="px-money mt-2 text-[17px]">{f.bills.length}</p></div>
        <div className="px-card"><p className="text-muted">Total to pay</p><p className="px-money mt-2 text-[17px]">{formatPeso(total)}</p></div>
        <div className={`px-card ${overdue.length ? 'bg-over-bg' : ''}`}>
          <p className={overdue.length ? 'text-over' : 'text-muted'}>{overdue.length ? 'Overdue' : 'Due in 7 days'}</p>
          <p className={`px-money mt-2 text-[17px] ${overdue.length ? 'text-over' : ''}`}>{overdue.length || soon.length}</p>
        </div>
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        <div className="px-card">
          <h2 className="mb-4 text-[13px]">Add a bill</h2>
          <ActionForm action={addBill} className="grid gap-4">
            <div>
              <label htmlFor="bill-name" className="px-label">Name</label>
              <input id="bill-name" name="name" required maxLength={60} placeholder="Phone load" className="px-input" />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="bill-amount" className="px-label">Amount (₱)</label>
                <input id="bill-amount" name="amount" required inputMode="decimal" placeholder="99.00" className="px-input" />
              </div>
              <div>
                <label htmlFor="bill-due" className="px-label">Due date</label>
                <input id="bill-due" name="dueOn" type="date" required defaultValue={f.today} className="px-input" />
              </div>
            </div>
            <button type="submit" className="px-btn px-btn-primary">Add bill</button>
          </ActionForm>
        </div>

        <div className="px-card">
          <h2 className="mb-4 text-[13px]">Upcoming</h2>
          {f.bills.length === 0 ? (
            <Empty>No bills yet. Add one and Finora will reserve it from your daily budget.</Empty>
          ) : (
            f.bills.map((b) => {
              const late = b.dueOn < f.today;
              return (
                <div key={b.id} className="border-b-2 border-dashed border-track py-3">
                  <div className="flex items-center gap-3">
                    <span className="flex-1">
                      <span className="block text-[20px]">{b.name}</span>
                      <span className={late ? 'text-over' : 'text-muted'}>{late ? 'Overdue · ' : 'Due '}{formatDate(b.dueOn)}</span>
                    </span>
                    <span className="px-money text-[11px]">{formatPeso(b.amount)}</span>
                    <ActionButton action={deleteBill.bind(null, b.id)} label={`Delete ${b.name}`}>Delete</ActionButton>
                  </div>
                  {f.wallets.length > 0 && (
                    <ActionForm action={markBillPaid} className="mt-2 flex flex-wrap items-end gap-2">
                      <input type="hidden" name="billId" value={b.id} />
                      <label htmlFor={`pay-${b.id}`} className="sr-only">Pay {b.name} from</label>
                      <select id={`pay-${b.id}`} name="walletId" defaultValue={f.wallets.find((w) => w.spendable)?.id ?? f.wallets[0].id} className="px-input flex-1">
                        {f.wallets.map((w) => <option key={w.id} value={w.id}>{w.name} · {formatPeso(w.balance)}</option>)}
                      </select>
                      <button type="submit" className="px-btn px-btn-mint">Mark paid</button>
                    </ActionForm>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>
    </>
  );
}
