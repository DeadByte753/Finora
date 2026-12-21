import { formatPeso, type AllowancePlan, type PlanStatus } from '@finora/core';
import { formatDate } from '@/lib/data';
import { Bar } from '@/components/ui';

const STATUS: Record<PlanStatus, { tag: string; cls: string; bar: string }> = {
  'on-track': { tag: 'On track', cls: 'bg-ok-bg text-positive', bar: '#10B981' },
  tight: { tag: 'Tight', cls: 'bg-warn-bg text-warn', bar: '#F59E0B' },
  'run-out': { tag: 'Will run out', cls: 'bg-over-bg text-over', bar: '#EA580C' },
  'no-history': { tag: 'Not enough history', cls: 'bg-surface-alt text-ink', bar: '#10B981' }
};

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

function verdict(plan: AllowancePlan, hasBills: boolean): string {
  switch (plan.status) {
    case 'on-track':
      return `At your usual pace you'd have about ${formatPeso(Math.max(0, plan.projectedLeft ?? 0))} left the day before your allowance.`;
    case 'tight':
      return `You spend close to your daily amount. At this pace only about ${formatPeso(Math.max(0, plan.projectedLeft ?? 0))} is left by the end, so there's little room for surprises.`;
    case 'run-out':
      if (plan.pool <= 0) {
        return hasBills
          ? 'Your bills before the allowance are more than your spendable money.'
          : 'You have no spendable money left before the allowance.';
      }
      return `At your usual pace your money runs out on ${formatDate(plan.runOutOn!, { weekday: 'long', month: 'short', day: 'numeric' })}, ${days(plan.daysShort)} before your allowance. Keep it under ${formatPeso(plan.perDay)} a day to make it last.`;
    default:
      return 'Record a few days of spending and Finora will compare your pace to this amount.';
  }
}

/** "₱X per day until your next allowance", against what you actually spend. */
export function AllowancePlanner({ plan, allowanceLabel, hasBills }: { plan: AllowancePlan; allowanceLabel: string; hasBills: boolean }) {
  const s = STATUS[plan.status];
  const pct = plan.avgDailySpend === null ? 0 : plan.perDay === 0 ? (plan.avgDailySpend > 0 ? 100 : 0) : (plan.avgDailySpend / plan.perDay) * 100;

  return (
    <section aria-label="Allowance planner" className="px-card flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[13px]">Allowance planner</h2>
        <span className={`px-2 py-1 ${s.cls}`}>{s.tag}</span>
      </div>

      <div>
        <p className="px-money text-[22px]">{formatPeso(plan.perDay)} <span className="text-[18px] text-muted">per day</span></p>
        <p className="text-muted">
          until your {allowanceLabel} on {formatDate(plan.nextAllowanceOn, { weekday: 'short', month: 'short', day: 'numeric' })} · {days(plan.days)} including today
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex justify-between gap-3">
          <span>{plan.avgDailySpend === null ? 'Your usual spending' : `You usually spend`}</span>
          <span className="px-money text-[12px]">{plan.avgDailySpend === null ? 'No data yet' : `${formatPeso(plan.avgDailySpend)} a day`}</span>
        </div>
        <Bar pct={Math.min(100, pct)} color={s.bar} label="Your usual daily spending compared with your daily amount" />
        <p className="text-muted">
          {plan.avgDailySpend === null
            ? 'Averages your last 14 full days.'
            : `Average of your last ${days(plan.historyDays)}${plan.historyDays < 14 ? ' on Finora' : ''}, not counting today.`}
        </p>
      </div>

      <p aria-live="polite">{verdict(plan, hasBills)}</p>
    </section>
  );
}
