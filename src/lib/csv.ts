import Papa from 'papaparse';
import type { Account, Category, Transaction, TransactionInput, TransactionType } from '@/data/types';
import { isValidISODate } from './dates';
import { parseMoney, toDecimalString } from './money';
import { format, isValid, parse } from 'date-fns';

export const CSV_COLUMNS = ['date', 'description', 'amount', 'type', 'category', 'account', 'payment_method', 'notes'] as const;

/** Neutralise spreadsheet formula injection (=, +, -, @ at cell start) for text cells. */
function safeCell(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

export function transactionsToCsv(txs: Transaction[], accounts: Account[], categories: Category[]): string {
  const acc = new Map(accounts.map((a) => [a.id, a]));
  const cat = new Map(categories.map((c) => [c.id, c]));
  const rows = txs.map((t) => ({
    date: t.date,
    description: safeCell(t.description),
    amount: toDecimalString(t.amount),
    type: t.type,
    category: t.category_id ? safeCell(cat.get(t.category_id)?.name ?? '') : '',
    account: safeCell(acc.get(t.account_id)?.name ?? ''),
    to_account: t.transfer_account_id ? safeCell(acc.get(t.transfer_account_id)?.name ?? '') : '',
    currency: acc.get(t.account_id)?.currency ?? '',
    payment_method: safeCell(t.payment_method ?? ''),
    notes: safeCell(t.notes ?? ''),
  }));
  return Papa.unparse(rows, {
    columns: ['date', 'description', 'amount', 'type', 'category', 'account', 'to_account', 'currency', 'payment_method', 'notes'],
  });
}

export function rowsToCsv(rows: Record<string, string | number | null>[], columns?: string[]): string {
  const clean = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' ? safeCell(v) : v ?? ''])));
  return Papa.unparse(clean, columns ? { columns } : undefined);
}

export function downloadFile(filename: string, content: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

export interface ImportRow {
  line: number; // 1-based line in file incl. header
  raw: Record<string, string>;
  errors: string[];
  warnings: string[];
  duplicate: boolean;
  input: TransactionInput | null;
}

const DATE_FORMATS = ['yyyy-MM-dd', 'dd/MM/yyyy', 'MM/dd/yyyy', 'd/M/yyyy', 'M/d/yyyy', 'dd-MM-yyyy', 'yyyy/MM/dd', 'MMM d, yyyy', 'd MMM yyyy'];

export function parseFlexibleDate(s: string, preferDayFirst = false): string | null {
  const v = s.trim();
  if (isValidISODate(v)) return v;
  const order = preferDayFirst ? DATE_FORMATS : [DATE_FORMATS[0], DATE_FORMATS[2], DATE_FORMATS[1], ...DATE_FORMATS.slice(3)];
  for (const f of order) {
    const d = parse(v, f, new Date(2000, 0, 1));
    if (isValid(d) && d.getFullYear() > 1900 && d.getFullYear() < 2200) return format(d, 'yyyy-MM-dd');
  }
  return null;
}

function normalizeHeader(h: string): string {
  const k = h.trim().toLowerCase().replace(/[\s-]+/g, '_');
  const aliases: Record<string, string> = {
    title: 'description', memo: 'description', payee: 'description', name: 'description',
    transaction_date: 'date', posted_date: 'date',
    value: 'amount', sum: 'amount',
    kind: 'type', transaction_type: 'type',
    method: 'payment_method', payment: 'payment_method',
    note: 'notes', comment: 'notes',
  };
  return aliases[k] ?? k;
}

export function fingerprint(t: { date: string; amount: number; description: string; account_id: string }): string {
  return `${t.date}|${t.amount}|${t.description.trim().toLowerCase()}|${t.account_id}`;
}

/**
 * Parse and validate a CSV file. Required columns: date, description, amount.
 * type: income|expense|refund (defaults by sign: negative → expense, positive → income when no type column).
 * category / account are matched by name (case-insensitive); unknown account falls back to defaultAccountId.
 */
export function parseTransactionsCsv(
  text: string,
  ctx: { accounts: Account[]; categories: Category[]; existing: Transaction[]; defaultAccountId: string | null; dayFirst?: boolean },
): { rows: ImportRow[]; fatal: string | null } {
  const parsed = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: normalizeHeader,
  });
  const fields = parsed.meta.fields ?? [];
  const missing = ['date', 'description', 'amount'].filter((f) => !fields.includes(f));
  if (missing.length) return { rows: [], fatal: `Missing required column(s): ${missing.join(', ')}. Expected headers: ${CSV_COLUMNS.join(', ')}.` };
  if (parsed.data.length === 0) return { rows: [], fatal: 'The file contains no data rows.' };
  if (parsed.data.length > 5000) return { rows: [], fatal: 'Files are limited to 5,000 rows per import.' };

  const activeAccounts = ctx.accounts.filter((a) => !a.is_archived);
  const accByName = new Map(activeAccounts.map((a) => [a.name.trim().toLowerCase(), a]));
  const catByKey = new Map(ctx.categories.map((c) => [`${c.kind}|${c.name.trim().toLowerCase()}`, c]));
  const existing = new Set(ctx.existing.map(fingerprint));
  const seen = new Set<string>();
  const fallbackIncome = ctx.categories.find((c) => c.kind === 'income' && /other income/i.test(c.name)) ?? ctx.categories.find((c) => c.kind === 'income');
  const fallbackExpense = ctx.categories.find((c) => c.kind === 'expense' && /misc/i.test(c.name)) ?? ctx.categories.find((c) => c.kind === 'expense');

  const rows: ImportRow[] = parsed.data.map((raw, i) => {
    const errors: string[] = [];
    const warnings: string[] = [];
    const get = (k: string) => (raw[k] ?? '').toString().trim();

    const date = parseFlexibleDate(get('date'), ctx.dayFirst);
    if (!date) errors.push(`Invalid date "${get('date')}"`);

    const description = get('description').replace(/^'/, '');
    if (!description) errors.push('Description is required');
    else if (description.length > 200) errors.push('Description is longer than 200 characters');

    const signed = parseMoney(get('amount'));
    if (signed === null) errors.push(`Invalid amount "${get('amount')}"`);
    else if (signed === 0) errors.push('Amount cannot be zero');

    let type: TransactionType | null = null;
    const typeRaw = get('type').toLowerCase();
    if (typeRaw) {
      if (['income', 'expense', 'refund'].includes(typeRaw)) type = typeRaw as TransactionType;
      else if (typeRaw === 'credit') type = 'income';
      else if (typeRaw === 'debit') type = 'expense';
      else if (typeRaw === 'transfer') errors.push('Transfers cannot be imported; record them from the Accounts page');
      else errors.push(`Unknown type "${get('type')}"`);
    } else if (signed !== null) {
      type = signed < 0 ? 'expense' : 'income';
      warnings.push(`Type inferred as ${type} from the amount sign`);
    }

    const accName = get('account').toLowerCase();
    let account = accName ? accByName.get(accName) : undefined;
    if (!account) {
      account = activeAccounts.find((a) => a.id === ctx.defaultAccountId);
      if (accName && account) warnings.push(`Account "${get('account')}" not found; using ${account.name}`);
    }
    if (!account) errors.push('No matching account');

    let categoryId: string | null = null;
    if (type) {
      const kind = type === 'income' ? 'income' : 'expense';
      const catName = get('category').toLowerCase();
      const cat = catName ? catByKey.get(`${kind}|${catName}`) : undefined;
      const fb = kind === 'income' ? fallbackIncome : fallbackExpense;
      if (cat) categoryId = cat.id;
      else if (fb) {
        categoryId = fb.id;
        warnings.push(catName ? `Category "${get('category')}" not found; using ${fb.name}` : `No category; using ${fb.name}`);
      } else errors.push('No matching category');
    }

    const notes = get('notes') || null;
    if (notes && notes.length > 1000) errors.push('Notes longer than 1000 characters');

    let input: TransactionInput | null = null;
    let duplicate = false;
    if (errors.length === 0 && date && signed !== null && type && account && categoryId) {
      input = {
        account_id: account.id,
        transfer_account_id: null,
        category_id: categoryId,
        type,
        amount: Math.abs(signed),
        description,
        date,
        payment_method: get('payment_method') || null,
        notes,
      };
      const fp = fingerprint(input);
      if (existing.has(fp)) {
        duplicate = true;
        warnings.push('Possible duplicate of an existing transaction');
      } else if (seen.has(fp)) {
        duplicate = true;
        warnings.push('Duplicate of an earlier row in this file');
      }
      seen.add(fp);
    }
    return { line: i + 2, raw, errors, warnings, duplicate, input };
  });
  return { rows, fatal: null };
}

export const SAMPLE_CSV = `date,description,amount,type,category,account,payment_method,notes
2026-11-01,Monthly salary,4200.00,income,Salary,Main Checking,Bank transfer,
2026-11-02,Weekly groceries,86.45,expense,Groceries,Main Checking,Debit card,
2026-11-03,Returned headphones,59.99,refund,Shopping,Main Checking,Debit card,Refund to card
`;
