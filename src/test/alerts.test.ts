import { describe, expect, it } from 'vitest';
import { deriveNotifications } from '@/lib/alerts';
import { DEFAULT_PREFERENCES } from '@/data/defaults';
import { acc, budget, cat, contrib, goal, tx } from './fixtures';

const a = acc();
const food = cat();
const b = budget({ category_id: food.id, amount: 10000 });
const base = { prefs: DEFAULT_PREFERENCES, accounts: [a], categories: [food], goals: [], contributions: [], recurring: [] };

describe('budget alerts', () => {
  it('fires only the highest crossed threshold with a stable per-period key', () => {
    const txs = [tx({ account_id: a.id, type: 'expense', amount: 9500, category_id: food.id, date: '2026-11-05' })];
    const n = deriveNotifications({ ...base, today: '2026-11-10', transactions: txs, budgets: [b] });
    const keys = n.filter((x) => x.type.startsWith('budget')).map((x) => x.dedupe_key);
    expect(keys).toEqual([`budget:${b.id}:2026-11-01:90`]);
    // same state → same key, so the repository's unique constraint de-duplicates it
    expect(deriveNotifications({ ...base, today: '2026-11-11', transactions: txs, budgets: [b] })[0].dedupe_key).toBe(keys[0]);
  });
  it('fires exceeded alerts and period-ending alerts', () => {
    const txs = [tx({ account_id: a.id, type: 'expense', amount: 12000, category_id: food.id, date: '2026-11-05' })];
    const n = deriveNotifications({ ...base, today: '2026-11-28', transactions: txs, budgets: [b] });
    expect(n.map((x) => x.type)).toEqual(expect.arrayContaining(['budget_exceeded', 'budget_period_ending']));
  });
  it('next period starts fresh (new key)', () => {
    const txs = [tx({ account_id: a.id, type: 'expense', amount: 8000, category_id: food.id, date: '2026-12-02' })];
    const n = deriveNotifications({ ...base, today: '2026-12-05', transactions: txs, budgets: [b] });
    expect(n[0].dedupe_key).toBe(`budget:${b.id}:2026-12-01:70`);
  });
  it('respects notification preferences', () => {
    const txs = [tx({ account_id: a.id, type: 'expense', amount: 12000, category_id: food.id, date: '2026-11-05' })];
    const n = deriveNotifications({ ...base, prefs: { ...DEFAULT_PREFERENCES, notify_budget: false, notify_summary: false }, today: '2026-11-10', transactions: txs, budgets: [b] });
    expect(n).toEqual([]);
  });
});

describe('goal milestones and summaries', () => {
  it('creates milestone and monthly summary notifications from real data', () => {
    const g = goal({ target_amount: 1000 });
    const txs = [tx({ account_id: a.id, type: 'expense', amount: 500, category_id: food.id, date: '2026-10-15' })];
    const n = deriveNotifications({ ...base, today: '2026-11-02', transactions: txs, budgets: [], goals: [g], contributions: [contrib(g.id, 600)] });
    expect(n.find((x) => x.type === 'goal_milestone')?.dedupe_key).toBe(`goal:${g.id}:50`);
    expect(n.find((x) => x.type === 'monthly_summary')?.dedupe_key).toBe('summary:2026-10:USD');
  });
});
