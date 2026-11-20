import type { Cents } from '@/data/types';

/**
 * Money helpers. All amounts in the app are integer minor units (cents).
 * Parsing is string-based so no floating-point rounding ever touches a value.
 */

export const CURRENCIES: { code: string; name: string; symbol: string; decimals: number }[] = [
  { code: 'USD', name: 'US Dollar', symbol: '$', decimals: 2 },
  { code: 'EUR', name: 'Euro', symbol: '€', decimals: 2 },
  { code: 'GBP', name: 'British Pound', symbol: '£', decimals: 2 },
  { code: 'NGN', name: 'Nigerian Naira', symbol: '₦', decimals: 2 },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'CA$', decimals: 2 },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', decimals: 2 },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹', decimals: 2 },
  { code: 'ZAR', name: 'South African Rand', symbol: 'R', decimals: 2 },
  { code: 'KES', name: 'Kenyan Shilling', symbol: 'KSh', decimals: 2 },
  { code: 'GHS', name: 'Ghanaian Cedi', symbol: 'GH₵', decimals: 2 },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF', decimals: 2 },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', decimals: 2 },
  { code: 'AED', name: 'UAE Dirham', symbol: 'AED', decimals: 2 },
  { code: 'BRL', name: 'Brazilian Real', symbol: 'R$', decimals: 2 },
  { code: 'MXN', name: 'Mexican Peso', symbol: 'MX$', decimals: 2 },
];

export function currencySymbol(code: string): string {
  return CURRENCIES.find((c) => c.code === code)?.symbol ?? code;
}

const MONEY_RE = /^[-+]?\d+(\.\d{0,2})?$/;

/**
 * Parse a user/DB string ("1,234.5", "-12.34", "12") into cents.
 * Returns null for invalid input or more than 2 decimal places.
 */
export function parseMoney(input: string | number | null | undefined): Cents | null {
  if (input === null || input === undefined) return null;
  let s = String(input).trim().replace(/[,\s]/g, '');
  // accounting negatives: (45.10) or ($45.10)
  if (s.startsWith('(') && s.endsWith(')')) s = '-' + s.slice(1, -1);
  // strip a leading currency symbol such as $ € £ ₦
  s = s.replace(/^([-+]?)[^\d\-+.]+/, '$1');
  if (!MONEY_RE.test(s)) {
    // numbers from the DB driver can come as e.g. 1e-7; reject anything non-plain
    return null;
  }
  const negative = s.startsWith('-');
  s = s.replace(/^[-+]/, '');
  const [whole, frac = ''] = s.split('.');
  const cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  if (!Number.isSafeInteger(cents)) return null;
  return negative ? -cents : cents;
}

/** Cents → decimal string with exactly 2 places ("-12.30"). Used for the DB and CSV. */
export function toDecimalString(cents: Cents): string {
  const neg = cents < 0;
  const abs = Math.abs(Math.trunc(cents));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}${whole}.${frac}`;
}

const formatters = new Map<string, Intl.NumberFormat>();
function formatter(currency: string, compact: boolean): Intl.NumberFormat {
  const key = `${currency}|${compact}`;
  let f = formatters.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency,
        notation: compact ? 'compact' : 'standard',
        maximumFractionDigits: compact ? 1 : 2,
        minimumFractionDigits: compact ? 0 : 2,
      });
    } catch {
      f = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    formatters.set(key, f);
  }
  return f;
}

/** Format cents for display. Division by 100 happens only here, at the presentation edge. */
export function formatMoney(cents: Cents, currency: string, opts: { compact?: boolean; signed?: boolean } = {}): string {
  const value = cents / 100;
  const s = formatter(currency, !!opts.compact).format(Math.abs(value));
  if (cents < 0) return `-${s}`;
  if (opts.signed && cents > 0) return `+${s}`;
  return s;
}

/** Sum cents exactly. */
export function sum(values: Cents[]): Cents {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

/**
 * Percentage (a / b * 100) with one decimal, null when b is 0 (avoids division errors).
 * Rounding: half away from zero to one decimal place.
 */
export function percent(a: Cents, b: Cents): number | null {
  if (b === 0) return null;
  const raw = (a * 1000) / b; // tenths of a percent
  const rounded = Math.sign(raw) * Math.round(Math.abs(raw));
  return rounded / 10;
}

/** Percentage change from previous to current. null when previous is 0. */
export function percentChange(current: Cents, previous: Cents): number | null {
  if (previous === 0) return null;
  return percent(current - previous, Math.abs(previous));
}

/** Divide cents by n periods, rounding UP so the target is reached (used for required monthly saving). */
export function divideCeil(cents: Cents, n: number): Cents {
  if (n <= 0) return cents;
  return Math.ceil(cents / n);
}
