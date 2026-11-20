import { describe, expect, it } from 'vitest';
import { monthlyEquivalent, nextOccurrenceAfter, nthOccurrence, upcomingOccurrences } from '@/lib/recurrence';
import type { RecurringTransaction } from '@/data/types';

describe('recurrence', () => {
  it('month-end schedules do not drift', () => {
    expect(nthOccurrence('2026-01-31', 'monthly', 1)).toBe('2026-02-28');
    expect(nthOccurrence('2026-01-31', 'monthly', 2)).toBe('2026-03-31');
    expect(nthOccurrence('2026-01-31', 'quarterly', 1)).toBe('2026-04-30');
  });
  it('finds the next occurrence after a date', () => {
    expect(nextOccurrenceAfter('2026-01-01', 'monthly', '2026-11-01', null)).toBe('2026-12-01');
    expect(nextOccurrenceAfter('2026-01-01', 'monthly', '2026-11-01', null, true)).toBe('2026-11-01');
    expect(nextOccurrenceAfter('2026-11-02', 'weekly', '2026-11-19', null)).toBe('2026-11-23');
    expect(nextOccurrenceAfter('2020-01-01', 'daily', '2026-11-19', null)).toBe('2026-11-20');
    expect(nextOccurrenceAfter('2024-02-29', 'yearly', '2026-01-01', null)).toBe('2026-02-28');
  });
  it('respects the end date', () => {
    expect(nextOccurrenceAfter('2026-01-01', 'monthly', '2026-11-01', '2026-11-30')).toBeNull();
  });
  it('lists upcoming occurrences only for active schedules', () => {
    const r: RecurringTransaction = {
      id: 'r', name: 'Rent', amount: 100, type: 'expense', category_id: 'c', account_id: 'a', frequency: 'weekly',
      start_date: '2026-11-02', end_date: null, next_due_date: '2026-11-23', status: 'active', payment_method: null, notes: null, is_demo: false,
    };
    expect(upcomingOccurrences(r, '2026-12-10')).toEqual(['2026-11-23', '2026-11-30', '2026-12-07']);
    expect(upcomingOccurrences({ ...r, status: 'paused' }, '2026-12-10')).toEqual([]);
  });
  it('monthly equivalents', () => {
    expect(monthlyEquivalent(1200, 'yearly')).toBe(100);
    expect(monthlyEquivalent(300, 'quarterly')).toBe(100);
    expect(monthlyEquivalent(1000, 'weekly')).toBe(4333);
  });
});
