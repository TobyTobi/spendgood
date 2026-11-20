import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight, BarChart3, Lightbulb, PiggyBank, Plus, Receipt, Sparkles, Target, TrendingDown, TrendingUp, Wallet, X,
  AlertTriangle, CheckCircle2, Info,
} from 'lucide-react';
import type { DashboardPeriod } from '@/data/types';
import { repo } from '@/data';
import { useAction, useCoreData, usePrefs, usePrefsQuery } from '@/hooks/useData';
import { useDisplayCurrency } from '@/hooks/useCurrency';
import { useQuickActions } from '@/features/QuickActions';
import {
  accountIdsForCurrency, budgetProgress, budgetTotals, cashFlowSeries, computeAccountBalances, expensesByCategory,
  generateInsights, goalProgress, summarize, type Granularity,
} from '@/lib/finance';
import { formatMoney, percentChange } from '@/lib/money';
import { formatDate, periodRange, previousPeriodRange, todayISO } from '@/lib/dates';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Progress, Select, Skeleton } from '@/components/ui/primitives';
import { Button } from '@/components/ui/button';
import { InfoTip, Segmented } from '@/components/ui/menu';
import { Change, DemoBadge, EmptyState, ErrorState } from '@/components/shared';
import { CashFlowChart, DonutChart, Sparkline, CHART } from '@/components/shared/charts';
import { BudgetBar, TransactionRow } from '@/features/common';
import { cn } from '@/lib/utils';

const PERIODS: { value: DashboardPeriod; label: string }[] = [
  { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'quarter', label: 'Quarter' }, { value: 'year', label: 'Year' },
];
const SERIES_COUNT: Record<Granularity, number> = { week: 12, month: 6, quarter: 6, year: 4 };

function StatCard({ label, value, tip, change, invert, spark, sparkColor, children, tone }: {
  label: string; value: React.ReactNode; tip: string; change?: number | null; invert?: boolean; spark?: number[]; sparkColor?: string; children?: React.ReactNode; tone?: string;
}) {
  return (
    <Card className="min-w-0 p-4">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">{label}<InfoTip content={tip} label={`About ${label}`} /></div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <div className={cn('tabular min-w-0 whitespace-nowrap text-xl font-semibold tracking-tight', tone)}>{value}</div>
        {spark && <div className="hidden shrink-0 sm:block"><Sparkline values={spark} color={sparkColor} /></div>}
      </div>
      <div className="mt-1.5 min-h-[18px]">{change !== undefined ? <Change value={change} invert={invert} /> : children}</div>
    </Card>
  );
}

function Onboarding() {
  const nav = useNavigate();
  const seed = useAction(() => repo.seedDemoData(), { success: 'Demo data loaded. Everything marked "Demo" is fictional.' });
  return (
    <Card className="overflow-hidden">
      <div className="grid gap-6 p-6 sm:p-8 md:grid-cols-[1.4fr_1fr] md:items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-xs font-medium text-accent-foreground"><Sparkles className="h-3.5 w-3.5" /> Welcome to SpendGood</span>
          <h2 className="mt-3 text-xl font-semibold tracking-tight sm:text-2xl">Let's set up your finances</h2>
          <p className="mt-2 text-sm text-muted-foreground">Start with your own accounts, or explore the app with six months of realistic sample data. Demo records are clearly labelled and can be removed at any time from Settings.</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button onClick={() => nav('/accounts?new=1')}><Plus /> Add your first account</Button>
            <Button variant="outline" loading={seed.isPending} onClick={() => seed.mutate(undefined)}>Explore with demo data</Button>
          </div>
        </div>
        <ol className="space-y-3 text-sm">
          {['Add your bank, cash and card accounts', 'Record or import transactions', 'Set monthly budgets per category', 'Create savings goals'].map((s, i) => (
            <li key={s} className="flex items-center gap-3"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-secondary text-xs font-semibold">{i + 1}</span>{s}</li>
          ))}
        </ol>
      </div>
    </Card>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
      <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-[112px]" />)}</div>
      <div className="grid gap-6 lg:grid-cols-3"><Skeleton className="h-80 lg:col-span-2" /><Skeleton className="h-80" /></div>
      <div className="grid gap-6 lg:grid-cols-2"><Skeleton className="h-72" /><Skeleton className="h-72" /></div>
    </div>
  );
}

export default function Dashboard() {
  const core = useCoreData();
  const prefsQ = usePrefsQuery();
  const prefs = usePrefs();
  const quick = useQuickActions();
  const nav = useNavigate();
  const [period, setPeriod] = React.useState<DashboardPeriod>(prefs.dashboard_period);
  const [gran, setGran] = React.useState<Granularity>('month');
  const [selectedCat, setSelectedCat] = React.useState<string | null>(null);
  const [hideInsights, setHideInsights] = React.useState(false);
  React.useEffect(() => setPeriod(prefs.dashboard_period), [prefs.dashboard_period]);
  const { currency, setCurrency, options, multi } = useDisplayCurrency(core.accounts, prefs.default_currency);
  const today = todayISO();
  const ws = prefs.week_starts_on;

  const m = React.useMemo(() => {
    const ids = accountIdsForCurrency(core.accounts, currency);
    const cur = periodRange(period, new Date(), ws);
    const prev = previousPeriodRange(period, new Date(), ws);
    const s = summarize(core.transactions, { range: cur, accountIds: ids });
    const p = summarize(core.transactions, { range: prev, accountIds: ids });
    const balances = computeAccountBalances(core.accounts, core.transactions);
    const totalBalance = core.accounts.filter((a) => !a.is_archived && a.currency === currency).reduce((acc, a) => acc + (balances.get(a.id) ?? 0), 0);
    const spark = cashFlowSeries(core.transactions, period, 6, { accountIds: ids, weekStartsOn: ws });
    const progresses = core.budgets.filter((b) => b.currency === currency).map((b) => budgetProgress(b, core.transactions, core.accounts, today));
    const bt = budgetTotals(progresses);
    const byCat = expensesByCategory(core.transactions, { range: cur, accountIds: ids }).filter((c) => c.amount > 0);
    const otherCurrencies = [...new Set(core.accounts.filter((a) => !a.is_archived && a.currency !== currency).map((a) => a.currency))].map((c) => ({
      currency: c,
      total: core.accounts.filter((a) => !a.is_archived && a.currency === c).reduce((acc, a) => acc + (balances.get(a.id) ?? 0), 0),
    }));
    return { ids, cur, prev, s, p, totalBalance, spark, progresses, bt, byCat, otherCurrencies };
  }, [core.accounts, core.transactions, core.budgets, currency, period, ws, today]);

  const series = React.useMemo(
    () => cashFlowSeries(core.transactions, gran, SERIES_COUNT[gran], { accountIds: m.ids, weekStartsOn: ws }),
    [core.transactions, gran, m.ids, ws],
  );

  const insights = React.useMemo(() => generateInsights({
    txs: core.transactions, accounts: core.accounts, categories: core.categories, budgets: core.budgets, recurring: core.recurring,
    currency, current: m.cur, previous: m.prev, periodLabel: period, today,
  }), [core, currency, m.cur, m.prev, period, today]);

  if (core.error) return <ErrorState error={core.error} onRetry={() => window.location.reload()} />;
  if (core.isLoading || prefsQ.isLoading) return <DashboardSkeleton />;
  if (core.accounts.length === 0) return <Onboarding />;

  const { s, p } = m;
  const catById = new Map(core.categories.map((c) => [c.id, c]));
  const donut = m.byCat.map((c) => ({ id: c.categoryId, name: catById.get(c.categoryId)?.name ?? 'Other', value: c.amount, color: catById.get(c.categoryId)?.color ?? '#94a3b8' }));
  const recent = core.transactions.filter((t) => m.ids.has(t.account_id)).slice(0, 8);
  const selectedTx = selectedCat ? core.transactions.filter((t) => t.category_id === selectedCat && m.ids.has(t.account_id) && t.date >= m.cur.from && t.date <= m.cur.to && t.type !== 'transfer') : [];
  const activeGoals = core.goals.filter((g) => g.status === 'active' && g.currency === currency);
  const savingsRatePrev = p.savingsRate;
  const fmt = (c: number) => formatMoney(c, currency);
  const periodLabel = `${formatDate(m.cur.from, 'MMM d')} – ${formatDate(m.cur.to, 'MMM d, yyyy')}`;
  const activeProgress = m.progresses.filter((x) => x.isActive).sort((a, b) => b.utilization - a.utilization);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Overview</h1>
          <p className="text-sm text-muted-foreground">{periodLabel}{core.accounts.some((a) => a.is_demo) && <> · <DemoBadge /> includes fictional demo data</>}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {multi && (
            <Select aria-label="Display currency" value={currency} onChange={(e) => setCurrency(e.target.value)} className="h-9 w-[92px]">
              {options.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          )}
          <Segmented label="Dashboard period" value={period} onChange={setPeriod} options={PERIODS} />
        </div>
      </div>

      <section aria-label="Financial summary" className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        <StatCard label="Total balance" value={fmt(m.totalBalance)} tone={m.totalBalance < 0 ? 'text-negative' : undefined}
          tip={`Sum of current balances of all active ${currency} accounts (opening balance + recorded transactions). Accounts in other currencies are not converted.`}>
          {m.otherCurrencies.length > 0 ? (
            <span className="text-xs text-muted-foreground">+ {m.otherCurrencies.map((o) => formatMoney(o.total, o.currency)).join(', ')} (not converted)</span>
          ) : <span className="text-xs text-muted-foreground">{core.accounts.filter((a) => !a.is_archived && a.currency === currency).length} accounts</span>}
        </StatCard>
        <StatCard label="Income" value={fmt(s.income)} change={percentChange(s.income, p.income)} spark={m.spark.map((x) => x.income)}
          tip="Sum of income transactions in the selected period. Transfers are excluded." />
        <StatCard label="Expenses" value={fmt(s.expenses)} change={percentChange(s.expenses, p.expenses)} invert spark={m.spark.map((x) => x.expenses)} sparkColor={CHART.expenses}
          tip="Sum of expenses minus refunds in the selected period. Transfers are excluded." />
        <StatCard label="Net cash flow" value={formatMoney(s.net, currency, { signed: true })} tone={s.net < 0 ? 'text-negative' : 'text-positive'}
          change={percentChange(s.net, p.net)} spark={m.spark.map((x) => x.net)} sparkColor="hsl(var(--foreground))"
          tip="Income minus expenses for the selected period." />
        <StatCard label="Savings rate" value={s.savingsRate === null ? '—' : `${s.savingsRate.toFixed(1)}%`}
          tip="(Income − Expenses) ÷ Income × 100. Not shown when there is no income in the period.">
          {s.savingsRate !== null && savingsRatePrev !== null ? (
            <span className={cn('text-xs font-medium', s.savingsRate >= savingsRatePrev ? 'text-positive' : 'text-negative')}>
              {s.savingsRate >= savingsRatePrev ? '+' : ''}{(s.savingsRate - savingsRatePrev).toFixed(1)} pts <span className="font-normal text-muted-foreground">vs prev.</span>
            </span>
          ) : <span className="text-xs text-muted-foreground">{s.income === 0 ? 'No income this period' : 'No prior data'}</span>}
        </StatCard>
        <StatCard label="Budget used" value={m.bt.utilization === null ? '—' : `${m.bt.utilization.toFixed(0)}%`}
          tone={m.bt.utilization !== null && m.bt.utilization >= 100 ? 'text-negative' : m.bt.utilization !== null && m.bt.utilization >= 70 ? 'text-warning' : undefined}
          tip="Eligible spending ÷ allocated amount across budgets active in their current period.">
          {m.bt.count ? <Progress value={m.bt.utilization ?? 0} tone={(m.bt.utilization ?? 0) >= 100 ? 'negative' : (m.bt.utilization ?? 0) >= 70 ? 'warning' : 'positive'} label="Overall budget utilization" className="mt-1.5" />
            : <Link to="/budgets?new=1" className="text-xs font-medium text-positive hover:underline">Create a budget</Link>}
        </StatCard>
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div><CardTitle>Income vs expenses</CardTitle><CardDescription>Net cash flow shown as a line</CardDescription></div>
            <Segmented label="Chart granularity" value={gran} onChange={setGran} options={[{ value: 'week', label: 'W' }, { value: 'month', label: 'M' }, { value: 'quarter', label: 'Q' }, { value: 'year', label: 'Y' }]} />
          </CardHeader>
          <CardContent>
            {series.every((x) => x.income === 0 && x.expenses === 0)
              ? <EmptyState icon={BarChart3} title="No income or expenses yet" description="Add transactions to see your cash flow over time." />
              : <CashFlowChart data={series} currency={currency} />}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div><CardTitle>Spending by category</CardTitle><CardDescription>{selectedCat ? 'Click again to clear' : 'Click a category to see its transactions'}</CardDescription></div>
          </CardHeader>
          <CardContent>
            {donut.length === 0 ? (
              <EmptyState icon={Receipt} title="No spending this period" />
            ) : (
              <>
                <DonutChart data={donut} currency={currency} activeId={selectedCat} onSelect={setSelectedCat} centerLabel="Spent" />
                <ul className="mt-3 space-y-1">
                  {donut.slice(0, 6).map((d) => (
                    <li key={d.id}>
                      <button onClick={() => setSelectedCat(selectedCat === d.id ? null : d.id)} aria-pressed={selectedCat === d.id}
                        className={cn('flex w-full items-center justify-between rounded px-2 py-1 text-sm hover:bg-secondary', selectedCat === d.id && 'bg-secondary')}>
                        <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: d.color }} />{d.name}</span>
                        <span className="tabular text-muted-foreground">{fmt(d.value)} · {s.expenses > 0 ? ((d.value / s.expenses) * 100).toFixed(0) : 0}%</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {selectedCat && (
        <Card>
          <CardHeader>
            <div><CardTitle>{catById.get(selectedCat)?.name} transactions</CardTitle><CardDescription>{periodLabel} · {selectedTx.length} transactions</CardDescription></div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => nav(`/transactions?category=${selectedCat}&from=${m.cur.from}&to=${m.cur.to}`)}>Open in Transactions</Button>
              <Button variant="ghost" size="icon" aria-label="Close category transactions" onClick={() => setSelectedCat(null)}><X /></Button>
            </div>
          </CardHeader>
          <CardContent className="divide-y">
            {selectedTx.map((t) => <TransactionRow key={t.id} t={t} accounts={core.accounts} categories={core.categories} dateFormat={prefs.date_format} onClick={() => quick.openTransaction({ transaction: t })} />)}
          </CardContent>
        </Card>
      )}

      {insights.length > 0 && !hideInsights && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2"><Lightbulb className="h-4 w-4 text-warning" /><CardTitle>Insights</CardTitle></div>
            <Button variant="ghost" size="sm" onClick={() => setHideInsights(true)}>Hide</Button>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {insights.map((i) => {
              const Icon = i.tone === 'positive' ? CheckCircle2 : i.tone === 'negative' ? AlertTriangle : i.tone === 'warning' ? TrendingUp : Info;
              return (
                <div key={i.id} className="flex gap-3 rounded-lg border p-3">
                  <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', i.tone === 'positive' ? 'text-positive' : i.tone === 'negative' ? 'text-negative' : i.tone === 'warning' ? 'text-warning' : 'text-muted-foreground')} aria-hidden />
                  <div><p className="text-sm font-medium">{i.title}</p><p className="mt-0.5 text-xs text-muted-foreground">{i.detail}</p></div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div><CardTitle>Recent transactions</CardTitle><CardDescription>Latest activity in {currency} accounts</CardDescription></div>
            <Button variant="ghost" size="sm" asChild><Link to="/transactions">View all <ArrowRight /></Link></Button>
          </CardHeader>
          <CardContent className="divide-y">
            {recent.length === 0 ? (
              <EmptyState icon={Receipt} title="No transactions yet" action={<Button size="sm" onClick={() => quick.openTransaction()}><Plus /> Add transaction</Button>} />
            ) : recent.map((t) => (
              <TransactionRow key={t.id} t={t} accounts={core.accounts} categories={core.categories} dateFormat={prefs.date_format} onClick={() => quick.openTransaction({ transaction: t })} />
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div><CardTitle>Budget overview</CardTitle><CardDescription>Current budget periods</CardDescription></div>
            <Button variant="ghost" size="sm" asChild><Link to="/budgets">Manage <ArrowRight /></Link></Button>
          </CardHeader>
          <CardContent>
            {m.bt.count === 0 ? (
              <EmptyState icon={Target} title="No active budgets" description="Set spending limits per category to get early warnings." action={<Button size="sm" asChild><Link to="/budgets?new=1"><Plus /> Create budget</Link></Button>} />
            ) : (
              <>
                <div className="mb-4 grid grid-cols-3 gap-2 rounded-lg bg-secondary/60 p-3 text-center">
                  <div><p className="text-[11px] text-muted-foreground">Budgeted</p><p className="tabular text-sm font-semibold">{fmt(m.bt.allocated)}</p></div>
                  <div><p className="text-[11px] text-muted-foreground">Spent</p><p className="tabular text-sm font-semibold">{fmt(m.bt.spent)}</p></div>
                  <div><p className="text-[11px] text-muted-foreground">Remaining</p><p className={cn('tabular text-sm font-semibold', m.bt.remaining < 0 && 'text-negative')}>{fmt(m.bt.remaining)}</p></div>
                </div>
                <div className="space-y-4">
                  {activeProgress.slice(0, 6).map((bp) => <BudgetBar key={bp.budget.id} p={bp} category={bp.budget.category_id ? catById.get(bp.budget.category_id) : undefined} compact />)}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div><CardTitle>Savings goals</CardTitle><CardDescription>Active goals in {currency}</CardDescription></div>
          <Button variant="ghost" size="sm" asChild><Link to="/goals">View all <ArrowRight /></Link></Button>
        </CardHeader>
        <CardContent>
          {activeGoals.length === 0 ? (
            <EmptyState icon={PiggyBank} title="No active savings goals" action={<Button size="sm" asChild><Link to="/goals?new=1"><Plus /> New goal</Link></Button>} />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {activeGoals.map((g) => {
                const gp = goalProgress(g, core.contributions, today);
                return (
                  <div key={g.id} className="rounded-lg border p-4">
                    <div className="flex items-center justify-between gap-2"><p className="truncate font-medium">{g.name}</p><span className="text-sm font-semibold" style={{ color: g.color }}>{gp.progressRaw.toFixed(0)}%</span></div>
                    <p className="tabular mt-1 text-xs text-muted-foreground">{formatMoney(gp.saved, g.currency)} of {formatMoney(g.target_amount, g.currency)}</p>
                    <Progress value={gp.progress} tone={g.color} className="mt-3" label={`${g.name} progress`} />
                    <div className="mt-2 flex justify-between text-xs text-muted-foreground">
                      <span>{formatMoney(gp.remaining, g.currency)} left</span>
                      <span>{g.target_date ? `by ${formatDate(g.target_date, 'MMM yyyy')}` : 'No target date'}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-3 sm:grid-cols-3 lg:hidden">
        <Button variant="outline" onClick={() => quick.openTransaction({ type: 'income' })}><TrendingUp /> Add income</Button>
        <Button variant="outline" onClick={() => quick.openTransaction({ type: 'expense' })}><TrendingDown /> Add expense</Button>
        <Button variant="outline" onClick={() => quick.openTransaction({ type: 'transfer' })}><Wallet /> Transfer</Button>
      </div>
    </div>
  );
}
