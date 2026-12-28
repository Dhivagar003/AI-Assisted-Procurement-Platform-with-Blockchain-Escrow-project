import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Bell, CheckCheck, FileText, Inbox, MessageSquare, ThumbsUp, Trash2, Truck, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { portalQuery } from '@/lib/portal-query';
import { clearNotifications, markNotificationRead, notificationTypes } from '@/lib/portal-actions';
import type { NotificationType } from '@/lib/types';
import { Empty, ListSkeleton, PageTitle, timeAgo } from '../format';

const icons: Record<NotificationType, typeof Bell> = { request: Inbox, accepted: ThumbsUp, invoice: FileText, delivery: Truck, message: MessageSquare, system: Info };

export function NotificationsPage() {
  const { data } = useQuery(portalQuery);
  const navigate = useNavigate();
  const [type, setType] = useState<NotificationType | 'all'>('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const list = useMemo(() => (data?.notifications ?? []).filter(n => (type === 'all' || n.type === type) && (!unreadOnly || !n.read)), [data, type, unreadOnly]);
  const groups = useMemo(() => notificationTypes.map(t => ({ ...t, items: list.filter(n => n.type === t.key) })).filter(g => g.items.length), [list]);
  if (!data) return <ListSkeleton />;
  return <div>
    <PageTitle title="Notifications" subtitle={data.unread ? `${data.unread} unread` : 'You are all caught up'} action={<div className="flex gap-2">
      <Button variant="outline" disabled={!data.unread} onClick={() => markNotificationRead({ data: { all: true, ...(type !== 'all' ? { type } : {}) } })}><CheckCheck />Mark all read</Button>
      <Button variant="ghost" onClick={() => clearNotifications()}><Trash2 />Clear read</Button></div>} />
    <div className="mb-5 flex flex-wrap items-center gap-2">
      <Button size="sm" variant={type === 'all' ? 'secondary' : 'ghost'} onClick={() => setType('all')}>All</Button>
      {notificationTypes.map(t => <Button key={t.key} size="sm" variant={type === t.key ? 'secondary' : 'ghost'} onClick={() => setType(t.key)}>{t.label} <span className="text-xs text-muted-foreground">{data.notifications.filter(n => n.type === t.key).length}</span></Button>)}
      <label className="ml-auto flex items-center gap-2 text-sm"><input type="checkbox" checked={unreadOnly} onChange={e => setUnreadOnly(e.target.checked)} className="accent-primary" />Unread only</label>
    </div>
    {groups.length === 0 ? <Empty icon={Bell} title="No notifications">Notifications appear when someone acts on your requests, quotes, invoices, deliveries or messages.</Empty> :
      <div className="space-y-6">{groups.map(g => { const Icon = icons[g.key]; return <section key={g.key}>
        <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-muted-foreground"><Icon className="h-4 w-4 text-primary" />{g.label}</h2>
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">{g.items.map(n => <li key={n.id} className={`flex items-start gap-3 p-4 ${n.read ? '' : 'bg-secondary/40'}`}>
          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read ? 'bg-border' : 'bg-primary'}`} />
          <button type="button" className="min-w-0 flex-1 text-left" onClick={() => { void markNotificationRead({ data: { id: n.id } }); if (n.link) void navigate({ to: n.link.to as '/', search: (n.link.search ?? {}) as never }); }}>
            <p className="font-medium">{n.title}</p><p className="text-sm text-muted-foreground">{n.body}</p><p className="mt-1 text-xs text-muted-foreground">{timeAgo(n.created_at)}</p>
          </button>
          {!n.read && <Button size="sm" variant="ghost" onClick={() => markNotificationRead({ data: { id: n.id } })}>Mark read</Button>}
        </li>)}</ul>
      </section>; })}</div>}
  </div>;
}
