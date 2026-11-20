// Domain types. Monetary amounts are stored as integer MINOR UNITS (cents) in the
// client to keep all arithmetic exact. The database stores numeric(14,2); the
// Supabase adapter converts at the boundary (see lib/money.ts).

export type Cents = number;
export type ISODate = string; // yyyy-MM-dd

export type AccountType =
  | 'cash' | 'checking' | 'savings' | 'bank' | 'digital_wallet' | 'credit_card' | 'investment' | 'other';
export type TransactionType = 'income' | 'expense' | 'refund' | 'transfer';
export type CategoryKind = 'income' | 'expense';
export type BudgetPeriod = 'weekly' | 'monthly' | 'custom';
export type Frequency = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly';
export type RecurringStatus = 'active' | 'paused' | 'cancelled' | 'completed';
export type GoalStatus = 'active' | 'completed' | 'archived';
export type Theme = 'light' | 'dark' | 'system';
export type DashboardPeriod = 'week' | 'month' | 'quarter' | 'year';
export type NotificationType =
  | 'budget_threshold' | 'budget_exceeded' | 'budget_period_ending' | 'recurring_due'
  | 'goal_milestone' | 'monthly_summary' | 'system';

export interface Profile {
  id: string;
  full_name: string | null;
  email: string | null;
  avatar_url: string | null;
}

export interface Preferences {
  default_currency: string;
  date_format: string;
  week_starts_on: 0 | 1;
  dashboard_period: DashboardPeriod;
  theme: Theme;
  notify_budget: boolean;
  notify_recurring: boolean;
  notify_goals: boolean;
  notify_summary: boolean;
  email_budget: boolean;
  email_recurring: boolean;
  email_goals: boolean;
  email_summary: boolean;
  demo_seeded: boolean;
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  currency: string;
  opening_balance: Cents;
  description: string | null;
  is_archived: boolean;
  is_demo: boolean;
  created_at: string;
}

export interface Category {
  id: string;
  name: string;
  kind: CategoryKind;
  icon: string;
  color: string;
  is_default: boolean;
}

export interface Transaction {
  id: string;
  account_id: string;
  transfer_account_id: string | null;
  category_id: string | null;
  type: TransactionType;
  amount: Cents; // always positive; sign comes from type
  description: string;
  date: ISODate;
  payment_method: string | null;
  notes: string | null;
  recurring_id: string | null;
  recurring_occurrence: ISODate | null;
  is_demo: boolean;
  created_at: string;
}

export type TransactionInput = Omit<Transaction, 'id' | 'created_at' | 'recurring_id' | 'recurring_occurrence' | 'is_demo'> & {
  recurring_id?: string | null;
  recurring_occurrence?: ISODate | null;
  is_demo?: boolean;
};

export interface Budget {
  id: string;
  name: string;
  category_id: string | null;
  period: BudgetPeriod;
  amount: Cents;
  currency: string;
  start_date: ISODate;
  end_date: ISODate | null;
  description: string | null;
  is_demo: boolean;
}
export type BudgetInput = Omit<Budget, 'id' | 'is_demo'> & { is_demo?: boolean };

export interface SavingsGoal {
  id: string;
  name: string;
  target_amount: Cents;
  currency: string;
  target_date: ISODate | null;
  description: string | null;
  account_id: string | null;
  color: string;
  status: GoalStatus;
  completed_at: string | null;
  is_demo: boolean;
  created_at: string;
}
export type GoalInput = Omit<SavingsGoal, 'id' | 'is_demo' | 'created_at' | 'completed_at'> & { is_demo?: boolean };

export interface Contribution {
  id: string;
  goal_id: string;
  amount: Cents; // negative = withdrawal
  date: ISODate;
  note: string | null;
  transaction_id: string | null;
  is_demo: boolean;
  created_at: string;
}
export interface ContributionInput {
  goal_id: string;
  amount: Cents;
  date: ISODate;
  note: string | null;
  from_account_id: string | null;
  is_demo?: boolean;
}

export interface RecurringTransaction {
  id: string;
  name: string;
  amount: Cents;
  type: 'income' | 'expense';
  category_id: string;
  account_id: string;
  frequency: Frequency;
  start_date: ISODate;
  end_date: ISODate | null;
  next_due_date: ISODate | null;
  status: RecurringStatus;
  payment_method: string | null;
  notes: string | null;
  /** Part payments already recorded against the current occurrence (reset when it is confirmed or skipped). */
  paid_so_far?: Cents;
  is_demo: boolean;
}
export type RecurringInput = Omit<RecurringTransaction, 'id' | 'is_demo'> & { is_demo?: boolean };

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  dedupe_key: string;
  read_at: string | null;
  created_at: string;
}
export type NotificationInput = Omit<AppNotification, 'id' | 'read_at' | 'created_at'>;

export interface TransactionQuery {
  search?: string;
  type?: TransactionType | 'all';
  categoryIds?: string[];
  accountId?: string;
  paymentMethod?: string;
  from?: ISODate;
  to?: ISODate;
  minAmount?: Cents;
  maxAmount?: Cents;
  sortBy?: 'date' | 'amount' | 'description';
  sortDir?: 'asc' | 'desc';
  page?: number; // 0-based
  pageSize?: number;
}

export interface Page<T> {
  rows: T[];
  total: number;
}

export interface SessionUser {
  id: string;
  email: string;
}

export interface SessionInfo {
  current: boolean;
  label: string;
  lastActive: string;
}

export const PAYMENT_METHODS = [
  'Debit card', 'Credit card', 'Cash', 'Bank transfer', 'Direct debit', 'Mobile wallet', 'Cheque', 'Other',
] as const;

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: 'Cash',
  checking: 'Checking',
  savings: 'Savings',
  bank: 'Bank account',
  digital_wallet: 'Digital wallet',
  credit_card: 'Credit card',
  investment: 'Investment',
  other: 'Other',
};

export const FREQUENCY_LABELS: Record<Frequency, string> = {
  daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly',
};
