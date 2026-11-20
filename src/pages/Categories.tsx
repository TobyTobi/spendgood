import * as React from 'react';
import { Link } from 'react-router-dom';
import { FolderTree, Lock, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import type { Category, CategoryKind } from '@/data/types';
import { repo } from '@/data';
import { useAction, useCoreData, usePrefs } from '@/hooks/useData';
import { useDisplayCurrency } from '@/hooks/useCurrency';
import { accountIdsForCurrency, expensesByCategory, incomeByCategory } from '@/lib/finance';
import { formatMoney } from '@/lib/money';
import { periodRange } from '@/lib/dates';
import { Button } from '@/components/ui/button';
import { Card, Field, Input, Select, Skeleton } from '@/components/ui/primitives';
import { ConfirmDialog, Dialog } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Segmented } from '@/components/ui/menu';
import { CATEGORY_ICONS, CategoryIcon, EmptyState, PageHeader } from '@/components/shared';
import { cn } from '@/lib/utils';

const COLORS = ['#0f766e', '#16a34a', '#ea580c', '#2563eb', '#ca8a04', '#dc2626', '#9333ea', '#db2777', '#4f46e5', '#0891b2', '#7c3aed', '#e11d48', '#475569', '#b45309', '#64748b', '#0d9488'];

function CategoryDialog({ category, kind, onClose }: { category: Category | null; kind: CategoryKind; onClose: () => void }) {
  const [name, setName] = React.useState(category?.name ?? '');
  const [icon, setIcon] = React.useState(category?.icon ?? 'tag');
  const [color, setColor] = React.useState(category?.color ?? COLORS[3]);
  const [k, setK] = React.useState<CategoryKind>(category?.kind ?? kind);
  const [err, setErr] = React.useState<string | null>(null);
  const save = useAction(
    () => (category ? repo.updateCategory(category.id, { name: name.trim(), icon, color }) : repo.createCategory({ name: name.trim(), icon, color, kind: k })),
    { success: category ? 'Category updated' : 'Category created', onSuccess: onClose },
  );
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setErr('Name is required');
    if (name.trim().length > 60) return setErr('Maximum 60 characters');
    setErr(null);
    save.mutate(undefined);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={category ? 'Edit category' : 'New category'}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form="cat-form" loading={save.isPending}>Save</Button></>}>
      <form id="cat-form" className="space-y-4" onSubmit={submit} noValidate>
        {!category && <Segmented label="Category type" value={k} onChange={setK} options={[{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }]} />}
        <div className="flex items-end gap-3">
          <CategoryIcon category={{ icon, color }} size="lg" />
          <Field label="Name" htmlFor="cat-name" error={err ?? undefined} className="flex-1">
            <Input id="cat-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} aria-invalid={!!err} />
          </Field>
        </div>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Icon</legend>
          <div className="grid grid-cols-8 gap-1.5">
            {Object.entries(CATEGORY_ICONS).map(([key, Icon]) => (
              <button key={key} type="button" onClick={() => setIcon(key)} aria-label={key.replace(/-/g, ' ')} aria-pressed={icon === key}
                className={cn('flex h-9 items-center justify-center rounded-md border hover:bg-secondary', icon === key && 'border-positive bg-accent text-accent-foreground')}>
                <Icon className="h-4 w-4" />
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Color</legend>
          <div className="flex flex-wrap gap-2">
            {COLORS.map((c) => (
              <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Color ${c}`} aria-pressed={color === c}
                className={cn('h-7 w-7 rounded-full ring-offset-2 ring-offset-card', color === c && 'ring-2 ring-foreground')} style={{ background: c }} />
            ))}
          </div>
        </fieldset>
      </form>
    </Dialog>
  );
}

export default function Categories() {
  const core = useCoreData();
  const prefs = usePrefs();
  const { currency } = useDisplayCurrency(core.accounts, prefs.default_currency);
  const [kind, setKind] = React.useState<CategoryKind>('expense');
  const [editing, setEditing] = React.useState<Category | null | 'new'>(null);
  const [deleting, setDeleting] = React.useState<Category | null>(null);
  const [reassign, setReassign] = React.useState('');

  const range = periodRange('month');
  const ids = accountIdsForCurrency(core.accounts, currency);
  const totals = new Map((kind === 'expense' ? expensesByCategory(core.transactions, { range, accountIds: ids }) : incomeByCategory(core.transactions, { range, accountIds: ids })).map((t) => [t.categoryId, t.amount]));
  const usage = React.useMemo(() => {
    const m = new Map<string, number>();
    for (const t of core.transactions) if (t.category_id) m.set(t.category_id, (m.get(t.category_id) ?? 0) + 1);
    for (const r of core.recurring) m.set(r.category_id, (m.get(r.category_id) ?? 0) + 1);
    for (const b of core.budgets) if (b.category_id) m.set(b.category_id, (m.get(b.category_id) ?? 0) + 1);
    return m;
  }, [core.transactions, core.recurring, core.budgets]);

  const list = core.categories.filter((c) => c.kind === kind).sort((a, b) => (totals.get(b.id) ?? 0) - (totals.get(a.id) ?? 0) || a.name.localeCompare(b.name));
  const max = Math.max(1, ...list.map((c) => totals.get(c.id) ?? 0));
  const del = useAction(() => repo.deleteCategory(deleting!.id, reassign || null), { success: 'Category deleted', onSuccess: () => { setDeleting(null); setReassign(''); } });
  const delRefs = deleting ? usage.get(deleting.id) ?? 0 : 0;

  return (
    <div>
      <PageHeader title="Categories" description="Organise transactions and see where your money goes." actions={<Button onClick={() => setEditing('new')}><Plus /> New category</Button>} />
      <div className="mb-4 flex items-center justify-between gap-2">
        <Segmented label="Category type" value={kind} onChange={setKind} options={[{ value: 'expense', label: 'Expenses' }, { value: 'income', label: 'Income' }]} />
        <p className="text-xs text-muted-foreground">This month · {currency}</p>
      </div>
      {core.isLoading ? <Skeleton className="h-96" /> : list.length === 0 ? (
        <Card><EmptyState icon={FolderTree} title="No categories" /></Card>
      ) : (
        <Card className="divide-y">
          {list.map((c) => {
            const amt = totals.get(c.id) ?? 0;
            const n = usage.get(c.id) ?? 0;
            return (
              <div key={c.id} className="flex items-center gap-3 px-4 py-3">
                <CategoryIcon category={c} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 truncate text-sm font-medium">{c.name}{c.is_default && <Lock className="h-3 w-3 text-muted-foreground" aria-label="Default category" />}</p>
                    <Link to={`/transactions?category=${c.id}&from=${range.from}&to=${range.to}`} className="tabular text-sm font-medium hover:underline">{formatMoney(amt, currency)}</Link>
                  </div>
                  <div className="mt-1.5 flex items-center gap-3">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full" style={{ width: `${Math.max(0, (amt / max) * 100)}%`, background: c.color }} /></div>
                    <span className="w-24 text-right text-[11px] text-muted-foreground">{n} record{n === 1 ? '' : 's'}</span>
                  </div>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Actions for ${c.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                  <DropdownMenuContent>
                    <DropdownMenuItem onSelect={() => setEditing(c)}><Pencil /> Edit</DropdownMenuItem>
                    <DropdownMenuItem asChild><Link to={`/transactions?category=${c.id}`}>View transactions</Link></DropdownMenuItem>
                    <DropdownMenuItem destructive disabled={c.is_default} onSelect={() => setDeleting(c)}><Trash2 /> {c.is_default ? 'Default (cannot delete)' : 'Delete'}</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            );
          })}
        </Card>
      )}
      {editing && <CategoryDialog category={editing === 'new' ? null : editing} kind={kind} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => { if (!o) { setDeleting(null); setReassign(''); } }}
        title={`Delete “${deleting?.name}”?`}
        description={delRefs > 0
          ? <>This category is used by <strong>{delRefs}</strong> transaction(s), schedule(s) or budget(s). Choose a category to move them to before deleting.</>
          : 'This category is not used by any records. This cannot be undone.'}
        confirmLabel={delRefs > 0 ? 'Reassign and delete' : 'Delete'}
        loading={del.isPending}
        onConfirm={() => { if (delRefs > 0 && !reassign) return; del.mutate(undefined); }}
      >
        {delRefs > 0 && (
          <Field label="Reassign to" htmlFor="reassign" error={!reassign ? 'Required' : undefined}>
            <Select id="reassign" value={reassign} onChange={(e) => setReassign(e.target.value)}>
              <option value="">Select a category</option>
              {core.categories.filter((c) => c.kind === deleting?.kind && c.id !== deleting?.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
        )}
      </ConfirmDialog>
    </div>
  );
}
