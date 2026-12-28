import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { ClipboardList, Truck, IndianRupee, ArrowRight, ThumbsUp, PlusCircle, Store, MapPin } from 'lucide-react';
import { sourcingQuery } from '@/lib/sourcing-query';
import { deliveryQuery, portalQuery } from '@/lib/portal-query';
import { invoiceSum } from '@/lib/response-rules';
import { DELIVERY_STAGES } from '@/lib/delivery-actions';
import { StatusBadge } from '@/components/app/manager-ui';
import { Button } from '@/components/ui/button';
import { Empty, PageTitle, Panel, Stat, inr, timeAgo } from '@/components/portal/format';
import { Bars, Donut, lastMonths, lastWeeks } from '@/components/portal/charts';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/_authenticated/manager/')({
  head: () => pageHead('Manager overview', 'Requests, accepted quotes, spend and delivery status at a glance.'),
  component: Overview,
});

const won = ['approved', 'dispatched', 'delivered'];

function Overview() {
  const { data } = useSuspenseQuery(sourcingQuery);
  const { data: delivery } = useQuery(deliveryQuery);
  const { data: portal } = useQuery(portalQuery);
  const me = data.tenant_id;
  const reqs = data.requests.filter(r => r.manager_id === me);
  const mine = data.invoices.filter(i => i.manager_id === me);
  const accepted = data.responses.filter(r => r.status === 'accepted' && reqs.some(q => q.id === r.request_id));
  const month = new Date().toISOString().slice(0, 7);
  const spendMonth = mine.filter(i => won.includes(i.status) && i.created_at.startsWith(month)).reduce((s, i) => s + invoiceSum(i), 0);
  const jobs = delivery?.jobs ?? [];
  const inDelivery = mine.filter(i => i.status === 'approved' || i.status === 'dispatched').length;
  const pending = mine.filter(i => i.status === 'pending');
  const codeNeeded = jobs.filter(j => j.status === 'assigned' && j.stage >= 3);
  const hour = new Date().getHours();
  const greet = `Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${data.profile.display_name || 'Manager'}`;

  if (!reqs.length) return <>
    <PageTitle title={greet} subtitle={data.profile.business_name || 'Your sourcing workspace'} />
    <Empty icon={ClipboardList} title="Start by sending your first request" action={<Button asChild><Link to="/manager/new-request"><PlusCircle />Create your first request</Link></Button>}>
      Pick items from your catalog, add a delivery address and send it to nearby vendors. Quotes, invoices and deliveries will show up here.
    </Empty>
    <div className="mt-6 grid gap-4 sm:grid-cols-2">
      <Panel title="Add your location"><p className="text-sm text-muted-foreground">Vendors are sorted by distance from your saved business location.</p><Button asChild variant="outline" size="sm" className="mt-3"><Link to="/manager/profile"><MapPin />Open My profile</Link></Button></Panel>
      <Panel title="Meet vendors"><p className="text-sm text-muted-foreground">{data.vendors.length ? `${data.vendors.length} vendor${data.vendors.length === 1 ? '' : 's'} registered.` : 'No vendors have signed up yet.'}</p><Button asChild variant="outline" size="sm" className="mt-3"><Link to="/manager/vendors"><Store />Browse vendors</Link></Button></Panel>
    </div>
  </>;

  const weeks = lastWeeks(8).map(w => ({ name: w.name, Requests: reqs.filter(r => { const t = Date.parse(r.created_at); return t >= w.start && t < w.end; }).length }));
  const months = lastMonths(6).map(m => ({ name: m.name, Spend: Math.round(mine.filter(i => won.includes(i.status) && i.created_at.startsWith(m.key)).reduce((s, i) => s + invoiceSum(i), 0)) }));
  const approvedNoJob = mine.filter(i => i.status === 'approved' && !jobs.some(j => j.invoice_id === i.id)).length;
  const status = [
    { name: 'Awaiting partner', value: approvedNoJob + jobs.filter(j => j.status === 'open').length },
    ...DELIVERY_STAGES.slice(0, -1).map((s, k) => ({ name: s, value: jobs.filter(j => j.status === 'assigned' && j.stage === k).length })),
    { name: 'Delivered', value: jobs.filter(j => j.status === 'completed').length },
  ];
  const actions = [
    ...pending.map(i => ({ id: i.id, title: i.item, sub: `Review and approve this invoice · ${inr(invoiceSum(i))}`, status: 'pending', rid: i.request_id })),
    ...codeNeeded.map(j => ({ id: j.id, title: `${j.code} arriving soon`, sub: `Have your delivery code ready: ${j.delivery_code}`, status: 'dispatched', rid: j.request_id })),
  ];

  return <>
    <PageTitle title={greet} subtitle={data.profile.business_name} action={<Button asChild><Link to="/manager/new-request"><PlusCircle />New request</Link></Button>} />
    <div className="grid-tiles">
      <Stat label="Requests" value={reqs.length} hint={`${reqs.filter(r => r.status !== 'vendor_selected').length} collecting quotes`} icon={ClipboardList} />
      <Stat label="Accepted quotes" value={accepted.length} hint="Vendors who accepted" icon={ThumbsUp} />
      <Stat label="Spend this month" value={inr(spendMonth)} hint="Approved invoices" icon={IndianRupee} />
      <Stat label="In delivery" value={inDelivery} hint={`${jobs.filter(j => j.status === 'completed').length} delivered`} icon={Truck} />
    </div>
    <div className="mt-6 grid gap-4 @xl:grid-cols-2">
      <Panel title="Requests per week"><Bars data={weeks} bars={[{ key: 'Requests', label: 'Requests' }]} /></Panel>
      <Panel title="Spend per month"><Bars data={months} bars={[{ key: 'Spend', label: 'Spend' }]} money /></Panel>
    </div>
    <div className="mt-4 grid gap-4 @2xl:grid-cols-[1.2fr_1fr]">
      <Panel title="Needs your action">
        {actions.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">You're all caught up.</p> :
          <div className="-mx-2 divide-y divide-border">{actions.map(a => <Link key={a.id} to="/manager/requests" search={{ id: a.rid }} className="flex items-center justify-between gap-4 rounded-lg px-2 py-3 hover:bg-muted"><div className="min-w-0"><p className="truncate font-semibold">{a.title}</p><p className="truncate text-sm text-muted-foreground">{a.sub}</p></div><div className="flex items-center gap-3"><StatusBadge value={a.status} /><ArrowRight className="h-4 w-4 text-muted-foreground" /></div></Link>)}</div>}
      </Panel>
      <Panel title="Delivery status"><Donut data={status} /></Panel>
    </div>
    <Panel title="Recent activity" className="mt-4">
      {(portal?.activity ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No activity yet.</p> :
        <ul className="space-y-2">{portal!.activity.slice(0, 6).map(a => <li key={a.id} className="flex justify-between gap-3 text-sm"><span><b className="font-semibold">{a.action}</b> <span className="text-muted-foreground">· {a.detail}</span></span><span className="shrink-0 text-muted-foreground">{timeAgo(a.created_at)}</span></li>)}</ul>}
    </Panel>
  </>;
}
