import type { Page, Transaction, TransactionQuery } from '@/data/types';

/** In-memory implementation of TransactionQuery (local adapter + tests). Mirrors the Supabase query. */
export function applyTransactionQuery(all: Transaction[], q: TransactionQuery): Page<Transaction> {
  const search = q.search?.trim().toLowerCase();
  let rows = all.filter((t) => {
    if (q.type && q.type !== 'all' && t.type !== q.type) return false;
    if (q.categoryIds?.length && (!t.category_id || !q.categoryIds.includes(t.category_id))) return false;
    if (q.accountId && t.account_id !== q.accountId && t.transfer_account_id !== q.accountId) return false;
    if (q.paymentMethod && t.payment_method !== q.paymentMethod) return false;
    if (q.from && t.date < q.from) return false;
    if (q.to && t.date > q.to) return false;
    if (q.minAmount !== undefined && t.amount < q.minAmount) return false;
    if (q.maxAmount !== undefined && t.amount > q.maxAmount) return false;
    if (search && !t.description.toLowerCase().includes(search) && !(t.notes ?? '').toLowerCase().includes(search)) return false;
    return true;
  });
  const dir = q.sortDir === 'asc' ? 1 : -1;
  const by = q.sortBy ?? 'date';
  rows = rows.sort((a, b) => {
    let c = 0;
    if (by === 'amount') c = a.amount - b.amount;
    else if (by === 'description') c = a.description.localeCompare(b.description);
    else c = a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
    if (c === 0) c = a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;
    return c * dir;
  });
  const total = rows.length;
  if (q.pageSize) {
    const page = q.page ?? 0;
    rows = rows.slice(page * q.pageSize, page * q.pageSize + q.pageSize);
  }
  return { rows, total };
}
