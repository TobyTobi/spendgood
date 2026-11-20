import { format, subMonths } from 'date-fns';
import type {
  Account, Budget, Category, Contribution, NotificationInput, Preferences, RecurringTransaction, SavingsGoal, Transaction,
} from '@/data/types';
import { budgetProgress, goalProgress, GOAL_MILESTONES, summarize, accountIdsForCurrency } from './finance';
import { differenceInCalendarDays, fromISO, periodRange } from './dates';
import { formatMoney } from './money';

/**
 * Derive the notifications that SHOULD exist for the current state. Each has a stable
 * dedupe_key; the repository ignores keys that already exist (DB unique constraint),
 * so an alert for a given budget + period + threshold is only ever created once.
 */
export function deriveNotifications(args: {
  today: string;
  prefs: Preferences;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  goals: SavingsGoal[];
  contributions: Contribution[];
  recurring: RecurringTransaction[];
}): NotificationInput[] {
  const { today, prefs, accounts, categories, transactions, budgets, goals, contributions, recurring } = args;
  const out: NotificationInput[] = [];
  const catName = (id: string | null) => (id ? categories.find((c) => c.id === id)?.name : null);

  if (prefs.notify_budget) {
    for (const b of budgets) {
      const p = budgetProgress(b, transactions, accounts, today);
      if (!p.isActive) continue;
      const label = catName(b.category_id) ?? b.name;
      const money = (c: number) => formatMoney(c, b.currency);
      const threshold = p.utilization >= 100 ? 100 : p.utilization >= 90 ? 90 : p.utilization >= 70 ? 70 : null;
      if (threshold) {
        out.push({
          type: threshold === 100 ? 'budget_exceeded' : 'budget_threshold',
          title: threshold === 100 ? `${label} budget exceeded` : `${label} budget at ${threshold}%`,
          body: `${money(p.spent)} of ${money(b.amount)} spent (${p.utilization.toFixed(0)}%) for ${format(fromISO(p.period.from), 'MMM d')}–${format(fromISO(p.period.to), 'MMM d')}.`,
          link: '/budgets',
          dedupe_key: `budget:${b.id}:${p.period.from}:${threshold}`,
        });
      }
      if (p.daysLeft <= 3 && p.daysLeft >= 0) {
        out.push({
          type: 'budget_period_ending',
          title: `${label} budget period ends ${p.daysLeft === 0 ? 'today' : `in ${p.daysLeft} day${p.daysLeft === 1 ? '' : 's'}`}`,
          body: `${money(Math.max(0, p.remaining))} remaining of ${money(b.amount)}.`,
          link: '/budgets',
          dedupe_key: `budget-ending:${b.id}:${p.period.from}`,
        });
      }
    }
  }

  if (prefs.notify_recurring) {
    for (const r of recurring) {
      if (r.status !== 'active' || !r.next_due_date) continue;
      const days = differenceInCalendarDays(fromISO(r.next_due_date), fromISO(today));
      if (days > 3) continue;
      const acc = accounts.find((a) => a.id === r.account_id);
      out.push({
        type: 'recurring_due',
        title: days < 0 ? `${r.name} is overdue` : days === 0 ? `${r.name} is due today` : `${r.name} is due in ${days} day${days === 1 ? '' : 's'}`,
        body: `${formatMoney(r.amount, acc?.currency ?? prefs.default_currency)} ${r.type === 'income' ? 'expected' : 'scheduled'} on ${format(fromISO(r.next_due_date), 'MMM d')}. Confirm it on the Recurring page.`,
        link: '/recurring',
        dedupe_key: `recurring:${r.id}:${r.next_due_date}`,
      });
    }
  }

  if (prefs.notify_goals) {
    for (const g of goals) {
      if (g.status === 'archived') continue;
      const gp = goalProgress(g, contributions, today);
      const reached = [...GOAL_MILESTONES].reverse().find((m) => gp.progressRaw >= m);
      if (!reached) continue;
      out.push({
        type: 'goal_milestone',
        title: reached === 100 ? `Goal reached: ${g.name}` : `${g.name} is ${reached}% funded`,
        body: `${formatMoney(gp.saved, g.currency)} saved of ${formatMoney(g.target_amount, g.currency)}.`,
        link: '/goals',
        dedupe_key: `goal:${g.id}:${reached}`,
      });
    }
  }

  if (prefs.notify_summary) {
    const last = subMonths(fromISO(today), 1);
    const range = periodRange('month', last);
    const ids = accountIdsForCurrency(accounts, prefs.default_currency);
    const s = summarize(transactions, { range, accountIds: ids });
    if (s.count > 0) {
      const m = (c: number) => formatMoney(c, prefs.default_currency);
      out.push({
        type: 'monthly_summary',
        title: `${format(last, 'MMMM yyyy')} summary`,
        body: `Income ${m(s.income)}, expenses ${m(s.expenses)}, net ${m(s.net)}${s.savingsRate !== null ? `, savings rate ${s.savingsRate.toFixed(1)}%` : ''}.`,
        link: '/reports',
        dedupe_key: `summary:${format(last, 'yyyy-MM')}:${prefs.default_currency}`,
      });
    }
  }
  return out;
}
