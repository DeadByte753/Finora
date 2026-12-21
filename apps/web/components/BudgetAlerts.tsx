import Link from 'next/link';
import type { BudgetAlert } from '@finora/core';

/** Banner for budgets at 80% or more of their limit this week or month. */
export function BudgetAlerts({ alerts }: { alerts: BudgetAlert[] }) {
  if (alerts.length === 0) return null;
  return (
    <section aria-label="Budget alerts" className="flex flex-col gap-3">
      {alerts.map((a) => (
        <div
          key={a.status.budget.id}
          role={a.kind === 'near' ? 'status' : 'alert'}
          className={`flex flex-wrap items-center justify-between gap-3 border-2 border-line p-4 ${a.kind === 'near' ? 'bg-warn-bg text-warn' : 'bg-over-bg text-over'}`}
        >
          <div>
            <p className="font-bold">{a.kind === 'near' ? '⚠ ' : '⛔ '}{a.title}</p>
            <p className="text-ink">{a.message}</p>
          </div>
          <Link href="/budgets" className="px-btn">View budgets</Link>
        </div>
      ))}
    </section>
  );
}
