import type {
  Account, AppNotification, Budget, BudgetInput, Category, Contribution, ContributionInput, GoalInput, NotificationInput,
  Page, Preferences, Profile, RecurringInput, RecurringTransaction, SavingsGoal, SessionInfo, SessionUser, Transaction,
  TransactionInput, TransactionQuery, ISODate,
} from './types';

/**
 * The single data-access contract used by the UI. Two implementations:
 *  - SupabaseRepository: PostgreSQL + Supabase Auth + RLS (production)
 *  - LocalRepository: browser localStorage (zero-config demo / offline evaluation)
 * Business rules live in lib/ and in the database; adapters only persist.
 */
export interface Repository {
  readonly mode: 'supabase' | 'local';

  // auth
  getUser(): Promise<SessionUser | null>;
  onAuthChange(cb: (user: SessionUser | null, event?: string) => void): () => void;
  signUp(email: string, password: string, fullName: string): Promise<{ needsConfirmation: boolean }>;
  signIn(email: string, password: string): Promise<void>;
  signOut(scope?: 'local' | 'global'): Promise<void>;
  requestPasswordReset(email: string, redirectTo: string): Promise<void>;
  updatePassword(newPassword: string, currentPassword?: string): Promise<void>;
  listSessions(): Promise<SessionInfo[]>;
  deleteAccount(): Promise<void>;

  // profile & preferences
  getProfile(): Promise<Profile>;
  updateProfile(patch: Partial<Omit<Profile, 'id' | 'email'>>): Promise<Profile>;
  getPreferences(): Promise<Preferences>;
  updatePreferences(patch: Partial<Preferences>): Promise<Preferences>;

  // accounts
  listAccounts(): Promise<Account[]>;
  createAccount(input: Omit<Account, 'id' | 'created_at' | 'is_demo' | 'is_archived'>): Promise<Account>;
  updateAccount(id: string, patch: Partial<Omit<Account, 'id' | 'created_at' | 'is_demo'>>): Promise<Account>;

  // categories
  listCategories(): Promise<Category[]>;
  createCategory(input: Omit<Category, 'id' | 'is_default'>): Promise<Category>;
  updateCategory(id: string, patch: Partial<Pick<Category, 'name' | 'icon' | 'color'>>): Promise<Category>;
  deleteCategory(id: string, reassignTo: string | null): Promise<void>;

  // transactions
  listTransactions(): Promise<Transaction[]>; // all, for analytics & balances
  queryTransactions(q: TransactionQuery): Promise<Page<Transaction>>;
  createTransaction(input: TransactionInput): Promise<Transaction>;
  createTransactions(inputs: TransactionInput[]): Promise<number>;
  updateTransaction(id: string, input: TransactionInput): Promise<Transaction>;
  deleteTransaction(id: string): Promise<void>;

  // budgets
  listBudgets(): Promise<Budget[]>;
  createBudget(input: BudgetInput): Promise<Budget>;
  updateBudget(id: string, input: BudgetInput): Promise<Budget>;
  deleteBudget(id: string): Promise<void>;

  // savings goals
  listGoals(): Promise<SavingsGoal[]>;
  createGoal(input: GoalInput): Promise<SavingsGoal>;
  updateGoal(id: string, patch: Partial<GoalInput> & { completed_at?: string | null }): Promise<SavingsGoal>;
  deleteGoal(id: string): Promise<void>;
  listContributions(): Promise<Contribution[]>;
  addContribution(input: ContributionInput): Promise<void>;
  deleteContribution(id: string): Promise<void>;

  // recurring
  listRecurring(): Promise<RecurringTransaction[]>;
  createRecurring(input: RecurringInput): Promise<RecurringTransaction>;
  updateRecurring(id: string, patch: Partial<RecurringInput>): Promise<RecurringTransaction>;
  deleteRecurring(id: string): Promise<void>;
  completeRecurring(id: string, occurrence: ISODate, amount: number, nextDue: ISODate | null, date: ISODate): Promise<void>;
  /** Record a part payment toward the current occurrence without advancing the schedule. */
  payRecurringPart(id: string, occurrence: ISODate, amount: number, date: ISODate): Promise<void>;

  // notifications
  listNotifications(): Promise<AppNotification[]>;
  /** Inserts notifications; rows whose dedupe_key already exists are silently skipped. */
  createNotifications(inputs: NotificationInput[]): Promise<void>;
  markNotificationRead(id: string): Promise<void>;
  markAllNotificationsRead(): Promise<void>;
  deleteNotification(id: string): Promise<void>;

  // demo
  seedDemoData(): Promise<void>;
  clearDemoData(): Promise<void>;
}

export class RepoError extends Error {}
