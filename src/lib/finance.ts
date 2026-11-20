/**
 * Financial business logic. Pure functions, no React, no I/O — fully unit tested.
 * All amounts are integer cents. See docs/CALCULATIONS.md for the rules.
 */
import { addDays, addMonths, addWeeks, differenceInCalendarMonths, differenceInCalendarWeeks, endOfDay, endOfMonth, endOfQuarter, endOfWeek, endOfYear, format, startOfDay, startOfMonth, startOfQuarter, startOfWeek, startOfYear, subDays } from 'date-fns';
import type {
  Account, Budget, Category, Cents, Contribution, ISODate, RecurringTransaction, SavingsGoal, Transaction,
} from '@/data/types';
import { type DateRange, differenceInCalendarDays, fromISO, inRange, toISO } from './dates';
import { divideCeil, formatMoney, percent, percentChange, sum } from './money';
import { upcomingOccurrences } from './recurrence';

// ---------------------------------------------------------------------------
// Account balances
// ---------------------------------------------------------------------------

/** Effect of a transaction on a given account's balance (signed cents). */
export function balanceEffect(tx: Transaction, accountId: string): Cents {
  if (tx.type === 'transfer') {
    if (tx.account_id === accountId) return -tx.amount;
    if (tx.transfer_account_id === accountId) return tx.amount;
    return 0;
  }
  if (tx.account_id !== accountId) return 0;
  return tx.type === 'income' || tx.type === 'refund' ? tx.amount : -tx.amount;
}

/** Balance = Opening + Income + Refunds − Expenses + Transfers In − Transfers Out. */
export function computeAccountBalances(accounts: Account[], txs: Transaction[]): Map<string, Cents> {
  const map = new Map<string, Cents>();
  for (const a of accounts) map.set(a.id, a.opening_balance);
  for (const tx of txs) {
    if (map.has(tx.account_id)) map.set(tx.account_id, map.get(tx.account_id)! + balanceEffect(tx, tx.account_id));
    if (tx.type === 'transfer' && tx.transfer_account_id && map.has(tx.transfer_account_id)) {
      map.set(tx.transfer_account_id, map.get(tx.transfer_account_id)! + balanceEffect(tx, tx.transfer_account_id));
    }
  }
  return map;
}

/** Totals per currency. Different currencies are NEVER added together. */
export function totalsByCurrency(accounts: Account[], balances: Map<string, Cents>, includeArchived = false) {
  const out = new Map<string, Cents>();
  for (const a of accounts) {
    if (a.is_archived && !includeArchived) continue;
    out.set(a.currency, (out.get(a.currency) ?? 0) + (balances.get(a.id) ?? a.opening_balance));
  }
  return out;
}

export function accountIdsForCurrency(accounts: Account[], currency: string): Set<string> {
  return new Set(accounts.filter((a) => a.currency === currency).map((a) => a.id));
}

export function currenciesInUse(accounts: Account[]): string[] {
  return Array.from(new Set(accounts.filter((a) => !a.is_archived).map((a) => a.currency))).sort();
}

// ---------------------------------------------------------------------------
// Income / expenses
// ---------------------------------------------------------------------------

export interface Filter {
  range?: DateRange;
  accountIds?: Set<string>; // restrict to these accounts (also used for single-currency scoping)
  categoryIds?: Set<string>;
}

function matches(tx: Transaction, f: Filter): boolean {
  if (f.range && !inRange(tx.date, f.range)) return false;
  if (f.accountIds && !f.accountIds.has(tx.account_id)) return false;
  if (f.categoryIds && (!tx.category_id || !f.categoryIds.has(tx.category_id))) return false;
  return true;
}

export interface Summary {
  income: Cents;
  grossExpenses: Cents;
  refunds: Cents;
  expenses: Cents; // net of refunds
  net: Cents;
  savingsRate: number | null; // null when income is 0
  count: number;
}

/**
 * Total Income = Σ income; Total Expenses = Σ expenses − Σ refunds; Net = Income − Expenses.
 * Transfers are excluded entirely.
 */
export function summarize(txs: Transaction[], f: Filter = {}): Summary {
  let income = 0, gross = 0, refunds = 0, count = 0;
  for (const tx of txs) {
    if (tx.type === 'transfer' || !matches(tx, f)) continue;
    count++;
    if (tx.type === 'income') income += tx.amount;
    else if (tx.type === 'expense') gross += tx.amount;
    else if (tx.type === 'refund') refunds += tx.amount;
  }
  const expenses = gross - refunds;
  const net = income - expenses;
  return { income, grossExpenses: gross, refunds, expenses, net, savingsRate: savingsRate(income, expenses), count };
}

/** Savings Rate = (Income − Expenses) / Income × 100, null when income ≤ 0. */
export function savingsRate(income: Cents, expenses: Cents): number | null {
  if (income <= 0) return null;
  return percent(income - expenses, income);
}

export interface CategoryTotal {
  categoryId: string;
  amount: Cents;
  count: number;
}

/** Net expenses per expense category (refunds reduce their category). Sorted desc. */
export function expensesByCategory(txs: Transaction[], f: Filter = {}): CategoryTotal[] {
  const m = new Map<string, CategoryTotal>();
  for (const tx of txs) {
    if ((tx.type !== 'expense' && tx.type !== 'refund') || !tx.category_id || !matches(tx, f)) continue;
    const cur = m.get(tx.category_id) ?? { categoryId: tx.category_id, amount: 0, count: 0 };
    cur.amount += tx.type === 'expense' ? tx.amount : -tx.amount;
    cur.count++;
    m.set(tx.category_id, cur);
  }
  return [...m.values()].sort((a, b) => b.amount - a.amount);
}

export function incomeByCategory(txs: Transaction[], f: Filter = {}): CategoryTotal[] {
  const m = new Map<string, CategoryTotal>();
  for (const tx of txs) {
    if (tx.type !== 'income' || !tx.category_id || !matches(tx, f)) continue;
    const cur = m.get(tx.category_id) ?? { categoryId: tx.category_id, amount: 0, count: 0 };
    cur.amount += tx.amount;
    cur.count++;
    m.set(tx.category_id, cur);
  }
  return [...m.values()].sort((a, b) => b.amount - a.amount);
}

export function largestExpenses(txs: Transaction[], f: Filter = {}, n = 10): Transaction[] {
  return txs.filter((t) => t.type === 'expense' && matches(t, f)).sort((a, b) => b.amount - a.amount).slice(0, n);
}

// ---------------------------------------------------------------------------
// Time series
// ---------------------------------------------------------------------------

export type Granularity = 'day' | 'week' | 'month' | 'quarter' | 'year';

export interface SeriesPoint {
  key: string;
  label: string;
  from: ISODate;
  to: ISODate;
  income: Cents;
  expenses: Cents;
  net: Cents;
}

function bucketStart(d: Date, g: Granularity, weekStartsOn: 0 | 1): Date {
  return g === 'day' ? startOfDay(d)
    : g === 'week' ? startOfWeek(d, { weekStartsOn })
    : g === 'month' ? startOfMonth(d)
    : g === 'quarter' ? startOfQuarter(d)
    : startOfYear(d);
}
function bucketEnd(d: Date, g: Granularity, weekStartsOn: 0 | 1): Date {
  return g === 'day' ? endOfDay(d)
    : g === 'week' ? endOfWeek(d, { weekStartsOn })
    : g === 'month' ? endOfMonth(d)
    : g === 'quarter' ? endOfQuarter(d)
    : endOfYear(d);
}
function step(d: Date, g: Granularity, n: number): Date {
  return g === 'day' ? addDays(d, n) : g === 'week' ? addWeeks(d, n) : g === 'month' ? addMonths(d, n) : g === 'quarter' ? addMonths(d, 3 * n) : addMonths(d, 12 * n);
}
function bucketLabel(d: Date, g: Granularity): string {
  return g === 'day' ? format(d, 'EEE d') : g === 'week' ? format(d, 'MMM d') : g === 'month' ? format(d, 'MMM yy') : g === 'quarter' ? `Q${Math.floor(d.getMonth() / 3) + 1} ${format(d, 'yy')}` : format(d, 'yyyy');
}

/** Buckets ending at the period containing `ref`, `count` buckets long. */
export function cashFlowSeries(
  txs: Transaction[], g: Granularity, count: number, opts: { ref?: Date; accountIds?: Set<string>; categoryIds?: Set<string>; weekStartsOn?: 0 | 1 } = {},
): SeriesPoint[] {
  const ws = opts.weekStartsOn ?? 1;
  const last = bucketStart(opts.ref ?? new Date(), g, ws);
  const points: SeriesPoint[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const s = step(last, g, -i);
    points.push({ key: toISO(s), label: bucketLabel(s, g), from: toISO(s), to: toISO(bucketEnd(s, g, ws)), income: 0, expenses: 0, net: 0 });
  }
  return fillSeries(points, txs, opts);
}

/** Buckets covering an explicit range (for reports). */
export function cashFlowSeriesForRange(
  txs: Transaction[], g: Granularity, range: DateRange, opts: { accountIds?: Set<string>; categoryIds?: Set<string>; weekStartsOn?: 0 | 1 } = {},
): SeriesPoint[] {
  const ws = opts.weekStartsOn ?? 1;
  const points: SeriesPoint[] = [];
  let s = bucketStart(fromISO(range.from), g, ws);
  const end = fromISO(range.to);
  for (let guard = 0; s <= end && guard < 400; guard++) {
    points.push({ key: toISO(s), label: bucketLabel(s, g), from: toISO(s), to: toISO(bucketEnd(s, g, ws)), income: 0, expenses: 0, net: 0 });
    s = step(s, g, 1);
  }
  return fillSeries(points, txs, opts, range);
}

function fillSeries(points: SeriesPoint[], txs: Transaction[], opts: { accountIds?: Set<string>; categoryIds?: Set<string> }, clamp?: DateRange) {
  if (points.length === 0) return points;
  const lo = clamp?.from ?? points[0].from;
  const hi = clamp?.to ?? points[points.length - 1].to;
  for (const tx of txs) {
    if (tx.type === 'transfer' || tx.date < lo || tx.date > hi) continue;
    if (opts.accountIds && !opts.accountIds.has(tx.account_id)) continue;
    if (opts.categoryIds && (!tx.category_id || !opts.categoryIds.has(tx.category_id))) continue;
    const p = points.find((pt) => tx.date >= pt.from && tx.date <= pt.to);
    if (!p) continue;
    if (tx.type === 'income') p.income += tx.amount;
    else if (tx.type === 'expense') p.expenses += tx.amount;
    else if (tx.type === 'refund') p.expenses -= tx.amount;
  }
  for (const p of points) p.net = p.income - p.expenses;
  return points;
}

// ---------------------------------------------------------------------------
// Budgets
// ---------------------------------------------------------------------------

export type BudgetStatus = 'normal' | 'approaching' | 'near' | 'exceeded';

/** 0–69 normal · 70–89 approaching · 90–99 near · ≥100 exceeded. */
export function budgetStatus(utilization: number): BudgetStatus {
  if (utilization >= 100) return 'exceeded';
  if (utilization >= 90) return 'near';
  if (utilization >= 70) return 'approaching';
  return 'normal';
}

export const BUDGET_STATUS_LABEL: Record<BudgetStatus, string> = {
  normal: 'On track', approaching: 'Approaching limit', near: 'Near limit', exceeded: 'Exceeded',
};

/**
 * The budget period containing `ref`. Weekly/monthly budgets repeat from their start date;
 * custom budgets are a single fixed range. Returns null if ref is outside [start, end].
 */
export function budgetPeriodAt(b: Budget, ref: ISODate): DateRange | null {
  if (ref < b.start_date) return null;
  if (b.end_date && ref > b.end_date) return null;
  if (b.period === 'custom') return { from: b.start_date, to: b.end_date ?? b.start_date };
  const start = fromISO(b.start_date);
  const r = fromISO(ref);
  let from: Date;
  let next: Date;
  if (b.period === 'monthly') {
    let n = differenceInCalendarMonths(r, start);
    from = addMonths(start, n);
    if (from > r) { n -= 1; from = addMonths(start, n); }
    next = addMonths(start, n + 1);
  } else {
    let n = differenceInCalendarWeeks(r, start, { weekStartsOn: start.getDay() as 0 });
    from = addWeeks(start, n);
    if (from > r) { n -= 1; from = addWeeks(start, n); }
    next = addWeeks(start, n + 1);
  }
  let to = toISO(subDays(next, 1));
  if (b.end_date && to > b.end_date) to = b.end_date;
  return { from: toISO(from), to };
}

/** Current period: the period containing today, or the first/last period if today is outside. */
export function currentBudgetPeriod(b: Budget, today: ISODate): DateRange {
  const p = budgetPeriodAt(b, today);
  if (p) return p;
  if (today < b.start_date) return budgetPeriodAt(b, b.start_date)!;
  return budgetPeriodAt(b, b.end_date!)!;
}

export function previousBudgetPeriod(b: Budget, current: DateRange): DateRange | null {
  if (b.period === 'custom') return null;
  return budgetPeriodAt(b, toISO(subDays(fromISO(current.from), 1)));
}

/** Actual Eligible Expenses: expenses − refunds in the budget's category (or all), currency and period. */
export function budgetSpent(b: Budget, txs: Transaction[], accounts: Account[], range: DateRange): Cents {
  const ids = accountIdsForCurrency(accounts, b.currency);
  let spent = 0;
  for (const tx of txs) {
    if (tx.type !== 'expense' && tx.type !== 'refund') continue;
    if (!ids.has(tx.account_id) || !inRange(tx.date, range)) continue;
    if (b.category_id && tx.category_id !== b.category_id) continue;
    spent += tx.type === 'expense' ? tx.amount : -tx.amount;
  }
  return spent;
}

export interface BudgetProgress {
  budget: Budget;
  period: DateRange;
  spent: Cents;
  remaining: Cents;
  utilization: number; // %, 0 when allocated is 0
  status: BudgetStatus;
  daysLeft: number;
  isActive: boolean;
  previous: { period: DateRange; spent: Cents; utilization: number } | null;
}

export function budgetProgress(b: Budget, txs: Transaction[], accounts: Account[], today: ISODate): BudgetProgress {
  const period = currentBudgetPeriod(b, today);
  const spent = budgetSpent(b, txs, accounts, period);
  const utilization = percent(spent, b.amount) ?? 0;
  const prevRange = previousBudgetPeriod(b, period);
  const prevSpent = prevRange ? budgetSpent(b, txs, accounts, prevRange) : 0;
  return {
    budget: b,
    period,
    spent,
    remaining: b.amount - spent,
    utilization,
    status: budgetStatus(utilization),
    daysLeft: Math.max(0, differenceInCalendarDays(fromISO(period.to), fromISO(today))),
    isActive: inRange(today, period),
    previous: prevRange ? { period: prevRange, spent: prevSpent, utilization: percent(prevSpent, b.amount) ?? 0 } : null,
  };
}

/**
 * Aggregate of active budgets for an overview. Category budgets are summed; "all expenses"
 * budgets are only used when no category budgets exist (otherwise spending would be double counted).
 */
export function budgetTotals(progresses: BudgetProgress[]) {
  const active = progresses.filter((p) => p.isActive);
  const byCat = active.filter((p) => p.budget.category_id);
  const use = byCat.length ? byCat : active;
  const allocated = sum(use.map((p) => p.budget.amount));
  const spent = sum(use.map((p) => p.spent));
  return { allocated, spent, remaining: allocated - spent, utilization: percent(spent, allocated), count: use.length };
}

/** History of the last n periods (for budget performance). */
export function budgetHistory(b: Budget, txs: Transaction[], accounts: Account[], today: ISODate, n = 6) {
  const out: { period: DateRange; spent: Cents; utilization: number }[] = [];
  let p: DateRange | null = currentBudgetPeriod(b, today);
  while (p && out.length < n) {
    const spent = budgetSpent(b, txs, accounts, p);
    out.unshift({ period: p, spent, utilization: percent(spent, b.amount) ?? 0 });
    p = previousBudgetPeriod(b, p);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Savings goals
// ---------------------------------------------------------------------------

export interface GoalProgress {
  saved: Cents;
  remaining: Cents;
  progress: number; // %, capped at 100 for display bars (raw value in progressRaw)
  progressRaw: number;
  monthsLeft: number | null;
  requiredMonthly: Cents | null;
  overdue: boolean;
}

/** Savings Goal Progress = Saved / Target × 100. Required monthly = remaining / months left (rounded up). */
export function goalProgress(goal: SavingsGoal, contributions: Contribution[], today: ISODate): GoalProgress {
  const saved = sum(contributions.filter((c) => c.goal_id === goal.id).map((c) => c.amount));
  const remaining = Math.max(0, goal.target_amount - saved);
  const raw = percent(saved, goal.target_amount) ?? 0;
  let monthsLeft: number | null = null;
  let requiredMonthly: Cents | null = null;
  let overdue = false;
  if (goal.target_date && remaining > 0) {
    const days = differenceInCalendarDays(fromISO(goal.target_date), fromISO(today));
    if (days < 0) {
      overdue = true;
      monthsLeft = 0;
      requiredMonthly = remaining;
    } else {
      // count partial months as a full month so the user is never under-advised
      monthsLeft = Math.max(1, Math.ceil(days / 30.4375));
      requiredMonthly = divideCeil(remaining, monthsLeft);
    }
  }
  return { saved, remaining, progress: Math.min(100, Math.max(0, raw)), progressRaw: raw, monthsLeft, requiredMonthly, overdue };
}

export const GOAL_MILESTONES = [25, 50, 75, 100] as const;

// ---------------------------------------------------------------------------
// Insights — generated only from real data; nothing is shown when data is insufficient
// ---------------------------------------------------------------------------

export interface Insight {
  id: string;
  tone: 'positive' | 'negative' | 'warning' | 'neutral';
  title: string;
  detail: string;
}

export function generateInsights(args: {
  txs: Transaction[];
  accounts: Account[];
  categories: Category[];
  budgets: Budget[];
  recurring: RecurringTransaction[];
  currency: string;
  current: DateRange;
  previous: DateRange;
  periodLabel: string;
  today: ISODate;
}): Insight[] {
  const { txs, accounts, categories, budgets, recurring, currency, current, previous, periodLabel, today } = args;
  const ids = accountIdsForCurrency(accounts, currency);
  const cur = summarize(txs, { range: current, accountIds: ids });
  const prev = summarize(txs, { range: previous, accountIds: ids });
  const fmt = (c: Cents) => formatMoney(c, currency);
  const catName = (id: string) => categories.find((c) => c.id === id)?.name ?? 'Uncategorised';
  const out: Insight[] = [];

  if (cur.count === 0 && prev.count === 0) return out;

  if (prev.expenses > 0 && cur.expenses > 0) {
    const ch = percentChange(cur.expenses, prev.expenses)!;
    if (Math.abs(ch) >= 1) {
      out.push({
        id: 'spend-change',
        tone: ch > 0 ? 'warning' : 'positive',
        title: ch > 0 ? `Spending is up ${ch.toFixed(1)}% vs last ${periodLabel}` : `Spending is down ${Math.abs(ch).toFixed(1)}% vs last ${periodLabel}`,
        detail: `${fmt(cur.expenses)} so far this ${periodLabel} compared with ${fmt(prev.expenses)} last ${periodLabel}.`,
      });
    }
  }

  const byCat = expensesByCategory(txs, { range: current, accountIds: ids }).filter((c) => c.amount > 0);
  if (byCat.length > 0 && cur.expenses > 0) {
    const top = byCat[0];
    out.push({
      id: 'top-category',
      tone: 'neutral',
      title: `Your largest expense category is ${catName(top.categoryId)}`,
      detail: `${fmt(top.amount)} — ${percent(top.amount, cur.expenses)?.toFixed(1)}% of this ${periodLabel}'s spending.`,
    });
    const subs = categories.find((c) => c.kind === 'expense' && c.name.toLowerCase() === 'subscriptions');
    const subsTotal = subs ? byCat.find((c) => c.categoryId === subs.id)?.amount ?? 0 : 0;
    if (subsTotal > 0) {
      out.push({
        id: 'subscriptions',
        tone: 'neutral',
        title: `Subscriptions are ${percent(subsTotal, cur.expenses)?.toFixed(1)}% of your expenses`,
        detail: `${fmt(subsTotal)} spent on subscriptions this ${periodLabel}.`,
      });
    }
  }

  const progresses = budgets
    .filter((b) => b.currency === currency)
    .map((b) => budgetProgress(b, txs, accounts, today))
    .filter((p) => p.isActive && p.utilization >= 70)
    .sort((a, b) => b.utilization - a.utilization);
  for (const p of progresses.slice(0, 2)) {
    const name = p.budget.category_id ? catName(p.budget.category_id) : p.budget.name;
    out.push({
      id: `budget-${p.budget.id}`,
      tone: p.status === 'exceeded' ? 'negative' : 'warning',
      title: p.status === 'exceeded'
        ? `You have exceeded your ${name} budget`
        : `You have used ${p.utilization.toFixed(0)}% of your ${name} budget`,
      detail: `${fmt(p.spent)} of ${fmt(p.budget.amount)} spent, ${p.daysLeft} day${p.daysLeft === 1 ? '' : 's'} left in this period.`,
    });
  }

  if (cur.savingsRate !== null && prev.savingsRate !== null) {
    const diff = cur.savingsRate - prev.savingsRate;
    if (Math.abs(diff) >= 1) {
      out.push({
        id: 'savings-rate',
        tone: diff > 0 ? 'positive' : 'warning',
        title: diff > 0 ? `You are saving more than last ${periodLabel}` : `You are saving less than last ${periodLabel}`,
        detail: `Savings rate ${cur.savingsRate.toFixed(1)}% vs ${prev.savingsRate.toFixed(1)}% last ${periodLabel}.`,
      });
    }
  } else if (cur.income === 0 && cur.expenses > 0) {
    out.push({ id: 'no-income', tone: 'neutral', title: `No income recorded this ${periodLabel} yet`, detail: 'Savings rate will appear once income is recorded.' });
  }

  const horizon = toISO(new Date(fromISO(today).getTime() + 7 * 86400000));
  const upcoming = recurring
    .filter((r) => r.type === 'expense' && ids.has(r.account_id))
    .flatMap((r) => upcomingOccurrences(r, horizon).map(() => r.amount));
  if (upcoming.length > 0) {
    out.push({
      id: 'upcoming-bills',
      tone: 'neutral',
      title: `${upcoming.length} scheduled payment${upcoming.length === 1 ? '' : 's'} due in the next 7 days`,
      detail: `${fmt(sum(upcoming))} in total. Confirm them on the Recurring page when paid.`,
    });
  }
  return out;
}
