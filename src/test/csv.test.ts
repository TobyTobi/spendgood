import { describe, expect, it } from 'vitest';
import Papa from 'papaparse';
import { parseFlexibleDate, parseTransactionsCsv, transactionsToCsv } from '@/lib/csv';
import { acc, cat, tx } from './fixtures';

const checking = acc({ name: 'Main Checking' });
const groceries = cat({ name: 'Groceries' });
const misc = cat({ name: 'Miscellaneous' });
const salary = cat({ name: 'Salary', kind: 'income' });
const other = cat({ name: 'Other Income', kind: 'income' });
const ctx = { accounts: [checking], categories: [groceries, misc, salary, other], existing: [], defaultAccountId: checking.id };

describe('CSV import', () => {
  it('parses valid rows into transaction inputs', () => {
    const csv = 'date,description,amount,type,category,account\n2026-11-01,Salary,4200.00,income,Salary,Main Checking\n2026-11-02,Shop,86.45,expense,groceries,main checking';
    const { rows, fatal } = parseTransactionsCsv(csv, ctx);
    expect(fatal).toBeNull();
    expect(rows).toHaveLength(2);
    expect(rows[0].input).toMatchObject({ type: 'income', amount: 420000, category_id: salary.id, account_id: checking.id });
    expect(rows[1].input).toMatchObject({ type: 'expense', amount: 8645, category_id: groceries.id });
  });
  it('reports clear errors for invalid rows with line numbers', () => {
    const csv = 'date,description,amount\nnot-a-date,X,10\n2026-11-01,,10\n2026-11-01,Y,abc\n2026-11-01,Z,0';
    const { rows } = parseTransactionsCsv(csv, ctx);
    expect(rows.map((r) => r.line)).toEqual([2, 3, 4, 5]);
    expect(rows[0].errors[0]).toContain('Invalid date');
    expect(rows[1].errors).toContain('Description is required');
    expect(rows[2].errors[0]).toContain('Invalid amount');
    expect(rows[3].errors).toContain('Amount cannot be zero');
    expect(rows.every((r) => r.input === null)).toBe(true);
  });
  it('fails fast when required columns are missing', () => {
    expect(parseTransactionsCsv('foo,bar\n1,2', ctx).fatal).toContain('Missing required column');
  });
  it('infers type from sign and falls back to default categories with warnings', () => {
    const { rows } = parseTransactionsCsv('date,description,amount\n2026-11-01,Coffee,-4.50\n2026-11-02,Gift,20', ctx);
    expect(rows[0].input).toMatchObject({ type: 'expense', amount: 450, category_id: misc.id });
    expect(rows[1].input).toMatchObject({ type: 'income', category_id: other.id });
    expect(rows[0].warnings.join(' ')).toContain('inferred');
  });
  it('detects duplicates against existing data and within the file', () => {
    const existing = [tx({ account_id: checking.id, type: 'expense', amount: 1000, description: 'Lunch', date: '2026-11-01', category_id: groceries.id })];
    const csv = 'date,description,amount,type,category\n2026-11-01,Lunch,10.00,expense,Groceries\n2026-11-03,Taxi,5,expense,Groceries\n2026-11-03,Taxi,5,expense,Groceries';
    const { rows } = parseTransactionsCsv(csv, { ...ctx, existing });
    expect(rows.map((r) => r.duplicate)).toEqual([true, false, true]);
  });
  it('rejects transfers and unknown types', () => {
    const { rows } = parseTransactionsCsv('date,description,amount,type\n2026-11-01,A,1,transfer\n2026-11-01,B,1,weird', ctx);
    expect(rows[0].errors[0]).toContain('Transfers cannot be imported');
    expect(rows[1].errors[0]).toContain('Unknown type');
  });
  it('parses flexible date formats', () => {
    expect(parseFlexibleDate('2026-11-05')).toBe('2026-11-05');
    expect(parseFlexibleDate('11/05/2026')).toBe('2026-11-05');
    expect(parseFlexibleDate('05/11/2026', true)).toBe('2026-11-05');
    expect(parseFlexibleDate('2026-13-45')).toBeNull();
  });
});

describe('CSV export', () => {
  it('exports decimal amounts and neutralises formula injection', () => {
    const t = tx({ account_id: checking.id, type: 'expense', amount: 1234, description: '=HYPERLINK("x")', category_id: groceries.id });
    const out = transactionsToCsv([t], [checking], [groceries]);
    const parsed = Papa.parse<Record<string, string>>(out, { header: true }).data[0];
    expect(parsed.amount).toBe('12.34');
    expect(parsed.description.startsWith("'=")).toBe(true);
    expect(parsed.category).toBe('Groceries');
    expect(parsed.currency).toBe('USD');
  });
  it('round-trips: exported rows can be re-imported', () => {
    const t = tx({ account_id: checking.id, type: 'expense', amount: 8645, description: 'Shop', category_id: groceries.id, date: '2026-11-02' });
    const { rows } = parseTransactionsCsv(transactionsToCsv([t], [checking], [groceries]), ctx);
    expect(rows[0].input).toMatchObject({ amount: 8645, type: 'expense', category_id: groceries.id, date: '2026-11-02' });
  });
});
