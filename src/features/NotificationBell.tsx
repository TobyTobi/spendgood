import * as React from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNow, parseISO } from 'date-fns';
import { AlertTriangle, Bell, CalendarClock, CheckCheck, PiggyBank, Target, FileBarChart, Info } from 'lucide-react';
import { repo } from '@/data';
import type { AppNotification, NotificationType } from '@/data/types';
import { deriveNotifications } from '@/lib/alerts';
import { todayISO } from '@/lib/dates';
import { cn } from '@/lib/utils';
import { qk, useAction, useCoreData, useNotifications, usePrefsQuery } from '@/hooks/useData';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/menu';
import { Button } from '@/components/ui/button';

export const NOTIFICATION_ICON: Record<NotificationType, typeof Bell> = {
  budget_threshold: Target, budget_exceeded: AlertTriangle, budget_period_ending: Target, recurring_due: CalendarClock,
  goal_milestone: PiggyBank, monthly_summary: FileBarChart, system: Info,
};

/** Creates any newly-due alerts after data changes. Duplicate keys are ignored by the repository. */
export function useNotificationSync() {
  const core = useCoreData();
  const prefs = usePrefsQuery();
  const notes = useNotifications();
  const qc = useQueryClient();
  const running = React.useRef(false);

  React.useEffect(() => {
    if (!core.ready || !prefs.data || !notes.data || running.current) return;
    const existing = new Set(notes.data.map((n) => n.dedupe_key));
    const wanted = deriveNotifications({ today: todayISO(), prefs: prefs.data, ...core }).filter((n) => !existing.has(n.dedupe_key));
    if (!wanted.length) return;
    running.current = true;
    repo.createNotifications(wanted)
      .then(() => qc.invalidateQueries({ queryKey: qk.notifications }))
      .catch(() => { /* non-critical; retried on next data change */ })
      .finally(() => { running.current = false; });
  }, [core.ready, core.transactions, core.budgets, core.goals, core.contributions, core.recurring, prefs.data, notes.data]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function NotificationItem({ n, onOpen, compact }: { n: AppNotification; onOpen?: () => void; compact?: boolean }) {
  const Icon = NOTIFICATION_ICON[n.type] ?? Info;
  const tone = n.type === 'budget_exceeded' ? 'text-negative bg-negative/10' : n.type === 'budget_threshold' || n.type === 'recurring_due' ? 'text-warning bg-warning/10' : n.type === 'goal_milestone' ? 'text-positive bg-positive/10' : 'text-muted-foreground bg-secondary';
  return (
    <button onClick={onOpen} className={cn('flex w-full gap-3 rounded-md p-2.5 text-left hover:bg-secondary', !n.read_at && 'bg-accent/40')}>
      <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full', tone)}><Icon className="h-4 w-4" aria-hidden /></span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className={cn('text-sm', !n.read_at && 'font-semibold')}>{n.title}</span>
          {!n.read_at && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-positive" aria-label="Unread" />}
        </span>
        {n.body && <span className={cn('block text-xs text-muted-foreground', compact && 'line-clamp-2')}>{n.body}</span>}
        <span className="mt-0.5 block text-[11px] text-muted-foreground">{formatDistanceToNow(parseISO(n.created_at), { addSuffix: true })}</span>
      </span>
    </button>
  );
}

export function NotificationBell() {
  const [open, setOpen] = React.useState(false);
  const { data = [] } = useNotifications();
  const nav = useNavigate();
  const unread = data.filter((n) => !n.read_at).length;
  const markAll = useAction(() => repo.markAllNotificationsRead(), { success: 'All notifications marked as read' });
  const markOne = useAction((id: string) => repo.markNotificationRead(id));

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
          <Bell className="!h-5 !w-5" />
          {unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-negative px-1 text-[10px] font-bold text-white">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[calc(100vw-1.5rem)] max-w-sm p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="text-sm font-semibold">Notifications</p>
          <Button variant="ghost" size="sm" disabled={!unread} onClick={() => markAll.mutate(undefined)}><CheckCheck /> Mark all read</Button>
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-1.5">
          {data.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">You're all caught up.</p>
          ) : (
            data.slice(0, 8).map((n) => (
              <NotificationItem key={n.id} n={n} compact onOpen={() => {
                if (!n.read_at) markOne.mutate(n.id);
                setOpen(false);
                if (n.link) nav(n.link);
              }} />
            ))
          )}
        </div>
        <div className="border-t p-2 text-center">
          <Link to="/notifications" onClick={() => setOpen(false)} className="text-sm font-medium text-positive hover:underline">View all notifications</Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
