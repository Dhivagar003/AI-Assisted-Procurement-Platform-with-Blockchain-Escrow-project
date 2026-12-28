import { TrustScoreBadge } from '@/components/trust/trust-score';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { toast } from 'sonner';
import { deliveryQuery } from '@/lib/portal-query';
import { DeliveryPanel } from '@/components/manager/delivery-panel';
import { draftLines, templatesKey, writeDraft, type RequestTemplate } from '@/lib/manager-extras';
import { useLocalList } from '@/lib/delivery/ui-state';
import { useBusinessType } from '@/lib/business-type';
import { catalogFor } from '@/lib/catalog';
import { recordActivity } from '@/lib/portal-actions';
import { Bookmark, RotateCcw, PlusCircle } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { SlidingIndicator } from '@/components/motion/sliding-indicator';
import { z } from 'zod';
import { CalendarDays, ChevronDown, Columns3, MessageSquare, Star, Send, CheckCircle2, Truck } from 'lucide-react';
import { sourcingQuery } from '@/lib/sourcing-query';
import { progressInvoice, rateVendor, selectVendor } from '@/lib/sourcing-actions';
import { sendMessage } from '@/lib/business-actions';
import { distanceKm } from '@/lib/sourcing-rules';
import { acceptLabel, invoiceBreakdown, invoiceSum, itemsOf, rejectLabel, rejectSummary, vendorRating } from '@/lib/response-rules';
import { PageHeader, StatusBadge, EmptyState } from '@/components/app/manager-ui';
import { MasterDetail } from '@/components/portal/master-detail';
import { Tag, km, money, shortDate, useRun } from '@/components/vendor/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle } from '@/components/ui/alert-dialog';
import type { BusinessInvoice, SourcingRequest, VendorResponse } from '@/lib/types';
import { pageHead } from '@/lib/page-head';
import { RequestItemDetails } from '@/components/custom-item/item-details';
import { PricePrivacyBanner } from '@/components/trust/kit';
import { useStepUp } from '@/components/security/step-up';
import { FairPriceIndicator } from '@/components/ai/insights';
import { QuoteSummaryCard } from '@/components/ai/quote-summary';
import { EscrowTimeline, LedgerRecordCard, PriceCommitmentCard } from '@/components/ledger/ledger';
import { SealedManagerPanel } from '@/components/sealed-quotes';
import { CheckoutModal } from '@/components/payment/checkout-modal';
import { paymentFor, providerLabel, usePayments } from '@/lib/payments';
import { teamCan, notAllowed, type TeamRole } from '@/lib/team-rules';
import { formatPaise } from '@/lib/money';
import { Lock, Clock } from 'lucide-react';
import { useT } from '@/lib/i18n';

export const Route = createFileRoute('/_authenticated/manager/requests')({
  validateSearch: z.object({ id: z.string().optional() }),
  head: () => pageHead('Requests & vendor responses', 'See which vendors accepted, compare them side by side, pick one and approve the invoice.'),
  component: Requests,
});

function Requests() {
  const { data } = useSuspenseQuery(sourcingQuery);
  const { id } = Route.useSearch(); const navigate = Route.useNavigate();
  const { run, busy } = useRun();
  const { data: delivery } = useQuery(deliveryQuery);
  const go = useNavigate();
  const bt = useBusinessType(data.profile.id);
  const [, setTemplates] = useLocalList<RequestTemplate>(templatesKey(data.profile.id));
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'accepted' | 'rejected'>('accepted');
  const [compare, setCompare] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [chatWith, setChatWith] = useState<string | null>(null);
  const [confirmSelect, setConfirmSelect] = useState<string | null>(null);

  const reqs = data.requests.filter(r => r.manager_id === data.tenant_id && `${r.title} ${r.category}`.toLowerCase().includes(q.toLowerCase()));
  const current = reqs.find(r => r.id === id) ?? reqs[0];
  const responses = current ? data.responses.filter(r => r.request_id === current.id) : [];
  const accepted = responses.filter(r => r.status === 'accepted');
  const rejected = responses.filter(r => r.status === 'rejected');
  const vendor = (vid: string) => data.vendors.find(v => v.id === vid);
  const vendorName = (vid: string) => vendor(vid)?.business_name || 'Vendor';
  const distance = (vid: string, r: SourcingRequest) => { const v = vendor(vid); return v?.latitude != null && v.longitude != null && r.latitude != null && r.longitude != null ? distanceKm({ latitude: r.latitude, longitude: r.longitude }, { latitude: v.latitude, longitude: v.longitude }) : null; };
  const invoice = current ? data.invoices.filter(i => i.request_id === current.id && i.vendor_id === current.selected_vendor_id).sort((a, b) => b.created_at.localeCompare(a.created_at))[0] : undefined;
  const selected = current?.status === 'vendor_selected';
  const toggleCompare = (vid: string) => setCompare(c => c.includes(vid) ? c.filter(x => x !== vid) : [...c, vid]);
  const job = current ? delivery?.jobs.find(j => j.request_id === current.id && j.status !== 'cancelled') : undefined;
  function reorder(r: SourcingRequest) {
    const { lines, skipped } = draftLines(itemsOf(r), catalogFor(bt.value));
    if (!lines.length) { toast.error('These items are not in your catalog any more.'); return; }
    writeDraft(data.profile.id, lines, { address: r.delivery_address, phone: r.phone });
    if (skipped.length) toast(`Skipped ${skipped.length} item(s) no longer in the catalog.`);
    void go({ to: '/manager/new-request' });
  }
  function saveTemplate(r: SourcingRequest) {
    setTemplates(list => [{ id: crypto.randomUUID(), name: r.title.slice(0, 80), items: itemsOf(r), created_at: new Date().toISOString() }, ...list]);
    recordActivity('Saved a request template', r.title); toast.success('Saved to Saved & templates.');
  }
  const pick = (rid: string) => { setCompare([]); setTab('accepted'); void navigate({ search: { id: rid } }); if (typeof window !== 'undefined') window.scrollTo({ top: 0 }); };

  return <>
    <PageHeader title="Requests & responses" subtitle="See who accepted, compare and pick one vendor per request." />
    <MasterDetail listLabel="Your requests" hasSelection={!!id && !!current} backLabel="All requests" onBack={() => void navigate({ search: {} })}
      list={<>
      <div><input type="search" enterKeyHint="search" aria-label="Search requests" className="input-premium mb-3" placeholder="Search requests" value={q} onChange={e => setQ(e.target.value)} />
        {reqs.length === 0 ? <EmptyState title="No requests yet"><Button asChild className="mt-2"><a href="/manager/new-request"><PlusCircle />Create your first request</a></Button></EmptyState> : <div className="space-y-2">{reqs.map(r => {
          const n = data.responses.filter(x => x.request_id === r.id && x.status === 'accepted').length;
          return <button type="button" key={r.id} onClick={() => pick(r.id)} aria-current={current?.id === r.id && !!id ? 'true' : undefined} className={`w-full rounded-xl border p-4 text-left ${current?.id === r.id ? 'border-primary bg-primary/5' : 'border-border bg-card hover:border-primary/50'}`}>
            <p className="line-clamp-2 font-semibold">{r.title}</p>
            <p className="mt-1 text-xs text-muted-foreground">{r.status === 'vendor_selected' ? 'Vendor selected' : `${n} accepted`} · {shortDate(r.created_at)}</p></button>;
        })}</div>}
      </div>
      </>}
      detail={<>
      {current && <div className="min-w-0 space-y-6">
        <div className="rounded-xl border border-border bg-card p-[clamp(1rem,3cqi,1.5rem)]">
          <div className="flex flex-wrap items-start justify-between gap-3"><h2 className="min-w-0 break-words text-xl font-bold">{current.title}</h2>{selected ? <Tag tone="success">Vendor selected</Tag> : <Tag tone="warning">Collecting responses</Tag>}</div>
          <p className="mt-1 flex flex-wrap gap-x-4 text-sm text-muted-foreground"><span className="inline-flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" />Needed by {shortDate(current.required_by)}</span>{current.urgency === 'urgent' && <span className="font-semibold text-destructive">Urgent</span>}<span>{current.delivery_address}</span></p>
          <ul className="mt-4 flex flex-wrap gap-2">{itemsOf(current).map((i, k) => <li key={`${i.name}-${k}`} className="rounded-md bg-secondary px-2.5 py-1 text-xs">{i.name} × {i.quantity} {i.unit}{i.is_custom ? ' · Custom' : ''}</li>)}</ul>
          {itemsOf(current).some(i => i.is_custom) && <ul aria-label="Custom items" className="mt-3 divide-y divide-border rounded-lg border border-border text-sm">{itemsOf(current).filter(i => i.is_custom).map((i, k) => <li key={k} className="px-3 py-2"><RequestItemDetails item={i} /></li>)}</ul>}
          {selected && current.selected_vendor_id && <p className="mt-4 text-sm">Selected: <span className="font-semibold">{vendorName(current.selected_vendor_id)}</span></p>}
          <div className="mt-4 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => reorder(current)}><RotateCcw />Reorder</Button><Button size="sm" variant="ghost" onClick={() => saveTemplate(current)}><Bookmark />Save as template</Button></div>
        </div>

        {selected && <InvoicePanel invoice={invoice} vendorName={current.selected_vendor_id ? vendorName(current.selected_vendor_id) : ''} busy={busy} role={data.team_role}
          act={(action, msg) => invoice && run(() => progressInvoice({ data: { p_invoice_id: invoice.id, p_action: action, ...(action === 'approve' ? { p_payment_method: 'cod' as const } : {}) } }), msg)}
          rate={n => invoice && run(() => rateVendor({ data: { invoice_id: invoice.id, rating: n } }), 'Thanks for rating.')} />}
        {selected && invoice && ['approved', 'dispatched', 'delivered'].includes(invoice.status) && <DeliveryPanel job={job} />}

        <div>
          <div className="has-indicator flex flex-wrap items-center gap-2 border-b border-border pb-3">
            <SlidingIndicator selector='[aria-pressed="true"]' className="segment-pill" />
            <Button aria-pressed={tab === 'accepted'} variant={tab === 'accepted' ? 'secondary' : 'ghost'} onClick={() => setTab('accepted')}>Accepted ({accepted.length})</Button>
            <Button aria-pressed={tab === 'rejected'} variant={tab === 'rejected' ? 'secondary' : 'ghost'} onClick={() => setTab('rejected')}>Rejected ({rejected.length})<ChevronDown className={`transition ${tab === 'rejected' ? 'rotate-180' : ''}`} /></Button>
            {tab === 'accepted' && accepted.length > 1 && <Button className="ml-auto" variant="outline" disabled={compare.length < 2} onClick={() => setCompareOpen(true)}><Columns3 />Compare ({compare.length})</Button>}
          </div>

          {tab === 'accepted' && <div className="pt-4 animate-in fade-in-0 slide-in-from-bottom-2 duration-300 ease-[var(--ease-fluid)]">
            <div className="mb-4"><PricePrivacyBanner /></div>
            {current.sealed && <div className="mb-4"><SealedManagerPanel requestId={current.id} vendorName={vendorName} /></div>}
            {accepted.length > 0 && <div className="mb-4"><QuoteSummaryCard key={current.id} requestId={current.id} canSelect={!selected && teamCan(data.team_role, 'select')} onSelect={vid => setConfirmSelect(vid)} /></div>}
            <p className="mb-4 flex items-center gap-2 text-sm font-semibold"><span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-success" /></span>{accepted.length} {accepted.length === 1 ? 'vendor' : 'vendors'} accepted</p>
            {accepted.length === 0 ? <EmptyState title="No vendors have accepted yet">Accepted vendors will appear here.</EmptyState> :
              <div className="grid-tiles [--tile-min:19rem]">{accepted.map(r => <AcceptedCard key={r.id} res={r} name={vendorName(r.vendor_id)} distance={distance(r.vendor_id, current)} rating={vendorRating(data.invoices, r.vendor_id)}
                chosen={current.selected_vendor_id === r.vendor_id} canSelect={!selected && teamCan(data.team_role, 'select')} comparing={compare.includes(r.vendor_id)}
                onCompare={() => toggleCompare(r.vendor_id)} onChat={() => setChatWith(r.vendor_id)} onSelect={() => setConfirmSelect(r.vendor_id)} />)}</div>}
          </div>}

          {tab === 'rejected' && <div className="space-y-3 pt-4 animate-in fade-in-0 slide-in-from-bottom-2 duration-300 ease-[var(--ease-fluid)]">
            <p className="text-sm font-medium">{rejectSummary(rejected)}</p>
            {rejected.map(r => <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm"><Tag tone="danger">{rejectLabel(r.reject_reason ?? 'other')}</Tag><span className="text-muted-foreground">{r.note || 'No note'}</span></div>)}
          </div>}
        </div>
      </div>}
      </>} />

    {current && <CompareDialog open={compareOpen} onClose={() => setCompareOpen(false)} rows={accepted.filter(r => compare.includes(r.vendor_id))}
      summary={compareOpen ? <QuoteSummaryCard requestId={current.id} onlyVendors={compare} canSelect={!selected && teamCan(data.team_role, 'select')} onSelect={vid => { setCompareOpen(false); setConfirmSelect(vid); }} /> : null}
      name={vendorName} distance={vid => distance(vid, current)} rating={vid => vendorRating(data.invoices, vid)} />}
    <ChatDialog vendorId={chatWith} name={chatWith ? vendorName(chatWith) : ''} me={data.profile.id} messages={data.messages} onClose={() => setChatWith(null)} />
    <AlertDialog open={!!confirmSelect} onOpenChange={o => { if (!o) setConfirmSelect(null); }}>
      <AlertDialogContent>
        <AlertDialogTitle>Select {confirmSelect ? vendorName(confirmSelect) : ''}?</AlertDialogTitle>
        <AlertDialogDescription>You can pick only one vendor for this request. Other vendors will see the request as closed.</AlertDialogDescription>
        <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => { if (current && confirmSelect) run(() => selectVendor({ data: { request_id: current.id, vendor_id: confirmSelect } }), 'Vendor selected. They can now send an invoice.'); setConfirmSelect(null); }}>Select vendor</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}

function Rating({ value }: { value: number | null }) {
  return value == null ? <Tag>New</Tag> : <span className="inline-flex items-center gap-1 text-sm font-semibold"><Star className="h-4 w-4 fill-warning text-warning" />{value.toFixed(1)}</span>;
}

function AcceptedCard({ res, name, distance, rating, chosen, canSelect, comparing, onCompare, onChat, onSelect }: {
  res: VendorResponse; name: string; distance: number | null; rating: number | null; chosen: boolean; canSelect: boolean; comparing: boolean;
  onCompare: () => void; onChat: () => void; onSelect: () => void;
}) {
  return <article className={`flex flex-col rounded-xl border bg-card p-5 ${chosen ? 'border-success ring-2 ring-success/30' : 'border-border'}`}>
    <div className="flex items-start justify-between gap-3"><div><p className="font-bold">{name}</p><p className="text-sm text-muted-foreground">{km(distance)}</p></div><Rating value={rating} /></div>
    <div className="mt-2"><TrustScoreBadge subjectId={res.vendor_id} kind="vendor" /></div>
    <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
      <div><dt className="text-xs text-muted-foreground">Price range</dt><dd className="font-medium">{res.price_range || '—'}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Delivery time</dt><dd className="font-medium">{res.delivery_eta || '—'}</dd></div>
      <div className="col-span-2"><dt className="text-xs text-muted-foreground">Brands</dt><dd className="font-medium">{res.brands?.length ? res.brands.join(', ') : '—'}</dd></div>
    </dl>
    <div className="mt-3 flex flex-wrap gap-1.5">{(res.reasons ?? []).map(k => <Tag key={k} tone="success">{k === 'nearby' ? `Nearby · ${km(distance)}` : k === 'free_delivery' && res.free_delivery_above ? `Free delivery above ${money(res.free_delivery_above)}` : acceptLabel(k)}</Tag>)}</div>
    {res.message && <p className="mt-3 rounded-lg bg-secondary/50 px-3 py-2 text-sm">“{res.message}”</p>}
    {res.alternatives?.length ? <div className="mt-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm"><p className="text-xs font-semibold">Suggested alternatives</p><ul className="mt-1 space-y-0.5">{res.alternatives.map(a => <li key={a.item}><span className="text-muted-foreground">{a.item}:</span> {a.suggestion}</li>)}</ul></div> : null}
    <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
      <label className="mr-auto inline-flex items-center gap-2 text-sm"><input type="checkbox" checked={comparing} onChange={onCompare} className="h-4 w-4 accent-primary" />Compare</label>
      <Button size="sm" variant="outline" onClick={onChat}><MessageSquare />Chat</Button>
      {chosen ? <Tag tone="success"><CheckCircle2 className="mr-1 h-3.5 w-3.5" />Selected</Tag> : canSelect && <Button size="sm" onClick={onSelect}>Select vendor</Button>}
    </div>
  </article>;
}

function CompareDialog({ open, onClose, rows, name, distance, rating, summary }: { open: boolean; onClose: () => void; rows: VendorResponse[]; name: (id: string) => string; distance: (id: string) => number | null; rating: (id: string) => number | null; summary?: React.ReactNode }) {
  const fields: [string, (r: VendorResponse) => React.ReactNode][] = [
    ['Distance', r => km(distance(r.vendor_id))], ['Rating', r => <Rating value={rating(r.vendor_id)} />], ['Price range', r => r.price_range || '—'],
    ['Delivery time', r => r.delivery_eta || '—'], ['Brands', r => r.brands?.join(', ') || '—'],
    ['Free delivery above', r => r.free_delivery_above ? money(r.free_delivery_above) : '—'], ['Reasons', r => (r.reasons ?? []).map(acceptLabel).join(', ')], ['Message', r => r.message || '—'],
    ['Suggested alternatives', r => r.alternatives?.length ? <ul className="space-y-0.5">{r.alternatives.map(a => <li key={a.item}><span className="text-muted-foreground">{a.item}:</span> {a.suggestion}</li>)}</ul> : '—'],
  ];
  return <Dialog open={open} onOpenChange={o => { if (!o) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-auto sm:max-w-4xl">
      <DialogTitle>Compare vendors</DialogTitle><DialogDescription>Side by side view of the vendors you ticked.</DialogDescription>
      <PricePrivacyBanner />
      {summary}
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th className="w-36" />{rows.map(r => <th key={r.id} className="px-3 py-2 text-left font-bold">{name(r.vendor_id)}</th>)}</tr></thead>
        <tbody>{fields.map(([label, get]) => <tr key={label} className="border-t border-border align-top"><td className="py-2 pr-3 text-muted-foreground">{label}</td>{rows.map(r => <td key={r.id} className="px-3 py-2">{get(r)}</td>)}</tr>)}</tbody></table></div>
    </DialogContent>
  </Dialog>;
}

function ChatDialog({ vendorId, name, me, messages, onClose }: { vendorId: string | null; name: string; me: string; messages: { id: string; sender_id: string; recipient_id: string; body: string; created_at: string }[]; onClose: () => void }) {
  const { run, busy } = useRun();
  const thread = vendorId ? messages.filter(m => (m.sender_id === me && m.recipient_id === vendorId) || (m.sender_id === vendorId && m.recipient_id === me)).sort((a, b) => a.created_at.localeCompare(b.created_at)) : [];
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!vendorId) return; const form = e.currentTarget; const body = String(new FormData(form).get('body') ?? '').trim(); if (!body) return;
    if (await run(() => sendMessage({ data: { recipient_id: vendorId, body } }), 'Message sent.')) form.reset();
  }
  return <Dialog open={!!vendorId} onOpenChange={o => { if (!o) onClose(); }}>
    <DialogContent className="sm:max-w-md">
      <DialogTitle>Chat with {name}</DialogTitle><DialogDescription>Full history is in Messages.</DialogDescription>
      <div className="max-h-72 space-y-2 overflow-y-auto rounded-lg bg-secondary/40 p-3">{thread.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No messages yet.</p> :
        thread.map(m => <p key={m.id} className={`max-w-[80%] rounded-lg px-3 py-2 text-sm ${m.sender_id === me ? 'ml-auto bg-primary text-primary-foreground' : 'bg-card'}`}>{m.body}</p>)}</div>
      <form onSubmit={submit} className="flex gap-2"><input name="body" aria-label="Message" enterKeyHint="send" autoComplete="off" className="input-premium py-2" placeholder="Type a message" maxLength={4000} /><Button type="submit" size="icon" disabled={busy} aria-label="Send"><Send /></Button></form>
    </DialogContent>
  </Dialog>;
}

function InvoicePanel({ invoice, vendorName, busy, role, act, rate }: {
  invoice: BusinessInvoice | undefined;
  vendorName: string; busy: boolean; role: TeamRole; act: (a: 'approve' | 'reject' | 'deliver', msg: string) => unknown; rate: (n: number) => unknown;
}) {
  const stepUp = useStepUp();
  const payments = usePayments();
  const { t } = useT();
  const [checkout, setCheckout] = useState(false);
  if (!invoice) return <div className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">Waiting for {vendorName} to send the invoice.</div>;
  const b = invoice.lines?.length ? invoiceBreakdown(invoice.lines, invoice.delivery_charge, invoice.gst_percent ?? 0) : null;
  const paid = ['approved', 'dispatched', 'delivered'].includes(invoice.status);
  const payment = paymentFor(payments, invoice.id);
  const waitingUpi = payment?.status === 'pending_verification';
  const canApprove = teamCan(role, 'approve'), canPay = teamCan(role, 'pay');
  return <div className="space-y-4 rounded-xl border border-border bg-card p-6">
    <PricePrivacyBanner />
    <div className="flex items-start justify-between gap-3"><div><h3 className="font-bold">Invoice from {vendorName}</h3><p className="text-sm text-muted-foreground">Sent {shortDate(invoice.created_at)}{invoice.delivery_estimate ? ` · Delivery ${invoice.delivery_estimate}` : ''}</p></div><StatusBadge value={invoice.status} /></div>
    {invoice.lines?.length ? <table className="mt-4 w-full text-sm"><tbody>{invoice.lines.map(l => <tr key={l.name} className="border-t border-border"><td className="py-2">{l.name}</td><td className="text-muted-foreground">{l.quantity} {l.unit} × {money(l.unit_price)}</td><td className="text-right">{money(l.quantity * l.unit_price)}</td></tr>)}</tbody></table> : null}
    <dl className="mt-3 space-y-1 text-sm">
      {b && <><div className="flex justify-between"><dt className="text-muted-foreground">Subtotal</dt><dd>{money(b.subtotal)}</dd></div><div className="flex justify-between"><dt className="text-muted-foreground">GST ({invoice.gst_percent}%)</dt><dd>{money(b.gst)}</dd></div></>}
      <div className="flex justify-between"><dt className="text-muted-foreground">Delivery charge</dt><dd>{money(invoice.delivery_charge)}</dd></div>
      <div className="flex justify-between border-t border-border pt-2 text-base font-bold"><dt>Total</dt><dd>{money(invoiceSum(invoice))}</dd></div>
    </dl>
    {invoice.note && <p className="mt-3 text-sm"><span className="text-muted-foreground">Note: </span>{invoice.note}</p>}
    <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
      {invoice.status === 'pending' && waitingUpi && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Clock className="h-4 w-4 text-warning" />{t('payment.waitingUpi', { ref: payment?.upi_reference ? `(${payment.upi_reference}) ` : '' })}</p>}
      {invoice.status === 'pending' && !waitingUpi && (canApprove || canPay) && <>
        {canApprove && <Button variant="outline" disabled={busy} onClick={() => act('reject', 'Invoice rejected.')}>Reject</Button>}
        {canApprove && <Button variant="outline" disabled={busy} onClick={async () => { if (await stepUp('Approve invoice')) act('approve', 'Invoice approved (cash on delivery).'); }}>{t('checkout.codButton')}</Button>}
        {canPay && <Button disabled={busy} onClick={() => setCheckout(true)}><Lock />{t('checkout.lockButton')}</Button>}
      </>}
      {invoice.status === 'pending' && !canApprove && !canPay && <p className="text-sm text-muted-foreground">{notAllowed(role)}</p>}
      {invoice.status === 'pending' && payment?.status === 'failed' && <p className="w-full text-right text-xs text-destructive">{t('payment.failed')}{payment.failure_reason ? `: ${payment.failure_reason}` : ''}.</p>}
      {invoice.status === 'approved' && (payment?.status === 'captured'
        ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Lock className="h-4 w-4 text-success" />{t('payment.locked', { amount: formatPaise(payment.amount_paise), provider: providerLabel(payment.provider) })}</p>
        : <p className="text-sm text-muted-foreground">Approved — the vendor will assign a delivery partner.</p>)}
      {invoice.status === 'rejected' && <p className="text-sm text-muted-foreground">You rejected this invoice. The vendor can send a new one.</p>}
      {invoice.status === 'dispatched' && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Truck className="h-4 w-4 text-primary" />On the way. The partner marks it delivered after you give the delivery code.</p>}
      {invoice.status === 'delivered' && <div className="flex items-center gap-2"><span className="text-sm text-muted-foreground">{invoice.rating ? 'Your rating' : 'Rate this vendor'}</span>{[1, 2, 3, 4, 5].map(n => <button type="button" key={n} aria-label={`${n} stars`} disabled={busy} onClick={() => rate(n)}><Star className={`h-5 w-5 ${(invoice.rating ?? 0) >= n ? 'fill-warning text-warning' : 'text-muted-foreground'}`} /></button>)}</div>}
    </div>
    <FairPriceIndicator invoiceId={invoice.id} />
    <PriceCommitmentCard invoiceId={invoice.id} commitment={invoice.price_commitment} />
    {paid && <><EscrowTimeline invoiceId={invoice.id} /><LedgerRecordCard kind="invoice_approved" refId={invoice.id} /></>}
    <CheckoutModal invoice={invoice} vendorName={vendorName} open={checkout} onOpenChange={setCheckout} />
  </div>;
}
