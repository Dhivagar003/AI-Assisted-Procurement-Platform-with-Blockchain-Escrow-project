import { BarChart3, IndianRupee, Percent, Send, ShoppingBag } from 'lucide-react';
import type { VendorData, VendorGo } from '@/components/vendor-workspace';
import { Button } from '@/components/ui/button';
import { Empty, PageTitle, Panel, Stat, inr } from '@/components/portal/format';
import { Bars, lastMonths } from '@/components/portal/charts';
import { invoiceSum } from '@/lib/response-rules';
import { totalsBy } from '@/lib/manager-extras';

export function VendorAnalytics({ data, go }: { data: VendorData; go: VendorGo }) {
  const me = data.profile.id;
  const mine = data.invoices.filter(i => i.vendor_id === me);
  const responses = data.responses.filter(r => r.vendor_id === me);
  const accepted = responses.filter(r => r.status === 'accepted');
  const wonReqs = data.requests.filter(r => r.selected_vendor_id === me);
  const delivered = mine.filter(i => i.status === 'delivered');
  const approved = mine.filter(i => ['approved', 'dispatched', 'delivered'].includes(i.status));
  if (!responses.length) return <><PageTitle title="Sales analytics" /><Empty icon={BarChart3} title="No sales yet" action={<Button onClick={() => go('requests')}>Answer a request</Button>}>Charts fill in as you answer requests, win orders and deliver.</Empty></>;
  const received = data.requests.filter(r => r.business_type === data.profile.business_type);
  const months = lastMonths(6).map(m => ({ name: m.name, Revenue: Math.round(delivered.filter(i => i.created_at.startsWith(m.key)).reduce((s, i) => s + invoiceSum(i), 0)) }));
  const funnel = lastMonths(6).map(m => ({ name: m.name, Received: received.filter(r => r.created_at.startsWith(m.key)).length, Accepted: accepted.filter(r => r.created_at.startsWith(m.key)).length, Won: wonReqs.filter(r => r.created_at.startsWith(m.key)).length }));
  const top = totalsBy(approved.flatMap(i => i.lines ?? []), l => l.name, l => l.quantity * l.unit_price).slice(0, 6);
  return <div className="space-y-5">
    <PageTitle title="Sales analytics" subtitle="Based on your own quotes and invoices." />
    <div className="grid-tiles">
      <Stat label="Revenue (delivered)" value={inr(delivered.reduce((s, i) => s + invoiceSum(i), 0))} icon={IndianRupee} hint={`${inr(approved.reduce((s, i) => s + invoiceSum(i), 0))} approved in total`} />
      <Stat label="Quotes sent" value={accepted.length} icon={Send} hint={`${responses.length - accepted.length} rejected`} />
      <Stat label="Win rate" value={`${accepted.length ? Math.round(wonReqs.length / accepted.length * 100) : 0}%`} icon={Percent} hint={`${wonReqs.length} won`} />
      <Stat label="Average order" value={inr(approved.length ? approved.reduce((s, i) => s + invoiceSum(i), 0) / approved.length : 0)} icon={ShoppingBag} />
    </div>
    <div className="grid gap-4 @xl:grid-cols-2">
      <Panel title="Revenue by month"><Bars data={months} bars={[{ key: 'Revenue', label: 'Revenue' }]} money /></Panel>
      <Panel title="Requests received, accepted and won"><Bars data={funnel} bars={[{ key: 'Received', label: 'Received' }, { key: 'Accepted', label: 'Accepted' }, { key: 'Won', label: 'Won' }]} /></Panel>
    </div>
    <Panel title="Top items by revenue">{top.length ? <ul className="space-y-2">{top.map(t => <li key={t.name} className="text-sm"><div className="flex justify-between"><span>{t.name}</span><b>{inr(t.value)}</b></div><div className="mt-1 h-2 rounded-full bg-muted"><div className="h-2 rounded-full bg-primary" style={{ width: `${(t.value / top[0]!.value) * 100}%` }} /></div></li>)}</ul> : <p className="text-sm text-muted-foreground">Appears after your first approved invoice.</p>}</Panel>
  </div>;
}
