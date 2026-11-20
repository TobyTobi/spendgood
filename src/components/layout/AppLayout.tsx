import * as React from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight, BarChart3, Bell, CalendarClock, ChevronsLeft, ChevronsRight, FolderTree, LayoutDashboard, LogOut,
  Menu, MoreHorizontal, PiggyBank, Plus, Receipt, Settings, Target, Wallet, X, Database,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { cn, initials } from '@/lib/utils';
import { repo } from '@/data';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/menu';
import { useAuth } from '@/hooks/useAuth';
import { usePrefsQuery, useProfile } from '@/hooks/useData';
import { useThemeSync } from '@/hooks/useTheme';
import { QuickActionsProvider, useQuickActions } from '@/features/QuickActions';
import { NotificationBell, useNotificationSync } from '@/features/NotificationBell';

export const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/transactions', label: 'Transactions', icon: Receipt },
  { to: '/budgets', label: 'Budgets', icon: Target },
  { to: '/categories', label: 'Categories', icon: FolderTree },
  { to: '/goals', label: 'Savings Goals', icon: PiggyBank },
  { to: '/accounts', label: 'Accounts', icon: Wallet },
  { to: '/reports', label: 'Reports & Analytics', icon: BarChart3 },
  { to: '/recurring', label: 'Recurring', icon: CalendarClock },
  { to: '/settings', label: 'Settings', icon: Settings },
] as const;

const TITLES: Record<string, string> = {
  ...Object.fromEntries(NAV.map((n) => [n.to, n.label])),
  '/notifications': 'Notifications',
};

function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <Link to="/" className="flex items-center gap-2.5 px-2 text-white" aria-label="SpendGood home">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15">
        <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden><path d="M7 21l6-6 4 3 8-9" stroke="#22c55e" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </span>
      {!collapsed && <span className="text-[15px] font-semibold tracking-tight">SpendGood</span>}
    </Link>
  );
}

function SidebarNav({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="flex flex-1 flex-col gap-0.5">
      {NAV.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === '/'}
          onClick={onNavigate}
          title={collapsed ? label : undefined}
          className={({ isActive }) => cn(
            'group flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
            isActive ? 'bg-white/10 text-white' : 'text-slate-300 hover:bg-white/5 hover:text-white',
            collapsed && 'justify-center px-2',
          )}
        >
          {({ isActive }) => (
            <>
              <Icon className={cn('h-[18px] w-[18px] shrink-0', isActive && 'text-emerald-400')} aria-hidden />
              {!collapsed && <span className="truncate">{label}</span>}
              {isActive && <span className="sr-only">(current page)</span>}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}

function ModeBadge({ collapsed }: { collapsed?: boolean }) {
  if (repo.mode !== 'local') return null;
  return (
    <div className={cn('rounded-md border border-amber-400/30 bg-amber-400/10 p-2.5 text-[11px] leading-snug text-amber-200', collapsed && 'hidden')}>
      <div className="mb-0.5 flex items-center gap-1.5 font-semibold"><Database className="h-3.5 w-3.5" /> Local demo mode</div>
      Data is stored only in this browser. Configure Supabase for secure cloud storage.
    </div>
  );
}

function Shell() {
  const [collapsed, setCollapsed] = React.useState(() => localStorage.getItem('lw-sidebar') === '1');
  const [drawer, setDrawer] = React.useState(false);
  const loc = useLocation();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const profile = useProfile();
  const prefs = usePrefsQuery();
  const quick = useQuickActions();
  useThemeSync(prefs.data?.theme);
  useNotificationSync();

  React.useEffect(() => { localStorage.setItem('lw-sidebar', collapsed ? '1' : '0'); }, [collapsed]);
  React.useEffect(() => { setDrawer(false); window.scrollTo(0, 0); }, [loc.pathname]);

  const title = TITLES[loc.pathname] ?? 'SpendGood';
  React.useEffect(() => { document.title = `${title} · SpendGood`; }, [title]);

  const signOut = async () => {
    try {
      await repo.signOut();
      qc.clear();
      nav('/login');
      toast.success('Signed out');
    } catch (e) { toast.error((e as Error).message); }
  };

  const name = profile.data?.full_name || user?.email || '';

  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:shadow">Skip to content</a>

      {/* Desktop sidebar */}
      <aside className={cn('fixed inset-y-0 left-0 z-30 hidden flex-col gap-4 bg-sidebar px-3 py-4 transition-[width] lg:flex', collapsed ? 'w-[68px]' : 'w-60')}>
        <Brand collapsed={collapsed} />
        <SidebarNav collapsed={collapsed} />
        <ModeBadge collapsed={collapsed} />
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="flex items-center gap-2 rounded-md px-3 py-2 text-xs text-slate-400 hover:bg-white/5 hover:text-white"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronsRight className="mx-auto h-4 w-4" /> : <><ChevronsLeft className="h-4 w-4" /> Collapse</>}
        </button>
      </aside>

      {/* Mobile drawer */}
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-black/50" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 left-0 flex w-72 flex-col gap-4 bg-sidebar px-3 py-4">
            <div className="flex items-center justify-between">
              <Brand />
              <Button variant="ghost" size="icon" className="text-white hover:bg-white/10" onClick={() => setDrawer(false)} aria-label="Close navigation"><X /></Button>
            </div>
            <SidebarNav onNavigate={() => setDrawer(false)} />
            <ModeBadge />
          </div>
        </div>
      )}

      <div className={cn('transition-[padding]', collapsed ? 'lg:pl-[68px]' : 'lg:pl-60')}>
        {/* Top bar */}
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur sm:h-16 sm:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setDrawer(true)} aria-label="Open navigation"><Menu /></Button>
          <p className="truncate text-base font-semibold sm:text-lg" aria-hidden>{title}</p>
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" className="hidden sm:inline-flex"><Plus /> Quick add</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem onSelect={() => quick.openTransaction({ type: 'expense' })}><Receipt /> Add expense</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => quick.openTransaction({ type: 'income' })}><Plus /> Add income</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => quick.openTransaction({ type: 'transfer' })}><ArrowLeftRight /> Transfer between accounts</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => nav('/budgets?new=1')}><Target /> New budget</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => nav('/goals?new=1')}><PiggyBank /> New savings goal</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <NotificationBell />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2 rounded-full p-0.5 hover:bg-secondary" aria-label="Open profile menu">
                  {profile.data?.avatar_url ? (
                    <img src={profile.data.avatar_url} alt="" className="h-8 w-8 rounded-full object-cover" />
                  ) : (
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{initials(name)}</span>
                  )}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-56">
                <DropdownMenuLabel>
                  <span className="block truncate text-sm font-medium text-foreground">{profile.data?.full_name || 'Your account'}</span>
                  <span className="block truncate">{user?.email}</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => nav('/settings')}><Settings /> Settings</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => nav('/notifications')}><Bell /> Notifications</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={signOut}><LogOut /> Sign out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main id="main" className="mx-auto w-full max-w-7xl px-3 pb-28 pt-5 sm:px-6 sm:pt-6 lg:pb-10">
          <Outlet />
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav aria-label="Primary mobile" className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden no-print">
        <div className="grid grid-cols-5 items-center">
          {[NAV[0], NAV[1]].map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => cn('flex flex-col items-center gap-0.5 py-2 text-[11px]', isActive ? 'text-positive' : 'text-muted-foreground')}>
              <Icon className="h-5 w-5" aria-hidden />{label}
            </NavLink>
          ))}
          <div className="flex justify-center">
            <button
              onClick={() => quick.openTransaction({ type: 'expense' })}
              className="-mt-6 flex h-14 w-14 items-center justify-center rounded-full bg-positive text-white shadow-lg"
              aria-label="Add transaction"
            >
              <Plus className="h-6 w-6" />
            </button>
          </div>
          {[NAV[2], NAV[4]].map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className={({ isActive }) => cn('flex flex-col items-center gap-0.5 py-2 text-[11px]', isActive ? 'text-positive' : 'text-muted-foreground')}>
              <Icon className="h-5 w-5" aria-hidden />{label === 'Savings Goals' ? 'Goals' : label}
            </NavLink>
          ))}
        </div>
        <button onClick={() => setDrawer(true)} className="sr-only focus:not-sr-only" aria-label="More navigation"><MoreHorizontal /></button>
      </nav>
    </div>
  );
}

export default function AppLayout() {
  return (
    <QuickActionsProvider>
      <Shell />
    </QuickActionsProvider>
  );
}
