import { addDays, addMonths, addWeeks, addYears } from 'date-fns';
import type { Frequency, ISODate, RecurringTransaction } from '@/data/types';
import { fromISO, toISO } from './dates';

/**
 * Occurrence n (0-based) of a schedule, always computed from the anchor (start date)
 * so month-end dates do not drift (Jan 31 → Feb 28 → Mar 31, not Mar 28).
 */
export function nthOccurrence(start: ISODate, frequency: Frequency, n: number): ISODate {
  const d = fromISO(start);
  switch (frequency) {
    case 'daily': return toISO(addDays(d, n));
    case 'weekly': return toISO(addWeeks(d, n));
    case 'monthly': return toISO(addMonths(d, n));
    case 'quarterly': return toISO(addMonths(d, n * 3));
    case 'yearly': return toISO(addYears(d, n));
  }
}

/** First occurrence strictly after `after` (or on/after when inclusive), respecting end date. null when none. */
export function nextOccurrenceAfter(
  start: ISODate, frequency: Frequency, after: ISODate, endDate: ISODate | null, inclusive = false,
): ISODate | null {
  // Estimate a starting index to avoid long loops for old daily schedules.
  const days = Math.max(0, (fromISO(after).getTime() - fromISO(start).getTime()) / 86400000);
  const approxPer = { daily: 1, weekly: 7, monthly: 28, quarterly: 89, yearly: 365 }[frequency];
  let n = Math.max(0, Math.floor(days / approxPer) - 2);
  for (let guard = 0; guard < 100000; guard++, n++) {
    const occ = nthOccurrence(start, frequency, n);
    if (inclusive ? occ >= after : occ > after) {
      if (endDate && occ > endDate) return null;
      return occ;
    }
  }
  return null;
}

/** Initial next_due_date for a new schedule: the first occurrence on/after start. */
export function initialNextDue(start: ISODate, endDate: ISODate | null): ISODate | null {
  if (endDate && start > endDate) return null;
  return start;
}

/** List upcoming occurrences for an active schedule up to a horizon date. */
export function upcomingOccurrences(r: RecurringTransaction, horizon: ISODate, max = 12): ISODate[] {
  if (r.status !== 'active' || !r.next_due_date) return [];
  const out: ISODate[] = [];
  let cur: ISODate | null = r.next_due_date;
  while (cur && cur <= horizon && out.length < max) {
    out.push(cur);
    cur = nextOccurrenceAfter(r.start_date, r.frequency, cur, r.end_date);
  }
  return out;
}

/** Monthly-equivalent amount, used for "fixed costs per month" summaries. Exact for monthly. */
export function monthlyEquivalent(amount: number, frequency: Frequency): number {
  switch (frequency) {
    case 'daily': return Math.round((amount * 365) / 12);
    case 'weekly': return Math.round((amount * 52) / 12);
    case 'monthly': return amount;
    case 'quarterly': return Math.round(amount / 3);
    case 'yearly': return Math.round(amount / 12);
  }
}
