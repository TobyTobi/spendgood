import { describe, expect, it } from 'vitest';
import {
  budgetPeriodAt, budgetProgress, budgetSpent, budgetStatus, budgetTotals, cashFlowSeriesForRange, computeAccountBalances,
  expensesByCategory, generateInsights, goalProgress, savingsRate, summarize, totalsByCurrency,
} from '@/lib/finance';
import { acc, budget, cat, contrib, goal, tx } from './fixtures';

describe('account balances', () => {
  const checking = acc({ opening_balance: 100000 });
  const savings = acc({ name: 'Savings', type: 'savings', opening_balance: 50000 });
  const groceries = cat();
  const salary = cat({ name: 'Salary', kind: 'income' });
  const txs = [
    tx({ account_id: checking.id, type: 'income', amount: 300000, category_id: salary.id }),
    tx({ account_id: checking.id, type: 'expense', amount: 12345, category_id: groceries.id }),
    tx({ account_id: checking.id, type: 'refund', amount: 2345, category_id: groceries.id }),
    tx({ account_id: checking.id, transfer_account_id: savings.id, type: 'transfer', amount: 50000 }),
  ];
  it('Balance = Opening + Income − Expenses + Refunds + Transfers In − Transfers Out', () => {
    const b = computeAccountBalances([checking, savings], txs);
    expect(b.get(checking.id)).toBe(100000 + 300000 - 12345 + 2345 - 50000);
    expect(b.get(savings.id)).toBe(50000 + 50000);
  });
  it('transfers do not change the total across accounts', () => {
    const b = computeAccountBalances([checking, savings], txs);
    const total = b.get(checking.id)! + b.get(savings.id)!;
    expect(total).toBe(150000 + 300000 - 12345 + 2345);
  });
  it('supports negative balances (credit cards / overdrafts)', () => {
    const card = acc({ type: 'credit_card', opening_balance: 0 });
    const b = computeAccountBalances([card], [tx({ account_id: card.id, type: 'expense', amount: 5000, category_id: groceries.id })]);
    expect(b.get(card.id)).toBe(-5000);
  });
  it('never adds balances in different currencies together', () => {
    const eur = acc({ currency: 'EUR', opening_balance: 1000 });
    const totals = totalsByCurrency([checking, eur], new Map([[checking.id, 5000], [eur.id, 1000]]));
    expect(totals.get('USD')).toBe(5000);
    expect(totals.get('EUR')).toBe(1000);
    expect(totals.size).toBe(2);
  });
});

describe('summarize', () => {
  const a = acc();
  const b = acc({ name: 'Savings' });
  const g = cat();
  const s = cat({ name: 'Salary', kind: 'income' });
  const txs = [
    tx({ account_id: a.id, type: 'income', amount: 400000, category_id: s.id, date: '2026-11-01' }),
    tx({ account_id: a.id, type: 'expense', amount: 100000, category_id: g.id, date: '2026-11-05' }),
    tx({ account_id: a.id, type: 'refund', amount: 10000, category_id: g.id, date: '2026-11-06' }),
    tx({ account_id: a.id, transfer_account_id: b.id, type: 'transfer', amount: 999999, date: '2026-11-07' }),
    tx({ account_id: a.id, type: 'expense', amount: 7777, category_id: g.id, date: '2026-10-31' }),
  ];
  const range = { from: '2026-11-01', to: '2026-11-30' };
  it('excludes transfers and nets refunds against expenses', () => {
    const r = summarize(txs, { range });
    expect(r.income).toBe(400000);
    expect(r.grossExpenses).toBe(100000);
    expect(r.refunds).toBe(10000);
    expect(r.expenses).toBe(90000);
    expect(r.net).toBe(310000);
    expect(r.savingsRate).toBe(77.5);
  });
  it('uses the transaction date for period boundaries', () => {
    expect(summarize(txs, { range: { from: '2026-10-01', to: '2026-10-31' } }).expenses).toBe(7777);
  });
  it('handles zero-income periods without division errors', () => {
    expect(savingsRate(0, 5000)).toBeNull();
    expect(summarize([txs[1]], { range }).savingsRate).toBeNull();
  });
  it('allows a negative savings rate when spending exceeds income', () => {
    expect(savingsRate(1000, 1500)).toBe(-50);
  });
  it('groups expenses by category with refunds deducted', () => {
    const byCat = expensesByCategory(txs, { range });
    expect(byCat).toHaveLength(1);
    expect(byCat[0].amount).toBe(90000);
  });
  it('builds a time series that sums to the same totals', () => {
    const series = cashFlowSeriesForRange(txs, 'month', { from: '2026-10-01', to: '2026-11-30' });
    expect(series.map((p) => p.expenses)).toEqual([7777, 90000]);
    expect(series[1].net).toBe(310000);
  });
});

describe('budget status thresholds', () => {
  it.each([[0, 'normal'], [69.9, 'normal'], [70, 'approaching'], [89.9, 'approaching'], [90, 'near'], [99.9, 'near'], [100, 'exceeded'], [150, 'exceeded']])(
    '%s%% → %s', (pct, status) => expect(budgetStatus(pct as number)).toBe(status),
  );
});

describe('budget periods', () => {
  it('monthly budgets repeat from the start date', () => {
    const b = budget({ start_date: '2026-01-01' });
    expect(budgetPeriodAt(b, '2026-11-19')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(budgetPeriodAt(b, '2026-02-28')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });
  it('monthly budgets anchored mid-month', () => {
    const b = budget({ start_date: '2026-01-15' });
    expect(budgetPeriodAt(b, '2026-11-10')).toEqual({ from: '2026-10-15', to: '2026-11-14' });
  });
  it('weekly budgets', () => {
    const b = budget({ period: 'weekly', start_date: '2026-11-02' }); // Monday
    expect(budgetPeriodAt(b, '2026-11-19')).toEqual({ from: '2026-11-16', to: '2026-11-22' });
  });
  it('custom budgets are a single range and respect end dates', () => {
    const b = budget({ period: 'custom', start_date: '2026-06-01', end_date: '2026-08-31' });
    expect(budgetPeriodAt(b, '2026-07-04')).toEqual({ from: '2026-06-01', to: '2026-08-31' });
    expect(budgetPeriodAt(b, '2026-09-01')).toBeNull();
  });
});

describe('budget calculations', () => {
  const usd = acc();
  const eur = acc({ currency: 'EUR' });
  const food = cat();
  const fun = cat({ name: 'Fun' });
  const b = budget({ category_id: food.id, amount: 20000 });
  const txs = [
    tx({ account_id: usd.id, type: 'expense', amount: 15000, category_id: food.id, date: '2026-11-03' }),
    tx({ account_id: usd.id, type: 'refund', amount: 1000, category_id: food.id, date: '2026-11-04' }),
    tx({ account_id: eur.id, type: 'expense', amount: 99999, category_id: food.id, date: '2026-11-05' }), // other currency
    tx({ account_id: usd.id, type: 'expense', amount: 5000, category_id: fun.id, date: '2026-11-05' }), // other category
    tx({ account_id: usd.id, type: 'expense', amount: 3000, category_id: food.id, date: '2026-10-30' }), // previous period
  ];
  it('Remaining = Allocated − Eligible expenses; Utilization = Eligible ÷ Allocated × 100', () => {
    const p = budgetProgress(b, txs, [usd, eur], '2026-11-19');
    expect(p.spent).toBe(14000);
    expect(p.remaining).toBe(6000);
    expect(p.utilization).toBe(70);
    expect(p.status).toBe('approaching');
    expect(p.daysLeft).toBe(11);
    expect(p.previous?.spent).toBe(3000);
  });
  it('an "all expenses" budget counts every category in its currency', () => {
    const all = budget({ category_id: null, amount: 100000 });
    expect(budgetSpent(all, txs, [usd, eur], { from: '2026-11-01', to: '2026-11-30' })).toBe(19000);
  });
  it('totals avoid double counting overall budgets when category budgets exist', () => {
    const all = budget({ category_id: null, amount: 100000 });
    const t = budgetTotals([b, all].map((x) => budgetProgress(x, txs, [usd, eur], '2026-11-19')));
    expect(t.allocated).toBe(20000);
    expect(t.spent).toBe(14000);
  });
});

describe('savings goals', () => {
  it('progress, remaining and required monthly saving', () => {
    const g = goal({ target_amount: 120000, target_date: '2027-05-19' });
    const gp = goalProgress(g, [contrib(g.id, 30000), contrib(g.id, 10000), contrib(g.id, -4000)], '2026-11-19');
    expect(gp.saved).toBe(36000);
    expect(gp.remaining).toBe(84000);
    expect(gp.progressRaw).toBe(30);
    expect(gp.monthsLeft).toBe(6);
    expect(gp.requiredMonthly).toBe(14000);
  });
  it('caps the bar at 100% and stops requiring savings when reached', () => {
    const g = goal({ target_amount: 1000, target_date: '2027-01-01' });
    const gp = goalProgress(g, [contrib(g.id, 1500)], '2026-11-19');
    expect(gp.progress).toBe(100);
    expect(gp.progressRaw).toBe(150);
    expect(gp.remaining).toBe(0);
    expect(gp.requiredMonthly).toBeNull();
  });
  it('flags overdue goals', () => {
    const g = goal({ target_amount: 1000, target_date: '2026-10-01' });
    const gp = goalProgress(g, [], '2026-11-19');
    expect(gp.overdue).toBe(true);
    expect(gp.requiredMonthly).toBe(1000);
  });
});

describe('insights', () => {
  it('produces no insights without data (never fabricated)', () => {
    expect(generateInsights({ txs: [], accounts: [], categories: [], budgets: [], recurring: [], currency: 'USD', current: { from: '2026-11-01', to: '2026-11-30' }, previous: { from: '2026-10-01', to: '2026-10-31' }, periodLabel: 'month', today: '2026-11-19' })).toEqual([]);
  });
  it('derives spending change and top category from real transactions', () => {
    const a = acc();
    const food = cat({ name: 'Groceries' });
    const txs = [
      tx({ account_id: a.id, type: 'expense', amount: 20000, category_id: food.id, date: '2026-11-05' }),
      tx({ account_id: a.id, type: 'expense', amount: 10000, category_id: food.id, date: '2026-10-05' }),
    ];
    const ins = generateInsights({ txs, accounts: [a], categories: [food], budgets: [], recurring: [], currency: 'USD', current: { from: '2026-11-01', to: '2026-11-30' }, previous: { from: '2026-10-01', to: '2026-10-31' }, periodLabel: 'month', today: '2026-11-19' });
    expect(ins.find((i) => i.id === 'spend-change')?.title).toContain('up 100.0%');
    expect(ins.find((i) => i.id === 'top-category')?.title).toContain('Groceries');
  });
});
