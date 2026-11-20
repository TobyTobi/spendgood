import { z } from 'zod';
import type { Account, Category, TransactionInput } from '@/data/types';
import { isValidISODate } from './dates';
import { parseMoney } from './money';

/** Zod helpers shared by all forms (client) and mirrored by DB constraints (server). */
export const moneyString = (opts: { allowZero?: boolean; allowNegative?: boolean; label?: string } = {}) =>
  z.string().trim().min(1, `${opts.label ?? 'Amount'} is required`).superRefine((v, ctx) => {
    const c = parseMoney(v);
    if (c === null) return ctx.addIssue({ code: 'custom', message: 'Enter a valid amount with up to 2 decimals' });
    if (!opts.allowNegative && c < 0) return ctx.addIssue({ code: 'custom', message: 'Amount cannot be negative' });
    if (!opts.allowZero && c === 0) return ctx.addIssue({ code: 'custom', message: 'Amount must be greater than zero' });
    if (Math.abs(c) >= 100000000000000) return ctx.addIssue({ code: 'custom', message: 'Amount is too large' });
  });

export const isoDate = (label = 'Date') =>
  z.string().refine(isValidISODate, `${label} must be a valid date`);

export const optionalIsoDate = z.string().refine((v) => v === '' || isValidISODate(v), 'Enter a valid date');

export const optionalText = (max: number) => z.string().trim().max(max, `Maximum ${max} characters`);

export const transactionFormSchema = z
  .object({
    type: z.enum(['income', 'expense', 'refund', 'transfer']),
    description: z.string().trim().min(1, 'Description is required').max(200, 'Maximum 200 characters'),
    amount: moneyString(),
    account_id: z.string().min(1, 'Choose an account'),
    transfer_account_id: z.string(),
    category_id: z.string(),
    date: isoDate(),
    payment_method: z.string().max(40),
    notes: optionalText(1000),
  })
  .superRefine((v, ctx) => {
    if (v.type === 'transfer') {
      if (!v.transfer_account_id) ctx.addIssue({ code: 'custom', path: ['transfer_account_id'], message: 'Choose a destination account' });
      else if (v.transfer_account_id === v.account_id) ctx.addIssue({ code: 'custom', path: ['transfer_account_id'], message: 'Choose a different account' });
    } else if (!v.category_id) {
      ctx.addIssue({ code: 'custom', path: ['category_id'], message: 'Choose a category' });
    }
  });
export type TransactionFormValues = z.infer<typeof transactionFormSchema>;

/** Domain-level checks that need related records. Used by the local adapter and before saving. */
export function validateTransaction(input: TransactionInput, accounts: Account[], categories: Category[]): string | null {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) return 'Amount must be greater than zero';
  if (!input.description?.trim()) return 'Description is required';
  if (!isValidISODate(input.date)) return 'Invalid date';
  const from = accounts.find((a) => a.id === input.account_id);
  if (!from) return 'Account not found';
  if (input.type === 'transfer') {
    const to = accounts.find((a) => a.id === input.transfer_account_id);
    if (!to) return 'Destination account not found';
    if (to.id === from.id) return 'Source and destination accounts must differ';
    if (to.currency !== from.currency) return 'Transfers between accounts with different currencies are not supported';
    if (input.category_id) return 'Transfers do not have a category';
    return null;
  }
  if (input.transfer_account_id) return 'Only transfers have a destination account';
  const cat = categories.find((c) => c.id === input.category_id);
  if (!cat) return 'Category not found';
  if (input.type === 'income' && cat.kind !== 'income') return 'Income transactions require an income category';
  if ((input.type === 'expense' || input.type === 'refund') && cat.kind !== 'expense') return 'Expense and refund transactions require an expense category';
  return null;
}

export const passwordSchema = z
  .string()
  .min(8, 'At least 8 characters')
  .max(72, 'At most 72 characters')
  .regex(/[A-Za-z]/, 'Include a letter')
  .regex(/\d/, 'Include a number');

export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address').max(320);
