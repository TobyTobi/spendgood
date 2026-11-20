import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Copy, Download, Eye, Filter, MoreHorizontal, Pencil, Plus, Receipt, Search, Trash2, Upload, X,
} from 'lucide-react';
import type { Transaction, TransactionQuery, TransactionType } from '@/data/types';
import { PAYMENT_METHODS } from '@/data/types';
import { repo } from '@/data';
import { useAccounts, useAction, useCategories, usePrefs, useTransactionPage, useTransactions } from '@/hooks/useData';
import { useQuickActions } from '@/features/QuickActions';
import { formatDate, todayISO } from '@/lib/dates';
import { parseMoney } from '@/lib/money';
import { downloadFile, transactionsToCsv } from '@/lib/csv';
import { applyTransactionQuery } from '@/lib/transactionQuery';
import { Button } from '@/components/ui/button';
import { Badge, Card, Field, Input, Select, Skeleton } from '@/components/ui/primitives';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/menu';
import { Amount, CategoryIcon, DemoBadge, EmptyState, ErrorState, PageHeader } from '@/components/shared';
import { TransactionRow, TYPE_LABEL } from '@/features/common';
import { ImportDialog } from '@/features/ImportDialog';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 25;

interface Filters {
  search: string; type: TransactionType | 'all'; category: string; account: string; payment: string;
  from: string; to: string; min: string; max: string;
}
const EMPTY: Filters = { search: '', type: 'all', category: '', account: '', payment: '', from: '', to: '', min: '', max: '' };

export default function Transactions() {
  const [params, setParams] = useSearchParams();
  const prefs = usePrefs();
  const accountsQ = useAccounts();
  const categoriesQ = useCategories();
  const allTx = useTransactions();
  const quick = useQuickActions();
  const accounts = accountsQ.data ?? [];
  const categories = categoriesQ.data ?? [];

  const [filters, setFilters] = React.useState<Filters>(() => ({
    ...EMPTY,
    category: params.get('category') ?? '',
    account: params.get('account') ?? '',
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
  }));
  const [search, setSearch] = React.useState(filters.search);
  const [showFilters, setShowFilters] = React.useState(() => !!(params.get('category') || params.get('from') || params.get('account')));
  const [sortBy, setSortBy] = React.useState<'date' | 'amount' | 'description'>('date');
  const [sortDir, setSortDir] = React.useState<'asc' | 'desc'>('desc');
  const [page, setPage] = React.useState(0);
  const [viewing, setViewing] = React.useState<Transaction | null>(null);
  const [deleting, setDeleting] = React.useState<Transaction | null>(null);
  const [importOpen, setImportOpen] = React.useState(params.get('import') === '1');

  React.useEffect(() => {
    const t = setTimeout(() => setFilters((f) => ({ ...f, search })), 250);
    return () => clearTimeout(t);
  }, [search]);
  React.useEffect(() => setPage(0), [filters, sortBy, sortDir]);

  const minC = filters.min ? parseMoney(filters.min) : null;
  const maxC = filters.max ? parseMoney(filters.max) : null;
  const query: TransactionQuery = {
    search: filters.search || undefined,
    type: filters.type,
    categoryIds: filters.category ? [filters.category] : undefined,
    accountId: filters.account || undefined,
    paymentMethod: filters.payment || undefined,
    from: filters.from || undefined,
    to: filters.to || undefined,
    minAmount: minC ?? undefined,
    maxAmount: maxC ?? undefined,
    sortBy, sortDir, page, pageSize: PAGE_SIZE,
  };
  const pageQ = useTransactionPage(query);
  const rows = pageQ.data?.rows ?? [];
  const total = pageQ.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const activeCount = (Object.keys(EMPTY) as (keyof Filters)[]).filter((k) => k !== 'search' && filters[k] !== EMPTY[k]).length;

  const del = useAction((id: string) => repo.deleteTransaction(id), { success: 'Transaction deleted', onSuccess: () => { setDeleting(null); setViewing(null); } });

  const toggleSort = (col: typeof sortBy) => {
    if (sortBy === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortBy(col); setSortDir(col === 'description' ? 'asc' : 'desc'); }
  };

  const exportCsv = (filtered: boolean) => {
    const all = allTx.data ?? [];
    const list = filtered ? applyTransactionQuery(all, { ...query, page: undefined, pageSize: undefined }).rows : all;
    downloadFile(`spendgood-transactions-${todayISO()}.csv`, transactionsToCsv(list, accounts, categories));
  };

  const set = (k: keyof Filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setFilters((f) => ({ ...f, [k]: e.target.value }));
  const clearFilters = () => { setFilters(EMPTY); setSearch(''); setParams({}); };
  const SortIcon = ({ col }: { col: typeof sortBy }) => (sortBy === col ? (sortDir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />) : null);
  const ariaSort = (col: typeof sortBy) => (sortBy === col ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none') as React.AriaAttributes['aria-sort'];
  const acc = (id: string | null) => accounts.find((a) => a.id === id);
  const cat = (id: string | null) => categories.find((c) => c.id === id);

  const actions = (t: Transaction) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Actions for ${t.description}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onSelect={() => setViewing(t)}><Eye /> View details</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => quick.openTransaction({ transaction: t })}><Pencil /> Edit</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => quick.openTransaction({ transaction: t, duplicate: true })}><Copy /> Duplicate</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive onSelect={() => setDeleting(t)}><Trash2 /> Delete</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div>
      <PageHeader
        title="Transactions"
        description="Every income, expense, refund and transfer across your accounts."
        actions={
          <>
            <Button variant="outline" onClick={() => setImportOpen(true)}><Upload /> Import</Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline"><Download /> Export</Button></DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem onSelect={() => exportCsv(true)}>Export filtered results (CSV)</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => exportCsv(false)}>Export all transactions (CSV)</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button onClick={() => quick.openTransaction()}><Plus /> Add transaction</Button>
          </>
        }
      />

      <Card className="mb-4 p-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input aria-label="Search transactions" placeholder="Search description or notes…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
          </div>
          <div className="flex gap-2">
            <Select aria-label="Transaction type" value={filters.type} onChange={set('type')} className="sm:w-36">
              <option value="all">All types</option><option value="income">Income</option><option value="expense">Expense</option><option value="refund">Refund</option><option value="transfer">Transfer</option>
            </Select>
            <Button variant={showFilters ? 'secondary' : 'outline'} onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}>
              <Filter /> Filters{activeCount > 0 && <Badge tone="navy">{activeCount}</Badge>}
            </Button>
          </div>
        </div>
        {showFilters && (
          <div className="mt-3 grid gap-3 border-t pt-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Category" htmlFor="f-cat">
              <Select id="f-cat" value={filters.category} onChange={set('category')}>
                <option value="">All categories</option>
                <optgroup label="Expense">{categories.filter((c) => c.kind === 'expense').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
                <optgroup label="Income">{categories.filter((c) => c.kind === 'income').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
              </Select>
            </Field>
            <Field label="Account" htmlFor="f-acc">
              <Select id="f-acc" value={filters.account} onChange={set('account')}>
                <option value="">All accounts</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.is_archived ? ' (archived)' : ''}</option>)}
              </Select>
            </Field>
            <Field label="Payment method" htmlFor="f-pm">
              <Select id="f-pm" value={filters.payment} onChange={set('payment')}>
                <option value="">Any method</option>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="From" htmlFor="f-from"><Input id="f-from" type="date" value={filters.from} onChange={set('from')} /></Field>
              <Field label="To" htmlFor="f-to"><Input id="f-to" type="date" value={filters.to} onChange={set('to')} /></Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Min amount" htmlFor="f-min" error={filters.min && minC === null ? 'Invalid' : undefined}><Input id="f-min" inputMode="decimal" value={filters.min} onChange={set('min')} placeholder="0.00" /></Field>
              <Field label="Max amount" htmlFor="f-max" error={filters.max && maxC === null ? 'Invalid' : undefined}><Input id="f-max" inputMode="decimal" value={filters.max} onChange={set('max')} placeholder="Any" /></Field>
            </div>
            <div className="flex items-end"><Button variant="ghost" onClick={clearFilters} disabled={activeCount === 0 && !search}><X /> Clear filters</Button></div>
          </div>
        )}
      </Card>

      {pageQ.error ? <ErrorState error={pageQ.error as Error} onRetry={() => pageQ.refetch()} /> : (
        <Card>
          {pageQ.isLoading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-11" />)}</div>
          ) : rows.length === 0 ? (
            <EmptyState
              icon={Receipt}
              title={total === 0 && activeCount === 0 && !filters.search ? 'No transactions yet' : 'No matching transactions'}
              description={activeCount || filters.search ? 'Try adjusting your search or filters.' : 'Add your first transaction or import a CSV file.'}
              action={activeCount || filters.search ? <Button variant="outline" onClick={clearFilters}>Clear filters</Button> : <Button onClick={() => quick.openTransaction()}><Plus /> Add transaction</Button>}
            />
          ) : (
            <>
              {/* Desktop table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <caption className="sr-only">Transactions, sorted by {sortBy} {sortDir}ending</caption>
                  <thead className="border-b bg-secondary/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th scope="col" aria-sort={ariaSort('date')} className="px-4 py-3 font-medium"><button className="inline-flex items-center gap-1" onClick={() => toggleSort('date')}>Date <SortIcon col="date" /></button></th>
                      <th scope="col" aria-sort={ariaSort('description')} className="px-4 py-3 font-medium"><button className="inline-flex items-center gap-1" onClick={() => toggleSort('description')}>Description <SortIcon col="description" /></button></th>
                      <th scope="col" className="px-4 py-3 font-medium">Category</th>
                      <th scope="col" className="px-4 py-3 font-medium">Account</th>
                      <th scope="col" className="px-4 py-3 font-medium">Type</th>
                      <th scope="col" aria-sort={ariaSort('amount')} className="px-4 py-3 text-right font-medium"><button className="inline-flex items-center gap-1" onClick={() => toggleSort('amount')}>Amount <SortIcon col="amount" /></button></th>
                      <th scope="col" className="w-12 px-2 py-3"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className={cn('divide-y', pageQ.isFetching && 'opacity-70')}>
                    {rows.map((t) => {
                      const c = cat(t.category_id);
                      const a = acc(t.account_id);
                      return (
                        <tr key={t.id} className="hover:bg-secondary/40">
                          <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDate(t.date, prefs.date_format)}</td>
                          <td className="max-w-[260px] px-4 py-3">
                            <button className="flex items-center gap-1.5 text-left font-medium hover:underline" onClick={() => setViewing(t)}>
                              <span className="truncate">{t.description}</span>{t.is_demo && <DemoBadge />}
                            </button>
                            {t.notes && <p className="truncate text-xs text-muted-foreground">{t.notes}</p>}
                          </td>
                          <td className="px-4 py-3">{t.type === 'transfer' ? <span className="text-muted-foreground">—</span> : <span className="flex items-center gap-2"><CategoryIcon category={c} size="sm" />{c?.name ?? '—'}</span>}</td>
                          <td className="px-4 py-3 text-muted-foreground">{t.type === 'transfer' ? `${a?.name ?? '—'} → ${acc(t.transfer_account_id)?.name ?? '—'}` : a?.name ?? '—'}</td>
                          <td className="px-4 py-3"><Badge tone={t.type === 'income' || t.type === 'refund' ? 'positive' : t.type === 'expense' ? 'negative' : 'neutral'}>{TYPE_LABEL[t.type]}</Badge></td>
                          <td className="whitespace-nowrap px-4 py-3 text-right"><Amount cents={t.amount} currency={a?.currency ?? 'USD'} type={t.type} /></td>
                          <td className="px-2 py-2">{actions(t)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {/* Mobile list */}
              <div className="divide-y p-2 md:hidden">
                {rows.map((t) => (
                  <div key={t.id} className="flex items-center">
                    <div className="min-w-0 flex-1"><TransactionRow t={t} accounts={accounts} categories={categories} dateFormat={prefs.date_format} onClick={() => setViewing(t)} /></div>
                    {actions(t)}
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between border-t px-4 py-3 text-sm">
                <span className="text-muted-foreground">{page * PAGE_SIZE + 1}–{Math.min(total, (page + 1) * PAGE_SIZE)} of {total}</span>
                <div className="flex items-center gap-1">
                  <Button variant="outline" size="icon" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label="Previous page"><ChevronLeft /></Button>
                  <span className="px-2 text-muted-foreground">Page {page + 1} of {pages}</span>
                  <Button variant="outline" size="icon" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)} aria-label="Next page"><ChevronRight /></Button>
                </div>
              </div>
            </>
          )}
        </Card>
      )}

      {viewing && (
        <Dialog open onOpenChange={(o) => !o && setViewing(null)} title="Transaction details"
          footer={<>
            <Button variant="outline" className="text-destructive" onClick={() => setDeleting(viewing)}><Trash2 /> Delete</Button>
            <Button variant="outline" onClick={() => { quick.openTransaction({ transaction: viewing, duplicate: true }); setViewing(null); }}><Copy /> Duplicate</Button>
            <Button onClick={() => { quick.openTransaction({ transaction: viewing }); setViewing(null); }}><Pencil /> Edit</Button>
          </>}>
          <div className="mb-4 text-center">
            <Amount cents={viewing.amount} currency={acc(viewing.account_id)?.currency ?? 'USD'} type={viewing.type} className="text-3xl font-semibold" />
            <p className="mt-1 font-medium">{viewing.description} {viewing.is_demo && <DemoBadge />}</p>
          </div>
          <dl className="divide-y rounded-lg border text-sm">
            {[
              ['Type', TYPE_LABEL[viewing.type]],
              ['Date', formatDate(viewing.date, prefs.date_format)],
              [viewing.type === 'transfer' ? 'From account' : 'Account', acc(viewing.account_id)?.name ?? '—'],
              ...(viewing.type === 'transfer' ? [['To account', acc(viewing.transfer_account_id)?.name ?? '—']] : [['Category', cat(viewing.category_id)?.name ?? '—']]),
              ['Payment method', viewing.payment_method ?? '—'],
              ['Notes', viewing.notes ?? '—'],
              ...(viewing.recurring_id ? [['Recurring', `Generated from schedule (${formatDate(viewing.recurring_occurrence, prefs.date_format)})`]] : []),
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 px-3 py-2.5"><dt className="text-muted-foreground">{k}</dt><dd className="text-right font-medium">{v}</dd></div>
            ))}
          </dl>
        </Dialog>
      )}

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete transaction?"
        description={<>“{deleting?.description}” will be permanently removed and account balances, budgets and reports will be recalculated. This cannot be undone.</>}
        loading={del.isPending}
        onConfirm={() => deleting && del.mutate(deleting.id)}
      />
      <ImportDialog open={importOpen} onOpenChange={(o) => { setImportOpen(o); if (!o && params.get('import')) setParams({}); }} />
    </div>
  );
}
