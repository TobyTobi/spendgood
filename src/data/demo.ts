/**
 * Demo data generator. Produces ~6 months of realistic but FICTIONAL activity,
 * relative to today. Every record is flagged is_demo = true so it can be removed.
 */
import { addDays, addMonths, endOfMonth, startOfMonth } from 'date-fns';
import type {
  Account, Budget, Category, Contribution, ISODate, RecurringTransaction, SavingsGoal, Transaction,
} from './types';
import { fromISO, toISO } from '@/lib/dates';
import { nextOccurrenceAfter } from '@/lib/recurrence';

export interface DemoData {
  accounts: Account[];
  transactions: Transaction[];
  budgets: Budget[];
  goals: SavingsGoal[];
  contributions: Contribution[];
  recurring: RecurringTransaction[];
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const uuid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });

export function buildDemoData(categories: Category[], today: ISODate, currency: string): DemoData {
  const rand = mulberry32(20261119);
  const between = (min: number, max: number) => Math.round((min + rand() * (max - min)) * 100); // cents
  const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
  const cat = (name: string) => {
    const c = categories.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!c) throw new Error(`Default category "${name}" is missing`);
    return c.id;
  };
  const now = new Date().toISOString();
  const todayD = fromISO(today);

  const mkAccount = (name: string, type: Account['type'], opening: number, cur = currency, description: string | null = null): Account => ({
    id: uuid(), name, type, currency: cur, opening_balance: opening, description, is_archived: false, is_demo: true, created_at: now,
  });
  const checking = mkAccount('Main Checking', 'checking', 240000, currency, 'Demo account — everyday spending');
  const savings = mkAccount('High-Yield Savings', 'savings', 800000, currency, 'Demo account — holds emergency fund');
  const cash = mkAccount('Cash Wallet', 'cash', 15000);
  const card = mkAccount('Rewards Credit Card', 'credit_card', 0, currency, 'Demo account — paid off monthly');
  const euro = mkAccount('Euro Travel Wallet', 'digital_wallet', 95000, currency === 'EUR' ? 'GBP' : 'EUR', 'Demo account in a second currency');
  const accounts = [checking, savings, cash, card, euro];

  const txs: Transaction[] = [];
  const add = (
    date: Date, description: string, amountCents: number, type: Transaction['type'], account: Account,
    category: string | null, payment: string | null, extra: Partial<Transaction> = {},
  ) => {
    const iso = toISO(date);
    if (iso > today) return;
    txs.push({
      id: uuid(), account_id: account.id, transfer_account_id: null, category_id: category ? cat(category) : null,
      type, amount: amountCents, description, date: iso, payment_method: payment, notes: null,
      recurring_id: null, recurring_occurrence: null, is_demo: true, created_at: now, ...extra,
    });
  };
  const transfer = (date: Date, description: string, amount: number, from: Account, to: Account) => {
    const iso = toISO(date);
    if (iso > today) return;
    txs.push({
      id: uuid(), account_id: from.id, transfer_account_id: to.id, category_id: null, type: 'transfer', amount,
      description, date: iso, payment_method: 'Bank transfer', notes: null, recurring_id: null, recurring_occurrence: null,
      is_demo: true, created_at: now,
    });
  };

  const firstMonth = startOfMonth(addMonths(todayD, -5));
  let prevCardSpend = 0;
  for (let m = 0; m < 6; m++) {
    const ms = addMonths(firstMonth, m);
    const day = (d: number) => addDays(ms, Math.min(d, endOfMonth(ms).getDate()) - 1);
    let cardSpend = 0;
    const onCard = (d: Date, desc: string, amt: number, category: string) => {
      if (toISO(d) <= today) cardSpend += amt;
      add(d, desc, amt, 'expense', card, category, 'Credit card');
    };

    add(day(1), 'Monthly salary', 420000, 'income', checking, 'Salary', 'Bank transfer');
    add(day(1), 'Apartment rent', 145000, 'expense', checking, 'Housing', 'Bank transfer');
    transfer(day(2), 'Monthly transfer to savings', 50000, checking, savings);
    add(day(5), 'Health insurance premium', 12000, 'expense', checking, 'Insurance', 'Direct debit');
    add(day(12), 'Electricity bill', between(85, 140), 'expense', checking, 'Utilities', 'Direct debit');
    add(day(15), 'Home internet', 6500, 'expense', checking, 'Utilities', 'Direct debit');
    add(day(18), 'Mobile phone plan', 3500, 'expense', checking, 'Utilities', 'Direct debit');
    onCard(day(8), 'Video streaming subscription', 1549, 'Subscriptions');
    onCard(day(10), 'Music streaming subscription', 1099, 'Subscriptions');
    onCard(day(21), 'Cloud storage plan', 299, 'Subscriptions');
    add(day(3), 'Monthly transit pass', 9000, 'expense', checking, 'Transportation', 'Debit card');
    add(day(6), 'Gym membership', 4500, 'expense', checking, 'Personal Care', 'Direct debit');

    if (m === 1 || m === 3 || m === 5) add(day(m === 5 ? 9 : 22), 'Freelance design project', between(650, 1200), 'income', checking, 'Freelance', 'Bank transfer');
    if (m === 2) add(day(14), 'Quarterly dividend', 8640, 'income', savings, 'Investments', 'Bank transfer');
    if (m === 4) add(day(25), 'Performance bonus', 75000, 'income', checking, 'Bonuses', 'Bank transfer');

    for (const d of [2, 9, 16, 23, 30]) add(day(d), pick(['Weekly groceries', 'Supermarket shop', 'Farmers market', 'Grocery top-up']), between(48, 135), 'expense', checking, 'Groceries', 'Debit card');
    const dining = 4 + Math.floor(rand() * 4);
    for (let i = 0; i < dining; i++) onCard(day(1 + Math.floor(rand() * 28)), pick(['Lunch with colleagues', 'Coffee shop', 'Pizza night', 'Sushi dinner', 'Brunch', 'Takeaway dinner']), between(9, 62), 'Dining');
    for (let i = 0; i < 2; i++) add(day(4 + Math.floor(rand() * 24)), 'Fuel', between(38, 58), 'expense', card, 'Transportation', 'Credit card');
    const ent = 1 + Math.floor(rand() * 3);
    for (let i = 0; i < ent; i++) onCard(day(1 + Math.floor(rand() * 28)), pick(['Cinema tickets', 'Concert tickets', 'Bowling', 'Museum entry', 'Video game']), between(14, 78), 'Entertainment');
    const shop = 2 + Math.floor(rand() * 3);
    for (let i = 0; i < shop; i++) onCard(day(1 + Math.floor(rand() * 28)), pick(['Clothing store', 'Home goods', 'Online order', 'Shoes', 'Electronics accessory', 'Bookshop']), between(22, 165), 'Shopping');
    if (rand() > 0.4) add(day(11), 'Pharmacy', between(12, 38), 'expense', cash, 'Healthcare', 'Cash');
    add(day(20), 'Haircut', between(25, 45), 'expense', cash, 'Personal Care', 'Cash');
    add(day(13), 'Cash withdrawal — farmers stall', between(15, 30), 'expense', cash, 'Groceries', 'Cash');

    if (m === 1) add(day(17), 'Doctor visit co-pay', 12000, 'expense', checking, 'Healthcare', 'Debit card');
    if (m === 2) add(day(7), 'Online data analysis course', 19900, 'expense', card, 'Education', 'Credit card');
    if (m === 3) {
      onCard(day(9), 'Noise-cancelling headphones', 24999, 'Shopping');
      add(day(16), 'Refund — returned headphones', 24999, 'refund', card, 'Shopping', 'Credit card', { notes: 'Item returned within 30 days' });
      cardSpend -= toISO(day(16)) <= today ? 24999 : 0;
      onCard(day(3), 'Return flights', 38900, 'Travel');
      add(day(10), 'Hotel — 4 nights', 46000, 'expense', euro, 'Travel', 'Mobile wallet');
      add(day(11), 'Restaurants abroad', 9850, 'expense', euro, 'Dining', 'Mobile wallet');
      add(day(12), 'Museum and tours', 6400, 'expense', euro, 'Entertainment', 'Mobile wallet');
    }

    // pay last month's card balance from checking (internal transfer, not an expense)
    if (prevCardSpend > 0) transfer(day(19), 'Credit card payment', prevCardSpend, checking, card);
    prevCardSpend = cardSpend;
  }
  const transactions = txs.filter((t) => t.amount > 0).sort((a, b) => (a.date < b.date ? 1 : -1));

  // --- budgets (monthly, anchored to the first of the earliest month) ---
  const bStart = toISO(firstMonth);
  const mkBudget = (name: string, category: string, amount: number): Budget => ({
    id: uuid(), name, category_id: cat(category), period: 'monthly', amount, currency, start_date: bStart, end_date: null,
    description: null, is_demo: true,
  });
  const budgets: Budget[] = [
    mkBudget('Groceries', 'Groceries', 45000),
    mkBudget('Eating out', 'Dining', 22000),
    mkBudget('Shopping', 'Shopping', 25000),
    mkBudget('Fun money', 'Entertainment', 12000),
    mkBudget('Getting around', 'Transportation', 22000),
    mkBudget('Bills', 'Utilities', 23000),
    mkBudget('Subscriptions', 'Subscriptions', 3000),
  ];

  // --- savings goals ---
  const mkGoal = (name: string, target: number, targetDate: Date | null, color: string, account: Account | null, description: string): SavingsGoal => ({
    id: uuid(), name, target_amount: target, currency, target_date: targetDate ? toISO(targetDate) : null, description,
    account_id: account?.id ?? null, color, status: 'active', completed_at: null, is_demo: true, created_at: now,
  });
  const emergency = mkGoal('Emergency Fund', 1500000, addMonths(todayD, 14), '#16a34a', savings, 'Six months of essential expenses.');
  const vacation = mkGoal('Summer Vacation', 300000, addMonths(todayD, 7), '#0891b2', savings, 'Two weeks on the coast.');
  const laptop = mkGoal('New Laptop', 220000, addMonths(todayD, 3), '#7c3aed', savings, 'Replace the 6-year-old machine.');
  const house = mkGoal('House Deposit', 4000000, addMonths(todayD, 48), '#b45309', savings, 'Long-term goal.');
  const goals = [emergency, vacation, laptop, house];

  const contributions: Contribution[] = [];
  const contrib = (goal: SavingsGoal, date: Date, amount: number, note: string | null) => {
    const iso = toISO(date);
    if (iso > today) return;
    contributions.push({ id: uuid(), goal_id: goal.id, amount, date: iso, note, transaction_id: null, is_demo: true, created_at: now });
  };
  contrib(emergency, addDays(firstMonth, 1), 600000, 'Initial allocation from savings');
  contrib(house, addDays(firstMonth, 1), 150000, 'Initial allocation from savings');
  for (let m = 0; m < 6; m++) {
    const d = addDays(addMonths(firstMonth, m), 1);
    contrib(emergency, d, 30000, 'Monthly allocation');
    contrib(vacation, d, 20000, 'Monthly allocation');
    if (m >= 2) contrib(laptop, d, 35000, 'Monthly allocation');
  }
  contrib(laptop, addDays(addMonths(firstMonth, 4), 26), 50000, 'Part of bonus');
  contrib(vacation, addDays(addMonths(firstMonth, 4), 27), -15000, 'Moved back for car repair');

  // --- recurring schedules (manual confirmation) ---
  const mkRec = (name: string, amount: number, type: 'income' | 'expense', category: string, account: Account, frequency: RecurringTransaction['frequency'], start: Date, payment: string | null, overdue = false): RecurringTransaction => {
    const s = toISO(start);
    let next = nextOccurrenceAfter(s, frequency, today, null, false);
    if (overdue) next = nextOccurrenceAfter(s, frequency, toISO(addDays(todayD, -3)), null, true);
    return {
      id: uuid(), name, amount, type, category_id: cat(category), account_id: account.id, frequency, start_date: s, end_date: null,
      next_due_date: next, status: 'active', payment_method: payment, notes: null, is_demo: true,
    };
  };
  const recurring: RecurringTransaction[] = [
    mkRec('Monthly salary', 420000, 'income', 'Salary', checking, 'monthly', firstMonth, 'Bank transfer'),
    mkRec('Apartment rent', 145000, 'expense', 'Housing', checking, 'monthly', firstMonth, 'Bank transfer'),
    mkRec('Home internet', 6500, 'expense', 'Utilities', checking, 'monthly', addDays(firstMonth, 14), 'Direct debit'),
    mkRec('Electricity bill (estimate)', 11000, 'expense', 'Utilities', checking, 'monthly', addDays(firstMonth, 11), 'Direct debit'),
    mkRec('Health insurance premium', 12000, 'expense', 'Insurance', checking, 'monthly', addDays(firstMonth, 4), 'Direct debit'),
    mkRec('Video streaming subscription', 1549, 'expense', 'Subscriptions', card, 'monthly', addDays(firstMonth, 7), 'Credit card'),
    mkRec('Car insurance', 64000, 'expense', 'Insurance', checking, 'yearly', addDays(addMonths(firstMonth, 6), 9), 'Direct debit'),
    mkRec('Water bill', 5400, 'expense', 'Utilities', checking, 'quarterly', addDays(todayD, -3 - 91), 'Direct debit', true),
  ];

  return { accounts, transactions, budgets, goals, contributions, recurring };
}
