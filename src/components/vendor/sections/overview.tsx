import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Circle, FileText, Inbox, IndianRupee, Palmtree, Truck, AlertTriangle } from 'lucide-react';
import type { VendorData, VendorGo } from '@/components/vendor-workspace';
import { PageTitle, Panel, Stat, inr, timeAgo } from '@/components/portal/format';
import { Button } from '@/components/ui/button';
import { portalQuery } from '@/lib/portal-query';
import { invoiceSum } from '@/lib/response-rules';
import { useLocal } from '@/lib/delivery/ui-state';
import { initialHoliday, initialHours, initialStockSettings, lowStock, openNow, vendorKeys } from '@/lib/vendor-extras';

export function VendorOverview({ data, go }: { data: VendorData; go: VendorGo }) {
  const id = data.profile.id;
  const { data: portal } = useQuery(portalQuery);
  const [holiday] = useLocal(vendorKeys.holiday(id), initialHoliday);
  const [hours] = useLocal(vendorKeys.hours(id), initialHours);
  const [stock] = useLocal(vendorKeys.stock(id), initialStockSettings);
  const inventory = data.inventory.filter(r => r.vendor_id === id);
  const responses = data.responses.filter(r => r.vendor_id === id);
  const invoices = data.invoices.filter(r => r.vendor_id === id);
  const responded = new Set(responses.map(r => r.request_id));
  const fresh = data.requests.filter(r => r.business_type === data.profile.business_type && r.status !== 'vendor_selected' && !responded.has(r.id));
  const pending = invoices.filter(i => i.status === 'pending').length + responses.filter(r => { const q = data.requests.find(x => x.id === r.request_id); return r.status === 'accepted' && q?.status !== 'vendor_selected'; }).length;
  const active = invoices.filter(i => i.status === 'approved' || i.status === 'dispatched');
  const earnings = invoices.filter(i => i.status === 'delivered').reduce((t, i) => t + invoiceSum(i), 0);
  const low = lowStock(inventory, stock.threshold);
  const checklist = [
    { label: 'Add your shop address and location', done: data.profile.latitude != null && !!data.profile.address, section: 'profile' },
    { label: 'Switch on the items you have in stock', done: inventory.some(r => r.in_stock && r.quantity > 0), section: 'catalog' },
    { label: 'Set your business hours', done: hours.configured, section: 'business' },
  ];
  return <div className="space-y-6">
    <PageTitle title={`Welcome, ${data.profile.display_name || 'Vendor'}`} subtitle={<span className="inline-flex items-center gap-2">{data.profile.business_name || 'Your vendor workspace'}<span className={`role-badge ${openNow(hours, holiday) ? '' : 'opacity-70'}`}>{holiday.enabled ? 'On holiday' : !hours.configured ? 'Hours not set' : openNow(hours, holiday) ? 'Open now' : 'Closed now'}</span></span>} action={<Button onClick={() => go('requests')}><Inbox />View requests</Button>} />
    {holiday.enabled && <div className="flex flex-wrap items-center gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm"><Palmtree className="h-5 w-5 text-warning" /><div className="flex-1"><p className="font-semibold">Holiday mode is on</p><p className="text-muted-foreground">{holiday.message || 'Requests stay visible while you are away.'}{holiday.from || holiday.to ? ` · ${holiday.from || 'now'} → ${holiday.to || 'until switched off'}` : ''}</p></div><Button size="sm" variant="outline" onClick={() => go('business')}>Manage</Button></div>}
    <div className="grid-tiles">
      <Stat label="New requests" value={fresh.length} icon={Inbox} onClick={() => go('requests')} />
      <Stat label="Pending quotes" value={pending} icon={FileText} onClick={() => go('quotes')} />
      <Stat label="Active orders" value={active.length} icon={Truck} onClick={() => go('orders')} />
      <Stat label="Earnings" value={inr(earnings)} hint="Delivered invoices" icon={IndianRupee} onClick={() => go('analytics')} />
    </div>
    {checklist.some(c => !c.done) && <Panel title="Get your shop ready">
      <ul className="space-y-2">{checklist.map(c => <li key={c.section} className="flex items-center gap-3 rounded-lg bg-secondary/50 p-3 text-sm">{c.done ? <CheckCircle2 className="h-5 w-5 text-success" /> : <Circle className="h-5 w-5 text-muted-foreground" />}<span className={`flex-1 ${c.done ? 'text-muted-foreground line-through' : 'font-medium'}`}>{c.label}</span>{!c.done && <Button size="sm" variant="outline" onClick={() => go(c.section)}>Set up</Button>}</li>)}</ul>
    </Panel>}
    <div className="grid gap-6 @xl:grid-cols-2">
      <Panel title={<span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-warning" />Low stock · {low.length}</span>} action={<Button size="sm" variant="ghost" onClick={() => go('catalog')}>My catalog</Button>}>
        {low.length ? <ul className="divide-y divide-border">{low.slice(0, 6).map(r => <li key={r.id} className="flex items-center justify-between gap-3 py-2.5"><div className="min-w-0"><p className="truncate font-medium">{r.item}</p><p className="truncate text-xs text-muted-foreground">{r.category}</p></div><span className="rounded-md bg-warning/15 px-2 py-0.5 text-xs font-semibold text-warning">{r.quantity} left</span></li>)}</ul>
          : <p className="py-6 text-center text-sm text-muted-foreground">{inventory.some(r => r.in_stock) ? `Nothing at or below ${stock.threshold} units.` : 'Switch items on in My catalog to track stock.'}</p>}
      </Panel>
      <Panel title="Recent activity" action={<Button size="sm" variant="ghost" onClick={() => go('activity')}>View all</Button>}>
        {portal?.activity.length ? <ul className="space-y-2.5">{portal.activity.slice(0, 6).map(a => <li key={a.id} className="flex justify-between gap-3 text-sm"><span className="min-w-0"><b className="font-semibold">{a.action}</b> <span className="text-muted-foreground">· {a.detail}</span></span><span className="shrink-0 text-xs text-muted-foreground">{timeAgo(a.created_at)}</span></li>)}</ul>
          : <p className="py-6 text-center text-sm text-muted-foreground">Your activity will appear here.</p>}
      </Panel>
    </div>
  </div>;
}
