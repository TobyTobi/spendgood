import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Archive, ArchiveRestore, ArrowLeftRight, List, MoreHorizontal, Pencil, Plus, Wallet } from 'lucide-react';
import type { Account, AccountType } from '@/data/types';
import { ACCOUNT_TYPE_LABELS } from '@/data/types';
import { repo } from '@/data';
import { useAction, useBalances, usePrefs, useTransactions } from '@/hooks/useData';
import { useQuickActions } from '@/features/QuickActions';
import { CURRENCIES, formatMoney, parseMoney, toDecimalString } from '@/lib/money';
import { moneyString, optionalText } from '@/lib/validation';
import { totalsByCurrency } from '@/lib/finance';
import { Button } from '@/components/ui/button';
import { Badge, Card, Field, Input, Select, Skeleton, Textarea } from '@/components/ui/primitives';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, InfoTip } from '@/components/ui/menu';
import { ACCOUNT_ICONS, DemoBadge, EmptyState, PageHeader } from '@/components/shared';
import { cn } from '@/lib/utils';

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
  type: z.enum(['cash', 'checking', 'savings', 'bank', 'digital_wallet', 'credit_card', 'investment', 'other']),
  currency: z.string().regex(/^[A-Z]{3}$/),
  opening_balance: moneyString({ allowZero: true, allowNegative: true, label: 'Opening balance' }),
  description: optionalText(500),
});
type Values = z.infer<typeof schema>;

function AccountDialog({ account, onClose }: { account: Account | null; onClose: () => void }) {
  const prefs = usePrefs();
  const txs = useTransactions().data ?? [];
  const hasTx = !!account && txs.some((t) => t.account_id === account.id || t.transfer_account_id === account.id);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: account
      ? { name: account.name, type: account.type, currency: account.currency, opening_balance: toDecimalString(account.opening_balance), description: account.description ?? '' }
      : { name: '', type: 'checking', currency: prefs.default_currency, opening_balance: '0.00', description: '' },
  });
  const { register, handleSubmit, formState: { errors } } = form;
  const save = useAction(
    (v: Values) => {
      const input = { name: v.name.trim(), type: v.type as AccountType, currency: v.currency, opening_balance: parseMoney(v.opening_balance)!, description: v.description.trim() || null };
      return account ? repo.updateAccount(account.id, input) : repo.createAccount(input);
    },
    { success: account ? 'Account updated' : 'Account created', onSuccess: onClose },
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={account ? 'Edit account' : 'New account'}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form="acc-form" loading={save.isPending}>Save</Button></>}>
      <form id="acc-form" className="space-y-4" onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
        <Field label="Account name" htmlFor="acc-name" error={errors.name?.message}>
          <Input id="acc-name" autoFocus placeholder="e.g. Main Checking" aria-invalid={!!errors.name} {...register('name')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type" htmlFor="acc-type">
            <Select id="acc-type" {...register('type')}>
              {Object.entries(ACCOUNT_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Currency" htmlFor="acc-cur" hint={hasTx ? 'Locked: account has transactions' : undefined}>
            <Select id="acc-cur" disabled={hasTx} {...register('currency')}>
              {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="Opening balance" htmlFor="acc-open" error={errors.opening_balance?.message}
          hint="Balance on the day you start tracking. For credit cards, enter money owed as a negative number.">
          <Input id="acc-open" inputMode="decimal" aria-invalid={!!errors.opening_balance} {...register('opening_balance')} />
        </Field>
        <Field label="Description (optional)" htmlFor="acc-desc" error={errors.description?.message}>
          <Textarea id="acc-desc" rows={2} {...register('description')} />
        </Field>
      </form>
    </Dialog>
  );
}

export default function Accounts() {
  const [params, setParams] = useSearchParams();
  const { accounts, balances, isLoading } = useBalances();
  const txs = useTransactions().data ?? [];
  const quick = useQuickActions();
  const [editing, setEditing] = React.useState<Account | null | 'new'>(params.get('new') ? 'new' : null);
  const [archiving, setArchiving] = React.useState<Account | null>(null);
  const [showArchived, setShowArchived] = React.useState(false);

  const archive = useAction((a: Account) => repo.updateAccount(a.id, { is_archived: !a.is_archived }), {
    success: (_r, a) => (a.is_archived ? 'Account restored' : 'Account archived'),
    onSuccess: () => setArchiving(null),
  });

  const active = accounts.filter((a) => !a.is_archived);
  const archived = accounts.filter((a) => a.is_archived);
  const totals = totalsByCurrency(accounts, balances);
  const closeDialog = () => { setEditing(null); if (params.get('new')) setParams({}); };

  const card = (a: Account) => {
    const Icon = ACCOUNT_ICONS[a.type];
    const bal = balances.get(a.id) ?? a.opening_balance;
    const count = txs.filter((t) => t.account_id === a.id || t.transfer_account_id === a.id).length;
    return (
      <Card key={a.id} className={cn('flex flex-col p-5', a.is_archived && 'opacity-70')}>
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary"><Icon className="h-5 w-5" aria-hidden /></span>
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 truncate font-medium">{a.name}{a.is_demo && <DemoBadge />}</p>
              <p className="text-xs text-muted-foreground">{ACCOUNT_TYPE_LABELS[a.type]} · {a.currency}{a.is_archived && ' · Archived'}</p>
            </div>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Actions for ${a.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => setEditing(a)}><Pencil /> Edit</DropdownMenuItem>
              <DropdownMenuItem asChild><Link to={`/transactions?account=${a.id}`}><List /> View transactions</Link></DropdownMenuItem>
              {!a.is_archived && <DropdownMenuItem onSelect={() => quick.openTransaction({ type: 'transfer', accountId: a.id })}><ArrowLeftRight /> Transfer from here</DropdownMenuItem>}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => (a.is_archived ? archive.mutate(a) : setArchiving(a))}>{a.is_archived ? <><ArchiveRestore /> Restore</> : <><Archive /> Archive</>}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <p className={cn('tabular mt-5 text-2xl font-semibold tracking-tight', bal < 0 && 'text-negative')}>{formatMoney(bal, a.currency)}</p>
        <p className="mt-1 text-xs text-muted-foreground">Opening {formatMoney(a.opening_balance, a.currency)} · {count} transaction{count === 1 ? '' : 's'}</p>
        {a.description && <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">{a.description}</p>}
        <div className="mt-4 flex gap-2 border-t pt-3">
          <Button variant="ghost" size="sm" asChild><Link to={`/transactions?account=${a.id}`}>Transactions</Link></Button>
          {!a.is_archived && <Button variant="ghost" size="sm" onClick={() => quick.openTransaction({ type: 'transfer', accountId: a.id })}><ArrowLeftRight /> Transfer</Button>}
        </div>
      </Card>
    );
  };

  return (
    <div>
      <PageHeader title="Accounts" description="Balances are calculated from each account's opening balance and its recorded transactions."
        actions={<>
          <Button variant="outline" onClick={() => quick.openTransaction({ type: 'transfer' })} disabled={active.length < 2}><ArrowLeftRight /> Transfer</Button>
          <Button onClick={() => setEditing('new')}><Plus /> New account</Button>
        </>} />

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-48" />)}</div>
      ) : accounts.length === 0 ? (
        <Card><EmptyState icon={Wallet} title="No accounts yet" description="Add the bank accounts, cards, wallets and cash you want to track." action={<Button onClick={() => setEditing('new')}><Plus /> New account</Button>} /></Card>
      ) : (
        <>
          <Card className="mb-6 p-5">
            <div className="flex items-center gap-1.5 text-sm text-muted-foreground">Total balance by currency
              <InfoTip content="Balances in different currencies are shown separately. No exchange-rate provider is configured, so they are never converted or added together." />
            </div>
            <div className="mt-2 flex flex-wrap gap-x-8 gap-y-2">
              {[...totals.entries()].map(([cur, v]) => (
                <div key={cur}><span className={cn('tabular text-2xl font-semibold', v < 0 && 'text-negative')}>{formatMoney(v, cur)}</span> <Badge tone="outline">{cur}</Badge></div>
              ))}
            </div>
          </Card>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{active.map(card)}</div>
          {archived.length > 0 && (
            <div className="mt-8">
              <Button variant="ghost" onClick={() => setShowArchived((s) => !s)} aria-expanded={showArchived}>{showArchived ? 'Hide' : 'Show'} archived accounts ({archived.length})</Button>
              {showArchived && <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{archived.map(card)}</div>}
            </div>
          )}
        </>
      )}

      {editing && <AccountDialog account={editing === 'new' ? null : editing} onClose={closeDialog} />}
      <ConfirmDialog open={!!archiving} onOpenChange={(o) => !o && setArchiving(null)} title={`Archive ${archiving?.name}?`}
        description="Archived accounts are hidden from forms and totals but keep their full transaction history. You can restore them at any time."
        confirmLabel="Archive" destructive={false} loading={archive.isPending} onConfirm={() => archiving && archive.mutate(archiving)} />
    </div>
  );
}
