import { useState } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { BarChart3, IndianRupee, Receipt, Store, TrendingUp } from 'lucide-react';
import { sourcingQuery } from '@/lib/sourcing-query';
import { totalsBy } from '@/lib/manager-extras';
import { Empty, PageTitle, Panel, Stat, inr } from '@/components/portal/format';
import { Bars, Donut, lastWeeks } from '@/components/portal/charts';
import { Button } from '@/components/ui/button';
import { pageHead } from '@/lib/page-head';
import { breakdownOf } from './manager.invoices';

export const Route = createFileRoute('/_authenticated/manager/reports')({
  head: () => pageHead('Spend reports', 'Spend by month, vendor and item from approved invoices.'),
  component: Reports,
});

function Reports() {
  const { data } = useSuspenseQuery(sourcingQuery);
  const [range, setRange] = useState<8 | 12 | 26>(8);
  const paid = data.invoices.filter(i => i.manager_id === data.tenant_id && ['approved', 'dispatched', 'delivered'].includes(i.status));
  if (!paid.length) return <><PageTitle title="Spend reports" /><Empty icon={BarChart3} title="No spend yet" action={<Button asChild><Link to="/manager/new-request">Create a request</Link></Button>}>Reports fill in once you approve vendor invoices.</Empty></>;
  const vendorName = (id: string) => { const v = data.partners.find(p => p.id === id); return v ? v.business_name || v.display_name : 'Vendor'; };
  const total = paid.reduce((s, i) => s + breakdownOf(i).total, 0);
  const at = (i: { created_at: string }) => Date.parse(i.created_at);
  const weeks = lastWeeks(range).map(w => { const rows = paid.filter(i => at(i) >= w.start && at(i) < w.end); return { name: w.name, Products: rows.reduce((s, i) => s + breakdownOf(i).subtotal, 0), 'GST and delivery': rows.reduce((s, i) => { const b = breakdownOf(i); return s + b.gst + b.delivery; }, 0) }; });
  const byVendor = totalsBy(paid, i => vendorName(i.vendor_id), i => breakdownOf(i).total);
  const lines = paid.flatMap(i => (i.lines?.length ? i.lines : [{ name: i.item, quantity: i.quantity, unit: 'pcs', unit_price: i.unit_price }]));
  const byItem = totalsBy(lines, l => l.name, l => l.quantity * l.unit_price);
  const gst = paid.reduce((s, i) => s + breakdownOf(i).gst, 0), delivery = paid.reduce((s, i) => s + breakdownOf(i).delivery, 0);
  return <div className="space-y-5">
    <PageTitle title="Spend reports" subtitle="From approved, dispatched and delivered invoices." action={<select aria-label="Range" value={range} onChange={e => setRange(Number(e.target.value) as 8 | 12 | 26)} className="h-9 rounded-md border border-input bg-background px-3 text-sm"><option value={8}>Last 8 weeks</option><option value={12}>Last 12 weeks</option><option value={26}>Last 6 months</option></select>} />
    <div className="grid-tiles"><Stat label="Total spend" value={inr(total)} icon={IndianRupee} /><Stat label="Orders" value={paid.length} icon={Receipt} /><Stat label="Average order" value={inr(total / paid.length)} icon={TrendingUp} /><Stat label="Vendors used" value={byVendor.length} icon={Store} /></div>
    <Panel title="Weekly spend"><Bars data={weeks} bars={[{ key: 'Products', label: 'Products' }, { key: 'GST and delivery', label: 'GST and delivery' }]} money height={260} /></Panel>
    <div className="grid gap-4 @xl:grid-cols-2">
      <Panel title="By vendor"><Donut data={byVendor.slice(0, 6)} /><ul className="mt-3 space-y-1 text-sm">{byVendor.map(v => { const n = paid.filter(i => vendorName(i.vendor_id) === v.name).length; return <li key={v.name} className="flex justify-between"><span>{v.name} <span className="text-muted-foreground">· {n} order{n > 1 ? 's' : ''}</span></span><b>{inr(v.value)}</b></li>; })}</ul></Panel>
      <Panel title="Top items"><ul className="space-y-2 text-sm">{byItem.slice(0, 8).map(v => <li key={v.name}><div className="flex justify-between"><span>{v.name}</span><b>{inr(v.value)}</b></div><div className="mt-1 h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${(v.value / (byItem[0]!.value || 1)) * 100}%` }} /></div></li>)}</ul>
        <dl className="mt-4 grid grid-cols-2 gap-2 border-t border-border pt-3 text-sm"><div><dt className="text-muted-foreground">GST paid</dt><dd className="font-semibold">{inr(gst)}</dd></div><div><dt className="text-muted-foreground">Delivery charges</dt><dd className="font-semibold">{inr(delivery)}</dd></div></dl></Panel>
    </div>
  </div>;
}
