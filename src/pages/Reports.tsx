import * as React from 'react';
import { BarChart3, Download, Printer } from 'lucide-react';
import { startOfMonth, startOfYear, subMonths, endOfMonth } from 'date-fns';
import { useCoreData, usePrefs } from '@/hooks/useData';
import { useDisplayCurrency } from '@/hooks/useCurrency';
import {
  accountIdsForCurrency, budgetHistory, budgetProgress, cashFlowSeriesForRange, expensesByCategory, goalProgress,
  incomeByCategory, largestExpenses, summarize, type Granularity,
} from '@/lib/finance';
import { formatMoney, percent, percentChange, toDecimalString } from '@/lib/money';
import { type DateRange, differenceInCalendarDays, formatDate, fromISO, previousCustomRange, toISO, todayISO } from '@/lib/dates';
import { downloadFile, rowsToCsv } from '@/lib/csv';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Field, Input, Progress, Select, Skeleton } from '@/components/ui/primitives';
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from '@/components/ui/menu';
import { Change, EmptyState, PageHeader } from '@/components/shared';
import { CashFlowChart, CHART, DonutChart, HBarChart, TrendLineChart } from '@/components/shared/charts';
import { BudgetStatusBadge } from '@/features/common';
import { cn } from '@/lib/utils';

type Preset = 'this-month' | 'last-month' | '3m' | '6m' | 'ytd' | '12m' | 'custom';
const PRESETS: { value: Preset; label: string }[] = [
  { value: 'this-month', label: 'This month' }, { value: 'last-month', label: 'Last month' }, { value: '3m', label: 'Last 3 months' },
  { value: '6m', label: 'Last 6 months' }, { value: 'ytd', label: 'Year to date' }, { value: '12m', label: 'Last 12 months' }, { value: 'custom', label: 'Custom range' },
];
function presetRange(p: Preset, custom: DateRange): DateRange {
  const now = new Date();
  switch (p) {
    case 'this-month': return { from: toISO(startOfMonth(now)), to: toISO(endOfMonth(now)) };
    case 'last-month': return { from: toISO(startOfMonth(subMonths(now, 1))), to: toISO(endOfMonth(subMonths(now, 1))) };
    case '3m': return { from: toISO(startOfMonth(subMonths(now, 2))), to: toISO(endOfMonth(now)) };
    case '6m': return { from: toISO(startOfMonth(subMonths(now, 5))), to: toISO(endOfMonth(now)) };
    case 'ytd': return { from: toISO(startOfYear(now)), to: toISO(endOfMonth(now)) };
    case '12m': return { from: toISO(startOfMonth(subMonths(now, 11))), to: toISO(endOfMonth(now)) };
    case 'custom': return custom;
  }
}

function Metric({ label, value, change, invert, tone }: { label: string; value: string; change?: number | null; invert?: boolean; tone?: string }) {
  return (
    <Card className="p-4 print-break">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className={cn('tabular mt-1 text-xl font-semibold', tone)}>{value}</p>
      {change !== undefined && <div className="mt-1"><Change value={change} invert={invert} suffix="vs prior period" /></div>}
    </Card>
  );
}

export default function Reports() {
  const core = useCoreData();
  const prefs = usePrefs();
  const { currency, setCurrency, options } = useDisplayCurrency(core.accounts, prefs.default_currency);
  const [preset, setPreset] = React.useState<Preset>('6m');
  const [custom, setCustom] = React.useState<DateRange>({ from: toISO(startOfMonth(subMonths(new Date(), 2))), to: todayISO() });
  const [accountId, setAccountId] = React.useState('');
  const [categoryId, setCategoryId] = React.useState('');
  const [tab, setTab] = React.useState('cashflow');

  const range = presetRange(preset, custom);
  const validRange = range.from <= range.to;
  const prevRange = previousCustomRange(range);
  const days = differenceInCalendarDays(fromISO(range.to), fromISO(range.from)) + 1;
  const gran: Granularity = days <= 45 ? 'week' : days <= 750 ? 'month' : 'quarter';

  const currencyAccounts = core.accounts.filter((a) => a.currency === currency);
  const ids = React.useMemo(() => (accountId ? new Set([accountId]) : accountIdsForCurrency(core.accounts, currency)), [accountId, core.accounts, currency]);
  const catIds = categoryId ? new Set([categoryId]) : undefined;
  const f = { range, accountIds: ids, categoryIds: catIds };
  const pf = { range: prevRange, accountIds: ids, categoryIds: catIds };
  const fmt = (c: number) => formatMoney(c, currency);
  const catById = new Map(core.categories.map((c) => [c.id, c]));

  const data = React.useMemo(() => {
    if (!validRange) return null;
    const s = summarize(core.transactions, f);
    const p = summarize(core.transactions, pf);
    const series = cashFlowSeriesForRange(core.transactions, gran, range, { accountIds: ids, categoryIds: catIds, weekStartsOn: prefs.week_starts_on });
    let cumulative = 0;
    const savingsSeries = series.map((x) => {
      cumulative += x.net;
      return { label: x.label, net: x.net / 100, cumulative: cumulative / 100, rate: x.income > 0 ? percent(x.net, x.income) ?? 0 : 0 };
    });
    const exp = expensesByCategory(core.transactions, f).filter((c) => c.amount > 0);
    const expPrev = new Map(expensesByCategory(core.transactions, pf).map((c) => [c.categoryId, c.amount]));
    const inc = incomeByCategory(core.transactions, f);
    const incPrev = new Map(incomeByCategory(core.transactions, pf).map((c) => [c.categoryId, c.amount]));
    const largest = largestExpenses(core.transactions, f, 10);
    return { s, p, series, savingsSeries, exp, expPrev, inc, incPrev, largest };
  }, [core.transactions, range.from, range.to, ids, categoryId, gran, validRange]); // eslint-disable-line react-hooks/exhaustive-deps

  const budgets = core.budgets.filter((b) => b.currency === currency).map((b) => ({
    p: budgetProgress(b, core.transactions, core.accounts, todayISO()),
    hist: budgetHistory(b, core.transactions, core.accounts, todayISO(), 6),
  }));
  const goals = core.goals.filter((g) => g.currency === currency && g.status !== 'archived').map((g) => ({ g, gp: goalProgress(g, core.contributions, todayISO()) }));
  const contribInRange = core.contributions.filter((c) => c.date >= range.from && c.date <= range.to && goals.some((x) => x.g.id === c.goal_id)).reduce((a, c) => a + c.amount, 0);

  const exportCsv = () => {
    if (!data) return;
    const stamp = `${range.from}_to_${range.to}`;
    const dec = (c: number) => toDecimalString(c);
    let rows: Record<string, string | number | null>[] = [];
    if (tab === 'cashflow' || tab === 'savings') rows = data.series.map((x) => ({ period_start: x.from, period_end: x.to, income: dec(x.income), expenses: dec(x.expenses), net_cash_flow: dec(x.net), savings_rate_pct: x.income > 0 ? String(percent(x.net, x.income)) : '' }));
    if (tab === 'income') rows = data.inc.map((c) => ({ category: catById.get(c.categoryId)?.name ?? '', amount: dec(c.amount), transactions: c.count, previous_period: dec(data.incPrev.get(c.categoryId) ?? 0) }));
    if (tab === 'expenses') rows = data.exp.map((c) => ({ category: catById.get(c.categoryId)?.name ?? '', amount: dec(c.amount), share_pct: String(percent(c.amount, data.s.expenses) ?? ''), transactions: c.count, previous_period: dec(data.expPrev.get(c.categoryId) ?? 0) }));
    if (tab === 'budgets') rows = budgets.flatMap(({ p, hist }) => hist.map((h) => ({ budget: p.budget.name, period_start: h.period.from, period_end: h.period.to, allocated: dec(p.budget.amount), spent: dec(h.spent), remaining: dec(p.budget.amount - h.spent), utilization_pct: String(h.utilization) })));
    downloadFile(`spendgood-${tab}-report-${currency}-${stamp}.csv`, rowsToCsv(rows));
  };

  return (
    <div>
      <PageHeader title="Reports & Analytics" description="All figures are calculated live from your recorded transactions."
        actions={<>
          <Button variant="outline" onClick={() => window.print()}><Printer /> Print</Button>
          <Button variant="outline" onClick={exportCsv} disabled={!data}><Download /> Export CSV</Button>
        </>} />

      <Card className="mb-6 p-4 no-print">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Date range" htmlFor="r-preset"><Select id="r-preset" value={preset} onChange={(e) => setPreset(e.target.value as Preset)}>{PRESETS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select></Field>
          {preset === 'custom' && (
            <div className="grid grid-cols-2 gap-2 lg:col-span-2">
              <Field label="From" htmlFor="r-from" error={!validRange ? 'Must be before "To"' : undefined}><Input id="r-from" type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} /></Field>
              <Field label="To" htmlFor="r-to"><Input id="r-to" type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} /></Field>
            </div>
          )}
          <Field label="Currency" htmlFor="r-cur"><Select id="r-cur" value={currency} onChange={(e) => { setCurrency(e.target.value); setAccountId(''); }}>{options.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Account" htmlFor="r-acc"><Select id="r-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)}><option value="">All {currency} accounts</option>{currencyAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
          <Field label="Category" htmlFor="r-cat">
            <Select id="r-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">All categories</option>
              <optgroup label="Expense">{core.categories.filter((c) => c.kind === 'expense').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
              <optgroup label="Income">{core.categories.filter((c) => c.kind === 'income').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
            </Select>
          </Field>
        </div>
      </Card>
      <p className="mb-4 hidden text-sm print:block">Report period: {formatDate(range.from)} – {formatDate(range.to)} · {currency}{accountId ? ` · ${core.accounts.find((a) => a.id === accountId)?.name}` : ''}{categoryId ? ` · ${catById.get(categoryId)?.name}` : ''}</p>

      {core.isLoading ? <Skeleton className="h-96" /> : !data ? <Card><EmptyState icon={BarChart3} title="Choose a valid date range" /></Card> : (
        <TabsRoot value={tab} onValueChange={setTab}>
          <div className="mb-4 overflow-x-auto no-print">
            <TabsList>
              <TabsTrigger value="cashflow">Cash flow</TabsTrigger>
              <TabsTrigger value="income">Income</TabsTrigger>
              <TabsTrigger value="expenses">Expenses</TabsTrigger>
              <TabsTrigger value="savings">Savings</TabsTrigger>
              <TabsTrigger value="budgets">Budget performance</TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="cashflow" className="space-y-6">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Metric label="Total income" value={fmt(data.s.income)} change={percentChange(data.s.income, data.p.income)} />
              <Metric label="Total expenses" value={fmt(data.s.expenses)} change={percentChange(data.s.expenses, data.p.expenses)} invert />
              <Metric label="Net cash flow" value={formatMoney(data.s.net, currency, { signed: true })} tone={data.s.net < 0 ? 'text-negative' : 'text-positive'} change={percentChange(data.s.net, data.p.net)} />
              <Metric label="Refunds received" value={fmt(data.s.refunds)} />
            </div>
            <Card className="print-break">
              <CardHeader><div><CardTitle>Cash flow trend</CardTitle><CardDescription>By {gran} · {formatDate(range.from)} – {formatDate(range.to)}</CardDescription></div></CardHeader>
              <CardContent>{data.s.count === 0 ? <EmptyState icon={BarChart3} title="No transactions in this range" /> : <CashFlowChart data={data.series} currency={currency} height={320} />}</CardContent>
            </Card>
            <Card className="print-break">
              <CardHeader><CardTitle>Period breakdown</CardTitle></CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b text-left text-xs text-muted-foreground"><tr><th className="py-2 pr-4 font-medium">Period</th><th className="py-2 pr-4 text-right font-medium">Income</th><th className="py-2 pr-4 text-right font-medium">Expenses</th><th className="py-2 pr-4 text-right font-medium">Net</th><th className="py-2 text-right font-medium">Savings rate</th></tr></thead>
                  <tbody className="divide-y">
                    {data.series.map((x) => (
                      <tr key={x.key}><td className="py-2 pr-4">{x.label}</td><td className="tabular py-2 pr-4 text-right">{fmt(x.income)}</td><td className="tabular py-2 pr-4 text-right">{fmt(x.expenses)}</td>
                        <td className={cn('tabular py-2 pr-4 text-right font-medium', x.net < 0 ? 'text-negative' : 'text-positive')}>{formatMoney(x.net, currency, { signed: true })}</td>
                        <td className="tabular py-2 text-right">{x.income > 0 ? `${percent(x.net, x.income)?.toFixed(1)}%` : '—'}</td></tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t font-semibold"><tr><td className="py-2 pr-4">Total</td><td className="tabular py-2 pr-4 text-right">{fmt(data.s.income)}</td><td className="tabular py-2 pr-4 text-right">{fmt(data.s.expenses)}</td><td className="tabular py-2 pr-4 text-right">{formatMoney(data.s.net, currency, { signed: true })}</td><td className="tabular py-2 text-right">{data.s.savingsRate === null ? '—' : `${data.s.savingsRate.toFixed(1)}%`}</td></tr></tfoot>
                </table>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="income" className="space-y-6">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              <Metric label="Total income" value={fmt(data.s.income)} change={percentChange(data.s.income, data.p.income)} />
              <Metric label="Previous period" value={fmt(data.p.income)} />
              <Metric label="Income sources" value={String(data.inc.length)} />
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              <Card className="print-break"><CardHeader><CardTitle>Income by category</CardTitle></CardHeader><CardContent>
                {data.inc.length === 0 ? <EmptyState title="No income in this range" /> : <DonutChart currency={currency} centerLabel="Income" data={data.inc.map((c) => ({ id: c.categoryId, name: catById.get(c.categoryId)?.name ?? 'Other', value: c.amount, color: catById.get(c.categoryId)?.color ?? '#94a3b8' }))} />}
              </CardContent></Card>
              <Card className="print-break"><CardHeader><CardTitle>Income trend</CardTitle></CardHeader><CardContent>
                <TrendLineChart currency={currency} data={data.series.map((x) => ({ label: x.label, income: x.income / 100 }))} lines={[{ key: 'income', name: 'Income', color: CHART.income }]} />
              </CardContent></Card>
            </div>
            <CategoryTable rows={data.inc} prev={data.incPrev} total={data.s.income} currency={currency} catById={catById} />
          </TabsContent>

          <TabsContent value="expenses" className="space-y-6">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Metric label="Total expenses" value={fmt(data.s.expenses)} change={percentChange(data.s.expenses, data.p.expenses)} invert />
              <Metric label="Gross spending" value={fmt(data.s.grossExpenses)} />
              <Metric label="Refunds" value={fmt(data.s.refunds)} />
              <Metric label="Avg. per day" value={fmt(Math.round(data.s.expenses / days))} />
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              <Card className="print-break"><CardHeader><CardTitle>Expenses by category</CardTitle><CardDescription>Faded bar = prior period</CardDescription></CardHeader><CardContent>
                {data.exp.length === 0 ? <EmptyState title="No expenses in this range" /> : <HBarChart currency={currency} compareLabel="Prior period" data={data.exp.slice(0, 10).map((c) => ({ name: catById.get(c.categoryId)?.name ?? 'Other', value: c.amount, color: catById.get(c.categoryId)?.color, budget: data.expPrev.get(c.categoryId) ?? 0 }))} />}
              </CardContent></Card>
              <Card className="print-break"><CardHeader><CardTitle>Spending trend</CardTitle></CardHeader><CardContent>
                <TrendLineChart currency={currency} data={data.series.map((x) => ({ label: x.label, expenses: x.expenses / 100 }))} lines={[{ key: 'expenses', name: 'Expenses', color: CHART.expenses }]} />
              </CardContent></Card>
            </div>
            <CategoryTable rows={data.exp} prev={data.expPrev} total={data.s.expenses} currency={currency} catById={catById} invert />
            <Card className="print-break"><CardHeader><CardTitle>Largest expenses</CardTitle></CardHeader><CardContent className="divide-y">
              {data.largest.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">None</p> : data.largest.map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <div className="min-w-0"><p className="truncate font-medium">{t.description}</p><p className="text-xs text-muted-foreground">{catById.get(t.category_id ?? '')?.name} · {formatDate(t.date, prefs.date_format)}</p></div>
                  <span className="tabular font-medium">{fmt(t.amount)}</span>
                </div>
              ))}
            </CardContent></Card>
          </TabsContent>

          <TabsContent value="savings" className="space-y-6">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Metric label="Total saved (net cash flow)" value={formatMoney(data.s.net, currency, { signed: true })} tone={data.s.net < 0 ? 'text-negative' : 'text-positive'} change={percentChange(data.s.net, data.p.net)} />
              <Metric label="Savings rate" value={data.s.savingsRate === null ? '—' : `${data.s.savingsRate.toFixed(1)}%`} />
              <Metric label="Prior period rate" value={data.p.savingsRate === null ? '—' : `${data.p.savingsRate.toFixed(1)}%`} />
              <Metric label="Added to goals (net)" value={formatMoney(contribInRange, currency)} />
            </div>
            <Card className="print-break"><CardHeader><div><CardTitle>Savings trend</CardTitle><CardDescription>Cumulative net cash flow across the range</CardDescription></div></CardHeader><CardContent>
              <TrendLineChart currency={currency} data={data.savingsSeries} lines={[{ key: 'cumulative', name: 'Cumulative saved', color: CHART.income }, { key: 'net', name: 'Net per period', color: '#64748b' }]} />
            </CardContent></Card>
            <Card className="print-break"><CardHeader><CardTitle>Savings goal progress</CardTitle></CardHeader><CardContent className="space-y-4">
              {goals.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No savings goals in {currency}.</p> : goals.map(({ g, gp }) => (
                <div key={g.id}>
                  <div className="mb-1 flex justify-between text-sm"><span className="font-medium">{g.name}{g.status === 'completed' && ' ✓'}</span><span className="tabular text-muted-foreground">{formatMoney(gp.saved, g.currency)} / {formatMoney(g.target_amount, g.currency)} ({gp.progressRaw.toFixed(0)}%)</span></div>
                  <Progress value={gp.progress} tone={g.color} label={`${g.name} progress`} />
                </div>
              ))}
            </CardContent></Card>
          </TabsContent>

          <TabsContent value="budgets" className="space-y-6">
            {budgets.length === 0 ? <Card><EmptyState title={`No budgets in ${currency}`} /></Card> : (
              <>
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                  <Metric label="Over budget (current period)" value={String(budgets.filter((b) => b.p.isActive && b.p.status === 'exceeded').length)} tone="text-negative" />
                  <Metric label="Under budget (current period)" value={String(budgets.filter((b) => b.p.isActive && b.p.status !== 'exceeded').length)} tone="text-positive" />
                  <Metric label="Budgets tracked" value={String(budgets.length)} />
                </div>
                <Card className="print-break"><CardHeader><div><CardTitle>Budget vs actual — current period</CardTitle><CardDescription>Faded bar = allocated budget</CardDescription></div></CardHeader><CardContent>
                  <HBarChart currency={currency} data={budgets.filter((b) => b.p.isActive).map(({ p }) => ({ name: p.budget.name, value: p.spent, budget: p.budget.amount, color: p.status === 'exceeded' ? CHART.expenses : p.status === 'normal' ? CHART.income : 'hsl(var(--warning))' }))} />
                </CardContent></Card>
                <Card className="print-break"><CardHeader><div><CardTitle>Historical performance</CardTitle><CardDescription>Utilisation per period (last 6 periods)</CardDescription></div></CardHeader>
                  <CardContent className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="border-b text-left text-xs text-muted-foreground"><tr><th className="py-2 pr-4 font-medium">Budget</th>{budgets[0].hist.map((_h, i) => <th key={i} className="py-2 pr-2 text-right font-medium">{i === budgets[0].hist.length - 1 ? 'Current' : `−${budgets[0].hist.length - 1 - i}`}</th>)}<th className="py-2 text-right font-medium">Status</th></tr></thead>
                      <tbody className="divide-y">
                        {budgets.map(({ p, hist }) => (
                          <tr key={p.budget.id}>
                            <td className="py-2 pr-4 font-medium">{p.budget.name}<span className="block text-xs font-normal text-muted-foreground">{fmt(p.budget.amount)} / {p.budget.period === 'weekly' ? 'week' : p.budget.period === 'monthly' ? 'month' : 'period'}</span></td>
                            {budgets[0].hist.map((_, i) => {
                              const h = hist[hist.length - budgets[0].hist.length + i];
                              return <td key={i} className={cn('tabular py-2 pr-2 text-right', h && h.utilization >= 100 ? 'text-negative' : h && h.utilization >= 70 ? 'text-warning' : '')} title={h ? `${formatDate(h.period.from)} – ${formatDate(h.period.to)}: ${fmt(h.spent)}` : ''}>{h ? `${h.utilization.toFixed(0)}%` : '—'}</td>;
                            })}
                            <td className="py-2 text-right"><BudgetStatusBadge status={p.status} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </CardContent>
                </Card>
              </>
            )}
          </TabsContent>
        </TabsRoot>
      )}
    </div>
  );
}

function CategoryTable({ rows, prev, total, currency, catById, invert }: {
  rows: { categoryId: string; amount: number; count: number }[]; prev: Map<string, number>; total: number; currency: string;
  catById: Map<string, { name: string; color: string }>; invert?: boolean;
}) {
  if (!rows.length) return null;
  return (
    <Card className="print-break"><CardHeader><CardTitle>By category</CardTitle></CardHeader><CardContent className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b text-left text-xs text-muted-foreground"><tr><th className="py-2 pr-4 font-medium">Category</th><th className="py-2 pr-4 text-right font-medium">Amount</th><th className="py-2 pr-4 text-right font-medium">Share</th><th className="py-2 pr-4 text-right font-medium">Txns</th><th className="py-2 text-right font-medium">vs prior</th></tr></thead>
        <tbody className="divide-y">
          {rows.map((r) => (
            <tr key={r.categoryId}>
              <td className="py-2 pr-4"><span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: catById.get(r.categoryId)?.color }} />{catById.get(r.categoryId)?.name ?? 'Other'}</span></td>
              <td className="tabular py-2 pr-4 text-right font-medium">{formatMoney(r.amount, currency)}</td>
              <td className="tabular py-2 pr-4 text-right">{percent(r.amount, total)?.toFixed(1) ?? '—'}%</td>
              <td className="tabular py-2 pr-4 text-right">{r.count}</td>
              <td className="py-2 text-right"><Change value={percentChange(r.amount, prev.get(r.categoryId) ?? 0)} invert={invert} suffix="" /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </CardContent></Card>
  );
}
