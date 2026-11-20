import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useMemo } from 'react';
import { repo } from '@/data';
import { computeAccountBalances } from '@/lib/finance';
import { DEFAULT_PREFERENCES } from '@/data/defaults';
import type { TransactionQuery } from '@/data/types';

export const qk = {
  profile: ['profile'],
  prefs: ['prefs'],
  accounts: ['accounts'],
  categories: ['categories'],
  transactions: ['transactions'],
  txPage: (q: TransactionQuery) => ['transactions', 'page', q],
  budgets: ['budgets'],
  goals: ['goals'],
  contributions: ['contributions'],
  recurring: ['recurring'],
  notifications: ['notifications'],
  sessions: ['sessions'],
};

export const useProfile = () => useQuery({ queryKey: qk.profile, queryFn: () => repo.getProfile() });
export const usePrefsQuery = () => useQuery({ queryKey: qk.prefs, queryFn: () => repo.getPreferences() });
export function usePrefs() {
  const q = usePrefsQuery();
  return q.data ?? DEFAULT_PREFERENCES;
}
export const useAccounts = () => useQuery({ queryKey: qk.accounts, queryFn: () => repo.listAccounts() });
export const useCategories = () => useQuery({ queryKey: qk.categories, queryFn: () => repo.listCategories() });
export const useTransactions = () => useQuery({ queryKey: qk.transactions, queryFn: () => repo.listTransactions() });
export const useTransactionPage = (q: TransactionQuery) =>
  useQuery({ queryKey: qk.txPage(q), queryFn: () => repo.queryTransactions(q), placeholderData: (prev) => prev });
export const useBudgets = () => useQuery({ queryKey: qk.budgets, queryFn: () => repo.listBudgets() });
export const useGoals = () => useQuery({ queryKey: qk.goals, queryFn: () => repo.listGoals() });
export const useContributions = () => useQuery({ queryKey: qk.contributions, queryFn: () => repo.listContributions() });
export const useRecurring = () => useQuery({ queryKey: qk.recurring, queryFn: () => repo.listRecurring() });
export const useNotifications = () =>
  useQuery({ queryKey: qk.notifications, queryFn: () => repo.listNotifications(), refetchInterval: 60_000 });

/** Accounts + derived balances (always from opening balance + recorded transactions). */
export function useBalances() {
  const a = useAccounts();
  const t = useTransactions();
  const balances = useMemo(
    () => computeAccountBalances(a.data ?? [], t.data ?? []),
    [a.data, t.data],
  );
  return { accounts: a.data ?? [], balances, isLoading: a.isLoading || t.isLoading };
}

/** Core data set used by dashboard and reports. */
export function useCoreData() {
  const accounts = useAccounts();
  const categories = useCategories();
  const transactions = useTransactions();
  const budgets = useBudgets();
  const goals = useGoals();
  const contributions = useContributions();
  const recurring = useRecurring();
  const all = [accounts, categories, transactions, budgets, goals, contributions, recurring];
  return {
    accounts: accounts.data ?? [],
    categories: categories.data ?? [],
    transactions: transactions.data ?? [],
    budgets: budgets.data ?? [],
    goals: goals.data ?? [],
    contributions: contributions.data ?? [],
    recurring: recurring.data ?? [],
    isLoading: all.some((q) => q.isLoading),
    error: all.find((q) => q.error)?.error as Error | undefined,
    ready: all.every((q) => q.isSuccess),
  };
}

/**
 * Mutation wrapper: shows a toast on success/failure and invalidates every cached
 * query so all screens (balances, budgets, reports, dashboard) reflect the change.
 */
export function useAction<TArgs, TResult = unknown>(
  fn: (args: TArgs) => Promise<TResult>,
  opts: { success?: string | ((r: TResult, a: TArgs) => string); onSuccess?: (r: TResult, a: TArgs) => void } = {},
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (r, a) => {
      await qc.invalidateQueries();
      const msg = typeof opts.success === 'function' ? opts.success(r, a) : opts.success;
      if (msg) toast.success(msg);
      opts.onSuccess?.(r, a);
    },
    onError: (e: Error) => toast.error(e.message || 'Something went wrong'),
  });
}
