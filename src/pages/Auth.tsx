import * as React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { CheckCircle2, Database, Eye, EyeOff, LineChart, PiggyBank, ShieldCheck } from 'lucide-react';
import { repo } from '@/data';
import { emailSchema, passwordSchema } from '@/lib/validation';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/primitives';

function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-sidebar p-10 text-white lg:flex">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15">
            <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden><path d="M7 21l6-6 4 3 8-9" stroke="#22c55e" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
          <span className="text-lg font-semibold">SpendGood</span>
        </div>
        <div className="max-w-md">
          <h2 className="text-3xl font-semibold leading-tight">Know where every dollar goes.</h2>
          <p className="mt-3 text-slate-300">Track spending, plan budgets, and reach your savings goals — with calculations you can trust.</p>
          <ul className="mt-8 space-y-4 text-sm text-slate-200">
            <li className="flex gap-3"><LineChart className="h-5 w-5 text-emerald-400" aria-hidden /> Real-time dashboard built from your own transactions</li>
            <li className="flex gap-3"><PiggyBank className="h-5 w-5 text-emerald-400" aria-hidden /> Budgets with early warnings and savings goals</li>
            <li className="flex gap-3"><ShieldCheck className="h-5 w-5 text-emerald-400" aria-hidden /> Your data is isolated to your account with row-level security</li>
          </ul>
        </div>
        <p className="text-xs text-slate-400">© {new Date().getFullYear()} SpendGood</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
          {repo.mode === 'local' && (
            <div className="mt-4 flex gap-2 rounded-md border border-warning/30 bg-warning/5 p-3 text-xs text-muted-foreground">
              <Database className="h-4 w-4 shrink-0 text-warning" aria-hidden />
              <span><strong className="text-foreground">Local demo mode.</strong> Supabase is not configured, so accounts and data are stored only in this browser. See README to enable secure cloud storage.</span>
            </div>
          )}
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </div>
  );
}

const PasswordInput = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & { id: string }>(function PasswordInput(props, ref) {
  const [show, setShow] = React.useState(false);
  return (
    <div className="relative">
      <Input ref={ref} type={show ? 'text' : 'password'} className="pr-10" {...props} />
      <button type="button" onClick={() => setShow((s) => !s)} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground" aria-label={show ? 'Hide password' : 'Show password'}>
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
});

const loginSchema = z.object({ email: emailSchema, password: z.string().min(1, 'Password is required') });
const registerSchema = z.object({
  fullName: z.string().trim().min(1, 'Name is required').max(120),
  email: emailSchema,
  password: passwordSchema,
  confirm: z.string(),
}).refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const nav = useNavigate();
  const loc = useLocation();
  const [error, setError] = React.useState<string | null>(null);
  const [confirmSent, setConfirmSent] = React.useState(false);
  const isLogin = mode === 'login';
  const form = useForm<{ fullName?: string; email: string; password: string; confirm?: string }>({
    resolver: zodResolver(isLogin ? loginSchema : registerSchema),
    defaultValues: { fullName: '', email: '', password: '', confirm: '' },
  });
  const { register, handleSubmit, formState: { errors, isSubmitting } } = form;

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try {
      if (isLogin) {
        await repo.signIn(v.email, v.password);
        nav((loc.state as { from?: string })?.from ?? '/', { replace: true });
      } else {
        const r = await repo.signUp(v.email, v.password, v.fullName ?? '');
        if (r.needsConfirmation) setConfirmSent(true);
        else { toast.success('Account created. Welcome!'); nav('/', { replace: true }); }
      }
    } catch (e) {
      setError((e as Error).message);
    }
  });

  if (confirmSent) {
    return (
      <AuthShell title="Check your email" subtitle="One more step to activate your account.">
        <div className="flex gap-3 rounded-md bg-positive/10 p-4 text-sm"><CheckCircle2 className="h-5 w-5 text-positive" />We sent a confirmation link to {form.getValues('email')}. Open it to finish signing up, then log in.</div>
        <Button asChild variant="outline" className="mt-4 w-full"><Link to="/login">Back to log in</Link></Button>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={isLogin ? 'Welcome back' : 'Create your account'}
      subtitle={isLogin ? 'Log in to your financial dashboard.' : 'Start tracking your money in minutes.'}
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {!isLogin && (
          <Field label="Full name" htmlFor="fullName" error={errors.fullName?.message}>
            <Input id="fullName" autoComplete="name" aria-invalid={!!errors.fullName} {...register('fullName')} />
          </Field>
        )}
        <Field label="Email" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...register('email')} />
        </Field>
        <Field label="Password" htmlFor="password" error={errors.password?.message} hint={!isLogin ? 'At least 8 characters with a letter and a number.' : undefined}>
          <PasswordInput id="password" autoComplete={isLogin ? 'current-password' : 'new-password'} aria-invalid={!!errors.password} {...register('password')} />
        </Field>
        {!isLogin && (
          <Field label="Confirm password" htmlFor="confirm" error={errors.confirm?.message}>
            <PasswordInput id="confirm" autoComplete="new-password" aria-invalid={!!errors.confirm} {...register('confirm')} />
          </Field>
        )}
        {isLogin && (
          <div className="text-right"><Link to="/forgot-password" className="text-sm font-medium text-positive hover:underline">Forgot password?</Link></div>
        )}
        {error && <p role="alert" className="rounded-md bg-negative/10 p-3 text-sm text-negative">{error}</p>}
        <Button type="submit" className="w-full" loading={isSubmitting}>{isLogin ? 'Log in' : 'Create account'}</Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted-foreground">
        {isLogin ? "Don't have an account? " : 'Already have an account? '}
        <Link to={isLogin ? '/register' : '/login'} className="font-medium text-positive hover:underline">{isLogin ? 'Sign up' : 'Log in'}</Link>
      </p>
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const [sent, setSent] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const form = useForm<{ email: string }>({ resolver: zodResolver(z.object({ email: emailSchema })) });
  const onSubmit = form.handleSubmit(async ({ email }) => {
    setError(null);
    try {
      await repo.requestPasswordReset(email, `${window.location.origin}/reset-password`);
      setSent(true);
    } catch (e) { setError((e as Error).message); }
  });
  return (
    <AuthShell title="Reset your password" subtitle="We'll email you a secure link to choose a new password.">
      {sent ? (
        <div className="flex gap-3 rounded-md bg-positive/10 p-4 text-sm"><CheckCircle2 className="h-5 w-5 shrink-0 text-positive" />If an account exists for that email, a reset link is on its way.</div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <Field label="Email" htmlFor="email" error={form.formState.errors.email?.message}>
            <Input id="email" type="email" autoComplete="email" {...form.register('email')} />
          </Field>
          {error && <p role="alert" className="rounded-md bg-negative/10 p-3 text-sm text-negative">{error}</p>}
          <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>Send reset link</Button>
        </form>
      )}
      <p className="mt-6 text-center text-sm"><Link to="/login" className="font-medium text-positive hover:underline">Back to log in</Link></p>
    </AuthShell>
  );
}

const resetSchema = z.object({ password: passwordSchema, confirm: z.string() }).refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match' });

export function ResetPasswordPage() {
  const { user, loading } = useAuth();
  const nav = useNavigate();
  const [error, setError] = React.useState<string | null>(null);
  const form = useForm<{ password: string; confirm: string }>({ resolver: zodResolver(resetSchema) });
  const onSubmit = form.handleSubmit(async ({ password }) => {
    setError(null);
    try {
      await repo.updatePassword(password);
      toast.success('Password updated');
      nav('/', { replace: true });
    } catch (e) { setError((e as Error).message); }
  });
  if (loading) return null;
  if (!user) {
    return (
      <AuthShell title="Link expired or invalid" subtitle="Password reset links can only be used once and expire after a short time.">
        <Button asChild className="w-full"><Link to="/forgot-password">Request a new link</Link></Button>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Choose a new password" subtitle={`For ${user.email}`}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="New password" htmlFor="password" error={form.formState.errors.password?.message}>
          <PasswordInput id="password" autoComplete="new-password" {...form.register('password')} />
        </Field>
        <Field label="Confirm password" htmlFor="confirm" error={form.formState.errors.confirm?.message}>
          <PasswordInput id="confirm" autoComplete="new-password" {...form.register('confirm')} />
        </Field>
        {error && <p role="alert" className="rounded-md bg-negative/10 p-3 text-sm text-negative">{error}</p>}
        <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>Update password</Button>
      </form>
    </AuthShell>
  );
}
