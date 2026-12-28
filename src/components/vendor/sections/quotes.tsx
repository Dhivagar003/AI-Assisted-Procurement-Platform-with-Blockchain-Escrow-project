import { useRef, useState } from 'react';
import { SlidingIndicator } from '@/components/motion/sliding-indicator';
import { useEnterOnChange } from '@/lib/motion';
import { StackTable } from '@/components/portal/stack-table';
import { FileText } from 'lucide-react';
import type { VendorData, VendorGo } from '@/components/vendor-workspace';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Empty, PageTitle, inr, shortDate } from '@/components/portal/format';
import { Tag } from '@/components/vendor/shared';
import { acceptLabel, invoiceBreakdown, invoiceSum, rejectLabel } from '@/lib/response-rules';
import type { BusinessInvoice } from '@/lib/types';
import { PricePrivacyBanner } from '@/components/trust/kit';
import { EscrowChip, EscrowTimeline, LedgerRecordCard, PriceCommitmentCard } from '@/components/ledger/ledger';

type Filter = 'all' | 'waiting' | 'selected' | 'invoiced' | 'closed';

export function VendorQuotes({ data, go }: { data: VendorData; go: VendorGo }) {
  const me = data.profile.id;
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<BusinessInvoice | null>(null);
  const table = useRef<HTMLDivElement>(null);
  useEnterOnChange(table, filter);
  const rows = data.responses.filter(r => r.vendor_id === me).map(res => {
    const req = data.requests.find(r => r.id === res.request_id);
    const inv = data.invoices.filter(i => i.request_id === res.request_id && i.vendor_id === me).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    const state: Exclude<Filter, 'all'> = res.status === 'rejected' || (req?.status === 'vendor_selected' && req.selected_vendor_id !== me) ? 'closed' : inv ? 'invoiced' : req?.selected_vendor_id === me ? 'selected' : 'waiting';
    return { res, req, inv, state };
  }).sort((a, b) => b.res.created_at.localeCompare(a.res.created_at));
  const shown = rows.filter(r => filter === 'all' || r.state === filter);
  const labels: Record<Filter, string> = { all: 'All', waiting: 'Awaiting manager', selected: 'Selected', invoiced: 'Invoiced', closed: 'Closed' };
  return <div>
    <PageTitle title="Quotes and invoices" subtitle="Every request you answered and every invoice you sent." />
    <div className="mb-4"><PricePrivacyBanner /></div>
    {rows.length === 0 ? <Empty icon={FileText} title="No quotes yet" action={<Button onClick={() => go('requests')}>Open incoming requests</Button>}>Accept a request to send a quote. Invoices appear here after a manager selects you.</Empty> : <>
      <div role="group" aria-label="Filter quotes" className="has-indicator snap-row mb-4"><SlidingIndicator selector='[aria-pressed="true"]' className="segment-pill" />{(Object.keys(labels) as Filter[]).map(f => <Button key={f} size="sm" aria-pressed={filter === f} variant={filter === f ? 'secondary' : 'ghost'} onClick={() => setFilter(f)}>{labels[f]} <span className="text-xs text-muted-foreground">{f === 'all' ? rows.length : rows.filter(r => r.state === f).length}</span></Button>)}</div>
      <div ref={table}><StackTable className="rounded-xl border border-border bg-card"><table className="w-full text-sm">
        <thead className="border-b border-border text-left text-muted-foreground"><tr>{['Request', 'Your answer', 'Status', 'Invoice', 'Payment hold', 'Date', ''].map(h => <th key={h} className="p-3 font-medium">{h}</th>)}</tr></thead>
        <tbody>{shown.map(({ res, req, inv, state }) => <tr key={res.id} className="border-b border-border last:border-0">
          <td className="p-3"><p className="font-medium">{req?.title ?? 'Request'}</p><p className="text-xs text-muted-foreground">{req?.company_name}</p></td>
          <td className="max-w-56 p-3 text-xs text-muted-foreground">{res.status === 'accepted' ? (res.reasons ?? []).map(acceptLabel).join(' · ') || 'Accepted' : `Rejected: ${rejectLabel(res.reject_reason ?? 'other')}`}</td>
          <td className="p-3"><Tag tone={state === 'closed' ? 'default' : state === 'selected' || state === 'invoiced' ? 'success' : 'warning'}>{labels[state]}</Tag></td>
          <td className="p-3">{inv ? <span><b>{inr(invoiceSum(inv))}</b> <span className="text-xs capitalize text-muted-foreground">· {inv.status}</span></span> : '—'}</td>
          <td className="p-3">{inv ? <EscrowChip invoiceId={inv.id} /> : '—'}</td>
          <td className="p-3 text-muted-foreground">{shortDate(res.created_at)}</td>
          <td className="p-3 text-right">{inv ? <Button size="sm" variant="outline" onClick={() => setOpen(inv)}>View</Button> : state === 'selected' ? <Button size="sm" onClick={() => go('requests')}>Create invoice</Button> : null}</td>
        </tr>)}</tbody>
      </table></StackTable></div>
    </>}
    <Dialog open={!!open} onOpenChange={o => !o && setOpen(null)}><DialogContent className="sm:max-w-lg">
      <DialogTitle>Invoice INV-{open?.id.slice(0, 8).toUpperCase()}</DialogTitle><DialogDescription>{open ? `${shortDate(open.created_at)} · ${open.status}` : ''}</DialogDescription>
      {open && (() => { const b = invoiceBreakdown(open.lines ?? [], open.delivery_charge, open.gst_percent ?? 0); return <div className="space-y-3 text-sm">
        <table className="w-full"><tbody>{(open.lines ?? []).map(l => <tr key={l.name} className="border-b border-border"><td className="py-2">{l.name}</td><td className="text-muted-foreground">{l.quantity} {l.unit} × {inr(l.unit_price)}</td><td className="text-right">{inr(l.quantity * l.unit_price)}</td></tr>)}</tbody></table>
        <dl className="space-y-1">{[['Subtotal', b.subtotal], [`GST (${open.gst_percent ?? 0}%)`, b.gst], ['Delivery charge', b.delivery]].map(([l, v]) => <div key={l as string} className="flex justify-between"><dt className="text-muted-foreground">{l}</dt><dd>{inr(v as number)}</dd></div>)}<div className="flex justify-between border-t border-border pt-2 text-base font-bold"><dt>Total</dt><dd>{inr(invoiceSum(open))}</dd></div></dl>
        {open.delivery_estimate && <p className="text-muted-foreground">Delivery estimate: {open.delivery_estimate}</p>}{open.note && <p className="text-muted-foreground">Note: {open.note}</p>}
        <PricePrivacyBanner />
        <EscrowTimeline invoiceId={open.id} canAct={false} />
        <PriceCommitmentCard invoiceId={open.id} commitment={open.price_commitment} />
        {['approved', 'dispatched', 'delivered'].includes(open.status) && <LedgerRecordCard kind="invoice_approved" refId={open.id} />}
      </div>; })()}
    </DialogContent></Dialog>
  </div>;
}
