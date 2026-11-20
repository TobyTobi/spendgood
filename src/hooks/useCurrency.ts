import { useEffect, useMemo, useState } from 'react';
import type { Account } from '@/data/types';
import { currenciesInUse } from '@/lib/finance';

/**
 * Currency scope for dashboards/reports. Different currencies are never summed;
 * the user views one currency at a time (default = preference).
 */
export function useDisplayCurrency(accounts: Account[], defaultCurrency: string) {
  const options = useMemo(() => {
    const set = new Set(currenciesInUse(accounts));
    set.add(defaultCurrency);
    return [...set].sort((a, b) => (a === defaultCurrency ? -1 : b === defaultCurrency ? 1 : a.localeCompare(b)));
  }, [accounts, defaultCurrency]);
  const [currency, setCurrency] = useState(defaultCurrency);
  useEffect(() => { if (!options.includes(currency)) setCurrency(defaultCurrency); }, [options, currency, defaultCurrency]);
  useEffect(() => { setCurrency(defaultCurrency); }, [defaultCurrency]);
  return { currency, setCurrency, options, multi: options.length > 1 };
}
