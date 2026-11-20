import {
  addDays, addMonths, addQuarters, addWeeks, addYears, differenceInCalendarDays, endOfMonth, endOfQuarter,
  endOfWeek, endOfYear, format, isValid, parseISO, startOfMonth, startOfQuarter, startOfWeek, startOfYear,
  subDays,
} from 'date-fns';
import type { DashboardPeriod, ISODate } from '@/data/types';

export const toISO = (d: Date): ISODate => format(d, 'yyyy-MM-dd');
export const fromISO = (s: ISODate): Date => parseISO(s);
export const todayISO = (): ISODate => toISO(new Date());

export function isValidISODate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && isValid(parseISO(s)) && toISO(parseISO(s)) === s;
}

export interface DateRange {
  from: ISODate;
  to: ISODate; // inclusive
}

export function periodRange(period: DashboardPeriod, ref: Date = new Date(), weekStartsOn: 0 | 1 = 1): DateRange {
  switch (period) {
    case 'week':
      return { from: toISO(startOfWeek(ref, { weekStartsOn })), to: toISO(endOfWeek(ref, { weekStartsOn })) };
    case 'month':
      return { from: toISO(startOfMonth(ref)), to: toISO(endOfMonth(ref)) };
    case 'quarter':
      return { from: toISO(startOfQuarter(ref)), to: toISO(endOfQuarter(ref)) };
    case 'year':
      return { from: toISO(startOfYear(ref)), to: toISO(endOfYear(ref)) };
  }
}

/** The period immediately before the given one (same length in calendar units). */
export function previousPeriodRange(period: DashboardPeriod, ref: Date = new Date(), weekStartsOn: 0 | 1 = 1): DateRange {
  const prevRef =
    period === 'week' ? addWeeks(ref, -1)
    : period === 'month' ? addMonths(ref, -1)
    : period === 'quarter' ? addQuarters(ref, -1)
    : addYears(ref, -1);
  return periodRange(period, prevRef, weekStartsOn);
}

/** Generic previous range for an arbitrary custom range: same number of days, immediately before. */
export function previousCustomRange(range: DateRange): DateRange {
  const days = differenceInCalendarDays(fromISO(range.to), fromISO(range.from)) + 1;
  const to = subDays(fromISO(range.from), 1);
  return { from: toISO(subDays(to, days - 1)), to: toISO(to) };
}

export const inRange = (d: ISODate, r: DateRange) => d >= r.from && d <= r.to;

export function formatDate(d: ISODate | null | undefined, fmt = 'MMM d, yyyy'): string {
  if (!d) return '—';
  const parsed = parseISO(d);
  return isValid(parsed) ? format(parsed, fmt) : d;
}

export { addDays, addMonths, addWeeks, addYears, addQuarters, differenceInCalendarDays, format, parseISO };
