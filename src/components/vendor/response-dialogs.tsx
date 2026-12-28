import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { acceptReasons, itemsOf, rejectReasons } from '@/lib/response-rules';
import { OpenToSuggestionsChip } from '@/components/custom-item/item-details';
import { respondToRequest } from '@/lib/sourcing-actions';
import type { SourcingRequest } from '@/lib/types';
import { km, useRun } from './shared';
import { useAccount } from '@/components/session-provider';
import { useLocalList } from '@/lib/delivery/ui-state';
import { applyQuoteTemplate, vendorKeys, type QuoteTemplate } from '@/lib/vendor-extras';
import { PricePrivacyBanner } from '@/components/trust/kit';

const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm transition ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:border-primary'}`;

export function AcceptDialog({ request, distance, preset, brands: suggested, priceRange, onClose }: {
  request: SourcingRequest | null; distance: number | null; preset: string | null; brands: string[]; priceRange: string; onClose: () => void;
}) {
  const { run, busy } = useRun();
  const account = useAccount();
  const [templates] = useLocalList<QuoteTemplate>(vendorKeys.templates(account?.id ?? 'none'));
  const [reasons, setReasons] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [brands, setBrands] = useState<string[]>([]);
  const [brandText, setBrandText] = useState('');
  const [eta, setEta] = useState('Same day');
  const [freeAbove, setFreeAbove] = useState('');
  const [error, setError] = useState('');
  const [alts, setAlts] = useState<Record<string, string>>({});
  const openLines = request ? itemsOf(request).filter(i => i.open_to_suggestions) : [];
  useEffect(() => {
    if (!request) return;
    setAlts({}); setReasons(preset ? [preset] : []); setMessage(''); setBrands(suggested); setBrandText(''); setEta('Same day'); setFreeAbove(''); setError('');
  }, [request, preset, suggested]);
  const has = (k: string) => reasons.includes(k);
  const toggle = (k: string) => setReasons(r => r.includes(k) ? r.filter(x => x !== k) : [...r, k]);
  function addBrand() { const b = brandText.trim(); if (b && !brands.includes(b)) setBrands([...brands, b]); setBrandText(''); }

  async function submit() {
    if (!request) return;
    if (!reasons.length) { setError('Pick at least one reason.'); return; }
    const ok = await run(() => respondToRequest({ data: {
      request_id: request.id, status: 'accepted', reasons, message: message.trim(),
      brands: has('multiple_brands') ? brands : [], delivery_eta: has('fast_delivery') ? eta : '',
      free_delivery_above: has('free_delivery') && freeAbove ? Number(freeAbove) : null, price_range: request?.sealed ? undefined : priceRange,
      ...(openLines.length ? { alternatives: openLines.flatMap(i => alts[i.name]?.trim() ? [{ item: i.name, suggestion: alts[i.name]!.trim() }] : []) } : {}),
    } }), 'Request accepted. The manager can now see your offer.');
    if (ok) onClose();
  }

  return <Dialog open={!!request} onOpenChange={o => { if (!o) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogTitle>Accept request</DialogTitle>
      <DialogDescription>Tell the manager why they should pick you. Pick one or more.</DialogDescription>
      <PricePrivacyBanner />
      {templates.length > 0 && <label className="block text-sm"><span className="mb-1 block font-medium">Use a quote template</span>
        <select className="input-premium py-2" defaultValue="" onChange={e => { const t = templates.find(x => x.id === e.target.value); if (!t) return; const a = applyQuoteTemplate(t); setReasons(a.reasons); setMessage(a.message); if (a.delivery_eta) setEta(a.delivery_eta); }}>
          <option value="">Choose…</option>{templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
      <div className="flex flex-wrap gap-2">{acceptReasons.map(r => <button type="button" key={r.key} className={chip(has(r.key))} onClick={() => toggle(r.key)} aria-pressed={has(r.key)}>
        {r.key === 'nearby' ? `Nearby · ${km(distance)}` : r.label}</button>)}</div>

      {has('multiple_brands') && <div className="space-y-2 rounded-lg border border-border bg-secondary/40 p-3">
        <p className="text-sm font-medium">Brand showcase</p>
        <div className="flex flex-wrap gap-2">{brands.map(b => <span key={b} className="inline-flex items-center gap-1 rounded-md bg-card px-2 py-1 text-sm">{b}<button type="button" aria-label={`Remove ${b}`} onClick={() => setBrands(brands.filter(x => x !== b))}><X className="h-3 w-3" /></button></span>)}</div>
        <div className="flex gap-2"><input className="input-premium py-2" placeholder="Add a brand" value={brandText} onChange={e => setBrandText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addBrand(); } }} /><Button type="button" variant="outline" onClick={addBrand}>Add</Button></div>
      </div>}
      {has('fast_delivery') && <label className="block text-sm"><span className="mb-1 block font-medium">Estimated delivery time</span>
        <select className="input-premium py-2" value={eta} onChange={e => setEta(e.target.value)}>{[...new Set(['Same day', '1 day', '2 days', '3 days', 'Within a week', eta])].map(o => <option key={o}>{o}</option>)}</select></label>}
      {has('free_delivery') && <label className="block text-sm"><span className="mb-1 block font-medium">Free delivery above (₹, optional)</span>
        <input type="number" inputMode="decimal" min={0} className="input-premium py-2" placeholder="e.g. 5000" value={freeAbove} onChange={e => setFreeAbove(e.target.value)} /></label>}

      {openLines.length > 0 && <div className="space-y-3 rounded-lg border border-warning/40 bg-warning/5 p-3">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">The manager is open to suggestions <OpenToSuggestionsChip /></p>
        {openLines.map((i, k) => <label key={`${i.name}-${k}`} className="block text-sm"><span className="mb-1 block">Suggest alternative for <b>{i.name}</b> <span className="text-muted-foreground">(optional)</span></span>
          <input className="input-premium py-2" maxLength={300} placeholder="e.g. We have a 10 mm brass version, same finish" value={alts[i.name] ?? ''} onChange={e => setAlts({ ...alts, [i.name]: e.target.value })} /></label>)}
      </div>}
      <label className="block text-sm"><span className="mb-1 block font-medium">Short message</span>
        <textarea className="input-premium min-h-20" maxLength={500} placeholder="e.g. All items ready to ship today." value={message} onChange={e => setMessage(e.target.value)} /></label>
      {priceRange && !request?.sealed && <p className="text-xs text-muted-foreground">Your price range for these items: {priceRange}</p>}
      {request?.sealed && <p className="text-xs text-muted-foreground">This request uses sealed quotes: your price is sent only through the sealed quote box, never with this answer.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={submit} disabled={busy}>Send acceptance</Button></div>
    </DialogContent>
  </Dialog>;
}

export function RejectDialog({ request, preset, onClose }: { request: SourcingRequest | null; preset: string | null; onClose: () => void }) {
  const { run, busy } = useRun();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => { if (request) { setReason(preset ?? ''); setNote(''); } }, [request, preset]);
  async function submit() {
    if (!request || !reason) return;
    const ok = await run(() => respondToRequest({ data: { request_id: request.id, status: 'rejected', reject_reason: reason, note: note.trim() } }), 'Request declined.');
    if (ok) onClose();
  }
  return <Dialog open={!!request} onOpenChange={o => { if (!o) onClose(); }}>
    <DialogContent className="sm:max-w-md">
      <DialogTitle>Reject request</DialogTitle>
      <DialogDescription>Pick one reason. The manager only sees the reason and your note.</DialogDescription>
      <div role="radiogroup" className="flex flex-wrap gap-2">{rejectReasons.map(r => <button type="button" role="radio" aria-checked={reason === r.key} key={r.key} className={chip(reason === r.key)} onClick={() => setReason(r.key)}>{r.label}</button>)}</div>
      <label className="block text-sm"><span className="mb-1 block font-medium">Note (optional)</span>
        <textarea className="input-premium min-h-16" maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label>
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="destructive" onClick={submit} disabled={busy || !reason}>Send rejection</Button></div>
    </DialogContent>
  </Dialog>;
}
