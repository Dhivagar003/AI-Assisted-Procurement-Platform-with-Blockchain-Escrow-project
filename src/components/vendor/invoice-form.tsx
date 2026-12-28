import { useEffect, useState } from 'react';
import { StackTable } from '@/components/portal/stack-table';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { invoiceBreakdown, itemsOf } from '@/lib/response-rules';
import { issueInvoice } from '@/lib/sourcing-actions';
import type { InventoryItem, InvoiceLine, SourcingRequest } from '@/lib/types';
import { money, useRun } from './shared';
import { Loader2, Sparkles } from 'lucide-react';
import { useFlow } from '@/lib/flow';
import { getAiSettings, suggestInvoice, type InvoiceSuggestion } from '@/services/llm-service';
import { AiApprovalGate } from '@/components/ai/approval-gate';
import { FlowMessage, PricePrivacyBanner, useSvc } from '@/components/trust/kit';
import { useStepUp } from '@/components/security/step-up';

/** Invoice form for the selected vendor, pre-filled with the manager's items and quantities. */
export function InvoiceForm({ request, inventory, vendorId, onClose }: { request: SourcingRequest | null; inventory: InventoryItem[]; vendorId: string; onClose: () => void }) {
  const { run, busy } = useRun();
  const [lines, setLines] = useState<InvoiceLine[]>([]);
  const [delivery, setDelivery] = useState(0);
  const [gst, setGst] = useState(18);
  const [note, setNote] = useState('');
  const [eta, setEta] = useState('');
  const [preview, setPreview] = useState(false);
  const stepUp = useStepUp();
  const helper = useFlow<InvoiceSuggestion>();
  const ai = useSvc(['ai-settings'], getAiSettings);
  const helperOn = ai.data?.features.invoice_helper ?? true;
  useEffect(() => {
    if (!request) return;
    setLines(itemsOf(request).map(i => ({ name: i.name, quantity: i.quantity, unit: i.unit, unit_price: inventory.find(r => r.vendor_id === vendorId && r.item === i.name)?.unit_price ?? 0 })));
    setDelivery(0); setGst(18); setNote(''); setEta(''); setPreview(false); helper.reset();
  }, [request, inventory, vendorId]); // eslint-disable-line react-hooks/exhaustive-deps
  const suggestion = helper.state.status === 'needs_approval' ? helper.state.data : undefined;
  const applySuggestion = (s: InvoiceSuggestion) => {
    setLines(ls => ls.map(l => { const p = s.prices.find(x => x.name === l.name); return p && p.suggested != null ? { ...l, unit_price: p.suggested } : l; }));
    setNote(n => n.trim() ? n : s.note);
    helper.reset();
  };
  const b = invoiceBreakdown(lines, delivery, gst);
  const valid = lines.every(l => l.unit_price > 0) && eta.trim().length > 0;
  const setPrice = (k: number, v: number) => setLines(ls => ls.map((l, n) => n === k ? { ...l, unit_price: v } : l));

  async function send() {
    if (!request || !valid) return;
    if (!(await stepUp('Send invoice'))) return;
    const ok = await run(() => issueInvoice({ data: { p_request_id: request.id, lines, delivery_charge: delivery, gst_percent: gst, note: note.trim(), delivery_estimate: eta.trim() } }), 'Invoice sent to the manager.');
    if (ok) onClose();
  }

  const totals = <dl className="space-y-1 text-sm">
    {[['Items subtotal', b.subtotal], [`GST (${gst}%)`, b.gst], ['Delivery charge', b.delivery]].map(([l, v]) => <div key={l as string} className="flex justify-between"><dt className="text-muted-foreground">{l}</dt><dd>{money(v as number)}</dd></div>)}
    <div className="flex justify-between border-t border-border pt-2 text-base font-bold"><dt>Total</dt><dd>{money(b.total)}</dd></div>
  </dl>;

  return <Dialog open={!!request} onOpenChange={o => { if (!o) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <DialogTitle>{preview ? 'Invoice preview' : 'Create invoice'}</DialogTitle>
      <DialogDescription>{request?.company_name} · {request?.delivery_address}</DialogDescription>
      {preview ? <div className="space-y-4 rounded-lg border border-border p-4">
        <PricePrivacyBanner />
        <table className="w-full text-sm"><thead className="text-left text-muted-foreground"><tr><th className="py-1">Item</th><th>Qty</th><th className="text-right">Unit price</th><th className="text-right">Amount</th></tr></thead>
          <tbody>{lines.map(l => <tr key={l.name} className="border-t border-border"><td className="py-2">{l.name}</td><td>{l.quantity} {l.unit}</td><td className="text-right">{money(l.unit_price)}</td><td className="text-right">{money(l.quantity * l.unit_price)}</td></tr>)}</tbody></table>
        {totals}
        <p className="text-sm"><span className="text-muted-foreground">Delivery estimate: </span>{eta}</p>
        {note && <p className="text-sm"><span className="text-muted-foreground">Note: </span>{note}</p>}
      </div> : <div className="space-y-4">
        <PricePrivacyBanner />
        {helperOn && <div className="space-y-2 rounded-lg border border-primary/25 bg-primary/5 p-3">
          <div className="flex flex-wrap items-center gap-2"><Sparkles className="h-4 w-4 text-primary" /><b className="text-sm">AI invoice helper</b>
            <Button type="button" size="sm" variant="outline" className="ml-auto" disabled={helper.state.status === 'loading' || !request} onClick={() => request && void helper.run(() => suggestInvoice(request.id, ai.data?.language ?? 'en'))}>{helper.state.status === 'loading' ? <><Loader2 className="animate-spin" />Working…</> : 'Suggest prices'}</Button></div>
          <p className="text-xs text-muted-foreground">Fills prices from your catalog (or the usual market price) and a standard note. Nothing changes until you approve.</p>
          <FlowMessage state={helper.state} onRetry={() => request && void helper.run(() => suggestInvoice(request.id, ai.data?.language ?? 'en'))} />
          {suggestion && <AiApprovalGate feature="invoice_helper" summary={`Suggested prices for ${suggestion.prices.length} item${suggestion.prices.length === 1 ? '' : 's'}`} detail={suggestion.prices.map(p => `${p.name}: ${p.suggested != null ? money(p.suggested) : 'no price'}`).join('; ')}
            approveLabel="Use these prices" onApprove={() => applySuggestion(suggestion)} onReject={() => helper.reset()}>
            <ul className="space-y-1 text-sm">{suggestion.prices.map(p => <li key={p.name} className="flex flex-wrap justify-between gap-2"><span>{p.name}</span><span><b>{p.suggested != null ? money(p.suggested) : '—'}</b> <span className="text-xs text-muted-foreground">· {p.basis}</span></span></li>)}</ul>
            <p className="rounded-md bg-card p-2 text-xs text-muted-foreground">Note: {suggestion.note}</p>
            <p className="text-[11px] text-muted-foreground">Note written by {suggestion.source}.</p>
          </AiApprovalGate>}
        </div>}
        <StackTable><table className="w-full min-w-[480px] text-sm"><thead className="text-left text-muted-foreground"><tr><th className="py-1">Item</th><th>Qty</th><th>Unit price (₹)</th><th className="text-right">Amount</th></tr></thead>
          <tbody>{lines.map((l, k) => <tr key={l.name} className="border-t border-border"><td className="py-2 pr-2 font-medium">{l.name}</td><td className="pr-2">{l.quantity} {l.unit}</td>
            <td className="pr-2"><input aria-label={`Unit price for ${l.name}`} type="number" inputMode="decimal" min={0} className="input-premium w-32 py-1.5" value={l.unit_price || ''} onChange={e => setPrice(k, Number(e.target.value))} /></td>
            <td className="text-right">{money(l.quantity * l.unit_price)}</td></tr>)}</tbody></table></StackTable>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm"><span className="mb-1 block font-medium">Delivery charge (₹)</span><input type="number" inputMode="decimal" min={0} className="input-premium py-2" value={delivery || ''} onChange={e => setDelivery(Number(e.target.value))} /></label>
          <label className="text-sm"><span className="mb-1 block font-medium">GST (%)</span><select className="input-premium py-2" value={gst} onChange={e => setGst(Number(e.target.value))}>{[0, 3, 5, 12, 18, 28].map(g => <option key={g} value={g}>{g}%</option>)}</select></label>
          <label className="text-sm"><span className="mb-1 block font-medium">Delivery estimate</span><input className="input-premium py-2" placeholder="e.g. 2 days" value={eta} onChange={e => setEta(e.target.value)} /></label>
        </div>
        <label className="block text-sm"><span className="mb-1 block font-medium">Note (optional)</span><textarea className="input-premium min-h-16" maxLength={1000} value={note} onChange={e => setNote(e.target.value)} /></label>
        <div className="rounded-lg bg-secondary/50 p-4">{totals}</div>
        {!valid && <p className="text-xs text-muted-foreground">Enter a unit price for every item and a delivery estimate.</p>}
      </div>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => setPreview(!preview)}>{preview ? 'Edit' : 'Preview'}</Button>
        <Button onClick={send} disabled={busy || !valid}>Send invoice</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
