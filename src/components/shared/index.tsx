import * as React from 'react';
import {
  AlertTriangle, ArrowDownRight, ArrowUpRight, Award, Briefcase, Building2, Car, CircleDollarSign, Clapperboard, Coffee,
  Dumbbell, Gift, GraduationCap, HeartPulse, Home, Landmark, Laptop, type LucideIcon, Minus, PawPrint, Plane, Repeat,
  Shield, ShoppingBag, ShoppingBasket, Smartphone, Sparkles, Tag, TrendingUp, Utensils, Wifi, Zap, Baby, Fuel, Shirt,
  Wallet, PiggyBank, CreditCard, Banknote,
} from 'lucide-react';
import type { AccountType, Category } from '@/data/types';
import { cn } from '@/lib/utils';
import { formatMoney } from '@/lib/money';
import { Card } from '@/components/ui/primitives';
import { Button } from '@/components/ui/button';

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  home: Home, 'shopping-basket': ShoppingBasket, utensils: Utensils, car: Car, zap: Zap, 'heart-pulse': HeartPulse,
  clapperboard: Clapperboard, 'shopping-bag': ShoppingBag, 'graduation-cap': GraduationCap, plane: Plane, repeat: Repeat,
  sparkles: Sparkles, shield: Shield, landmark: Landmark, tag: Tag, briefcase: Briefcase, laptop: Laptop,
  'building-2': Building2, 'trending-up': TrendingUp, gift: Gift, award: Award, 'circle-dollar-sign': CircleDollarSign,
  coffee: Coffee, dumbbell: Dumbbell, 'paw-print': PawPrint, smartphone: Smartphone, wifi: Wifi, baby: Baby, fuel: Fuel, shirt: Shirt,
};

export const ACCOUNT_ICONS: Record<AccountType, LucideIcon> = {
  cash: Banknote, checking: Wallet, savings: PiggyBank, bank: Landmark, digital_wallet: Smartphone,
  credit_card: CreditCard, investment: TrendingUp, other: CircleDollarSign,
};

export function CategoryIcon({ category, size = 'md' }: { category?: Pick<Category, 'icon' | 'color'> | null; size?: 'sm' | 'md' | 'lg' }) {
  const Icon = (category && CATEGORY_ICONS[category.icon]) || Tag;
  const color = category?.color ?? '#64748b';
  const box = size === 'sm' ? 'h-7 w-7' : size === 'lg' ? 'h-11 w-11' : 'h-9 w-9';
  const ic = size === 'sm' ? 'h-3.5 w-3.5' : size === 'lg' ? 'h-5 w-5' : 'h-4 w-4';
  return (
    <span className={cn('inline-flex shrink-0 items-center justify-center rounded-lg', box)} style={{ backgroundColor: `${color}1a`, color }} aria-hidden>
      <Icon className={ic} />
    </span>
  );
}

export function Amount({ cents, currency, type, className, signed = true }: {
  cents: number; currency: string; type?: 'income' | 'expense' | 'refund' | 'transfer'; className?: string; signed?: boolean;
}) {
  const sign = type === 'expense' ? -1 : type === 'transfer' ? 0 : 1;
  const value = type ? Math.abs(cents) * (sign === 0 ? 1 : sign) : cents;
  const tone = type === 'income' || type === 'refund' ? 'text-positive' : type === 'expense' ? 'text-foreground' : type === 'transfer' ? 'text-muted-foreground' : cents < 0 ? 'text-negative' : '';
  return <span className={cn('tabular font-medium', tone, className)}>{formatMoney(value, currency, { signed: signed && type !== 'transfer' && (type === 'income' || type === 'refund') })}</span>;
}

export function Change({ value, invert = false, suffix = 'vs prev.' }: { value: number | null; invert?: boolean; suffix?: string }) {
  if (value === null) return <span className="text-xs text-muted-foreground">No prior period to compare</span>;
  const good = invert ? value < 0 : value > 0;
  const Icon = value === 0 ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-xs font-medium', value === 0 ? 'text-muted-foreground' : good ? 'text-positive' : 'text-negative')}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {Math.abs(value).toFixed(1)}%
      <span className="ml-1 font-normal text-muted-foreground">{suffix}</span>
    </span>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 no-print">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon: Icon = Wallet, title, description, action, className }: {
  icon?: LucideIcon; title: string; description?: string; action?: React.ReactNode; className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-12 text-center', className)}>
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-muted-foreground">
        <Icon className="h-5 w-5" aria-hidden />
      </div>
      <p className="font-medium">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: Error | string; onRetry?: () => void }) {
  return (
    <Card className="p-6">
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 text-negative" aria-hidden />
        <div>
          <p className="font-medium">Something went wrong</p>
          <p className="mt-1 text-sm text-muted-foreground">{typeof error === 'string' ? error : error.message}</p>
          {onRetry && <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>Try again</Button>}
        </div>
      </div>
    </Card>
  );
}

export function DemoBadge() {
  return <span className="rounded bg-warning/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-warning" title="Fictional demo data">Demo</span>;
}

export function MoneyStack({ totals, className }: { totals: Map<string, number>; className?: string }) {
  const entries = [...totals.entries()];
  if (!entries.length) return <span className={className}>{formatMoney(0, 'USD')}</span>;
  return (
    <span className={cn('flex flex-col', className)}>
      {entries.map(([cur, v]) => <span key={cur} className={cn('tabular', v < 0 && 'text-negative')}>{formatMoney(v, cur)}</span>)}
    </span>
  );
}
