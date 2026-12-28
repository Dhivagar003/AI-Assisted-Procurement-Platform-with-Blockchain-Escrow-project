import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { portalQuery } from '@/lib/portal-query';
import { clock, Empty, ListSkeleton, PageTitle } from '../format';

/** Timeline of what the signed-in account did, grouped by day. */
export function ActivityPage() {
  const { data } = useQuery(portalQuery);
  const [q, setQ] = useState('');
  const days = useMemo(() => {
    const term = q.trim().toLowerCase();
    const rows = (data?.activity ?? []).filter(a => !term || `${a.action} ${a.detail}`.toLowerCase().includes(term));
    const map = new Map<string, typeof rows>();
    rows.forEach(a => { const d = new Date(a.created_at).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); map.set(d, [...(map.get(d) ?? []), a]); });
    return [...map.entries()];
  }, [data, q]);
  if (!data) return <ListSkeleton />;
  return <div>
    <PageTitle title="Activity log" subtitle="Everything you did in this workspace." action={<Input className="w-64" placeholder="Search activity" value={q} onChange={e => setQ(e.target.value)} />} />
    {days.length === 0 ? <Empty icon={History} title={q ? 'No matching activity' : 'No activity yet'}>Your actions — requests, quotes, invoices, deliveries and profile changes — will appear here.</Empty> :
      <div className="space-y-8">{days.map(([day, rows]) => <section key={day}>
        <h2 className="mb-3 text-sm font-semibold text-muted-foreground">{day}</h2>
        <ol className="relative ml-2 space-y-4 border-l-2 border-border pl-6">{rows.map(a => <li key={a.id} className="relative">
          <span className="absolute -left-[31px] top-1.5 h-3 w-3 rounded-full border-2 border-background bg-primary" />
          <p className="font-medium">{a.action}</p><p className="text-sm text-muted-foreground">{a.detail}</p><p className="text-xs text-muted-foreground">{clock(a.created_at)}</p>
        </li>)}</ol>
      </section>)}</div>}
  </div>;
}
