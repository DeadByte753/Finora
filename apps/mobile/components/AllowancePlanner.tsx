import { formatPeso, type AllowancePlan, type PlanStatus } from '@finora/core';
import { shortDate } from '@/lib/finances';
import { useTheme } from '@/lib/theme';
import { Bar, Card, H, Row, T } from '@/components/ui';

const TAG: Record<PlanStatus, string> = {
  'on-track': 'On track',
  tight: 'Tight',
  'run-out': 'Will run out',
  'no-history': 'Not enough history'
};
const BAR: Record<PlanStatus, string> = { 'on-track': '#10B981', tight: '#F59E0B', 'run-out': '#EA580C', 'no-history': '#10B981' };

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

function verdict(plan: AllowancePlan, hasBills: boolean): string {
  switch (plan.status) {
    case 'on-track':
      return `At your usual pace you'd have about ${formatPeso(Math.max(0, plan.projectedLeft ?? 0))} left the day before your allowance.`;
    case 'tight':
      return `You spend close to your daily amount. At this pace only about ${formatPeso(Math.max(0, plan.projectedLeft ?? 0))} is left by the end, so there's little room for surprises.`;
    case 'run-out':
      if (plan.pool <= 0) {
        return hasBills ? 'Your bills before the allowance are more than your spendable money.' : 'You have no spendable money left before the allowance.';
      }
      return `At your usual pace your money runs out on ${shortDate(plan.runOutOn!)}, ${days(plan.daysShort)} before your allowance. Keep it under ${formatPeso(plan.perDay)} a day to make it last.`;
    default:
      return 'Record a few days of spending and Finora will compare your pace to this amount.';
  }
}

/** "₱X per day until your next allowance", against what you actually spend. */
export function AllowancePlanner({ plan, allowanceLabel, hasBills, index = 1 }: { plan: AllowancePlan; allowanceLabel: string; hasBills: boolean; index?: number }) {
  const { colors } = useTheme();
  const bg = plan.status === 'run-out' ? colors.overBg : plan.status === 'tight' ? colors.warnBg : plan.status === 'on-track' ? colors.okBg : undefined;
  const fg = plan.status === 'run-out' ? colors.over : plan.status === 'tight' ? colors.warn : plan.status === 'on-track' ? colors.positive : colors.text;
  const pct = plan.avgDailySpend === null ? 0 : plan.perDay === 0 ? (plan.avgDailySpend > 0 ? 100 : 0) : (plan.avgDailySpend / plan.perDay) * 100;

  return (
    <Card index={index}>
      <Row style={{ justifyContent: 'space-between' }}>
        <H size={11}>ALLOWANCE PLANNER</H>
        <T size={18} style={{ color: fg, backgroundColor: bg, paddingHorizontal: 8 }}>{TAG[plan.status]}</T>
      </Row>
      <H size={16}>{formatPeso(plan.perDay)} / day</H>
      <T muted size={18}>until your {allowanceLabel} on {shortDate(plan.nextAllowanceOn)} · {days(plan.days)} including today</T>
      <Row style={{ justifyContent: 'space-between' }}>
        <T>{plan.avgDailySpend === null ? 'Your usual spending' : 'You usually spend'}</T>
        <T>{plan.avgDailySpend === null ? 'No data yet' : `${formatPeso(plan.avgDailySpend)} a day`}</T>
      </Row>
      <Bar pct={Math.min(100, pct)} color={BAR[plan.status]} label="Your usual daily spending compared with your daily amount" />
      <T muted size={16}>
        {plan.avgDailySpend === null
          ? 'Averages your last 14 full days.'
          : `Average of your last ${days(plan.historyDays)}${plan.historyDays < 14 ? ' on Finora' : ''}, not counting today.`}
      </T>
      <T accessibilityLiveRegion="polite" size={19}>{verdict(plan, hasBills)}</T>
    </Card>
  );
}
