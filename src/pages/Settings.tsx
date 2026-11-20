import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Database, Download, LogOut, Mail, Monitor, Moon, Sun, Trash2, Upload, User, Sparkles, ShieldCheck, Laptop } from 'lucide-react';
import { repo, emailNotificationsEnabled } from '@/data';
import type { Preferences, Theme } from '@/data/types';
import { useAction, useCoreData, useNotifications, usePrefs, useProfile, qk } from '@/hooks/useData';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { applyTheme } from '@/hooks/useTheme';
import { CURRENCIES } from '@/lib/money';
import { downloadFile, transactionsToCsv } from '@/lib/csv';
import { formatDate, todayISO } from '@/lib/dates';
import { passwordSchema } from '@/lib/validation';
import { initials, cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Field, Input, Select, Switch } from '@/components/ui/primitives';
import { ConfirmDialog } from '@/components/ui/dialog';
import { PageHeader } from '@/components/shared';

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return (
    <Card id={id} className="scroll-mt-24">
      <CardHeader><div><CardTitle>{title}</CardTitle>{description && <CardDescription>{description}</CardDescription>}</div></CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}

function resizeImage(file: File, size = 128): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error('Please choose an image file'));
    if (file.size > 5 * 1024 * 1024) return reject(new Error('Image must be smaller than 5 MB'));
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = size; canvas.height = size;
      const ctx = canvas.getContext('2d')!;
      const s = Math.min(img.width, img.height);
      ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(img.src);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => reject(new Error('Could not read that image'));
    img.src = URL.createObjectURL(file);
  });
}

function ProfileSection() {
  const profile = useProfile();
  const { user } = useAuth();
  // Edits (name and picture) are staged locally and only written when "Save profile" is clicked.
  const savedName = profile.data?.full_name ?? '';
  const savedAvatar = profile.data?.avatar_url ?? null;
  const [name, setName] = React.useState<string | null>(null); // null = unchanged
  const [avatar, setAvatar] = React.useState<string | null | undefined>(undefined); // undefined = unchanged
  const fileRef = React.useRef<HTMLInputElement>(null);
  const shownName = name ?? savedName;
  const shownAvatar = avatar === undefined ? savedAvatar : avatar;
  const dirty = (name !== null && name.trim() !== savedName) || (avatar !== undefined && avatar !== savedAvatar);
  const reset = () => { setName(null); setAvatar(undefined); };
  const save = useAction((patch: { full_name?: string; avatar_url?: string | null }) => repo.updateProfile(patch), { success: 'Profile updated', onSuccess: reset });

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!shownName.trim()) return toast.error('Name is required');
    const patch: { full_name?: string; avatar_url?: string | null } = {};
    if (name !== null && name.trim() !== savedName) patch.full_name = name.trim().slice(0, 120);
    if (avatar !== undefined && avatar !== savedAvatar) patch.avatar_url = avatar;
    if (!Object.keys(patch).length) return toast.info('No changes to save');
    save.mutate(patch);
  };

  return (
    <Section id="profile" title="Profile" description="Your name and picture as shown in the app.">
      <form className="space-y-4" onSubmit={onSubmit} noValidate>
        <div className="flex items-center gap-4">
          {shownAvatar ? <img src={shownAvatar} alt="Profile picture preview" className="h-16 w-16 rounded-full object-cover" />
            : <span className="flex h-16 w-16 items-center justify-center rounded-full bg-primary text-lg font-semibold text-primary-foreground">{initials(shownName || user?.email)}</span>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}><Upload /> {shownAvatar ? 'Change picture' : 'Upload picture'}</Button>
            {shownAvatar && <Button type="button" variant="ghost" size="sm" onClick={() => setAvatar(null)}>Remove</Button>}
            <input ref={fileRef} type="file" accept="image/*" className="sr-only" aria-label="Profile picture file"
              onChange={async (e) => {
                const f = e.target.files?.[0]; e.target.value = '';
                if (!f) return;
                try { setAvatar(await resizeImage(f)); } catch (err) { toast.error((err as Error).message); }
              }} />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="s-name"><Input id="s-name" value={shownName} onChange={(e) => setName(e.target.value)} maxLength={120} /></Field>
          <Field label="Email" htmlFor="s-email" hint={repo.mode === 'supabase' ? 'Contact support to change your sign-in email.' : 'Sign-in email for this local account.'}><Input id="s-email" value={user?.email ?? ''} readOnly disabled /></Field>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" loading={save.isPending} disabled={!dirty}>Save profile</Button>
          {dirty && <Button type="button" variant="ghost" onClick={reset}>Discard changes</Button>}
          {dirty && <span className="text-xs text-warning">Unsaved changes</span>}
        </div>
      </form>
    </Section>
  );
}

function PreferencesSection() {
  const prefs = usePrefs();
  const save = useAction((patch: Partial<Preferences>) => repo.updatePreferences(patch), { success: 'Preferences saved' });
  const set = <K extends keyof Preferences>(k: K, v: Preferences[K]) => save.mutate({ [k]: v } as Partial<Preferences>);
  const themes: { v: Theme; label: string; icon: typeof Sun }[] = [{ v: 'light', label: 'Light', icon: Sun }, { v: 'dark', label: 'Dark', icon: Moon }, { v: 'system', label: 'System', icon: Monitor }];
  return (
    <>
      <Section id="preferences" title="Financial preferences" description="Defaults used across dashboards, forms and reports.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Default currency" htmlFor="p-cur" hint="Used for new accounts and as the default dashboard currency. Existing amounts are never converted.">
            <Select id="p-cur" value={prefs.default_currency} onChange={(e) => set('default_currency', e.target.value)}>
              {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name} ({c.symbol})</option>)}
            </Select>
          </Field>
          <Field label="Date format" htmlFor="p-date" hint={`Example: ${formatDate(todayISO(), prefs.date_format)}`}>
            <Select id="p-date" value={prefs.date_format} onChange={(e) => set('date_format', e.target.value)}>
              {['MMM d, yyyy', 'dd/MM/yyyy', 'MM/dd/yyyy', 'yyyy-MM-dd'].map((f) => <option key={f} value={f}>{formatDate(todayISO(), f)} ({f})</option>)}
            </Select>
          </Field>
          <Field label="First day of the week" htmlFor="p-week">
            <Select id="p-week" value={prefs.week_starts_on} onChange={(e) => set('week_starts_on', Number(e.target.value) as 0 | 1)}>
              <option value={1}>Monday</option><option value={0}>Sunday</option>
            </Select>
          </Field>
          <Field label="Default dashboard period" htmlFor="p-period">
            <Select id="p-period" value={prefs.dashboard_period} onChange={(e) => set('dashboard_period', e.target.value as Preferences['dashboard_period'])}>
              <option value="week">Week</option><option value="month">Month</option><option value="quarter">Quarter</option><option value="year">Year</option>
            </Select>
          </Field>
        </div>
      </Section>
      <Section id="appearance" title="Appearance">
        <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-3">
          {themes.map(({ v, label, icon: Icon }) => (
            <button key={v} role="radio" aria-checked={prefs.theme === v} onClick={() => { applyTheme(v); set('theme', v); }}
              className={cn('flex flex-col items-center gap-2 rounded-lg border p-4 text-sm font-medium hover:bg-secondary', prefs.theme === v && 'border-positive bg-accent text-accent-foreground')}>
              <Icon className="h-5 w-5" /> {label}
            </button>
          ))}
        </div>
      </Section>
      <Section id="notifications" title="Notification preferences"
        description={emailNotificationsEnabled ? 'Choose how you want to be told about each type of alert.' : 'In-app notifications. Push notifications are not configured.'}>
        {!emailNotificationsEnabled && (
          <div className="flex gap-2 rounded-md border border-warning/30 bg-warning/5 p-3 text-xs text-muted-foreground">
            <Mail className="h-4 w-4 shrink-0 text-warning" aria-hidden />
            <span>
              <strong className="text-foreground">Email delivery isn't set up yet.</strong>{' '}
              {repo.mode === 'local'
                ? 'Email needs Supabase mode (local demo mode can\'t send email).'
                : 'An administrator needs to deploy the email function and set VITE_EMAIL_NOTIFICATIONS=true (see README → Email notifications).'}
            </span>
          </div>
        )}
        <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-6 gap-y-4">
          <span className="sr-only">Notification type</span>
          <span className="text-xs font-medium text-muted-foreground">In-app</span>
          <span className={cn('text-xs font-medium text-muted-foreground', !emailNotificationsEnabled && 'opacity-50')}>Email</span>
          {([
            ['notify_budget', 'email_budget', 'Budget alerts', 'At 70%, 90% and 100% of a budget, and when a period is about to end'],
            ['notify_recurring', 'email_recurring', 'Upcoming recurring payments', 'When a scheduled transaction is due within 3 days or overdue'],
            ['notify_goals', 'email_goals', 'Savings goal milestones', 'At 25%, 50%, 75% and 100% of a goal'],
            ['notify_summary', 'email_summary', 'Monthly financial summary', 'A recap of last month\'s income, expenses and savings rate'],
          ] as const).map(([k, ek, label, desc]) => (
            <React.Fragment key={k}>
              <div><p className="text-sm font-medium">{label}</p><p className="text-xs text-muted-foreground">{desc}</p></div>
              <Switch id={`n-${k}`} label={`${label}: in-app`} checked={prefs[k]} onCheckedChange={(v) => set(k, v)} />
              <Switch id={`e-${ek}`} label={`${label}: email`} checked={emailNotificationsEnabled && prefs[k] && prefs[ek]}
                disabled={!emailNotificationsEnabled || !prefs[k]} onCheckedChange={(v) => set(ek, v)} />
            </React.Fragment>
          ))}
        </div>
        {emailNotificationsEnabled && <p className="text-xs text-muted-foreground">Emails go to your sign-in address. An alert must be on in-app to be emailed. Each alert is emailed at most once.</p>}
      </Section>
    </>
  );
}

function DataSection() {
  const core = useCoreData();
  const prefs = usePrefs();
  const profile = useProfile();
  const notifications = useNotifications();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [confirm, setConfirm] = React.useState<'reset' | 'clear' | 'delete' | null>(null);
  const [typed, setTyped] = React.useState('');
  const seed = useAction(() => repo.seedDemoData(), { success: 'Demo data loaded', onSuccess: () => setConfirm(null) });
  const clear = useAction(() => repo.clearDemoData(), { success: 'Demo data removed', onSuccess: () => setConfirm(null) });
  const del = useAction(() => repo.deleteAccount(), { success: 'Your account and all data were deleted', onSuccess: () => { qc.clear(); nav('/login'); } });
  const hasDemo = core.accounts.some((a) => a.is_demo) || core.transactions.some((t) => t.is_demo);

  const exportAll = () => {
    const payload = {
      exported_at: new Date().toISOString(),
      format: 'spendgood-export-v1',
      note: 'Monetary amounts are in minor units (cents). Divide by 100 for display.',
      profile: profile.data, preferences: prefs, accounts: core.accounts, categories: core.categories, transactions: core.transactions,
      budgets: core.budgets, savings_goals: core.goals, savings_contributions: core.contributions, recurring_transactions: core.recurring,
      notifications: notifications.data ?? [],
    };
    downloadFile(`spendgood-export-${todayISO()}.json`, JSON.stringify(payload, null, 2), 'application/json');
    toast.success('Export downloaded');
  };

  return (
    <Section id="data" title="Data management" description="Your data belongs to you.">
      <div className="grid gap-3 sm:grid-cols-2">
        <Button variant="outline" className="justify-start" onClick={exportAll}><Download /> Export all data (JSON)</Button>
        <Button variant="outline" className="justify-start" onClick={() => downloadFile(`spendgood-transactions-${todayISO()}.csv`, transactionsToCsv(core.transactions, core.accounts, core.categories))}><Download /> Export transactions (CSV)</Button>
        <Button variant="outline" className="justify-start" onClick={() => nav('/transactions?import=1')}><Upload /> Import transactions (CSV)</Button>
        <Button variant="outline" className="justify-start" onClick={() => setConfirm('reset')}><Sparkles /> {hasDemo ? 'Reset demo data' : 'Load demo data'}</Button>
        {hasDemo && <Button variant="outline" className="justify-start" onClick={() => setConfirm('clear')}><Database /> Remove demo data</Button>}
      </div>
      <div className="rounded-lg border border-destructive/30 p-4">
        <p className="text-sm font-semibold text-destructive">Danger zone</p>
        <p className="mt-1 text-xs text-muted-foreground">Permanently delete your account and every account, transaction, budget, goal and notification associated with it.</p>
        <Button variant="destructive" size="sm" className="mt-3" onClick={() => { setTyped(''); setConfirm('delete'); }}><Trash2 /> Delete account and data</Button>
      </div>

      <ConfirmDialog open={confirm === 'reset'} onOpenChange={(o) => !o && setConfirm(null)} title={hasDemo ? 'Reset demo data?' : 'Load demo data?'} destructive={false}
        description="Six months of fictional sample accounts, transactions, budgets, goals and schedules will be added and labelled “Demo”. Existing demo records are replaced. Your own records are not touched."
        confirmLabel={hasDemo ? 'Reset demo data' : 'Load demo data'} loading={seed.isPending} onConfirm={() => seed.mutate(undefined)} />
      <ConfirmDialog open={confirm === 'clear'} onOpenChange={(o) => !o && setConfirm(null)} title="Remove demo data?"
        description="All records labelled “Demo” are deleted. Demo accounts you have added your own transactions to are kept. This cannot be undone." confirmLabel="Remove demo data"
        loading={clear.isPending} onConfirm={() => clear.mutate(undefined)} />
      <ConfirmDialog open={confirm === 'delete'} onOpenChange={(o) => !o && setConfirm(null)} title="Delete your account permanently?"
        description="This immediately and permanently deletes your login and all financial data. It cannot be undone. Consider exporting your data first."
        confirmLabel="Delete everything" loading={del.isPending} onConfirm={() => { if (typed === 'DELETE') del.mutate(undefined); else toast.error('Type DELETE to confirm'); }}>
        <Field label='Type "DELETE" to confirm' htmlFor="del-confirm"><Input id="del-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" /></Field>
      </ConfirmDialog>
    </Section>
  );
}

const pwSchema = z.object({ current: z.string().min(1, 'Enter your current password'), password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' })
  .refine((v) => v.password !== v.current, { path: ['password'], message: 'Choose a different password' });

function SecuritySection() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const sessions = useQuery({ queryKey: qk.sessions, queryFn: () => repo.listSessions() });
  const form = useForm<{ current: string; password: string; confirm: string }>({ resolver: zodResolver(pwSchema), defaultValues: { current: '', password: '', confirm: '' } });
  const change = useAction((v: { current: string; password: string }) => repo.updatePassword(v.password, v.current), { success: 'Password changed', onSuccess: () => form.reset() });
  const signOut = async (scope: 'local' | 'global') => {
    try { await repo.signOut(scope); qc.clear(); nav('/login'); toast.success(scope === 'global' ? 'Signed out of all sessions' : 'Signed out'); }
    catch (e) { toast.error((e as Error).message); }
  };
  const { errors } = form.formState;
  return (
    <Section id="security" title="Security">
      <form className="grid gap-4 sm:grid-cols-3" onSubmit={form.handleSubmit((v) => change.mutate(v))} noValidate>
        <Field label="Current password" htmlFor="pw-cur" error={errors.current?.message}><Input id="pw-cur" type="password" autoComplete="current-password" {...form.register('current')} /></Field>
        <Field label="New password" htmlFor="pw-new" error={errors.password?.message}><Input id="pw-new" type="password" autoComplete="new-password" {...form.register('password')} /></Field>
        <Field label="Confirm new password" htmlFor="pw-conf" error={errors.confirm?.message}><Input id="pw-conf" type="password" autoComplete="new-password" {...form.register('confirm')} /></Field>
        <div><Button type="submit" loading={change.isPending}>Change password</Button></div>
      </form>
      <div className="border-t pt-4">
        <p className="mb-2 text-sm font-medium">Sessions</p>
        <ul className="space-y-2">
          {(sessions.data ?? []).map((s, i) => (
            <li key={i} className="flex items-center gap-3 rounded-md border p-3 text-sm">
              <Laptop className="h-4 w-4 text-muted-foreground" />
              <span className="flex-1 truncate">{s.label}</span>
              {s.current && <span className="text-xs font-medium text-positive">Current</span>}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">{repo.mode === 'supabase' ? 'Supabase does not expose a list of other devices to the browser. Use "Sign out everywhere" to revoke all sessions.' : 'Local demo mode has a single browser session.'}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => signOut('local')}><LogOut /> Sign out</Button>
          {repo.mode === 'supabase' && <Button variant="outline" onClick={() => signOut('global')}><ShieldCheck /> Sign out everywhere</Button>}
        </div>
      </div>
    </Section>
  );
}

export default function SettingsPage() {
  React.useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 100);
  }, []);
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Settings" description="Manage your profile, preferences, data and security." />
      <nav aria-label="Settings sections" className="mb-6 flex flex-wrap gap-2 no-print">
        {[['profile', 'Profile', User], ['preferences', 'Preferences', Sparkles], ['appearance', 'Appearance', Sun], ['notifications', 'Notifications', Sparkles], ['data', 'Data', Database], ['security', 'Security', ShieldCheck]].map(([id, label]) => (
          <a key={id as string} href={`#${id}`} className="rounded-full border bg-card px-3 py-1 text-xs font-medium hover:bg-secondary">{label as string}</a>
        ))}
      </nav>
      <div className="space-y-6">
        <ProfileSection />
        <PreferencesSection />
        <DataSection />
        <SecuritySection />
      </div>
    </div>
  );
}
