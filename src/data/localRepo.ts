/**
 * LocalRepository — stores data in the browser (localStorage) for zero-configuration
 * demos and evaluation. It enforces the same business rules as the database
 * (ownership, transfer shape, category kind, recurring de-duplication, etc.).
 *
 * SECURITY NOTE: local mode is NOT a substitute for server-side security. Anyone with
 * access to this browser profile can read the stored data. Use Supabase mode for real use.
 */
import type { Repository } from './repository';
import { RepoError } from './repository';
import type {
  Account, AppNotification, Budget, BudgetInput, Category, Contribution, ContributionInput, GoalInput, ISODate,
  NotificationInput, Page, Preferences, Profile, RecurringInput, RecurringTransaction, SavingsGoal, SessionInfo,
  SessionUser, Transaction, TransactionInput, TransactionQuery,
} from './types';
import { DEFAULT_CATEGORIES, DEFAULT_PREFERENCES } from './defaults';
import { buildDemoData, uuid } from './demo';
import { validateTransaction } from '@/lib/validation';
import { applyTransactionQuery } from '@/lib/transactionQuery';
import { todayISO } from '@/lib/dates';

interface UserRecord { id: string; email: string; salt: string; hash: string; created_at: string }
interface UserData {
  profile: Profile;
  preferences: Preferences;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  goals: SavingsGoal[];
  contributions: Contribution[];
  recurring: RecurringTransaction[];
  notifications: AppNotification[];
}
interface Db { version: 1; users: UserRecord[]; data: Record<string, UserData> }

export interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

const DB_KEY = 'lw:db:v1';
const SESSION_KEY = 'lw:session';

async function hashPassword(password: string, salt: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new RepoError('Secure crypto is unavailable in this browser');
  const key = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 210000 }, key, 256);
  return Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

const nowIso = () => new Date().toISOString();

export class LocalRepository implements Repository {
  readonly mode = 'local' as const;
  private listeners = new Set<(u: SessionUser | null, e?: string) => void>();

  constructor(private kv: KV = globalThis.localStorage) {}

  // ---------- storage helpers ----------
  private load(): Db {
    const raw = this.kv.getItem(DB_KEY);
    if (!raw) return { version: 1, users: [], data: {} };
    try { return JSON.parse(raw) as Db; } catch { return { version: 1, users: [], data: {} }; }
  }
  private save(db: Db) {
    try { this.kv.setItem(DB_KEY, JSON.stringify(db)); }
    catch { throw new RepoError('Browser storage is full. Export your data and remove old records.'); }
  }
  private sessionUserId(): string | null {
    return this.kv.getItem(SESSION_KEY);
  }
  /** Run a read/write against the current user's data only. This is the ownership boundary. */
  private async tx<T>(fn: (d: UserData, db: Db) => T): Promise<T> {
    const uid = this.sessionUserId();
    if (!uid) throw new RepoError('You are not signed in');
    const db = this.load();
    const d = db.data[uid];
    if (!d) throw new RepoError('Account data not found');
    const result = fn(d, db);
    this.save(db);
    return structuredClone(result);
  }
  private emit(user: SessionUser | null, event: string) {
    this.listeners.forEach((l) => l(user, event));
  }

  // ---------- auth ----------
  async getUser(): Promise<SessionUser | null> {
    const uid = this.sessionUserId();
    if (!uid) return null;
    const u = this.load().users.find((x) => x.id === uid);
    return u ? { id: u.id, email: u.email } : null;
  }
  onAuthChange(cb: (user: SessionUser | null, event?: string) => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  async signUp(email: string, password: string, fullName: string) {
    const db = this.load();
    const e = email.trim().toLowerCase();
    if (db.users.some((u) => u.email === e)) throw new RepoError('An account with this email already exists');
    const id = uuid();
    const salt = uuid();
    db.users.push({ id, email: e, salt, hash: await hashPassword(password, salt), created_at: nowIso() });
    db.data[id] = {
      profile: { id, email: e, full_name: fullName.trim() || e.split('@')[0], avatar_url: null },
      preferences: { ...DEFAULT_PREFERENCES },
      accounts: [],
      categories: DEFAULT_CATEGORIES.map((c) => ({ id: uuid(), ...c, is_default: true })),
      transactions: [], budgets: [], goals: [], contributions: [], recurring: [], notifications: [],
    };
    this.save(db);
    this.kv.setItem(SESSION_KEY, id);
    this.emit({ id, email: e }, 'SIGNED_IN');
    return { needsConfirmation: false };
  }
  async signIn(email: string, password: string) {
    const db = this.load();
    const u = db.users.find((x) => x.email === email.trim().toLowerCase());
    // same message for unknown email and wrong password (no account enumeration)
    if (!u || (await hashPassword(password, u.salt)) !== u.hash) throw new RepoError('Invalid email or password');
    this.kv.setItem(SESSION_KEY, u.id);
    this.emit({ id: u.id, email: u.email }, 'SIGNED_IN');
  }
  async signOut() {
    this.kv.removeItem(SESSION_KEY);
    this.emit(null, 'SIGNED_OUT');
  }
  async requestPasswordReset() {
    throw new RepoError('Password reset emails require Supabase mode. In local demo mode, create a new local account instead.');
  }
  async updatePassword(newPassword: string, currentPassword?: string) {
    const uid = this.sessionUserId();
    const db = this.load();
    const u = db.users.find((x) => x.id === uid);
    if (!u) throw new RepoError('You are not signed in');
    if (!currentPassword || (await hashPassword(currentPassword, u.salt)) !== u.hash) throw new RepoError('Current password is incorrect');
    u.salt = uuid();
    u.hash = await hashPassword(newPassword, u.salt);
    this.save(db);
  }
  async listSessions(): Promise<SessionInfo[]> {
    return [{ current: true, label: 'This browser (local demo mode)', lastActive: nowIso() }];
  }
  async deleteAccount() {
    const uid = this.sessionUserId();
    if (!uid) throw new RepoError('You are not signed in');
    const db = this.load();
    db.users = db.users.filter((u) => u.id !== uid);
    delete db.data[uid];
    this.save(db);
    await this.signOut();
  }

  // ---------- profile & preferences ----------
  getProfile() { return this.tx((d) => d.profile); }
  updateProfile(patch: Partial<Omit<Profile, 'id' | 'email'>>) {
    return this.tx((d) => Object.assign(d.profile, patch));
  }
  getPreferences() { return this.tx((d) => ({ ...DEFAULT_PREFERENCES, ...d.preferences })); }
  updatePreferences(patch: Partial<Preferences>) { return this.tx((d) => Object.assign(d.preferences, patch)); }

  // ---------- accounts ----------
  listAccounts() { return this.tx((d) => [...d.accounts].sort((a, b) => a.created_at.localeCompare(b.created_at))); }
  createAccount(input: Omit<Account, 'id' | 'created_at' | 'is_demo' | 'is_archived'>) {
    return this.tx((d) => {
      const a: Account = { ...input, id: uuid(), created_at: nowIso(), is_archived: false, is_demo: false };
      d.accounts.push(a);
      return a;
    });
  }
  updateAccount(id: string, patch: Partial<Omit<Account, 'id' | 'created_at' | 'is_demo'>>) {
    return this.tx((d) => {
      const a = d.accounts.find((x) => x.id === id);
      if (!a) throw new RepoError('Account not found');
      if (patch.currency && patch.currency !== a.currency && d.transactions.some((t) => t.account_id === id || t.transfer_account_id === id)) {
        throw new RepoError('Currency cannot be changed after transactions have been recorded');
      }
      return Object.assign(a, patch);
    });
  }

  // ---------- categories ----------
  listCategories() { return this.tx((d) => [...d.categories].sort((a, b) => a.name.localeCompare(b.name))); }
  createCategory(input: Omit<Category, 'id' | 'is_default'>) {
    return this.tx((d) => {
      if (d.categories.some((c) => c.kind === input.kind && c.name.trim().toLowerCase() === input.name.trim().toLowerCase())) {
        throw new RepoError(`A ${input.kind} category named "${input.name}" already exists`);
      }
      const c: Category = { ...input, name: input.name.trim(), id: uuid(), is_default: false };
      d.categories.push(c);
      return c;
    });
  }
  updateCategory(id: string, patch: Partial<Pick<Category, 'name' | 'icon' | 'color'>>) {
    return this.tx((d) => {
      const c = d.categories.find((x) => x.id === id);
      if (!c) throw new RepoError('Category not found');
      if (patch.name && d.categories.some((o) => o.id !== id && o.kind === c.kind && o.name.toLowerCase() === patch.name!.trim().toLowerCase())) {
        throw new RepoError(`A ${c.kind} category named "${patch.name}" already exists`);
      }
      return Object.assign(c, patch, patch.name ? { name: patch.name.trim() } : {});
    });
  }
  deleteCategory(id: string, reassignTo: string | null) {
    return this.tx((d) => {
      const c = d.categories.find((x) => x.id === id);
      if (!c) throw new RepoError('Category not found');
      if (c.is_default) throw new RepoError('Default categories cannot be deleted');
      const refs = d.transactions.filter((t) => t.category_id === id).length
        + d.recurring.filter((r) => r.category_id === id).length
        + d.budgets.filter((b) => b.category_id === id).length;
      if (refs > 0) {
        if (!reassignTo) throw new RepoError(`Category is in use by ${refs} record(s). Choose a category to reassign them to.`);
        const target = d.categories.find((x) => x.id === reassignTo);
        if (!target || target.kind !== c.kind || target.id === id) throw new RepoError(`Reassignment target must be a different ${c.kind} category`);
        d.transactions.forEach((t) => { if (t.category_id === id) t.category_id = reassignTo; });
        d.recurring.forEach((r) => { if (r.category_id === id) r.category_id = reassignTo; });
        d.budgets.forEach((b) => { if (b.category_id === id) b.category_id = reassignTo; });
      }
      d.categories = d.categories.filter((x) => x.id !== id);
    });
  }

  // ---------- transactions ----------
  listTransactions() { return this.tx((d) => [...d.transactions].sort((a, b) => (a.date < b.date ? 1 : -1))); }
  queryTransactions(q: TransactionQuery): Promise<Page<Transaction>> { return this.tx((d) => applyTransactionQuery(d.transactions, q)); }
  private buildTx(d: UserData, input: TransactionInput, existing?: Transaction): Transaction {
    const err = validateTransaction(input, d.accounts, d.categories);
    if (err) throw new RepoError(err);
    return {
      id: existing?.id ?? uuid(),
      created_at: existing?.created_at ?? nowIso(),
      recurring_id: input.recurring_id ?? existing?.recurring_id ?? null,
      recurring_occurrence: input.recurring_occurrence ?? existing?.recurring_occurrence ?? null,
      is_demo: input.is_demo ?? existing?.is_demo ?? false,
      account_id: input.account_id,
      transfer_account_id: input.type === 'transfer' ? input.transfer_account_id : null,
      category_id: input.type === 'transfer' ? null : input.category_id,
      type: input.type,
      amount: input.amount,
      description: input.description.trim(),
      date: input.date,
      payment_method: input.payment_method || null,
      notes: input.notes?.trim() || null,
    };
  }
  createTransaction(input: TransactionInput) {
    return this.tx((d) => { const t = this.buildTx(d, input); d.transactions.push(t); return t; });
  }
  createTransactions(inputs: TransactionInput[]) {
    return this.tx((d) => {
      const built = inputs.map((i) => this.buildTx(d, i)); // all-or-nothing
      d.transactions.push(...built);
      return built.length;
    });
  }
  updateTransaction(id: string, input: TransactionInput) {
    return this.tx((d) => {
      const i = d.transactions.findIndex((t) => t.id === id);
      if (i < 0) throw new RepoError('Transaction not found');
      d.transactions[i] = this.buildTx(d, input, d.transactions[i]);
      return d.transactions[i];
    });
  }
  deleteTransaction(id: string) {
    return this.tx((d) => {
      d.transactions = d.transactions.filter((t) => t.id !== id);
      d.contributions.forEach((c) => { if (c.transaction_id === id) c.transaction_id = null; });
    });
  }

  // ---------- budgets ----------
  listBudgets() { return this.tx((d) => [...d.budgets]); }
  private checkBudget(d: UserData, input: BudgetInput) {
    if (input.amount <= 0) throw new RepoError('Budget amount must be greater than zero');
    if (input.end_date && input.end_date < input.start_date) throw new RepoError('End date must be on or after the start date');
    if (input.period === 'custom' && !input.end_date) throw new RepoError('Custom budgets need an end date');
    if (input.category_id && !d.categories.some((c) => c.id === input.category_id && c.kind === 'expense')) throw new RepoError('Choose an expense category');
  }
  createBudget(input: BudgetInput) {
    return this.tx((d) => { this.checkBudget(d, input); const b: Budget = { ...input, is_demo: input.is_demo ?? false, id: uuid() }; d.budgets.push(b); return b; });
  }
  updateBudget(id: string, input: BudgetInput) {
    return this.tx((d) => {
      const b = d.budgets.find((x) => x.id === id);
      if (!b) throw new RepoError('Budget not found');
      this.checkBudget(d, input);
      return Object.assign(b, input);
    });
  }
  deleteBudget(id: string) { return this.tx((d) => { d.budgets = d.budgets.filter((b) => b.id !== id); }); }

  // ---------- goals ----------
  listGoals() { return this.tx((d) => [...d.goals]); }
  createGoal(input: GoalInput) {
    return this.tx((d) => {
      if (input.target_amount <= 0) throw new RepoError('Target must be greater than zero');
      if (input.account_id && !d.accounts.some((a) => a.id === input.account_id)) throw new RepoError('Account not found');
      const g: SavingsGoal = { ...input, is_demo: input.is_demo ?? false, id: uuid(), created_at: nowIso(), completed_at: null };
      d.goals.push(g);
      return g;
    });
  }
  updateGoal(id: string, patch: Partial<GoalInput> & { completed_at?: string | null }) {
    return this.tx((d) => {
      const g = d.goals.find((x) => x.id === id);
      if (!g) throw new RepoError('Goal not found');
      return Object.assign(g, patch);
    });
  }
  deleteGoal(id: string) {
    return this.tx((d) => {
      d.goals = d.goals.filter((g) => g.id !== id);
      d.contributions = d.contributions.filter((c) => c.goal_id !== id);
    });
  }
  listContributions() { return this.tx((d) => [...d.contributions].sort((a, b) => (a.date < b.date ? 1 : -1))); }
  addContribution(input: ContributionInput) {
    return this.tx((d) => {
      const g = d.goals.find((x) => x.id === input.goal_id);
      if (!g) throw new RepoError('Goal not found');
      if (!input.amount) throw new RepoError('Amount cannot be zero');
      const saved = d.contributions.filter((c) => c.goal_id === g.id).reduce((s, c) => s + c.amount, 0);
      if (saved + input.amount < 0) throw new RepoError('Withdrawal exceeds the amount saved in this goal');
      let txId: string | null = null;
      if (input.from_account_id && g.account_id && input.from_account_id !== g.account_id) {
        const dep = input.amount > 0;
        const t = this.buildTx(d, {
          type: 'transfer',
          account_id: dep ? input.from_account_id : g.account_id,
          transfer_account_id: dep ? g.account_id : input.from_account_id,
          category_id: null,
          amount: Math.abs(input.amount),
          description: `${dep ? 'Savings' : 'Withdrawal'}: ${g.name}`,
          date: input.date,
          payment_method: 'Bank transfer',
          notes: input.note,
          is_demo: g.is_demo,
        });
        d.transactions.push(t);
        txId = t.id;
      }
      d.contributions.push({
        id: uuid(), goal_id: g.id, amount: input.amount, date: input.date, note: input.note, transaction_id: txId,
        is_demo: input.is_demo ?? g.is_demo, created_at: nowIso(),
      });
    });
  }
  deleteContribution(id: string) {
    return this.tx((d) => {
      const c = d.contributions.find((x) => x.id === id);
      if (!c) return;
      const saved = d.contributions.filter((x) => x.goal_id === c.goal_id && x.id !== id).reduce((s, x) => s + x.amount, 0);
      if (saved < 0) throw new RepoError('Removing this entry would make the goal balance negative');
      d.contributions = d.contributions.filter((x) => x.id !== id);
      // the linked transfer (if any) is removed too, so balances stay consistent
      if (c.transaction_id) d.transactions = d.transactions.filter((t) => t.id !== c.transaction_id);
    });
  }

  // ---------- recurring ----------
  listRecurring() { return this.tx((d) => [...d.recurring]); }
  private checkRecurring(d: UserData, r: RecurringInput) {
    if (r.amount <= 0) throw new RepoError('Amount must be greater than zero');
    if (!d.accounts.some((a) => a.id === r.account_id)) throw new RepoError('Account not found');
    const c = d.categories.find((x) => x.id === r.category_id);
    if (!c || c.kind !== r.type) throw new RepoError(`Choose an ${r.type} category`);
    if (r.end_date && r.end_date < r.start_date) throw new RepoError('End date must be on or after the start date');
  }
  createRecurring(input: RecurringInput) {
    return this.tx((d) => { this.checkRecurring(d, input); const r: RecurringTransaction = { ...input, is_demo: input.is_demo ?? false, id: uuid() }; d.recurring.push(r); return r; });
  }
  updateRecurring(id: string, patch: Partial<RecurringInput>) {
    return this.tx((d) => {
      const r = d.recurring.find((x) => x.id === id);
      if (!r) throw new RepoError('Schedule not found');
      const next = { ...r, ...patch };
      this.checkRecurring(d, next);
      return Object.assign(r, patch);
    });
  }
  deleteRecurring(id: string) {
    return this.tx((d) => {
      d.recurring = d.recurring.filter((r) => r.id !== id);
      d.transactions.forEach((t) => { if (t.recurring_id === id) t.recurring_id = null; });
    });
  }
  completeRecurring(id: string, occurrence: ISODate, amount: number, nextDue: ISODate | null, date: ISODate) {
    return this.tx((d) => {
      const r = d.recurring.find((x) => x.id === id);
      if (!r) throw new RepoError('Schedule not found');
      if (r.status !== 'active' && r.status !== 'paused') throw new RepoError(`Schedule is ${r.status}`);
      if (d.transactions.some((t) => t.recurring_id === id && t.recurring_occurrence === occurrence)) {
        throw new RepoError('This occurrence has already been recorded');
      }
      const t = this.buildTx(d, {
        type: r.type, account_id: r.account_id, transfer_account_id: null, category_id: r.category_id, amount,
        description: r.name, date, payment_method: r.payment_method, notes: r.notes, recurring_id: r.id,
        recurring_occurrence: occurrence, is_demo: r.is_demo,
      });
      d.transactions.push(t);
      r.next_due_date = nextDue;
      r.paid_so_far = 0;
      if (!nextDue) r.status = 'completed';
    });
  }
  payRecurringPart(id: string, occurrence: ISODate, amount: number, date: ISODate) {
    return this.tx((d) => {
      const r = d.recurring.find((x) => x.id === id);
      if (!r) throw new RepoError('Schedule not found');
      if (r.status !== 'active' && r.status !== 'paused') throw new RepoError(`Schedule is ${r.status}`);
      if (r.next_due_date !== occurrence) throw new RepoError('This payment is no longer the next one due. Refresh and try again.');
      const paid = r.paid_so_far ?? 0;
      if (!Number.isInteger(amount) || amount <= 0) throw new RepoError('Amount must be greater than zero');
      if (paid + amount >= r.amount) throw new RepoError('A part payment must be less than the amount still owed. Use Paid in full instead.');
      const t = this.buildTx(d, {
        type: r.type, account_id: r.account_id, transfer_account_id: null, category_id: r.category_id, amount,
        description: `${r.name} (part payment)`, date, payment_method: r.payment_method, notes: r.notes, recurring_id: r.id,
        recurring_occurrence: null, is_demo: r.is_demo,
      });
      d.transactions.push(t);
      r.paid_so_far = paid + amount;
    });
  }

  // ---------- notifications ----------
  listNotifications() { return this.tx((d) => [...d.notifications].sort((a, b) => b.created_at.localeCompare(a.created_at))); }
  createNotifications(inputs: NotificationInput[]) {
    return this.tx((d) => {
      const keys = new Set(d.notifications.map((n) => n.dedupe_key));
      for (const i of inputs) {
        if (keys.has(i.dedupe_key)) continue;
        keys.add(i.dedupe_key);
        d.notifications.push({ ...i, id: uuid(), read_at: null, created_at: nowIso() });
      }
      if (d.notifications.length > 300) d.notifications = d.notifications.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 300);
    });
  }
  markNotificationRead(id: string) { return this.tx((d) => { const n = d.notifications.find((x) => x.id === id); if (n && !n.read_at) n.read_at = nowIso(); }); }
  markAllNotificationsRead() { return this.tx((d) => { const t = nowIso(); d.notifications.forEach((n) => { if (!n.read_at) n.read_at = t; }); }); }
  deleteNotification(id: string) { return this.tx((d) => { d.notifications = d.notifications.filter((n) => n.id !== id); }); }

  // ---------- demo ----------
  async seedDemoData() {
    await this.clearDemoData();
    await this.tx((d) => {
      const demo = buildDemoData(d.categories, todayISO(), d.preferences.default_currency);
      d.accounts.push(...demo.accounts);
      d.transactions.push(...demo.transactions);
      d.budgets.push(...demo.budgets);
      d.goals.push(...demo.goals);
      d.contributions.push(...demo.contributions);
      d.recurring.push(...demo.recurring);
      d.preferences.demo_seeded = true;
    });
  }
  clearDemoData() {
    return this.tx((d) => {
      d.contributions = d.contributions.filter((x) => !x.is_demo);
      d.transactions = d.transactions.filter((x) => !x.is_demo);
      d.recurring = d.recurring.filter((x) => !x.is_demo);
      d.budgets = d.budgets.filter((x) => !x.is_demo);
      d.goals = d.goals.filter((x) => !x.is_demo);
      d.accounts = d.accounts.filter((a) => !a.is_demo || d.transactions.some((t) => t.account_id === a.id || t.transfer_account_id === a.id));
      d.notifications = [];
      d.preferences.demo_seeded = false;
    });
  }
}
