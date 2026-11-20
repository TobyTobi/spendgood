import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CheckCircle2, History, Minus, MoreHorizontal, Pencil, PiggyBank, Plus, RotateCcw, Trash2, Trophy, Archive } from 'lucide-react';
import type { SavingsGoal } from '@/data/types';
import { repo } from '@/data';
import { useAction, useCoreData, usePrefs } from '@/hooks/useData';
import { goalProgress } from '@/lib/finance';
import { CURRENCIES, formatMoney, parseMoney, toDecimalString } from '@/lib/money';
import { formatDate, todayISO } from '@/lib/dates';
import { isoDate, moneyString, optionalIsoDate, optionalText } from '@/lib/validation';
import { Button } from '@/components/ui/button';
import { Badge, Card, Field, Input, Progress, Select, Skeleton, Textarea } from '@/components/ui/primitives';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, InfoTip, Segmented } from '@/components/ui/menu';
import { DemoBadge, EmptyState, PageHeader } from '@/components/shared';
import { cn } from '@/lib/utils';

const COLORS = ['#16a34a', '#0891b2', '#7c3aed', '#b45309', '#db2777', '#2563eb', '#0f766e', '#475569'];

const goalSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
  target_amount: moneyString({ label: 'Target amount' }),
  currency: z.string().regex(/^[A-Z]{3}$/),
  target_date: optionalIsoDate,
  description: optionalText(500),
  account_id: z.string(),
  color: z.string(),
  initial: z.string().refine((v) => v === '' || (parseMoney(v) ?? -1) >= 0, 'Enter a valid amount'),
});
type GoalValues = z.infer<typeof goalSchema>;

function GoalDialog({ goal, onClose }: { goal: SavingsGoal | null; onClose: () => void }) {
  const core = useCoreData();
  const prefs = usePrefs();
  const form = useForm<GoalValues>({
    resolver: zodResolver(goalSchema),
    defaultValues: goal
      ? { name: goal.name, target_amount: toDecimalString(goal.target_amount), currency: goal.currency, target_date: goal.target_date ?? '', description: goal.description ?? '', account_id: goal.account_id ?? '', color: goal.color, initial: '' }
      : { name: '', target_amount: '', currency: prefs.default_currency, target_date: '', description: '', account_id: '', color: COLORS[0], initial: '' },
  });
  const { register, handleSubmit, watch, setValue, formState: { errors } } = form;
  const currency = watch('currency');
  const color = watch('color');
  const accounts = core.accounts.filter((a) => !a.is_archived && a.currency === currency);

  const save = useAction(async (v: GoalValues) => {
    const input = {
      name: v.name.trim(), target_amount: parseMoney(v.target_amount)!, currency: v.currency, target_date: v.target_date || null,
      description: v.description.trim() || null, account_id: v.account_id || null, color: v.color, status: goal?.status ?? ('active' as const),
    };
    if (goal) return repo.updateGoal(goal.id, input);
    const g = await repo.createGoal(input);
    const initial = v.initial ? parseMoney(v.initial)! : 0;
    if (initial > 0) await repo.addContribution({ goal_id: g.id, amount: initial, date: todayISO(), note: 'Starting balance', from_account_id: null });
    return g;
  }, { success: goal ? 'Goal updated' : 'Goal created', onSuccess: onClose });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={goal ? 'Edit savings goal' : 'New savings goal'}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form="goal-form" loading={save.isPending}>Save</Button></>}>
      <form id="goal-form" className="space-y-4" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
        <Field label="Goal name" htmlFor="g-name" error={errors.name?.message}><Input id="g-name" autoFocus placeholder="e.g. Emergency Fund" {...register('name')} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Target amount" htmlFor="g-target" error={errors.target_amount?.message}><Input id="g-target" inputMode="decimal" placeholder="0.00" {...register('target_amount')} /></Field>
          <Field label="Currency" htmlFor="g-cur"><Select id="g-cur" disabled={!!goal} {...register('currency')}>{CURRENCIES.map((c) => <option key={c.code}>{c.code}</option>)}</Select></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Target date (optional)" htmlFor="g-date" error={errors.target_date?.message}><Input id="g-date" type="date" {...register('target_date')} /></Field>
          <Field label="Linked account (optional)" htmlFor="g-acc" hint="Where this money is kept">
            <Select id="g-acc" {...register('account_id')}>
              <option value="">None</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </Field>
        </div>
        {!goal && <Field label="Already saved (optional)" htmlFor="g-init" error={errors.initial?.message} hint="Recorded as a starting allocation; no money is moved."><Input id="g-init" inputMode="decimal" placeholder="0.00" {...register('initial')} /></Field>}
        <Field label="Description (optional)" htmlFor="g-desc" error={errors.description?.message}><Textarea id="g-desc" rows={2} {...register('description')} /></Field>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Color</legend>
          <div className="flex gap-2">{COLORS.map((c) => (
            <button key={c} type="button" onClick={() => setValue('color', c)} aria-label={`Color ${c}`} aria-pressed={color === c}
              className={cn('h-7 w-7 rounded-full ring-offset-2 ring-offset-card', color === c && 'ring-2 ring-foreground')} style={{ background: c }} />
          ))}</div>
        </fieldset>
      </form>
    </Dialog>
  );
}

function ContributionDialog({ goal, mode, onClose }: { goal: SavingsGoal; mode: 'deposit' | 'withdraw'; onClose: () => void }) {
  const core = useCoreData();
  const gp = goalProgress(goal, core.contributions, todayISO());
  const linked = core.accounts.find((a) => a.id === goal.account_id);
  const sources = core.accounts.filter((a) => !a.is_archived && a.currency === goal.currency && a.id !== goal.account_id);
  const schema = z.object({ amount: moneyString(), date: isoDate(), note: optionalText(300), from: z.string() })
    .refine((v) => mode === 'deposit' || (parseMoney(v.amount) ?? 0) <= gp.saved, { path: ['amount'], message: `You can withdraw at most ${formatMoney(gp.saved, goal.currency)}` });
  const form = useForm<{ amount: string; date: string; note: string; from: string }>({ resolver: zodResolver(schema), defaultValues: { amount: '', date: todayISO(), note: '', from: '' } });
  const { register, handleSubmit, formState: { errors } } = form;
  const save = useAction((v: { amount: string; date: string; note: string; from: string }) => {
    const c = parseMoney(v.amount)!;
    return repo.addContribution({ goal_id: goal.id, amount: mode === 'deposit' ? c : -c, date: v.date, note: v.note.trim() || null, from_account_id: v.from || null });
  }, { success: mode === 'deposit' ? 'Contribution added' : 'Withdrawal recorded', onSuccess: onClose });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={mode === 'deposit' ? `Add to ${goal.name}` : `Withdraw from ${goal.name}`}
      description={`Currently saved: ${formatMoney(gp.saved, goal.currency)}`}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form="contrib-form" loading={save.isPending}>{mode === 'deposit' ? 'Add money' : 'Withdraw'}</Button></>}>
      <form id="contrib-form" className="space-y-4" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount" htmlFor="c-amt" error={errors.amount?.message}><Input id="c-amt" autoFocus inputMode="decimal" placeholder="0.00" {...register('amount')} /></Field>
          <Field label="Date" htmlFor="c-date" error={errors.date?.message}><Input id="c-date" type="date" {...register('date')} /></Field>
        </div>
        {linked ? (
          <Field label={mode === 'deposit' ? 'Move money from (optional)' : 'Move money to (optional)'} htmlFor="c-from"
            hint={`Choosing an account records a transfer ${mode === 'deposit' ? `into ${linked.name}` : `out of ${linked.name}`}. Leave empty if the money is already in ${linked.name}. Transfers are never counted as expenses.`}>
            <Select id="c-from" {...register('from')}>
              <option value="">No transfer — allocation only</option>
              {sources.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </Field>
        ) : (
          <p className="rounded-md bg-secondary p-3 text-xs text-muted-foreground">This goal isn't linked to an account, so this is recorded as an allocation only — account balances don't change. Link an account to move money with a transfer.</p>
        )}
        <Field label="Note (optional)" htmlFor="c-note" error={errors.note?.message}><Input id="c-note" {...register('note')} /></Field>
      </form>
    </Dialog>
  );
}

function HistoryDialog({ goal, onClose }: { goal: SavingsGoal; onClose: () => void }) {
  const core = useCoreData();
  const prefs = usePrefs();
  const list = core.contributions.filter((c) => c.goal_id === goal.id);
  const [removing, setRemoving] = React.useState<string | null>(null);
  const del = useAction((id: string) => repo.deleteContribution(id), { success: 'Entry removed', onSuccess: () => setRemoving(null) });
  let running = list.reduce((s, c) => s + c.amount, 0);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`${goal.name} — savings history`}>
      {list.length === 0 ? <EmptyState icon={History} title="No contributions yet" /> : (
        <ul className="divide-y rounded-lg border">
          {list.map((c) => {
            const bal = running;
            running -= c.amount;
            return (
              <li key={c.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{c.amount > 0 ? 'Contribution' : 'Withdrawal'} {c.transaction_id && <Badge tone="outline">Transfer</Badge>}</p>
                  <p className="truncate text-xs text-muted-foreground">{formatDate(c.date, prefs.date_format)}{c.note ? ` · ${c.note}` : ''}</p>
                </div>
                <div className="text-right">
                  <p className={cn('tabular font-medium', c.amount > 0 ? 'text-positive' : 'text-negative')}>{formatMoney(c.amount, goal.currency, { signed: true })}</p>
                  <p className="tabular text-[11px] text-muted-foreground">Balance {formatMoney(bal, goal.currency)}</p>
                </div>
                <Button variant="ghost" size="icon" aria-label="Remove entry" onClick={() => setRemoving(c.id)}><Trash2 /></Button>
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)} title="Remove this entry?"
        description="The contribution is removed from the goal. If it created a transfer between accounts, that transfer is removed too." confirmLabel="Remove"
        loading={del.isPending} onConfirm={() => removing && del.mutate(removing)} />
    </Dialog>
  );
}

export default function Goals() {
  const [params, setParams] = useSearchParams();
  const core = useCoreData();
  const prefs = usePrefs();
  const [tab, setTab] = React.useState<'active' | 'completed' | 'archived'>('active');
  const [editing, setEditing] = React.useState<SavingsGoal | null | 'new'>(params.get('new') ? 'new' : null);
  const [contrib, setContrib] = React.useState<{ goal: SavingsGoal; mode: 'deposit' | 'withdraw' } | null>(null);
  const [history, setHistory] = React.useState<SavingsGoal | null>(null);
  const [deleting, setDeleting] = React.useState<SavingsGoal | null>(null);
  const today = todayISO();

  const setStatus = useAction((a: { goal: SavingsGoal; status: SavingsGoal['status'] }) =>
    repo.updateGoal(a.goal.id, { status: a.status, completed_at: a.status === 'completed' ? new Date().toISOString() : null }),
    { success: (_r, a) => (a.status === 'completed' ? 'Goal marked as completed 🎉' : a.status === 'archived' ? 'Goal archived' : 'Goal reopened') });
  const del = useAction((id: string) => repo.deleteGoal(id), { success: 'Goal deleted', onSuccess: () => setDeleting(null) });

  const goals = core.goals.filter((g) => g.status === tab);
  const closeDialog = () => { setEditing(null); if (params.get('new')) setParams({}); };
  const totalsByCur = new Map<string, { saved: number; target: number }>();
  for (const g of core.goals.filter((x) => x.status === 'active')) {
    const gp = goalProgress(g, core.contributions, today);
    const t = totalsByCur.get(g.currency) ?? { saved: 0, target: 0 };
    totalsByCur.set(g.currency, { saved: t.saved + gp.saved, target: t.target + g.target_amount });
  }

  return (
    <div>
      <PageHeader title="Savings Goals" description="Set targets, track contributions, and see how much to save each month."
        actions={<Button onClick={() => setEditing('new')}><Plus /> New goal</Button>} />
      {totalsByCur.size > 0 && (
        <div className="mb-6 grid gap-3 sm:grid-cols-3">
          {[...totalsByCur.entries()].map(([cur, t]) => (
            <Card key={cur} className="p-4">
              <p className="text-xs font-medium text-muted-foreground">Saved toward active goals ({cur})</p>
              <p className="tabular mt-1 text-xl font-semibold">{formatMoney(t.saved, cur)} <span className="text-sm font-normal text-muted-foreground">of {formatMoney(t.target, cur)}</span></p>
              <Progress value={t.target ? (t.saved / t.target) * 100 : 0} className="mt-2" label={`Total progress ${cur}`} />
            </Card>
          ))}
        </div>
      )}
      <div className="mb-4"><Segmented label="Goal status" value={tab} onChange={setTab} options={[{ value: 'active', label: 'Active' }, { value: 'completed', label: 'Completed' }, { value: 'archived', label: 'Archived' }]} /></div>

      {core.isLoading ? <div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-64" /><Skeleton className="h-64" /></div> : goals.length === 0 ? (
        <Card><EmptyState icon={PiggyBank} title={tab === 'active' ? 'No active goals' : `No ${tab} goals`} description={tab === 'active' ? 'Create a goal such as an emergency fund, a vacation or a new laptop.' : undefined}
          action={tab === 'active' ? <Button onClick={() => setEditing('new')}><Plus /> New goal</Button> : undefined} /></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {goals.map((g) => {
            const gp = goalProgress(g, core.contributions, today);
            const acc = core.accounts.find((a) => a.id === g.account_id);
            const reached = gp.progressRaw >= 100;
            return (
              <Card key={g.id} className="flex flex-col p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 truncate font-semibold">{g.name}{g.is_demo && <DemoBadge />}</p>
                    <p className="text-xs text-muted-foreground">{acc ? `Kept in ${acc.name}` : 'No linked account'}</p>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Actions for ${g.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                    <DropdownMenuContent>
                      <DropdownMenuItem onSelect={() => setEditing(g)}><Pencil /> Edit</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setHistory(g)}><History /> Savings history</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      {g.status !== 'completed' && <DropdownMenuItem onSelect={() => setStatus.mutate({ goal: g, status: 'completed' })}><CheckCircle2 /> Mark as completed</DropdownMenuItem>}
                      {g.status !== 'active' && <DropdownMenuItem onSelect={() => setStatus.mutate({ goal: g, status: 'active' })}><RotateCcw /> Reopen</DropdownMenuItem>}
                      {g.status !== 'archived' && <DropdownMenuItem onSelect={() => setStatus.mutate({ goal: g, status: 'archived' })}><Archive /> Archive</DropdownMenuItem>}
                      <DropdownMenuItem destructive onSelect={() => setDeleting(g)}><Trash2 /> Delete</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <div className="mt-4 flex items-end justify-between">
                  <div>
                    <p className="tabular text-2xl font-semibold">{formatMoney(gp.saved, g.currency)}</p>
                    <p className="tabular text-xs text-muted-foreground">of {formatMoney(g.target_amount, g.currency)}</p>
                  </div>
                  <p className="text-lg font-semibold" style={{ color: g.color }}>{gp.progressRaw.toFixed(0)}%</p>
                </div>
                <Progress value={gp.progress} tone={g.color} className="mt-3 h-2.5" label={`${g.name} ${gp.progressRaw.toFixed(0)}% funded`} />
                <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
                  <div><dt className="text-muted-foreground">Remaining</dt><dd className="tabular font-medium">{formatMoney(gp.remaining, g.currency)}</dd></div>
                  <div><dt className="text-muted-foreground">Target date</dt><dd className={cn('font-medium', gp.overdue && 'text-negative')}>{g.target_date ? formatDate(g.target_date, prefs.date_format) : '—'}{gp.overdue && ' (passed)'}</dd></div>
                  <div className="col-span-2">
                    <dt className="flex items-center gap-1 text-muted-foreground">Required monthly saving <InfoTip content="Remaining amount ÷ months until the target date (partial months count as a full month, rounded up)." /></dt>
                    <dd className="tabular font-medium">{reached ? 'Target reached' : gp.requiredMonthly !== null ? `${formatMoney(gp.requiredMonthly, g.currency)} / month for ${gp.monthsLeft} month${gp.monthsLeft === 1 ? '' : 's'}` : 'Set a target date to calculate'}</dd>
                  </div>
                </dl>
                {reached && g.status === 'active' && (
                  <button onClick={() => setStatus.mutate({ goal: g, status: 'completed' })} className="mt-3 flex items-center gap-2 rounded-md bg-positive/10 p-2 text-left text-xs font-medium text-positive">
                    <Trophy className="h-4 w-4" /> Target reached! Mark this goal as completed.
                  </button>
                )}
                <div className="mt-auto flex gap-2 pt-4">
                  <Button size="sm" className="flex-1" onClick={() => setContrib({ goal: g, mode: 'deposit' })} disabled={g.status === 'archived'}><Plus /> Add money</Button>
                  <Button size="sm" variant="outline" className="flex-1" onClick={() => setContrib({ goal: g, mode: 'withdraw' })} disabled={gp.saved <= 0}><Minus /> Withdraw</Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {editing && <GoalDialog goal={editing === 'new' ? null : editing} onClose={closeDialog} />}
      {contrib && <ContributionDialog goal={contrib.goal} mode={contrib.mode} onClose={() => setContrib(null)} />}
      {history && <HistoryDialog goal={history} onClose={() => setHistory(null)} />}
      <ConfirmDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} title={`Delete “${deleting?.name}”?`}
        description="The goal and its contribution history are deleted. Transfers already recorded between accounts stay in your transactions. This cannot be undone."
        loading={del.isPending} onConfirm={() => deleting && del.mutate(deleting.id)} />
    </div>
  );
}
