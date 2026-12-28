import { Star } from 'lucide-react';
import type { VendorData, VendorGo } from '@/components/vendor-workspace';
import { Empty, PageTitle, Panel, shortDate } from '@/components/portal/format';
import { vendorRating } from '@/lib/response-rules';

export function VendorReviews({ data, go }: { data: VendorData; go: VendorGo }) {
  void go;
  const me = data.profile.id;
  const rated = data.invoices.filter(i => i.vendor_id === me && typeof i.rating === 'number').sort((a, b) => b.created_at.localeCompare(a.created_at));
  const avg = vendorRating(data.invoices, me);
  if (!rated.length) return <><PageTitle title="Reviews" /><Empty icon={Star} title="No reviews yet">Managers can rate you after an order is delivered. Ratings show on your quotes.</Empty></>;
  const dist = [5, 4, 3, 2, 1].map(n => ({ n, c: rated.filter(i => i.rating === n).length }));
  const company = (rid: string) => data.requests.find(r => r.id === rid)?.company_name ?? 'Manager';
  return <div className="space-y-5">
    <PageTitle title="Reviews" subtitle="What managers say after delivery." />
    <div className="grid gap-4 @2xl:grid-cols-[280px_1fr]">
      <Panel><p className="text-5xl font-extrabold">{avg?.toFixed(1)}</p><Stars n={Math.round(avg ?? 0)} /><p className="mt-1 text-sm text-muted-foreground">{rated.length} review{rated.length > 1 ? 's' : ''}</p>
        <ul className="mt-4 space-y-1.5">{dist.map(d => <li key={d.n} className="flex items-center gap-2 text-xs"><span className="w-3">{d.n}</span><div className="h-2 flex-1 rounded-full bg-muted"><div className="h-2 rounded-full bg-warning" style={{ width: `${(d.c / rated.length) * 100}%` }} /></div><span className="w-4 text-right text-muted-foreground">{d.c}</span></li>)}</ul></Panel>
      <ul className="space-y-3">{rated.map(i => <li key={i.id} className="rounded-xl border border-border bg-card p-4"><div className="flex items-center justify-between gap-3"><p className="font-semibold">{company(i.request_id)}</p><Stars n={i.rating ?? 0} /></div><p className="mt-1 text-sm text-muted-foreground">{i.item} · {shortDate(i.created_at)}</p></li>)}</ul>
    </div>
  </div>;
}
const Stars = ({ n }: { n: number }) => <span className="inline-flex">{[1, 2, 3, 4, 5].map(k => <Star key={k} className={`h-4 w-4 ${k <= n ? 'fill-warning text-warning' : 'text-muted-foreground'}`} />)}</span>;
