import type { Account, Category, Transaction } from '@/data/types';
import { BUDGET_STATUS_LABEL, type BudgetProgress, type BudgetStatus } from '@/lib/finance';
import { formatMoney } from '@/lib/money';
import { formatDate } from '@/lib/dates';
import { Badge, Progress } from '@/components/ui/primitives';
import { Amount, CategoryIcon, DemoBadge } from '@/components/shared';
import { ArrowLeftRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export const statusTone = (s: BudgetStatus) => (s === 'exceeded' ? 'negative' : s === 'normal' ? 'positive' : 'warning') as 'negative' | 'positive' | 'warning';

export function BudgetStatusBadge({ status }: { status: BudgetStatus }) {
  return <Badge tone={statusTone(status)}>{BUDGET_STATUS_LABEL[status]}</Badge>;
}

export function BudgetBar({ p, category, compact }: { p: BudgetProgress; category?: Category; compact?: boolean }) {
  const name = p.budget.name;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="flex min-w-0 items-center gap-2">
          {category && <CategoryIcon category={category} size="sm" />}
          <span className="truncate font-medium">{name}</span>
          {p.budget.is_demo && !compact && <DemoBadge />}
        </span>
        <span className="tabular shrink-0 text-xs text-muted-foreground">
          <span className={cn('font-medium text-foreground', p.status === 'exceeded' && 'text-negative')}>{formatMoney(p.spent, p.budget.currency)}</span>
          {' / '}{formatMoney(p.budget.amount, p.budget.currency)}
        </span>
      </div>
      <Progress value={p.utilization} tone={statusTone(p.status)} label={`${name} budget ${p.utilization.toFixed(0)}% used`} />
      {!compact && (
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>{p.utilization.toFixed(0)}% used · <BudgetStatusText status={p.status} /></span>
          <span className={cn(p.remaining < 0 && 'text-negative')}>{p.remaining >= 0 ? `${formatMoney(p.remaining, p.budget.currency)} left` : `${formatMoney(-p.remaining, p.budget.currency)} over`}</span>
        </div>
      )}
    </div>
  );
}

function BudgetStatusText({ status }: { status: BudgetStatus }) {
  return <span className={cn(status === 'exceeded' ? 'text-negative' : status === 'normal' ? '' : 'text-warning')}>{BUDGET_STATUS_LABEL[status]}</span>;
}

export const TYPE_LABEL: Record<Transaction['type'], string> = { income: 'Income', expense: 'Expense', refund: 'Refund', transfer: 'Transfer' };

export function TransactionRow({ t, accounts, categories, dateFormat, onClick }: {
  t: Transaction; accounts: Account[]; categories: Category[]; dateFormat: string; onClick?: () => void;
}) {
  const acc = accounts.find((a) => a.id === t.account_id);
  const to = t.transfer_account_id ? accounts.find((a) => a.id === t.transfer_account_id) : null;
  const cat = categories.find((c) => c.id === t.category_id);
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left hover:bg-secondary">
      {t.type === 'transfer' ? (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-muted-foreground"><ArrowLeftRight className="h-4 w-4" /></span>
      ) : <CategoryIcon category={cat} />}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5"><span className="truncate text-sm font-medium">{t.description}</span>{t.is_demo && <DemoBadge />}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {t.type === 'transfer' ? `${acc?.name ?? '—'} → ${to?.name ?? '—'}` : `${cat?.name ?? 'Uncategorised'} · ${acc?.name ?? '—'}`} · {formatDate(t.date, dateFormat)}
        </span>
      </span>
      <span className="text-right">
        <Amount cents={t.amount} currency={acc?.currency ?? 'USD'} type={t.type} className="block text-sm" />
        <span className="text-[11px] text-muted-foreground">{TYPE_LABEL[t.type]}</span>
      </span>
    </button>
  );
}
