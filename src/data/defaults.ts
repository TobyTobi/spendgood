import type { CategoryKind, Preferences } from './types';

/** Mirrors public.seed_default_categories() in the SQL migration. */
export const DEFAULT_CATEGORIES: { name: string; kind: CategoryKind; icon: string; color: string }[] = [
  { name: 'Housing', kind: 'expense', icon: 'home', color: '#0f766e' },
  { name: 'Groceries', kind: 'expense', icon: 'shopping-basket', color: '#16a34a' },
  { name: 'Dining', kind: 'expense', icon: 'utensils', color: '#ea580c' },
  { name: 'Transportation', kind: 'expense', icon: 'car', color: '#2563eb' },
  { name: 'Utilities', kind: 'expense', icon: 'zap', color: '#ca8a04' },
  { name: 'Healthcare', kind: 'expense', icon: 'heart-pulse', color: '#dc2626' },
  { name: 'Entertainment', kind: 'expense', icon: 'clapperboard', color: '#9333ea' },
  { name: 'Shopping', kind: 'expense', icon: 'shopping-bag', color: '#db2777' },
  { name: 'Education', kind: 'expense', icon: 'graduation-cap', color: '#4f46e5' },
  { name: 'Travel', kind: 'expense', icon: 'plane', color: '#0891b2' },
  { name: 'Subscriptions', kind: 'expense', icon: 'repeat', color: '#7c3aed' },
  { name: 'Personal Care', kind: 'expense', icon: 'sparkles', color: '#e11d48' },
  { name: 'Insurance', kind: 'expense', icon: 'shield', color: '#475569' },
  { name: 'Debt Payments', kind: 'expense', icon: 'landmark', color: '#b45309' },
  { name: 'Miscellaneous', kind: 'expense', icon: 'tag', color: '#64748b' },
  { name: 'Salary', kind: 'income', icon: 'briefcase', color: '#15803d' },
  { name: 'Freelance', kind: 'income', icon: 'laptop', color: '#0d9488' },
  { name: 'Business Income', kind: 'income', icon: 'building-2', color: '#0369a1' },
  { name: 'Investments', kind: 'income', icon: 'trending-up', color: '#4338ca' },
  { name: 'Gifts', kind: 'income', icon: 'gift', color: '#be185d' },
  { name: 'Bonuses', kind: 'income', icon: 'award', color: '#a16207' },
  { name: 'Other Income', kind: 'income', icon: 'circle-dollar-sign', color: '#525252' },
];

export const DEFAULT_PREFERENCES: Preferences = {
  default_currency: 'USD',
  date_format: 'MMM d, yyyy',
  week_starts_on: 1,
  dashboard_period: 'month',
  theme: 'system',
  notify_budget: true,
  notify_recurring: true,
  notify_goals: true,
  notify_summary: true,
  email_budget: false,
  email_recurring: false,
  email_goals: false,
  email_summary: false,
  demo_seeded: false,
};
