import * as React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CalendarClock, Check, Info, MoreHorizontal, Pause, Pencil, Play, Plus, SkipForward, Trash2, XCircle } from 'lucide-react';
import type { RecurringTransaction } from '@/data/types';
import { FREQUENCY_LABELS, PAYMENT_METHODS } from '@/data/types';
import { repo } from '@/data';
import { useAction, useCoreData, usePrefs } from '@/hooks/useData';
import { initialNextDue, monthlyEquivalent, nextOccurrenceAfter, upcomingOccurrences } from '@/lib/recurrence';
import { formatMoney, parseMoney, toDecimalString } from '@/lib/money';
import { addDays, differenceInCalendarDays, formatDate, fromISO, toISO, todayISO } from '@/lib/dates';
import { isoDate, moneyString, optionalIsoDate, optionalText } from '@/lib/validation';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Field, Input, Select, Skeleton, Textarea } from '@/components/ui/primitives';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Segmented } from '@/components/ui/menu';
import { CategoryIcon, DemoBadge, EmptyState, PageHeader } from '@/components/shared';
import { cn } from '@/lib/utils';

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  amount: moneyString(),
  type: z.enum(['income', 'expense']),
  category_id: z.string().min(1, 'Choose a category'),
  account_id: z.string().min(1, 'Choose an account'),
  frequency: z.enum(['daily', 'weekly', 'monthly', 'quarterly', 'yearly']),
  start_date: isoDate('Start date'),
  end_date: optionalIsoDate,
  next_due_date: optionalIsoDate,
  payment_method: z.string(),
  notes: optionalText(1000),
}).refine((v) => !v.end_date || v.end_date >= v.start_date, { path: ['end_date'], message: 'End date must be on or after the start date' });
type Values = z.infer<typeof schema>;

function ScheduleDialog({ schedule, onClose }: { schedule: RecurringTransaction | null; onClose: () => void }) {
  const core = useCoreData();
  const accounts = core.accounts.filter((a) => !a.is_archived || a.id === schedule?.account_id);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: schedule
      ? { name: schedule.name, amount: toDecimalString(schedule.amount), type: schedule.type, category_id: schedule.category_id, account_id: schedule.account_id, frequency: schedule.frequency, start_date: schedule.start_date, end_date: schedule.end_date ?? '', next_due_date: schedule.next_due_date ?? '', payment_method: schedule.payment_method ?? '', notes: schedule.notes ?? '' }
      : { name: '', amount: '', type: 'expense', category_id: '', account_id: accounts[0]?.id ?? '', frequency: 'monthly', start_date: todayISO(), end_date: '', next_due_date: '', payment_method: '', notes: '' },
  });
  const { register, handleSubmit, watch, formState: { errors } } = form;
  const type = watch('type');
  const cats = core.categories.filter((c) => c.kind === type);
  const save = useAction((v: Values) => {
    const input = {
      name: v.name.trim(), amount: parseMoney(v.amount)!, type: v.type, category_id: v.category_id, account_id: v.account_id, frequency: v.frequency,
      start_date: v.start_date, end_date: v.end_date || null, payment_method: v.payment_method || null, notes: v.notes.trim() || null,
      next_due_date: schedule ? (v.next_due_date || null) : initialNextDue(v.start_date, v.end_date || null),
      status: schedule?.status ?? ('active' as const),
    };
    return schedule ? repo.updateRecurring(schedule.id, input) : repo.createRecurring(input);
  }, { success: schedule ? 'Schedule updated' : 'Schedule created', onSuccess: onClose });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={schedule ? 'Edit recurring transaction' : 'New recurring transaction'}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form="rec-form" loading={save.isPending}>Save</Button></>}>
      <form id="rec-form" className="space-y-4" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
        <Segmented label="Type" value={type} onChange={(v) => { form.setValue('type', v); form.setValue('category_id', ''); }} options={[{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }]} />
        <Field label="Name" htmlFor="r-name" error={errors.name?.message}><Input id="r-name" autoFocus placeholder="e.g. Rent" {...register('name')} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount" htmlFor="r-amt" error={errors.amount?.message}><Input id="r-amt" inputMode="decimal" placeholder="0.00" {...register('amount')} /></Field>
          <Field label="Frequency" htmlFor="r-freq"><Select id="r-freq" {...register('frequency')}>{Object.entries(FREQUENCY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category" htmlFor="r-cat" error={errors.category_id?.message}>
            <Select id="r-cat" {...register('category_id')}><option value="">Select category</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          </Field>
          <Field label="Account" htmlFor="r-acc" error={errors.account_id?.message}>
            <Select id="r-acc" {...register('account_id')}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}</Select>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Start date (first due date)" htmlFor="r-start" error={errors.start_date?.message}><Input id="r-start" type="date" {...register('start_date')} /></Field>
          <Field label="End date (optional)" htmlFor="r-end" error={errors.end_date?.message}><Input id="r-end" type="date" {...register('end_date')} /></Field>
        </div>
        {schedule && <Field label="Next due date" htmlFor="r-next" error={errors.next_due_date?.message} hint="Adjust if a payment moved."><Input id="r-next" type="date" {...register('next_due_date')} /></Field>}
        <Field label="Payment method" htmlFor="r-pm"><Select id="r-pm" {...register('payment_method')}><option value="">Not specified</option>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</Select></Field>
        <Field label="Notes (optional)" htmlFor="r-notes" error={errors.notes?.message}><Textarea id="r-notes" rows={2} {...register('notes')} /></Field>
      </form>
    </Dialog>
  );
}

function ConfirmOccurrence({ r, onClose }: { r: RecurringTransaction; onClose: () => void }) {
  const core = useCoreData();
  const acc = core.accounts.find((a) => a.id === r.account_id);
  const cur = acc?.currency ?? 'USD';
  const paid = r.paid_so_far ?? 0;
  const remaining = r.amount - paid > 0 ? r.amount - paid : r.amount;
  const [mode, setMode] = React.useState<'full' | 'part'>('full');
  const [amount, setAmount] = React.useState(toDecimalString(remaining));
  const [date, setDate] = React.useState(r.next_due_date && r.next_due_date <= todayISO() ? r.next_due_date : todayISO());
  const cents = parseMoney(amount);
  const next = r.next_due_date ? nextOccurrenceAfter(r.start_date, r.frequency, r.next_due_date, r.end_date) : null;
  const partTooBig = mode === 'part' && cents !== null && cents >= remaining;
  const invalid = !cents || cents <= 0 || partTooBig;
  const switchMode = (m: 'full' | 'part') => { setMode(m); setAmount(m === 'full' ? toDecimalString(remaining) : ''); };
  const save = useAction(
    () => mode === 'full' ? repo.completeRecurring(r.id, r.next_due_date!, cents!, next, date) : repo.payRecurringPart(r.id, r.next_due_date!, cents!, date),
    { success: mode === 'full' ? `${r.name} recorded as a transaction` : `Part payment of ${formatMoney(cents ?? 0, cur)} recorded. ${formatMoney(remaining - (cents ?? 0), cur)} still owed`, onSuccess: onClose },
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`Confirm ${r.name}`} description={`Due ${formatDate(r.next_due_date)}. Pay it in full, or record a part payment and pay the rest before the due date.`}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={invalid} loading={save.isPending} onClick={() => save.mutate(undefined)}><Check /> {mode === 'full' ? 'Record transaction' : 'Record part payment'}</Button></>}>
      <div className="space-y-4">
        <Segmented label="Payment type" value={mode} onChange={switchMode} options={[{ value: 'full', label: paid > 0 ? 'Pay the rest' : 'Paid in full' }, { value: 'part', label: 'Part payment' }]} />
        <div className="grid grid-cols-3 gap-2 rounded-lg bg-secondary/60 p-3 text-center">
          <div><p className="text-[11px] text-muted-foreground">Scheduled</p><p className="tabular text-sm font-semibold">{formatMoney(r.amount, cur)}</p></div>
          <div><p className="text-[11px] text-muted-foreground">Paid so far</p><p className="tabular text-sm font-semibold">{formatMoney(paid, cur)}</p></div>
          <div><p className="text-[11px] text-muted-foreground">Still owed</p><p className="tabular text-sm font-semibold">{formatMoney(remaining, cur)}</p></div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={mode === 'part' ? `Amount paid now (${cur})` : `Actual amount (${cur})`} htmlFor="co-amt"
            error={partTooBig ? `Must be less than ${formatMoney(remaining, cur)}. Choose Paid in full instead.` : amount && (!cents || cents <= 0) ? 'Enter a valid amount' : undefined}>
            <Input id="co-amt" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Transaction date" htmlFor="co-date"><Input id="co-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        </div>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        {mode === 'part'
          ? `This records a ${r.type} transaction now. ${cents && !partTooBig ? `${formatMoney(remaining - cents, cur)} will still be owed by ` : 'The remainder stays owed until '}${formatDate(r.next_due_date)}, and the schedule stays due.`
          : `Next due after this: ${next ? formatDate(next) : 'none — the schedule will be marked completed'}.`}
      </p>
    </Dialog>
  );
}

const STATUS_TONE = { active: 'positive', paused: 'warning', cancelled: 'neutral', completed: 'neutral' } as const;

export default function Recurring() {
  const core = useCoreData();
  const prefs = usePrefs();
  const [editing, setEditing] = React.useState<RecurringTransaction | null | 'new'>(null);
  const [confirming, setConfirming] = React.useState<RecurringTransaction | null>(null);
  const [cancelling, setCancelling] = React.useState<RecurringTransaction | null>(null);
  const [deleting, setDeleting] = React.useState<RecurringTransaction | null>(null);
  const [filter, setFilter] = React.useState<'all' | 'active' | 'inactive'>('active');
  const today = todayISO();

  const update = useAction((a: { r: RecurringTransaction; patch: Partial<RecurringTransaction>; msg: string }) => repo.updateRecurring(a.r.id, a.patch), { success: (_x, a) => a.msg, onSuccess: () => setCancelling(null) });
  const del = useAction((id: string) => repo.deleteRecurring(id), { success: 'Schedule deleted', onSuccess: () => setDeleting(null) });
  const skip = (r: RecurringTransaction) => {
    const next = r.next_due_date ? nextOccurrenceAfter(r.start_date, r.frequency, r.next_due_date, r.end_date) : null;
    update.mutate({ r, patch: { next_due_date: next, status: next ? r.status : 'completed', ...(r.paid_so_far ? { paid_so_far: 0 } : {}) }, msg: next ? `Skipped — next due ${formatDate(next, prefs.date_format)}` : 'Schedule completed' });
  };

  const horizon = toISO(addDays(fromISO(today), 30));
  const upcoming = core.recurring
    .flatMap((r) => upcomingOccurrences(r, horizon, 5).map((d, i) => ({ r, d, first: i === 0 })))
    .concat(core.recurring.filter((r) => r.status === 'active' && r.next_due_date && r.next_due_date < today).map((r) => ({ r, d: r.next_due_date!, first: true })))
    .filter((v, i, arr) => arr.findIndex((x) => x.r.id === v.r.id && x.d === v.d) === i)
    .sort((a, b) => a.d.localeCompare(b.d));

  const monthly = new Map<string, { income: number; expense: number }>();
  for (const r of core.recurring.filter((x) => x.status === 'active')) {
    const cur = core.accounts.find((a) => a.id === r.account_id)?.currency ?? prefs.default_currency;
    const m = monthly.get(cur) ?? { income: 0, expense: 0 };
    m[r.type] += monthlyEquivalent(r.amount, r.frequency);
    monthly.set(cur, m);
  }
  const list = core.recurring.filter((r) => filter === 'all' || (filter === 'active' ? r.status === 'active' || r.status === 'paused' : r.status === 'cancelled' || r.status === 'completed'))
    .sort((a, b) => (a.next_due_date ?? '9999').localeCompare(b.next_due_date ?? '9999'));

  return (
    <div>
      <PageHeader title="Recurring Transactions" description="Salaries, rent, bills and subscriptions on a schedule." actions={<Button onClick={() => setEditing('new')} disabled={!core.accounts.length}><Plus /> New schedule</Button>} />
      <div className="mb-6 flex gap-3 rounded-lg border border-warning/30 bg-warning/5 p-4 text-sm">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
        <p><strong>Manual confirmation required.</strong> Automatic background processing is not configured, so scheduled transactions are never posted on their own. When a payment happens, press <em>Confirm</em> to record it. If you can only pay some of it now, choose <em>Part payment</em>, then pay the rest before the due date. Each occurrence can only be fully recorded once.</p>
      </div>

      {core.isLoading ? <Skeleton className="h-96" /> : core.recurring.length === 0 ? (
        <Card><EmptyState icon={CalendarClock} title="No recurring transactions" description="Add your salary, rent, utilities and subscriptions to see what's coming up." action={core.accounts.length ? <Button onClick={() => setEditing('new')}><Plus /> New schedule</Button> : undefined} /></Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_1.6fr]">
          <div className="space-y-6">
            {[...monthly.entries()].map(([cur, m]) => (
              <Card key={cur} className="p-4">
                <p className="text-xs font-medium text-muted-foreground">Monthly equivalent of active schedules ({cur})</p>
                <div className="mt-2 grid grid-cols-3 gap-2 text-sm">
                  <div><p className="text-[11px] text-muted-foreground">Income</p><p className="tabular font-semibold text-positive">{formatMoney(m.income, cur)}</p></div>
                  <div><p className="text-[11px] text-muted-foreground">Fixed costs</p><p className="tabular font-semibold">{formatMoney(m.expense, cur)}</p></div>
                  <div><p className="text-[11px] text-muted-foreground">Difference</p><p className={cn('tabular font-semibold', m.income - m.expense < 0 && 'text-negative')}>{formatMoney(m.income - m.expense, cur)}</p></div>
                </div>
              </Card>
            ))}
            <Card>
              <CardHeader><div><CardTitle>Upcoming (next 30 days)</CardTitle><CardDescription>Including overdue items</CardDescription></div></CardHeader>
              <CardContent className="space-y-1">
                {upcoming.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Nothing due in the next 30 days.</p> : upcoming.map(({ r, d, first }) => {
                  const days = differenceInCalendarDays(fromISO(d), fromISO(today));
                  const acc = core.accounts.find((a) => a.id === r.account_id);
                  return (
                    <div key={`${r.id}-${d}`} className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-secondary/60">
                      <div className={cn('w-12 shrink-0 rounded-md py-1 text-center', days < 0 ? 'bg-negative/10 text-negative' : days <= 3 ? 'bg-warning/10 text-warning' : 'bg-secondary')}>
                        <p className="text-[10px] uppercase">{formatDate(d, 'MMM')}</p><p className="text-sm font-semibold leading-none">{formatDate(d, 'd')}</p>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{r.name}</p>
                        <p className="text-xs text-muted-foreground">{days < 0 ? `Overdue by ${-days} day${days === -1 ? '' : 's'}` : days === 0 ? 'Due today' : `In ${days} day${days === 1 ? '' : 's'}`}</p>
                      </div>
                      <span className="text-right">
                        <span className={cn('tabular block text-sm font-medium', r.type === 'income' && 'text-positive')}>{formatMoney(first && r.paid_so_far ? r.amount - r.paid_so_far : r.amount, acc?.currency ?? 'USD', { signed: r.type === 'income' })}</span>
                        {first && !!r.paid_so_far && <span className="block text-[11px] text-muted-foreground">{formatMoney(r.paid_so_far, acc?.currency ?? 'USD')} paid</span>}
                      </span>
                      {first && days <= 3 && r.status === 'active' && <Button size="sm" variant="outline" onClick={() => setConfirming(r)}>Confirm</Button>}
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Schedules</CardTitle>
              <Segmented label="Filter schedules" value={filter} onChange={setFilter} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Ended' }, { value: 'all', label: 'All' }]} />
            </CardHeader>
            <CardContent className="divide-y">
              {list.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No schedules in this view.</p> : list.map((r) => {
                const cat = core.categories.find((c) => c.id === r.category_id);
                const acc = core.accounts.find((a) => a.id === r.account_id);
                const due = r.next_due_date;
                const overdue = r.status === 'active' && due && due < today;
                return (
                  <div key={r.id} className="flex items-center gap-3 py-3">
                    <CategoryIcon category={cat} />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 truncate text-sm font-medium">{r.name}{r.is_demo && <DemoBadge />}</p>
                      <p className="truncate text-xs text-muted-foreground">{FREQUENCY_LABELS[r.frequency]} · {acc?.name ?? '—'} · {due && (r.status === 'active' || r.status === 'paused') ? <span className={cn(overdue && 'font-medium text-negative')}>next {formatDate(due, prefs.date_format)}</span> : 'no upcoming date'}</p>
                    </div>
                    <div className="hidden text-right sm:block">
                      <p className={cn('tabular text-sm font-medium', r.type === 'income' && 'text-positive')}>{formatMoney(r.amount, acc?.currency ?? 'USD', { signed: r.type === 'income' })}</p>
                      {!!r.paid_so_far && <p className="text-[11px] text-warning">{formatMoney(r.paid_so_far, acc?.currency ?? 'USD')} paid · {formatMoney(Math.max(r.amount - r.paid_so_far, 0), acc?.currency ?? 'USD')} left</p>}
                      <Badge tone={STATUS_TONE[r.status]} className="capitalize">{r.status}</Badge>
                    </div>
                    {r.status === 'active' && due && <Button size="sm" variant="outline" className="hidden md:inline-flex" onClick={() => setConfirming(r)}><Check /> Confirm</Button>}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Actions for ${r.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent>
                        {(r.status === 'active' || r.status === 'paused') && due && <DropdownMenuItem onSelect={() => setConfirming(r)}><Check /> Pay or part-pay next occurrence</DropdownMenuItem>}
                        {(r.status === 'active' || r.status === 'paused') && due && <DropdownMenuItem onSelect={() => skip(r)}><SkipForward /> Skip next occurrence</DropdownMenuItem>}
                        <DropdownMenuItem onSelect={() => setEditing(r)}><Pencil /> Edit</DropdownMenuItem>
                        {r.status === 'active' && <DropdownMenuItem onSelect={() => update.mutate({ r, patch: { status: 'paused' }, msg: 'Schedule paused' })}><Pause /> Pause</DropdownMenuItem>}
                        {r.status === 'paused' && <DropdownMenuItem onSelect={() => update.mutate({ r, patch: { status: 'active' }, msg: 'Schedule resumed' })}><Play /> Resume</DropdownMenuItem>}
                        {(r.status === 'cancelled' || r.status === 'completed') && (
                          <DropdownMenuItem onSelect={() => update.mutate({ r, patch: { status: 'active', next_due_date: r.next_due_date ?? nextOccurrenceAfter(r.start_date, r.frequency, today, r.end_date, true) }, msg: 'Schedule reactivated' })}><Play /> Reactivate</DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        {(r.status === 'active' || r.status === 'paused') && <DropdownMenuItem destructive onSelect={() => setCancelling(r)}><XCircle /> Cancel schedule</DropdownMenuItem>}
                        <DropdownMenuItem destructive onSelect={() => setDeleting(r)}><Trash2 /> Delete</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      )}

      {editing && <ScheduleDialog schedule={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {confirming && <ConfirmOccurrence r={confirming} onClose={() => setConfirming(null)} />}
      <ConfirmDialog open={!!cancelling} onOpenChange={(o) => !o && setCancelling(null)} title={`Cancel “${cancelling?.name}”?`}
        description="No further occurrences will be shown. Transactions already recorded are kept. You can reactivate it later." confirmLabel="Cancel schedule"
        loading={update.isPending} onConfirm={() => cancelling && update.mutate({ r: cancelling, patch: { status: 'cancelled' }, msg: 'Schedule cancelled' })} />
      <ConfirmDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} title={`Delete “${deleting?.name}”?`}
        description="The schedule is permanently deleted. Transactions it created are kept but no longer linked to it. This cannot be undone."
        loading={del.isPending} onConfirm={() => deleting && del.mutate(deleting.id)} />
    </div>
  );
}
