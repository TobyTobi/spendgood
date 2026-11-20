import { useEffect } from 'react';
import type { Theme } from '@/data/types';

export function applyTheme(theme: Theme) {
  try { localStorage.setItem('lw-theme', theme); } catch { /* ignore */ }
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}

/** Keeps the document theme in sync with the saved preference and the OS setting. */
export function useThemeSync(theme: Theme | undefined) {
  useEffect(() => {
    if (!theme) return;
    applyTheme(theme);
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const fn = () => applyTheme('system');
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, [theme]);
}
