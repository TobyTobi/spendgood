/**
 * SupabaseRepository — production adapter. Authorization is enforced by PostgreSQL
 * Row Level Security (see supabase/migrations); this client only ever uses the anon key
 * plus the signed-in user's JWT.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Repository } from './repository';
import { RepoError } from './repository';
import type {
  Account, AppNotification, Budget, BudgetInput, Category, Contribution, ContributionInput, GoalInput, ISODate,
  NotificationInput, Page, Preferences, Profile, RecurringInput, RecurringTransaction, SavingsGoal, SessionInfo,
  SessionUser, Transaction, TransactionInput, TransactionQuery,
} from './types';
import { parseMoney, toDecimalString } from '@/lib/money';
import { buildDemoData } from './demo';
import { todayISO } from '@/lib/dates';
import { DEFAULT_PREFERENCES } from './defaults';

const MONEY_FIELDS = ['opening_balance', 'amount', 'target_amount', 'paid_so_far'] as const;

function fromDb<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = { ...row };
  for (const f of MONEY_FIELDS) {
    if (f in out && out[f] !== null && out[f] !== undefined) {
      const c = parseMoney(String(out[f]));
      if (c === null) throw new RepoError(`Invalid monetary value from server: ${out[f]}`);
      out[f] = c;
    }
  }
  if (typeof out.currency === 'string') out.currency = (out.currency as string).trim();
  if (typeof out.default_currency === 'string') out.default_currency = (out.default_currency as string).trim();
  delete out.user_id;
  delete out.updated_at;
  return out as T;
}

function toDb(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  for (const f of MONEY_FIELDS) if (typeof out[f] === 'number') out[f] = toDecimalString(out[f] as number);
  return out;
}

function fail(error: { message: string; code?: string } | null): never {
  const msg = error?.message ?? 'Unknown error';
  if (error?.code === '23505') {
    if (msg.includes('recurring_occurrence')) throw new RepoError('This occurrence has already been recorded');
    if (msg.includes('categories_user_kind_name')) throw new RepoError('A category with this name already exists');
    throw new RepoError('This record already exists');
  }
  if (error?.code === '23503') throw new RepoError(msg.includes('in use') ? msg : 'This record is still referenced by other data');
  if (error?.code === '42501') throw new RepoError('You do not have permission to perform this action');
  throw new RepoError(msg);
}

/** Strip characters that have meaning in PostgREST filter syntax. */
const sanitizeSearch = (s: string) => s.replace(/[,()*%\\:."']/g, ' ').trim().slice(0, 80);

export class SupabaseRepository implements Repository {
  readonly mode = 'supabase' as const;
  readonly client: SupabaseClient;
  private uid: string | null = null;

  constructor(url: string, anonKey: string) {
    this.client = createClient(url, anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
    });
  }

  private async userId(): Promise<string> {
    if (this.uid) return this.uid;
    const { data } = await this.client.auth.getSession();
    const id = data.session?.user.id;
    if (!id) throw new RepoError('You are not signed in');
    this.uid = id;
    return id;
  }

  // ---------- auth ----------
  async getUser(): Promise<SessionUser | null> {
    const { data } = await this.client.auth.getSession();
    const u = data.session?.user;
    this.uid = u?.id ?? null;
    return u ? { id: u.id, email: u.email ?? '' } : null;
  }
  onAuthChange(cb: (user: SessionUser | null, event?: string) => void) {
    const { data } = this.client.auth.onAuthStateChange((event, session) => {
      this.uid = session?.user.id ?? null;
      cb(session?.user ? { id: session.user.id, email: session.user.email ?? '' } : null, event);
    });
    return () => data.subscription.unsubscribe();
  }
  async signUp(email: string, password: string, fullName: string) {
    const { data, error } = await this.client.auth.signUp({
      email, password, options: { data: { full_name: fullName }, emailRedirectTo: `${window.location.origin}/login` },
    });
    if (error) fail(error);
    return { needsConfirmation: !data.session };
  }
  async signIn(email: string, password: string) {
    const { error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) throw new RepoError(error.message === 'Invalid login credentials' ? 'Invalid email or password' : error.message);
  }
  async signOut(scope: 'local' | 'global' = 'local') {
    const { error } = await this.client.auth.signOut({ scope });
    if (error) fail(error);
    this.uid = null;
  }
  async requestPasswordReset(email: string, redirectTo: string) {
    const { error } = await this.client.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) fail(error);
  }
  async updatePassword(newPassword: string, currentPassword?: string) {
    if (currentPassword) {
      const { data } = await this.client.auth.getUser();
      const email = data.user?.email;
      if (!email) throw new RepoError('You are not signed in');
      const { error } = await this.client.auth.signInWithPassword({ email, password: currentPassword });
      if (error) throw new RepoError('Current password is incorrect');
    }
    const { error } = await this.client.auth.updateUser({ password: newPassword });
    if (error) fail(error);
  }
  async listSessions(): Promise<SessionInfo[]> {
    const { data } = await this.client.auth.getSession();
    const s = data.session;
    if (!s) return [];
    return [{ current: true, label: `This browser — ${navigator.userAgent.split(') ')[0].replace('Mozilla/5.0 (', '')}`, lastActive: new Date().toISOString() }];
  }
  async deleteAccount() {
    const { error } = await this.client.rpc('delete_my_account');
    if (error) fail(error);
    await this.client.auth.signOut({ scope: 'local' });
  }

  // ---------- generic helpers ----------
  private async list<T>(table: string, order = 'created_at', ascending = true): Promise<T[]> {
    const { data, error } = await this.client.from(table).select('*').order(order, { ascending });
    if (error) fail(error);
    return (data ?? []).map((r) => fromDb<T>(r));
  }
  private async insert<T>(table: string, row: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.client.from(table).insert(toDb({ ...row, user_id: await this.userId() })).select().single();
    if (error) fail(error);
    return fromDb<T>(data);
  }
  private async update<T>(table: string, id: string, patch: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.client.from(table).update(toDb(patch)).eq('id', id).select().single();
    if (error) fail(error);
    return fromDb<T>(data);
  }
  private async remove(table: string, id: string) {
    const { error } = await this.client.from(table).delete().eq('id', id);
    if (error) fail(error);
  }

  // ---------- profile & preferences ----------
  async getProfile(): Promise<Profile> {
    const { data, error } = await this.client.from('profiles').select('id, full_name, email, avatar_url').eq('id', await this.userId()).single();
    if (error) fail(error);
    return data as Profile;
  }
  async updateProfile(patch: Partial<Omit<Profile, 'id' | 'email'>>) {
    const { data, error } = await this.client.from('profiles').update(patch).eq('id', await this.userId()).select('id, full_name, email, avatar_url').single();
    if (error) fail(error);
    return data as Profile;
  }
  async getPreferences(): Promise<Preferences> {
    const { data, error } = await this.client.from('user_preferences').select('*').eq('user_id', await this.userId()).maybeSingle();
    if (error) fail(error);
    return { ...DEFAULT_PREFERENCES, ...(data ? fromDb<Preferences>(data) : {}) };
  }
  async updatePreferences(patch: Partial<Preferences>) {
    const { data, error } = await this.client.from('user_preferences').update(patch).eq('user_id', await this.userId()).select().single();
    if (error) fail(error);
    return fromDb<Preferences>(data);
  }

  // ---------- accounts ----------
  listAccounts() { return this.list<Account>('accounts'); }
  createAccount(input: Omit<Account, 'id' | 'created_at' | 'is_demo' | 'is_archived'>) { return this.insert<Account>('accounts', input); }
  updateAccount(id: string, patch: Partial<Omit<Account, 'id' | 'created_at' | 'is_demo'>>) { return this.update<Account>('accounts', id, patch); }

  // ---------- categories ----------
  listCategories() { return this.list<Category>('categories', 'name'); }
  createCategory(input: Omit<Category, 'id' | 'is_default'>) { return this.insert<Category>('categories', { ...input, name: input.name.trim() }); }
  updateCategory(id: string, patch: Partial<Pick<Category, 'name' | 'icon' | 'color'>>) { return this.update<Category>('categories', id, patch); }
  async deleteCategory(id: string, reassignTo: string | null) {
    const { error } = await this.client.rpc('delete_category', { p_category_id: id, p_reassign_to: reassignTo });
    if (error) fail(error);
  }

  // ---------- transactions ----------
  async listTransactions(): Promise<Transaction[]> {
    const out: Transaction[] = [];
    const size = 1000;
    for (let from = 0; ; from += size) {
      const { data, error } = await this.client.from('transactions').select('*')
        .order('date', { ascending: false }).order('id').range(from, from + size - 1);
      if (error) fail(error);
      out.push(...(data ?? []).map((r) => fromDb<Transaction>(r)));
      if (!data || data.length < size) break;
    }
    return out;
  }
  async queryTransactions(q: TransactionQuery): Promise<Page<Transaction>> {
    let query = this.client.from('transactions').select('*', { count: 'exact' });
    if (q.type && q.type !== 'all') query = query.eq('type', q.type);
    if (q.categoryIds?.length) query = query.in('category_id', q.categoryIds);
    if (q.paymentMethod) query = query.eq('payment_method', q.paymentMethod);
    if (q.from) query = query.gte('date', q.from);
    if (q.to) query = query.lte('date', q.to);
    if (q.minAmount !== undefined) query = query.gte('amount', toDecimalString(q.minAmount));
    if (q.maxAmount !== undefined) query = query.lte('amount', toDecimalString(q.maxAmount));
    const s = q.search ? sanitizeSearch(q.search) : '';
    const accountOr = q.accountId ? `or(account_id.eq.${q.accountId},transfer_account_id.eq.${q.accountId})` : '';
    const searchOr = s ? `or(description.ilike.*${s}*,notes.ilike.*${s}*)` : '';
    if (accountOr && searchOr) query = query.or(`and(${accountOr},${searchOr})`);
    else if (accountOr) query = query.or(accountOr.slice(3, -1));
    else if (searchOr) query = query.or(searchOr.slice(3, -1));
    const col = q.sortBy ?? 'date';
    query = query.order(col, { ascending: q.sortDir === 'asc' }).order('created_at', { ascending: q.sortDir === 'asc' });
    if (q.pageSize) {
      const from = (q.page ?? 0) * q.pageSize;
      query = query.range(from, from + q.pageSize - 1);
    }
    const { data, error, count } = await query;
    if (error) fail(error);
    return { rows: (data ?? []).map((r) => fromDb<Transaction>(r)), total: count ?? 0 };
  }
  private txRow(input: TransactionInput) {
    return {
      account_id: input.account_id,
      transfer_account_id: input.type === 'transfer' ? input.transfer_account_id : null,
      category_id: input.type === 'transfer' ? null : input.category_id,
      type: input.type,
      amount: input.amount,
      description: input.description.trim(),
      date: input.date,
      payment_method: input.payment_method || null,
      notes: input.notes?.trim() || null,
      ...(input.recurring_id !== undefined ? { recurring_id: input.recurring_id, recurring_occurrence: input.recurring_occurrence } : {}),
      ...(input.is_demo !== undefined ? { is_demo: input.is_demo } : {}),
    };
  }
  createTransaction(input: TransactionInput) { return this.insert<Transaction>('transactions', this.txRow(input)); }
  async createTransactions(inputs: TransactionInput[]) {
    const uid = await this.userId();
    for (let i = 0; i < inputs.length; i += 500) {
      const chunk = inputs.slice(i, i + 500).map((t) => toDb({ ...this.txRow(t), user_id: uid }));
      const { error } = await this.client.from('transactions').insert(chunk);
      if (error) fail(error);
    }
    return inputs.length;
  }
  updateTransaction(id: string, input: TransactionInput) { return this.update<Transaction>('transactions', id, this.txRow(input)); }
  deleteTransaction(id: string) { return this.remove('transactions', id); }

  // ---------- budgets ----------
  listBudgets() { return this.list<Budget>('budgets'); }
  createBudget(input: BudgetInput) { return this.insert<Budget>('budgets', input); }
  updateBudget(id: string, input: BudgetInput) { return this.update<Budget>('budgets', id, input); }
  deleteBudget(id: string) { return this.remove('budgets', id); }

  // ---------- goals ----------
  listGoals() { return this.list<SavingsGoal>('savings_goals'); }
  createGoal(input: GoalInput) { return this.insert<SavingsGoal>('savings_goals', input); }
  updateGoal(id: string, patch: Partial<GoalInput> & { completed_at?: string | null }) { return this.update<SavingsGoal>('savings_goals', id, patch); }
  deleteGoal(id: string) { return this.remove('savings_goals', id); }
  listContributions() { return this.list<Contribution>('savings_contributions', 'date', false); }
  async addContribution(input: ContributionInput) {
    const { error } = await this.client.rpc('add_goal_contribution', {
      p_goal_id: input.goal_id, p_amount: toDecimalString(input.amount), p_date: input.date, p_note: input.note, p_from_account: input.from_account_id,
    });
    if (error) fail(error);
  }
  async deleteContribution(id: string) {
    const { data, error } = await this.client.from('savings_contributions').select('transaction_id').eq('id', id).single();
    if (error) fail(error);
    await this.remove('savings_contributions', id);
    if (data?.transaction_id) await this.remove('transactions', data.transaction_id);
  }

  // ---------- recurring ----------
  listRecurring() { return this.list<RecurringTransaction>('recurring_transactions', 'next_due_date'); }
  createRecurring(input: RecurringInput) { return this.insert<RecurringTransaction>('recurring_transactions', input); }
  updateRecurring(id: string, patch: Partial<RecurringInput>) { return this.update<RecurringTransaction>('recurring_transactions', id, patch); }
  deleteRecurring(id: string) { return this.remove('recurring_transactions', id); }
  async payRecurringPart(id: string, occurrence: ISODate, amount: number, date: ISODate) {
    const { error } = await this.client.rpc('pay_recurring_part', {
      p_recurring_id: id, p_occurrence: occurrence, p_amount: toDecimalString(amount), p_date: date,
    });
    if (error) fail(error);
  }
  async completeRecurring(id: string, occurrence: ISODate, amount: number, nextDue: ISODate | null, date: ISODate) {
    const { error } = await this.client.rpc('complete_recurring', {
      p_recurring_id: id, p_occurrence: occurrence, p_amount: toDecimalString(amount), p_next_due: nextDue, p_date: date,
    });
    if (error) fail(error);
  }

  // ---------- notifications ----------
  async listNotifications() {
    const { data, error } = await this.client.from('notifications').select('*').order('created_at', { ascending: false }).limit(200);
    if (error) fail(error);
    return (data ?? []).map((r) => fromDb<AppNotification>(r));
  }
  async createNotifications(inputs: NotificationInput[]) {
    if (!inputs.length) return;
    const uid = await this.userId();
    const { error } = await this.client.from('notifications')
      .upsert(inputs.map((i) => ({ ...i, user_id: uid })), { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true });
    if (error) fail(error);
  }
  async markNotificationRead(id: string) {
    const { error } = await this.client.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id).is('read_at', null);
    if (error) fail(error);
  }
  async markAllNotificationsRead() {
    const { error } = await this.client.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
    if (error) fail(error);
  }
  deleteNotification(id: string) { return this.remove('notifications', id); }

  // ---------- demo ----------
  async seedDemoData() {
    await this.clearDemoData();
    const uid = await this.userId();
    const [categories, prefs] = await Promise.all([this.listCategories(), this.getPreferences()]);
    const demo = buildDemoData(categories, todayISO(), prefs.default_currency);
    const ins = async (table: string, rows: object[]) => {
      for (let i = 0; i < rows.length; i += 500) {
        const chunk = rows.slice(i, i + 500).map((r) => {
          const row = toDb({ ...(r as Record<string, unknown>), user_id: uid });
          delete row.created_at;
          return row;
        });
        const { error } = await this.client.from(table).insert(chunk);
        if (error) fail(error);
      }
    };
    await ins('accounts', demo.accounts);
    await ins('budgets', demo.budgets);
    await ins('savings_goals', demo.goals);
    await ins('recurring_transactions', demo.recurring);
    await ins('transactions', demo.transactions);
    await ins('savings_contributions', demo.contributions);
    await this.updatePreferences({ demo_seeded: true });
  }
  async clearDemoData() {
    const { error } = await this.client.rpc('clear_demo_data');
    if (error) fail(error);
  }
}
