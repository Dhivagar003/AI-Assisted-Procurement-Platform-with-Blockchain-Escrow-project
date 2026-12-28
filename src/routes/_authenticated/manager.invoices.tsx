import {TripBoard} from "@/components/payment/trip-board";
import { useState } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpDown, Download, FileText, Search } from 'lucide-react';
import { sourcingQuery } from '@/lib/sourcing-query';
import { invoiceBreakdown } from '@/lib/response-rules';
import { StatusBadge } from '@/components/app/manager-ui';
import { Empty, PageTitle, inr, shortDate } from '@/components/portal/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StackTable } from '@/components/portal/stack-table';
import type { BusinessInvoice } from '@/lib/types';
import { pageHead } from '@/lib/page-head';
import { PricePrivacyBanner } from '@/components/trust/kit';
import { z } from 'zod';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { Lock } from 'lucide-react';
import { CheckoutModal } from '@/components/payment/checkout-modal';
import { paymentFor, providerLabel, usePayments } from '@/lib/payments';
import { formatPaise } from '@/lib/money';
import { teamCan } from '@/lib/team-rules';

export const Route = createFileRoute('/_authenticated/manager/invoices')({
  // `payment` / `payment_error` arrive when Pine Labs sends the buyer back after checkout.
  validateSearch: z.object({ tracking:z.literal('trips').optional(),payment: z.string().uuid().optional(), payment_error: z.string().max(40).optional() }),
  head: () => pageHead('Invoices', 'Invoice history, escrow payments and downloadable PDF copies.'),
  component: Invoices,
});

const RETURN_ERRORS: Record<string, string> = {
  signature: 'The payment result could not be verified, so nothing was changed. If money left your account it will be matched automatically.',
  unknown: 'This payment was not recognised. Nothing was changed.',
  unreadable: 'The payment result could not be read. Nothing was changed.',
  server: 'The payment is being confirmed. Check this invoice again in a minute.',
};

const linesOf = (i: BusinessInvoice) => i.lines?.length ? i.lines : [{ name: i.item, quantity: i.quantity, unit: 'pcs', unit_price: i.unit_price }];
export const breakdownOf = (i: BusinessInvoice) => invoiceBreakdown(linesOf(i), i.delivery_charge, i.gst_percent ?? 0);
export const invoiceNo = (i: BusinessInvoice) => `INV-${i.id.slice(0, 6).toUpperCase()}`;

type SortKey = 'date' | 'vendor' | 'total';

function Invoices() {
  const { data } = useSuspenseQuery(sourcingQuery);
  const search = Route.useSearch(); const navigate = Route.useNavigate();
  const payments = usePayments();
  const [checkoutFor, setCheckoutFor] = useState<string | null>(null);
  const resumePayment = search.payment ?? null;
  const resumeInvoice = resumePayment ? payments.find(p => p.id === resumePayment)?.invoice_id ?? null : null;
  useEffect(() => {
    if (!search.payment_error) return;
    toast.error(RETURN_ERRORS[search.payment_error] ?? 'The payment did not complete.');
    void navigate({ search: {}, replace: true });
  }, [search.payment_error, navigate]);
  const [status, setStatus] = useState('all');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'date', dir: 'desc' });
  const vendorName = (id: string) => { const v = data.partners.find(p => p.id === id); return v ? v.business_name || v.display_name : 'Vendor'; };
  const mine = data.invoices.filter(i => i.manager_id === data.tenant_id);
  const filtered = mine.filter(i => (status === 'all' || i.status === status) && `${invoiceNo(i)} ${vendorName(i.vendor_id)} ${i.item}`.toLowerCase().includes(q.toLowerCase()));
  const val = (i: BusinessInvoice) => sort.key === 'date' ? i.created_at : sort.key === 'vendor' ? vendorName(i.vendor_id).toLowerCase() : breakdownOf(i).total;
  const shown = [...filtered].sort((a, b) => { const x = val(a), y = val(b); const c = x < y ? -1 : x > y ? 1 : 0; return sort.dir === 'asc' ? c : -c; });
  const open = mine.find(i => i.id === openId) ?? null;
  const toggleSort = (key: SortKey) => setSort(s => s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'vendor' ? 'asc' : 'desc' });
  const ariaSort = (key: SortKey) => sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
  const sortHead = (k: SortKey, label: string, num = false) => <th key={k} aria-sort={ariaSort(k)} data-label={label} className={`p-3 font-medium ${num ? 'num' : ''}`}>
    <button type="button" onClick={() => toggleSort(k)} className={`inline-flex items-center gap-1 rounded-md hover:text-foreground ${num ? 'flex-row-reverse' : ''}`}>{label}{sort.key === k ? (sort.dir === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />) : <ArrowUpDown className="h-3.5 w-3.5 opacity-50" />}</button></th>;
  const select = (i: BusinessInvoice) => { setOpenId(i.id); requestAnimationFrame(() => document.getElementById('invoice-detail')?.scrollIntoView({ block: 'nearest' })); };

  const list = <>
    <div className="mb-4"><PricePrivacyBanner /></div>
    <div className="mb-4 flex flex-wrap items-center gap-2"><div className="relative min-w-0 flex-[1_1_14rem]"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input type="search" enterKeyHint="search" aria-label="Search invoices" className="pl-9" placeholder="Search invoice, vendor or item" value={q} onChange={e => setQ(e.target.value)} /></div>
      <select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)} className="h-9 flex-[0_1_auto] rounded-md border border-input bg-background px-3 text-sm">{['all', 'pending', 'approved', 'dispatched', 'delivered', 'rejected'].map(s => <option key={s} value={s}>{s === 'all' ? 'All statuses' : s[0]!.toUpperCase() + s.slice(1)}</option>)}</select></div>
    <StackTable className="rounded-xl border border-border bg-card"><table className="w-full text-sm"><caption className="sr-only">Invoices. Select a row to preview it.</caption>
      <thead className="border-b border-border text-left text-muted-foreground"><tr><th className="p-3 font-medium">Invoice</th>{sortHead('date', 'Date')}{sortHead('vendor', 'Vendor')}<th className="p-3 font-medium">Items</th>{sortHead('total', 'Total', true)}<th className="p-3 font-medium">Status</th><th className="p-3 font-medium" data-label=""><span className="sr-only">Actions</span></th></tr></thead>
      <tbody>{shown.map(i => <tr key={i.id} tabIndex={0} aria-selected={open?.id === i.id} onClick={e => { if (!(e.target as HTMLElement).closest('a,button')) select(i); }} onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); select(i); } }}
        className={`cursor-pointer border-b border-border last:border-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${open?.id === i.id ? 'bg-secondary/60' : ''}`}>
        <td className="p-3 font-medium"><Link to="/manager/requests" search={{ id: i.request_id }} className="text-primary hover:underline">{invoiceNo(i)}</Link></td><td className="p-3">{shortDate(i.created_at)}</td><td className="p-3">{vendorName(i.vendor_id)}</td><td className="max-w-56 truncate p-3 text-muted-foreground">{linesOf(i).map(l => l.name).join(', ')}</td><td className="num p-3 font-semibold">{inr(breakdownOf(i).total)}</td><td className="p-3"><StatusBadge value={i.status} /></td>
        <td className="p-3 text-right" data-primary-action><Button size="sm" variant="outline" onClick={() => select(i)} aria-label={`Open ${invoiceNo(i)}`}><FileText />View PDF</Button></td></tr>)}</tbody></table></StackTable>
    {shown.length === 0 && <p className="mt-3 text-sm text-muted-foreground">No invoices match these filters.</p>}
  </>;

  const detail = open ? <section id="invoice-detail" tabIndex={-1} aria-label={`Invoice ${invoiceNo(open)}`} className="print-only-sheet rounded-xl border border-border bg-card p-[clamp(1rem,3cqi,1.5rem)]">
    <InvoiceSheet i={open} vendor={vendorName(open.vendor_id)} manager={data.profile.business_name || data.profile.display_name} address={data.requests.find(r => r.id === open.request_id)?.delivery_address ?? ''} />
    <PaymentLine invoice={open} />
    <div className="no-print form-actionbar mt-5 flex flex-wrap justify-end gap-2"><Button variant="outline" onClick={() => setOpenId(null)}>Close</Button>
      {open.status === 'pending' && teamCan(data.team_role, 'pay') && paymentFor(payments, open.id)?.status !== 'pending_verification' && <Button variant="outline" onClick={() => setCheckoutFor(open.id)}><Lock />Lock in escrow</Button>}
      <Button onClick={() => window.print()}><Download />Download PDF</Button></div>
  </section> : null;

  const checkoutInvoice = mine.find(i => i.id === (checkoutFor ?? resumeInvoice)) ?? null;
  const checkoutModal = <CheckoutModal invoice={checkoutInvoice} vendorName={checkoutInvoice ? vendorName(checkoutInvoice.vendor_id) : ''}
    open={!!checkoutFor || !!resumePayment} resumePaymentId={checkoutFor ? null : resumePayment}
    onOpenChange={o => { if (!o) { setCheckoutFor(null); if (resumePayment) void navigate({ search: {}, replace: true }); } }} />;

  if(search.tracking && !resumePayment)return <><h1 className="mb-4 text-xl font-semibold">Tracking</h1><TripBoard section="tracking"/></>;
  return <>
    {checkoutModal}
    <TripBoard/>
    <PageTitle title="Invoices" subtitle="Product price, GST and delivery charge shown separately." action={mine.length ? <Button asChild variant="outline"><Link to="/manager/reports">Spend reports</Link></Button> : undefined} />
    {mine.length === 0 ? <Empty icon={FileText} title="No invoices yet" action={<Button asChild><Link to="/manager/new-request">Create a request</Link></Button>}>When you select a vendor, they send an invoice that appears here.</Empty> :
      <div className="@container/inv">
        <div className={`grid gap-6 ${open ? '@4xl/inv:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)]' : ''}`}>
          <div className={`min-w-0 ${open ? 'max-sm:hidden' : ''}`}>{list}</div>
          {open && <div className="order-first min-w-0 @4xl/inv:order-none @4xl/inv:sticky @4xl/inv:top-[calc(var(--shell-header-h)+var(--safe-top)+1rem)] @4xl/inv:self-start">
            <Button variant="ghost" className="mb-3 -ml-2 sm:hidden" onClick={() => setOpenId(null)}><ArrowLeft />All invoices</Button>{detail}</div>}
        </div>
      </div>}
  </>;
}

function PaymentLine({ invoice }: { invoice: BusinessInvoice }) {
  const p = paymentFor(usePayments(), invoice.id);
  if (!p || p.status === 'cancelled') return null;
  const text = p.status === 'captured' ? `${formatPaise(p.amount_paise)} locked in escrow via ${providerLabel(p.provider)}`
    : p.status === 'pending_verification' ? `UPI payment ${p.upi_reference ?? ''} waiting for verification`
    : p.status === 'failed' ? `Payment failed${p.failure_reason ? `: ${p.failure_reason}` : ''}` : 'Checkout started, not paid yet';
  const refund = p.refund_status ? ` · Refund ${p.refund_status.replace('_', ' ')}` : '';
  return <p className="no-print mt-4 flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm"><Lock className="h-4 w-4 shrink-0 text-primary" />{text}{refund}</p>;
}

function InvoiceSheet({ i, vendor, manager, address }: { i: BusinessInvoice; vendor: string; manager: string; address: string }) {
  const b = breakdownOf(i);
  return <article className="space-y-5 text-sm">
    <header className="flex items-start justify-between border-b border-border pb-4"><div><p className="text-2xl font-extrabold tracking-tight text-primary">Invoice</p><p className="text-muted-foreground">{invoiceNo(i)} · {shortDate(i.created_at)}</p></div><StatusBadge value={i.status} /></header>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-4"><div><p className="text-xs uppercase text-muted-foreground">From</p><p className="font-semibold">{vendor}</p></div><div><p className="text-xs uppercase text-muted-foreground">Bill to</p><p className="font-semibold">{manager}</p><p className="text-muted-foreground">{address}</p></div></div>
    <div className="overflow-x-auto"><table className="w-full"><thead className="border-b border-border text-left text-muted-foreground"><tr><th className="py-2 font-medium">Item</th><th className="font-medium">Qty</th><th className="text-right font-medium">Unit price</th><th className="text-right font-medium">Amount</th></tr></thead>
      <tbody>{linesOf(i).map((l, k) => <tr key={k} className="border-b border-border"><td className="py-2">{l.name}</td><td>{l.quantity} {l.unit}</td><td className="text-right tabular-nums">{inr(l.unit_price)}</td><td className="text-right tabular-nums">{inr(l.quantity * l.unit_price)}</td></tr>)}</tbody></table></div>
    <dl className="ml-auto w-full max-w-64 space-y-1 tabular-nums"><div className="flex justify-between"><dt>Subtotal</dt><dd>{inr(b.subtotal)}</dd></div><div className="flex justify-between"><dt>GST ({i.gst_percent ?? 0}%)</dt><dd>{inr(b.gst)}</dd></div><div className="flex justify-between"><dt>Delivery</dt><dd>{inr(b.delivery)}</dd></div><div className="flex justify-between border-t border-border pt-1 text-base font-bold"><dt>Total</dt><dd>{inr(b.total)}</dd></div></dl>
    {(i.delivery_estimate || i.note) && <footer className="border-t border-border pt-3 text-muted-foreground">{i.delivery_estimate && <p>Delivery estimate: {i.delivery_estimate}</p>}{i.note && <p>Note: {i.note}</p>}</footer>}
  </article>;
}
