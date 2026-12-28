import { TestInvoiceStatus } from '@/components/payment/test-orders';
import { useMemo, useState } from 'react';
import { CalendarDays, CheckCircle2, Lock, MapPin, PartyPopper, XCircle, Clock, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { distanceKm } from '@/lib/sourcing-rules';
import { acceptLabel, itemsOf, rejectLabel, responseHint, stockFor } from '@/lib/response-rules';
import type { RequestItem, SourcingRequest } from '@/lib/types';
import { RequestItemDetails } from '@/components/custom-item/item-details';
import { QuickAddToCatalog } from './quick-add-to-catalog';
import { AcceptDialog, RejectDialog } from './response-dialogs';
import { SealedVendorPanel } from '@/components/sealed-quotes';
import { InvoiceForm } from './invoice-form';
import { StockBadge, Tag, km, money, shortDate, type WorkspaceData } from './shared';
import { Empty, PageTitle } from '@/components/portal/format';
import { useLocal } from '@/lib/delivery/ui-state';
import { initialHoliday, vendorKeys } from '@/lib/vendor-extras';
import { Inbox, Palmtree } from 'lucide-react';

export function IncomingRequests({ data, businessType }: { data: WorkspaceData; businessType: string | null }) {
  const me = data.profile.id;
  const [accepting, setAccepting] = useState<{ r: SourcingRequest; preset: string | null } | null>(null);
  const [rejecting, setRejecting] = useState<{ r: SourcingRequest; preset: string | null } | null>(null);
  const [invoicing, setInvoicing] = useState<SourcingRequest | null>(null);
  const [addingToCatalog, setAddingToCatalog] = useState<RequestItem | null>(null);

  const distanceOf = (r: SourcingRequest) => r.latitude != null && r.longitude != null && data.profile.latitude != null && data.profile.longitude != null
    ? distanceKm({ latitude: data.profile.latitude, longitude: data.profile.longitude }, { latitude: r.latitude, longitude: r.longitude }) : null;

  const { fresh, mine } = useMemo(() => {
    const matching = data.requests.filter(r => r.business_type && r.business_type === businessType);
    const myResponse = (r: SourcingRequest) => data.responses.find(x => x.request_id === r.id && x.vendor_id === me);
    const fresh = matching.filter(r => !myResponse(r) && r.status !== 'vendor_selected')
      .map(r => ({ r, d: distanceOf(r) })).sort((a, b) => (a.d ?? Infinity) - (b.d ?? Infinity));
    const mine = matching.flatMap(r => { const res = myResponse(r); return res ? [{ r, res }] : []; });
    return { fresh, mine };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, businessType, me]);

  const brandsFor = (r: SourcingRequest) => [...new Set(itemsOf(r).flatMap(i => data.inventory.find(x => x.vendor_id === me && x.item === i.name)?.brands ?? []))];
  const priceRangeFor = (r: SourcingRequest) => {
    const prices = itemsOf(r).flatMap(i => { const row = data.inventory.find(x => x.vendor_id === me && x.item === i.name); return row ? [row.unit_price] : []; });
    if (!prices.length) return '';
    const lo = Math.min(...prices), hi = Math.max(...prices);
    return lo === hi ? money(lo) : `${money(lo)} – ${money(hi)}`;
  };
  const acceptExtras = useMemo(() => accepting
    ? { distance: distanceOf(accepting.r), brands: brandsFor(accepting.r), priceRange: priceRangeFor(accepting.r) }
    : { distance: null, brands: [] as string[], priceRange: '' },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [accepting]);
  const [holiday] = useLocal(vendorKeys.holiday(me), initialHoliday);
  const invoiceOf = (r: SourcingRequest) => data.invoices.find(i => i.request_id === r.id && i.vendor_id === me && i.status !== 'rejected');

  return <div className="space-y-8">
    <PageTitle title="Incoming requests" subtitle="Requests from managers in your trade, nearest first." />
    {holiday.enabled && <p className="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm"><Palmtree className="h-4 w-4 text-warning" />Holiday mode is on. Requests stay visible; answer them when you're back.</p>}
    {data.profile.latitude == null && <p className="rounded-xl border border-border bg-secondary/50 p-3 text-sm text-muted-foreground">Add your shop location in Profile and location so requests can be sorted by distance.</p>}
    <section className="space-y-3">
      <div className="flex items-baseline justify-between"><h2 className="font-semibold">New for you</h2><p className="text-xs text-muted-foreground">Nearest first · matches your business</p></div>
      {fresh.length === 0 ? <Empty icon={Inbox} title="No new requests">Requests from managers with your business type appear here as soon as they are sent. Keep your catalog stock up to date so badges are accurate.</Empty> :
        fresh.map(({ r, d }) => {
          const items = itemsOf(r);
          const states = items.map(i => stockFor(data.inventory, me, i.name));
          const hint = responseHint(states);
          return <article key={r.id} className="rounded-xl border border-border bg-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><p className="font-semibold">{r.company_name}</p>
                <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground"><span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{km(d)}</span><span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />Needed by {shortDate(r.required_by)}</span><span>{r.quantity} {r.quantity === 1 ? "unit" : "units"} total</span></p></div>
              {r.urgency === 'urgent' ? <Tag tone="danger">Urgent</Tag> : <Tag>Normal</Tag>}
            </div>
            <ul className="mt-4 divide-y divide-border rounded-lg border border-border">{items.map((i, k) => <li key={`${i.name}-${k}`} className="px-3 py-2 text-sm">
              <RequestItemDetails item={i} aside={<StockBadge state={states[k]!} />}
                actions={i.is_custom && states[k] === 'none' ? <Button type="button" size="sm" variant="ghost" className="-ml-2" onClick={() => setAddingToCatalog(i)}><Plus />Add to my catalog</Button> : null} /></li>)}</ul>
            {r.notes && !r.items && <p className="mt-3 text-sm text-muted-foreground">{r.notes}</p>}
            {r.sealed && <SealedVendorPanel requestId={r.id} />}
            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
              <p className="mr-auto text-xs text-muted-foreground">{hint.highlight === 'accept' ? 'Everything is in stock — suggested: Accept' : 'Some items are missing — suggested: Reject'}</p>
              <Button variant={hint.highlight === 'reject' ? 'destructive' : 'outline'} onClick={() => setRejecting({ r, preset: hint.highlight === 'reject' ? hint.preset : null })}><XCircle />Reject</Button>
              <Button variant={hint.highlight === 'accept' ? 'default' : 'outline'} onClick={() => setAccepting({ r, preset: hint.highlight === 'accept' ? hint.preset : null })}><CheckCircle2 />Accept</Button>
            </div>
          </article>;
        })}
    </section>

    {mine.length > 0 && <section className="space-y-3">
      <h2 className="font-semibold">Your responses</h2>
      {mine.map(({ r, res }) => {
        const selectedMe = r.selected_vendor_id === me;
        const closed = r.status === 'vendor_selected' && !selectedMe;
        const inv = invoiceOf(r);
        return <article key={r.id} className={`rounded-xl border p-5 ${selectedMe ? 'border-success bg-success/5' : 'border-border bg-card'}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><p className="font-semibold">{r.title}</p><p className="text-sm text-muted-foreground">{r.company_name} · Needed by {shortDate(r.required_by)}</p></div>
            {res.status === 'rejected' ? <Tag tone="danger">You rejected</Tag> : selectedMe ? <Tag tone="success">Vendor selected: you</Tag> : closed ? <Tag>Request closed</Tag> : <Tag tone="warning">Waiting for manager</Tag>}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{res.status === 'accepted' ? (res.reasons ?? []).map(acceptLabel).join(' · ') : `${rejectLabel(res.reject_reason ?? 'other')}${res.note ? ` — ${res.note}` : ''}`}</p>
          {selectedMe && <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-card p-4">
            <p className="flex items-center gap-2 font-semibold text-success"><PartyPopper className="h-5 w-5" />You've been selected</p>
            {inv ? <p className="text-sm">Invoice <span className="font-semibold capitalize">{inv.status}</span><TestInvoiceStatus uid={me} invoice={inv.id} /></p> : <Button onClick={() => setInvoicing(r)}>Create invoice</Button>}
          </div>}
          {r.sealed && res.status === 'accepted' && <SealedVendorPanel requestId={r.id} />}
          {closed && res.status === 'accepted' && <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><Lock className="h-4 w-4" />Request closed — the manager chose another vendor.</p>}
          {!closed && !selectedMe && res.status === 'accepted' && <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><Clock className="h-4 w-4" />The manager is comparing offers.</p>}
        </article>;
      })}
    </section>}

    <AcceptDialog request={accepting?.r ?? null} preset={accepting?.preset ?? null} distance={acceptExtras.distance}
      brands={acceptExtras.brands} priceRange={acceptExtras.priceRange} onClose={() => setAccepting(null)} />
    <RejectDialog request={rejecting?.r ?? null} preset={rejecting?.preset ?? null} onClose={() => setRejecting(null)} />
    <QuickAddToCatalog item={addingToCatalog} onClose={() => setAddingToCatalog(null)} />
    <InvoiceForm request={invoicing} inventory={data.inventory} vendorId={me} onClose={() => setInvoicing(null)} />
  </div>;
}
