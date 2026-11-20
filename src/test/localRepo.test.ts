import { beforeEach, describe, expect, it } from 'vitest';
import { LocalRepository, type KV } from '@/data/localRepo';
import { computeAccountBalances, summarize } from '@/lib/finance';
import { todayISO } from '@/lib/dates';

class MemoryKV implements KV {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

let kv: MemoryKV;
let repo: LocalRepository;

beforeEach(() => {
  kv = new MemoryKV();
  repo = new LocalRepository(kv);
});

async function setup() {
  await repo.signUp('alice@example.test', 'password123', 'Alice');
  const checking = await repo.createAccount({ name: 'Checking', type: 'checking', currency: 'USD', opening_balance: 100000, description: null });
  const savings = await repo.createAccount({ name: 'Savings', type: 'savings', currency: 'USD', opening_balance: 0, description: null });
  const cats = await repo.listCategories();
  const groceries = cats.find((c) => c.name === 'Groceries')!;
  const salary = cats.find((c) => c.name === 'Salary')!;
  return { checking, savings, groceries, salary, cats };
}

describe('authentication', () => {
  it('registers, signs out, and signs back in; rejects bad credentials', async () => {
    await repo.signUp('bob@example.test', 'password123', 'Bob');
    expect((await repo.getUser())?.email).toBe('bob@example.test');
    await repo.signOut();
    expect(await repo.getUser()).toBeNull();
    await expect(repo.signIn('bob@example.test', 'wrongpass1')).rejects.toThrow('Invalid email or password');
    await expect(repo.signIn('nobody@example.test', 'password123')).rejects.toThrow('Invalid email or password');
    await repo.signIn('BOB@example.test', 'password123');
    expect((await repo.getUser())?.email).toBe('bob@example.test');
  });
  it('prevents duplicate registrations and does not store plain-text passwords', async () => {
    await repo.signUp('bob@example.test', 'password123', 'Bob');
    await expect(repo.signUp('bob@example.test', 'password123', 'Bob')).rejects.toThrow('already exists');
    expect([...kv.m.values()].join('')).not.toContain('password123');
  });
  it('requires the current password to change password', async () => {
    await repo.signUp('bob@example.test', 'password123', 'Bob');
    await expect(repo.updatePassword('newpass456', 'wrong')).rejects.toThrow('incorrect');
    await repo.updatePassword('newpass456', 'password123');
    await repo.signOut();
    await repo.signIn('bob@example.test', 'newpass456');
  });
  it('blocks data access when signed out', async () => {
    await expect(repo.listAccounts()).rejects.toThrow('not signed in');
  });
  it('seeds default categories on signup', async () => {
    const { cats } = await setup();
    expect(cats.filter((c) => c.kind === 'expense')).toHaveLength(15);
    expect(cats.filter((c) => c.kind === 'income')).toHaveLength(7);
  });
});

describe('user data isolation', () => {
  it("one user can never read or modify another user's records", async () => {
    const { checking, groceries } = await setup();
    const t = await repo.createTransaction({ type: 'expense', account_id: checking.id, transfer_account_id: null, category_id: groceries.id, amount: 500, description: 'Alice lunch', date: todayISO(), payment_method: null, notes: null });
    await repo.signOut();
    await repo.signUp('mallory@example.test', 'password123', 'Mallory');
    expect(await repo.listAccounts()).toEqual([]);
    expect(await repo.listTransactions()).toEqual([]);
    await expect(repo.updateTransaction(t.id, { type: 'expense', account_id: checking.id, transfer_account_id: null, category_id: groceries.id, amount: 1, description: 'hacked', date: todayISO(), payment_method: null, notes: null })).rejects.toThrow();
    await repo.deleteTransaction(t.id); // no-op for another user's id
    await expect(repo.createTransaction({ type: 'expense', account_id: checking.id, transfer_account_id: null, category_id: groceries.id, amount: 1, description: 'x', date: todayISO(), payment_method: null, notes: null })).rejects.toThrow('Account not found');
    await repo.signOut();
    await repo.signIn('alice@example.test', 'password123');
    const mine = await repo.listTransactions();
    expect(mine).toHaveLength(1);
    expect(mine[0].description).toBe('Alice lunch');
  });
});

describe('transactions CRUD and balances', () => {
  it('create, edit, delete update balances and totals', async () => {
    const { checking, groceries, salary } = await setup();
    const base = { transfer_account_id: null, payment_method: null, notes: null, date: todayISO() };
    await repo.createTransaction({ ...base, type: 'income', account_id: checking.id, category_id: salary.id, amount: 300000, description: 'Pay' });
    const e = await repo.createTransaction({ ...base, type: 'expense', account_id: checking.id, category_id: groceries.id, amount: 5000, description: 'Food' });
    let bal = computeAccountBalances(await repo.listAccounts(), await repo.listTransactions());
    expect(bal.get(checking.id)).toBe(100000 + 300000 - 5000);

    await repo.updateTransaction(e.id, { ...base, type: 'expense', account_id: checking.id, category_id: groceries.id, amount: 7500, description: 'Food (edited)' });
    bal = computeAccountBalances(await repo.listAccounts(), await repo.listTransactions());
    expect(bal.get(checking.id)).toBe(100000 + 300000 - 7500);

    await repo.deleteTransaction(e.id);
    bal = computeAccountBalances(await repo.listAccounts(), await repo.listTransactions());
    expect(bal.get(checking.id)).toBe(400000);
  });
  it('validates category kind, transfer shape, and currencies', async () => {
    const { checking, savings, groceries, salary } = await setup();
    const base = { payment_method: null, notes: null, date: todayISO(), description: 'x', amount: 100 };
    await expect(repo.createTransaction({ ...base, type: 'income', account_id: checking.id, transfer_account_id: null, category_id: groceries.id })).rejects.toThrow('income category');
    await expect(repo.createTransaction({ ...base, type: 'expense', account_id: checking.id, transfer_account_id: null, category_id: salary.id })).rejects.toThrow('expense category');
    await expect(repo.createTransaction({ ...base, type: 'transfer', account_id: checking.id, transfer_account_id: checking.id, category_id: null })).rejects.toThrow('must differ');
    await expect(repo.createTransaction({ ...base, type: 'expense', account_id: checking.id, transfer_account_id: null, category_id: groceries.id, amount: 0 })).rejects.toThrow('greater than zero');
    const eur = await repo.createAccount({ name: 'EUR', type: 'cash', currency: 'EUR', opening_balance: 0, description: null });
    await expect(repo.createTransaction({ ...base, type: 'transfer', account_id: checking.id, transfer_account_id: eur.id, category_id: null })).rejects.toThrow('different currencies');
    await repo.createTransaction({ ...base, type: 'transfer', account_id: checking.id, transfer_account_id: savings.id, category_id: null, amount: 20000 });
    const txs = await repo.listTransactions();
    expect(summarize(txs).income).toBe(0);
    expect(summarize(txs).expenses).toBe(0);
  });
  it('bulk import is all-or-nothing', async () => {
    const { checking, groceries } = await setup();
    const ok = { type: 'expense' as const, account_id: checking.id, transfer_account_id: null, category_id: groceries.id, amount: 100, description: 'ok', date: todayISO(), payment_method: null, notes: null };
    await expect(repo.createTransactions([ok, { ...ok, amount: -5 }])).rejects.toThrow();
    expect(await repo.listTransactions()).toHaveLength(0);
    expect(await repo.createTransactions([ok, ok])).toBe(2);
  });
});

describe('recurring transactions', () => {
  it('confirming creates one transaction per occurrence and advances the schedule', async () => {
    const { checking, groceries } = await setup();
    const r = await repo.createRecurring({ name: 'Box', amount: 2500, type: 'expense', category_id: groceries.id, account_id: checking.id, frequency: 'monthly', start_date: '2026-11-01', end_date: null, next_due_date: '2026-11-01', status: 'active', payment_method: null, notes: null });
    await repo.completeRecurring(r.id, '2026-11-01', 2500, '2026-12-01', '2026-11-01');
    await expect(repo.completeRecurring(r.id, '2026-11-01', 2500, '2026-12-01', '2026-11-01')).rejects.toThrow('already been recorded');
    const txs = await repo.listTransactions();
    expect(txs).toHaveLength(1);
    expect(txs[0].recurring_occurrence).toBe('2026-11-01');
    expect((await repo.listRecurring())[0].next_due_date).toBe('2026-12-01');
  });
  it('a final occurrence completes the schedule; cancelled schedules cannot be confirmed', async () => {
    const { checking, groceries } = await setup();
    const r = await repo.createRecurring({ name: 'Once', amount: 100, type: 'expense', category_id: groceries.id, account_id: checking.id, frequency: 'monthly', start_date: '2026-11-01', end_date: '2026-11-30', next_due_date: '2026-11-01', status: 'active', payment_method: null, notes: null });
    await repo.completeRecurring(r.id, '2026-11-01', 100, null, '2026-11-01');
    expect((await repo.listRecurring())[0].status).toBe('completed');
    const r2 = await repo.createRecurring({ name: 'Gym', amount: 100, type: 'expense', category_id: groceries.id, account_id: checking.id, frequency: 'monthly', start_date: '2026-11-01', end_date: null, next_due_date: '2026-11-01', status: 'cancelled', payment_method: null, notes: null });
    await expect(repo.completeRecurring(r2.id, '2026-11-01', 100, '2026-12-01', '2026-11-01')).rejects.toThrow('cancelled');
  });
});

describe('savings goals', () => {
  it('contributions with a source account create a transfer, never an expense', async () => {
    const { checking, savings } = await setup();
    const g = await repo.createGoal({ name: 'Trip', target_amount: 100000, currency: 'USD', target_date: null, description: null, account_id: savings.id, color: '#16a34a', status: 'active' });
    await repo.addContribution({ goal_id: g.id, amount: 30000, date: todayISO(), note: null, from_account_id: checking.id });
    await repo.addContribution({ goal_id: g.id, amount: 5000, date: todayISO(), note: null, from_account_id: null });
    const txs = await repo.listTransactions();
    expect(txs).toHaveLength(1);
    expect(txs[0].type).toBe('transfer');
    expect(summarize(txs).expenses).toBe(0);
    const bal = computeAccountBalances(await repo.listAccounts(), txs);
    expect(bal.get(checking.id)).toBe(70000);
    expect(bal.get(savings.id)).toBe(30000);
    const c = await repo.listContributions();
    expect(c.reduce((s, x) => s + x.amount, 0)).toBe(35000);
  });
  it('withdrawals cannot exceed the saved amount; removing an entry removes its transfer', async () => {
    const { checking, savings } = await setup();
    const g = await repo.createGoal({ name: 'Trip', target_amount: 100000, currency: 'USD', target_date: null, description: null, account_id: savings.id, color: '#16a34a', status: 'active' });
    await repo.addContribution({ goal_id: g.id, amount: 10000, date: todayISO(), note: null, from_account_id: checking.id });
    await expect(repo.addContribution({ goal_id: g.id, amount: -20000, date: todayISO(), note: null, from_account_id: null })).rejects.toThrow('exceeds');
    const [c] = await repo.listContributions();
    await repo.deleteContribution(c.id);
    expect(await repo.listTransactions()).toHaveLength(0);
  });
});

describe('categories', () => {
  it('blocks deleting in-use categories unless reassigned; default categories are protected', async () => {
    const { checking, groceries, cats } = await setup();
    await expect(repo.deleteCategory(groceries.id, null)).rejects.toThrow('Default categories');
    const custom = await repo.createCategory({ name: 'Pets', kind: 'expense', icon: 'paw-print', color: '#123456' });
    await expect(repo.createCategory({ name: 'pets', kind: 'expense', icon: 'tag', color: '#123456' })).rejects.toThrow('already exists');
    await repo.createTransaction({ type: 'expense', account_id: checking.id, transfer_account_id: null, category_id: custom.id, amount: 100, description: 'Food', date: todayISO(), payment_method: null, notes: null });
    await expect(repo.deleteCategory(custom.id, null)).rejects.toThrow('in use');
    await expect(repo.deleteCategory(custom.id, cats.find((c) => c.name === 'Salary')!.id)).rejects.toThrow('expense category');
    await repo.deleteCategory(custom.id, groceries.id);
    expect((await repo.listTransactions())[0].category_id).toBe(groceries.id);
  });
});

describe('notifications and demo data', () => {
  it('ignores duplicate notification keys', async () => {
    await setup();
    const n = { type: 'budget_threshold' as const, title: 'x', body: null, link: null, dedupe_key: 'budget:1:2026-11-01:70' };
    await repo.createNotifications([n, n]);
    await repo.createNotifications([n]);
    expect(await repo.listNotifications()).toHaveLength(1);
  });
  it('seeds labelled demo data and removes only demo records', async () => {
    const { checking, groceries } = await setup();
    await repo.createTransaction({ type: 'expense', account_id: checking.id, transfer_account_id: null, category_id: groceries.id, amount: 100, description: 'Mine', date: todayISO(), payment_method: null, notes: null });
    await repo.seedDemoData();
    const txs = await repo.listTransactions();
    expect(txs.filter((t) => t.is_demo).length).toBeGreaterThan(100);
    const months = new Set(txs.map((t) => t.date.slice(0, 7)));
    expect(months.size).toBeGreaterThanOrEqual(6);
    expect((await repo.listBudgets()).length).toBeGreaterThan(3);
    expect((await repo.listGoals()).length).toBeGreaterThan(2);
    await repo.clearDemoData();
    const left = await repo.listTransactions();
    expect(left).toHaveLength(1);
    expect(left[0].description).toBe('Mine');
    expect((await repo.listAccounts()).map((a) => a.name)).toEqual(['Checking', 'Savings']);
  });
  it('deleting the account removes all data', async () => {
    await setup();
    await repo.deleteAccount();
    await expect(repo.signIn('alice@example.test', 'password123')).rejects.toThrow();
  });
});

describe('recurring part payments', () => {
  it('records part payments without advancing, then the final payment resets the counter', async () => {
    const { checking, groceries } = await setup();
    const r = await repo.createRecurring({ name: 'Rent', amount: 10000, type: 'expense', category_id: groceries.id, account_id: checking.id, frequency: 'monthly', start_date: '2026-11-01', end_date: null, next_due_date: '2026-11-01', status: 'active', payment_method: null, notes: null });
    await repo.payRecurringPart(r.id, '2026-11-01', 4000, '2026-11-01');
    let cur = (await repo.listRecurring())[0];
    expect(cur.paid_so_far).toBe(4000);
    expect(cur.next_due_date).toBe('2026-11-01');
    await expect(repo.payRecurringPart(r.id, '2026-11-01', 6000, '2026-11-02')).rejects.toThrow('less than');
    await expect(repo.payRecurringPart(r.id, '2026-12-01', 100, '2026-11-02')).rejects.toThrow('no longer');
    await repo.payRecurringPart(r.id, '2026-11-01', 3000, '2026-11-05');
    await repo.completeRecurring(r.id, '2026-11-01', 3000, '2026-12-01', '2026-11-10');
    cur = (await repo.listRecurring())[0];
    expect(cur.paid_so_far).toBe(0);
    expect(cur.next_due_date).toBe('2026-12-01');
    const txs = await repo.listTransactions();
    expect(txs).toHaveLength(3);
    expect(txs.reduce((a, t) => a + t.amount, 0)).toBe(10000);
  });
});
