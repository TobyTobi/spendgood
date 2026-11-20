import * as React from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import type { Transaction, TransactionInput, TransactionType } from '@/data/types';
import { PAYMENT_METHODS } from '@/data/types';
import { repo } from '@/data';
import { transactionFormSchema, type TransactionFormValues, validateTransaction } from '@/lib/validation';
import { parseMoney, toDecimalString, currencySymbol } from '@/lib/money';
import { todayISO } from '@/lib/dates';
import { useAccounts, useAction, useCategories, useBalances } from '@/hooks/useData';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/primitives';
import { Segmented } from '@/components/ui/menu';
import { formatMoney } from '@/lib/money';

interface OpenArgs {
  type?: TransactionType;
  transaction?: Transaction; // edit
  duplicate?: boolean; // prefill from transaction but create new
  accountId?: string;
}

const Ctx = React.createContext<{ openTransaction: (a?: OpenArgs) => void }>({ openTransaction: () => {} });
export const useQuickActions = () => React.useContext(Ctx);

export function QuickActionsProvider({ children }: { children: React.ReactNode }) {
  const [args, setArgs] = React.useState<OpenArgs | null>(null);
  return (
    <Ctx.Provider value={{ openTransaction: (a = {}) => setArgs(a) }}>
      {children}
      {args && <TransactionDialog args={args} onClose={() => setArgs(null)} />}
    </Ctx.Provider>
  );
}

const TYPE_OPTIONS: { value: TransactionType; label: string }[] = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'refund', label: 'Refund' },
  { value: 'transfer', label: 'Transfer' },
];

function TransactionDialog({ args, onClose }: { args: OpenArgs; onClose: () => void }) {
  const accountsQ = useAccounts();
  const categoriesQ = useCategories();
  const { balances } = useBalances();
  const accounts = (accountsQ.data ?? []).filter((a) => !a.is_archived || a.id === args.transaction?.account_id);
  const categories = categoriesQ.data ?? [];
  const editing = args.transaction && !args.duplicate ? args.transaction : null;
  const src = args.transaction;

  const lastAccount = typeof localStorage !== 'undefined' ? localStorage.getItem('lw-last-account') : null;
  const defaultAccount = args.accountId ?? src?.account_id ?? (accounts.find((a) => a.id === lastAccount)?.id ?? accounts[0]?.id ?? '');

  const form = useForm<TransactionFormValues>({
    resolver: zodResolver(transactionFormSchema),
    defaultValues: {
      type: src?.type ?? args.type ?? 'expense',
      description: src?.description ?? '',
      amount: src ? toDecimalString(src.amount) : '',
      account_id: defaultAccount,
      transfer_account_id: src?.transfer_account_id ?? '',
      category_id: src?.category_id ?? '',
      date: args.duplicate ? todayISO() : src?.date ?? todayISO(),
      payment_method: src?.payment_method ?? '',
      notes: src?.notes ?? '',
    },
  });
  const { register, handleSubmit, watch, setValue, formState: { errors } } = form;
  const type = watch('type');
  const accountId = watch('account_id');
  const kind = type === 'income' ? 'income' : 'expense';
  const account = accounts.find((a) => a.id === accountId);
  const kindCats = categories.filter((c) => c.kind === kind);

  React.useEffect(() => {
    const cur = form.getValues('category_id');
    if (type === 'transfer') setValue('category_id', '');
    else if (cur && !kindCats.some((c) => c.id === cur)) setValue('category_id', '');
  }, [type]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => {
    if (!form.getValues('account_id') && accounts[0]) setValue('account_id', accounts[0].id);
  }, [accounts.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useAction(
    (input: TransactionInput) => (editing ? repo.updateTransaction(editing.id, input) : repo.createTransaction(input)),
    { success: editing ? 'Transaction updated' : args.duplicate ? 'Transaction duplicated' : 'Transaction added', onSuccess: onClose },
  );

  const onSubmit = handleSubmit((v) => {
    const input: TransactionInput = {
      type: v.type,
      description: v.description.trim(),
      amount: parseMoney(v.amount)!,
      account_id: v.account_id,
      transfer_account_id: v.type === 'transfer' ? v.transfer_account_id : null,
      category_id: v.type === 'transfer' ? null : v.category_id,
      date: v.date,
      payment_method: v.payment_method || null,
      notes: v.notes.trim() || null,
    };
    const err = validateTransaction(input, accountsQ.data ?? [], categories);
    if (err) { form.setError('root', { message: err }); return; }
    localStorage.setItem('lw-last-account', v.account_id);
    save.mutate(input);
  });

  const title = editing ? 'Edit transaction' : args.duplicate ? 'Duplicate transaction' : type === 'transfer' ? 'Transfer between accounts' : 'Add transaction';
  const destOptions = accounts.filter((a) => a.id !== accountId && (!account || a.currency === account.currency));

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={title}
      description={type === 'transfer' ? 'Moves money between your accounts. Transfers are not counted as income or expenses.' : undefined}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="tx-form" loading={save.isPending} disabled={accounts.length === 0}>{editing ? 'Save changes' : 'Save'}</Button>
        </>
      }
    >
      {accounts.length === 0 && !accountsQ.isLoading ? (
        <div className="rounded-md bg-secondary p-4 text-sm">
          You need an account before recording transactions. <Link to="/accounts?new=1" onClick={onClose} className="font-medium text-positive underline">Create an account</Link>.
        </div>
      ) : (
        <form id="tx-form" onSubmit={onSubmit} className="space-y-4" noValidate>
          <Controller
            control={form.control}
            name="type"
            render={({ field }) => (
              <div className="overflow-x-auto"><Segmented label="Transaction type" value={field.value} onChange={field.onChange} options={TYPE_OPTIONS} /></div>
            )}
          />
          {type === 'refund' && <p className="text-xs text-muted-foreground">A refund returns money for an earlier expense. It reduces spending in its category and increases the account balance.</p>}
          <Field label="Description" htmlFor="tx-desc" error={errors.description?.message}>
            <Input id="tx-desc" autoFocus placeholder={type === 'income' ? 'e.g. Monthly salary' : type === 'transfer' ? 'e.g. Move to savings' : 'e.g. Weekly groceries'} aria-invalid={!!errors.description} {...register('description')} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`Amount${account ? ` (${currencySymbol(account.currency)})` : ''}`} htmlFor="tx-amount" error={errors.amount?.message}>
              <Input id="tx-amount" inputMode="decimal" placeholder="0.00" autoComplete="off" aria-invalid={!!errors.amount} {...register('amount')} />
            </Field>
            <Field label="Date" htmlFor="tx-date" error={errors.date?.message}>
              <Input id="tx-date" type="date" aria-invalid={!!errors.date} {...register('date')} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={type === 'transfer' ? 'From account' : 'Account'} htmlFor="tx-account" error={errors.account_id?.message}
              hint={account ? `Balance: ${formatMoney(balances.get(account.id) ?? 0, account.currency)}` : undefined}>
              <Select id="tx-account" {...register('account_id')}>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
              </Select>
            </Field>
            {type === 'transfer' ? (
              <Field label="To account" htmlFor="tx-to" error={errors.transfer_account_id?.message} hint={destOptions.length === 0 ? 'Transfers need another account in the same currency' : undefined}>
                <Select id="tx-to" aria-invalid={!!errors.transfer_account_id} {...register('transfer_account_id')}>
                  <option value="">Select account</option>
                  {destOptions.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </Select>
              </Field>
            ) : (
              <Field label="Category" htmlFor="tx-cat" error={errors.category_id?.message}>
                <Select id="tx-cat" aria-invalid={!!errors.category_id} {...register('category_id')}>
                  <option value="">Select category</option>
                  {kindCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
            )}
          </div>
          {type !== 'transfer' && (
            <Field label="Payment method" htmlFor="tx-pm">
              <Select id="tx-pm" {...register('payment_method')}>
                <option value="">Not specified</option>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </Select>
            </Field>
          )}
          <Field label="Notes (optional)" htmlFor="tx-notes" error={errors.notes?.message}>
            <Textarea id="tx-notes" rows={2} {...register('notes')} />
          </Field>
          {errors.root && <p role="alert" className="rounded-md bg-negative/10 p-2 text-sm text-negative">{errors.root.message}</p>}
        </form>
      )}
    </Dialog>
  );
}
