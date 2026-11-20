import type { Repository } from './repository';
import { LocalRepository } from './localRepo';
import { SupabaseRepository } from './supabaseRepo';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const allowLocal = (import.meta.env.VITE_ALLOW_LOCAL_MODE ?? 'true') !== 'false';

export const configError: string | null =
  !url || !key
    ? allowLocal ? null : 'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'
    : null;

export const repo: Repository = url && key ? new SupabaseRepository(url, key) : new LocalRepository();

/** True only when the email Edge Function + cron are deployed (see README → Email notifications). */
export const emailNotificationsEnabled: boolean =
  repo.mode === 'supabase' && import.meta.env.VITE_EMAIL_NOTIFICATIONS === 'true';
