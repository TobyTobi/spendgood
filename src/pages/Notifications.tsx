import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, Settings, Trash2 } from 'lucide-react';
import { repo, emailNotificationsEnabled } from '@/data';
import { useAction, useNotifications } from '@/hooks/useData';
import { Button } from '@/components/ui/button';
import { Card, Skeleton } from '@/components/ui/primitives';
import { Segmented } from '@/components/ui/menu';
import { EmptyState, PageHeader } from '@/components/shared';
import { NotificationItem } from '@/features/NotificationBell';

export default function Notifications() {
  const { data = [], isLoading } = useNotifications();
  const nav = useNavigate();
  const [filter, setFilter] = React.useState<'all' | 'unread'>('all');
  const markAll = useAction(() => repo.markAllNotificationsRead(), { success: 'All notifications marked as read' });
  const markOne = useAction((id: string) => repo.markNotificationRead(id));
  const remove = useAction((id: string) => repo.deleteNotification(id), { success: 'Notification removed' });
  const list = filter === 'unread' ? data.filter((n) => !n.read_at) : data;
  const unread = data.filter((n) => !n.read_at).length;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Notifications" description="Budget alerts, upcoming payments, goal milestones and monthly summaries."
        actions={<>
          <Button variant="outline" asChild><Link to="/settings#notifications"><Settings /> Preferences</Link></Button>
          <Button variant="outline" disabled={!unread} onClick={() => markAll.mutate(undefined)}><CheckCheck /> Mark all read</Button>
        </>} />
      <div className="mb-4 flex items-center justify-between">
        <Segmented label="Filter notifications" value={filter} onChange={setFilter} options={[{ value: 'all', label: `All (${data.length})` }, { value: 'unread', label: `Unread (${unread})` }]} />
        <p className="text-xs text-muted-foreground">{emailNotificationsEnabled ? 'In-app + email (per your preferences)' : 'In-app only · email not configured'}</p>
      </div>
      {isLoading ? <Skeleton className="h-64" /> : list.length === 0 ? (
        <Card><EmptyState icon={Bell} title={filter === 'unread' ? 'No unread notifications' : 'No notifications yet'} description="Alerts appear here when budgets reach 70%, 90% or 100%, payments are due, or goals hit milestones." /></Card>
      ) : (
        <Card className="divide-y p-1.5">
          {list.map((n) => (
            <div key={n.id} className="flex items-start gap-1">
              <div className="flex-1"><NotificationItem n={n} onOpen={() => { if (!n.read_at) markOne.mutate(n.id); if (n.link) nav(n.link); }} /></div>
              <Button variant="ghost" size="icon" className="mt-1.5" aria-label={`Delete notification: ${n.title}`} onClick={() => remove.mutate(n.id)}><Trash2 /></Button>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
