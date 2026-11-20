import type { Account, Budget, Category, Contribution, SavingsGoal, Transaction } from '@/data/types';

let n = 0;
const id = (p: string) => `${p}-${++n}`;

export const acc = (over: Partial<Account> = {}): Account => ({
  id: id('acc'), name: 'Checking', type: 'checking', currency: 'USD', opening_balance: 0, description: null,
  is_archived: false, is_demo: false, created_at: '2026-01-01T00:00:00Z', ...over,
});
export const cat = (over: Partial<Category> = {}): Category => ({
  id: id('cat'), name: 'Groceries', kind: 'expense', icon: 'tag', color: '#000000', is_default: true, ...over,
});
export const tx = (over: Partial<Transaction> & Pick<Transaction, 'account_id' | 'type' | 'amount'>): Transaction => ({
  id: id('tx'), transfer_account_id: null, category_id: null, description: 'x', date: '2026-11-10', payment_method: null,
  notes: null, recurring_id: null, recurring_occurrence: null, is_demo: false, created_at: '2026-11-10T00:00:00Z', ...over,
});
export const budget = (over: Partial<Budget> = {}): Budget => ({
  id: id('b'), name: 'Groceries', category_id: null, period: 'monthly', amount: 10000, currency: 'USD',
  start_date: '2026-01-01', end_date: null, description: null, is_demo: false, ...over,
});
export const goal = (over: Partial<SavingsGoal> = {}): SavingsGoal => ({
  id: id('g'), name: 'Laptop', target_amount: 100000, currency: 'USD', target_date: null, description: null, account_id: null,
  color: '#16a34a', status: 'active', completed_at: null, is_demo: false, created_at: '2026-01-01T00:00:00Z', ...over,
});
export const contrib = (goal_id: string, amount: number, date = '2026-11-01'): Contribution => ({
  id: id('c'), goal_id, amount, date, note: null, transaction_id: null, is_demo: false, created_at: '2026-11-01T00:00:00Z',
});
