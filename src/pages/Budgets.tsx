import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, ReferenceLine } from 'recharts';
import { ChevronDown, MoreHorizontal, Pencil, Plus, Target, Trash2 } from 'lucide-react';
import type { Budget, BudgetPeriod } from '@/data/types';
import { repo } from '@/data';
import { useAction, useCoreData, usePrefs } from '@/hooks/useData';
import { useDisplayCurrency } from '@/hooks/useCurrency';
import {
  accountIdsForCurrency, budgetHistory, budgetProgress, budgetTotals, expensesByCategory, type BudgetProgress,
} from '@/lib/finance';
import { CURRENCIES, formatMoney, parseMoney, percentChange, toDecimalString } from '@/lib/money';
import { formatDate, periodRange, previousPeriodRange, todayISO } from '@/lib/dates';
import { isoDate, moneyString, optionalIsoDate, optionalText } from '@/lib/validation';
import { startOfMonth, startOfWeek } from 'date-fns';
import { toISO } from '@/lib/dates';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Field, Input, Select, Skeleton, Textarea } from '@/components/ui/primitives';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, InfoTip, Segmented } from '@/components/ui/menu';
import { Change, EmptyState, PageHeader } from '@/components/shared';
import { HBarChart, CHART } from '@/components/shared/charts';
import { BudgetBar, BudgetStatusBadge } from '@/features/common';
import { cn } from '@/lib/utils';

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
  category_id: z.string(),
  period: z.enum(['weekly', 'monthly', 'custom']),
  amount: moneyString({ label: 'Allocated amount' }),
  currency: z.string().regex(/^[A-Z]{3}$/),
  start_date: isoDate('Start date'),
  end_date: optionalIsoDate,
  description: optionalText(500),
}).superRefine((v, ctx) => {
  if (v.period === 'custom' && !v.end_date) ctx.addIssue({ code: 'custom', path: ['end_date'], message: 'Custom budgets need an end date' });
  if (v.end_date && v.end_date < v.start_date) ctx.addIssue({ code: 'custom', path: ['end_date'], message: 'End date must be on or after the start date' });
});
type Values = z.infer<typeof schema>;

function BudgetDialog({ budget, onClose }: { budget: Budget | null; onClose: () => void }) {
  const core = useCoreData();
  const prefs = usePrefs();
  const expenseCats = core.categories.filter((c) => c.kind === 'expense');
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: budget
      ? { name: budget.name, category_id: budget.category_id ?? '', period: budget.period, amount: toDecimalString(budget.amount), currency: budget.currency, start_date: budget.start_date, end_date: budget.end_date ?? '', description: budget.description ?? '' }
      : { name: '', category_id: '', period: 'monthly', amount: '', currency: prefs.default_currency, start_date: toISO(startOfMonth(new Date())), end_date: '', description: '' },
  });
  const { register, handleSubmit, watch, setValue, formState: { errors } } = form;
  const period = watch('period');
  const catId = watch('category_id');

  React.useEffect(() => {
    if (budget) return;
    if (period === 'monthly') setValue('start_date', toISO(startOfMonth(new Date())));
    if (period === 'weekly') setValue('start_date', toISO(startOfWeek(new Date(), { weekStartsOn: prefs.week_starts_on })));
  }, [period]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    const c = expenseCats.find((x) => x.id === catId);
    if (c && !form.getValues('name')) setValue('name', c.name);
  }, [catId]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useAction((v: Values) => {
    const input = {
      name: v.name.trim(), category_id: v.category_id || null, period: v.period as BudgetPeriod, amount: parseMoney(v.amount)!,
      currency: v.currency, start_date: v.start_date, end_date: v.end_date || null, description: v.description.trim() || null,
    };
    return budget ? repo.updateBudget(budget.id, input) : repo.createBudget(input);
  }, { success: budget ? 'Budget updated' : 'Budget created', onSuccess: onClose });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={budget ? 'Edit budget' : 'New budget'}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form="budget-form" loading={save.isPending}>Save</Button></>}>
      <form id="budget-form" className="space-y-4" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category" htmlFor="b-cat" hint="Leave as 'All expenses' for an overall limit">
            <Select id="b-cat" {...register('category_id')}>
              <option value="">All expenses</option>
              {expenseCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Budget name" htmlFor="b-name" error={errors.name?.message}>
            <Input id="b-name" aria-invalid={!!errors.name} {...register('name')} />
          </Field>
        </div>
        <Field label="Period" htmlFor="b-period" hint={period === 'custom' ? 'A single fixed date range' : `Repeats every ${period === 'weekly' ? 'week' : 'month'} from the start date`}>
          <Select id="b-period" {...register('period')}>
            <option value="monthly">Monthly</option><option value="weekly">Weekly</option><option value="custom">Custom date range</option>
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Allocated amount" htmlFor="b-amount" error={errors.amount?.message}>
            <Input id="b-amount" inputMode="decimal" placeholder="0.00" aria-invalid={!!errors.amount} {...register('amount')} />
          </Field>
          <Field label="Currency" htmlFor="b-cur" hint="Only transactions in accounts of this currency count">
            <Select id="b-cur" {...register('currency')}>{CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}</Select>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Start date" htmlFor="b-start" error={errors.start_date?.message}><Input id="b-start" type="date" {...register('start_date')} /></Field>
          <Field label={period === 'custom' ? 'End date' : 'End date (optional)'} htmlFor="b-end" error={errors.end_date?.message}><Input id="b-end" type="date" {...register('end_date')} /></Field>
        </div>
        <Field label="Description (optional)" htmlFor="b-desc" error={errors.description?.message}><Textarea id="b-desc" rows={2} {...register('description')} /></Field>
      </form>
    </Dialog>
  );
}

function HistoryChart({ p, currency }: { p: BudgetProgress; currency: string }) {
  const core = useCoreData();
  const hist = budgetHistory(p.budget, core.transactions, core.accounts, todayISO(), 6);
  return (
    <div className="h-36">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={hist.map((h) => ({ label: formatDate(h.period.from, p.budget.period === 'weekly' ? 'MMM d' : 'MMM'), v: h.spent / 100, pct: h.utilization }))}>
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: CHART.axis }} />
          <Tooltip formatter={(v: number) => formatMoney(Math.round(v * 100), currency)} labelClassName="text-xs" contentStyle={{ borderRadius: 8, fontSize: 12, background: 'hsl(var(--popover))', color: 'hsl(var(--popover-foreground))', border: '1px solid hsl(var(--border))' }} itemStyle={{ color: 'hsl(var(--popover-foreground))' }} />
          <ReferenceLine y={p.budget.amount / 100} stroke={CHART.expenses} strokeDasharray="4 4" />
          <Bar dataKey="v" name="Spent" fill={CHART.income} radius={[4, 4, 0, 0]} maxBarSize={32} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function Budgets() {
  const [params, setParams] = useSearchParams();
  const core = useCoreData();
  const prefs = usePrefs();
  const { currency, setCurrency, options, multi } = useDisplayCurrency(core.accounts, prefs.default_currency);
  const [editing, setEditing] = React.useState<Budget | null | 'new'>(params.get('new') ? 'new' : null);
  const [deleting, setDeleting] = React.useState<Budget | null>(null);
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState<'all' | 'warning' | 'exceeded'>('all');
  const today = todayISO();

  const progresses = React.useMemo(
    () => core.budgets.filter((b) => b.currency === currency).map((b) => budgetProgress(b, core.transactions, core.accounts, today)),
    [core.budgets, core.transactions, core.accounts, currency, today],
  );
  const totals = budgetTotals(progresses);
  const del = useAction((id: string) => repo.deleteBudget(id), { success: 'Budget deleted', onSuccess: () => setDeleting(null) });
  const catById = new Map(core.categories.map((c) => [c.id, c]));

  const shown = progresses
    .filter((p) => filter === 'all' || (filter === 'exceeded' ? p.status === 'exceeded' : p.status === 'approaching' || p.status === 'near'))
    .sort((a, b) => Number(b.isActive) - Number(a.isActive) || b.utilization - a.utilization);

  const ids = accountIdsForCurrency(core.accounts, currency);
  const curMonth = expensesByCategory(core.transactions, { range: periodRange('month'), accountIds: ids }).filter((c) => c.amount > 0).slice(0, 8);
  const prevMonth = new Map(expensesByCategory(core.transactions, { range: previousPeriodRange('month'), accountIds: ids }).map((c) => [c.categoryId, c.amount]));
  const closeDialog = () => { setEditing(null); if (params.get('new')) setParams({}); };

  return (
    <div>
      <PageHeader title="Budgets" description="Spending limits per category, tracked against your actual transactions."
        actions={<>
          {multi && <Select aria-label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)} className="h-10 w-24">{options.map((c) => <option key={c}>{c}</option>)}</Select>}
          <Button onClick={() => setEditing('new')}><Plus /> New budget</Button>
        </>} />

      {core.isLoading ? <Skeleton className="h-96" /> : core.budgets.length === 0 ? (
        <Card><EmptyState icon={Target} title="No budgets yet" description="Create a monthly, weekly, or custom budget to see how your spending compares." action={<Button onClick={() => setEditing('new')}><Plus /> Create budget</Button>} /></Card>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              ['Allocated', formatMoney(totals.allocated, currency), 'Sum of active category budgets in their current period'],
              ['Spent', formatMoney(totals.spent, currency), 'Expenses minus refunds in those categories and periods'],
              ['Remaining', formatMoney(totals.remaining, currency), 'Allocated − Spent'],
              ['Utilization', totals.utilization === null ? '—' : `${totals.utilization.toFixed(0)}%`, 'Spent ÷ Allocated × 100'],
            ].map(([l, v, tip]) => (
              <Card key={l} className="p-4">
                <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">{l}<InfoTip content={tip} /></p>
                <p className={cn('tabular mt-1 text-xl font-semibold', l === 'Remaining' && totals.remaining < 0 && 'text-negative')}>{v}</p>
              </Card>
            ))}
          </div>

          <div className="flex items-center justify-between">
            <Segmented label="Filter budgets" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'warning', label: 'Warnings' }, { value: 'exceeded', label: 'Exceeded' }]} />
            <p className="hidden text-xs text-muted-foreground sm:block">0–69% on track · 70–89% approaching · 90–99% near limit · 100%+ exceeded</p>
          </div>

          {shown.length === 0 ? <Card><EmptyState icon={Target} title={progresses.length ? 'No budgets match this filter' : `No budgets in ${currency}`} /></Card> : (
            <div className="grid gap-4 lg:grid-cols-2">
              {shown.map((p) => {
                const cat = p.budget.category_id ? catById.get(p.budget.category_id) : undefined;
                const ch = p.previous ? percentChange(p.spent, p.previous.spent) : null;
                return (
                  <Card key={p.budget.id} className={cn('p-5', !p.isActive && 'opacity-70')}>
                    <div className="mb-3 flex items-start justify-between gap-2">
                      <div className="text-xs text-muted-foreground">
                        <p>{p.budget.period === 'custom' ? 'Custom' : p.budget.period === 'weekly' ? 'Weekly' : 'Monthly'} · {formatDate(p.period.from, 'MMM d')} – {formatDate(p.period.to, 'MMM d, yyyy')}</p>
                        <p>{p.isActive ? `${p.daysLeft} day${p.daysLeft === 1 ? '' : 's'} left` : p.period.from > today ? 'Not started' : 'Ended'}{cat ? '' : ' · All expenses'}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <BudgetStatusBadge status={p.status} />
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Actions for ${p.budget.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                          <DropdownMenuContent>
                            <DropdownMenuItem onSelect={() => setEditing(p.budget)}><Pencil /> Edit</DropdownMenuItem>
                            <DropdownMenuItem destructive onSelect={() => setDeleting(p.budget)}><Trash2 /> Delete</DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>
                    <BudgetBar p={p} category={cat} />
                    {p.previous && (
                      <div className="mt-3 flex items-center justify-between rounded-md bg-secondary/60 px-3 py-2 text-xs">
                        <span className="text-muted-foreground">Previous period: <span className="tabular font-medium text-foreground">{formatMoney(p.previous.spent, currency)}</span> ({p.previous.utilization.toFixed(0)}%)</span>
                        <Change value={ch} invert suffix="" />
                      </div>
                    )}
                    {p.budget.period !== 'custom' && (
                      <>
                        <button className="mt-3 flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground" onClick={() => setExpanded(expanded === p.budget.id ? null : p.budget.id)} aria-expanded={expanded === p.budget.id}>
                          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', expanded === p.budget.id && 'rotate-180')} /> Spending trend
                        </button>
                        {expanded === p.budget.id && <HistoryChart p={p} currency={currency} />}
                      </>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {curMonth.length > 0 && (
        <Card className="mt-6">
          <CardHeader><div><CardTitle>Highest spending categories</CardTitle><CardDescription>This month vs last month ({currency})</CardDescription></div></CardHeader>
          <CardContent>
            <HBarChart currency={currency} compareLabel="Last month" data={curMonth.map((c) => ({ name: catById.get(c.categoryId)?.name ?? 'Other', value: c.amount, color: catById.get(c.categoryId)?.color, budget: prevMonth.get(c.categoryId) ?? 0 }))} />
            <p className="mt-2 text-xs text-muted-foreground">Faded bar = last month's spending.</p>
          </CardContent>
        </Card>
      )}

      {editing && <BudgetDialog budget={editing === 'new' ? null : editing} onClose={closeDialog} />}
      <ConfirmDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} title={`Delete “${deleting?.name}” budget?`}
        description="The budget will be removed. Your transactions are not affected. This cannot be undone." loading={del.isPending} onConfirm={() => deleting && del.mutate(deleting.id)} />
    </div>
  );
}
