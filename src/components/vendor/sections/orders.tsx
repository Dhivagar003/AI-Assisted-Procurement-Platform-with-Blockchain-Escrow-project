import {EnableDispatch,useDispatchTick} from "@/components/delivery/auto-dispatch";
import {deliveryDemo} from '@/lib/delivery/registration';
import {useT} from '@/lib/i18n';
import { useMemo, useRef, useState } from 'react';
import { SlidingIndicator } from '@/components/motion/sliding-indicator';
import { useEnterOnChange } from '@/lib/motion';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Bike, Check, KeyRound, MapPin, MessageSquare, Navigation, Send, Star, Truck } from 'lucide-react';
import { toast } from 'sonner';
import type { VendorData, VendorGo } from '@/components/vendor-workspace';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Empty, PageTitle, Panel, inr, shortDate } from '@/components/portal/format';
import { useConfirm } from '@/components/portal/confirm';
import { LiveMap, type LiveMapPin } from '@/components/live-map';
import { StageTracker, LiveBadge } from '@/components/delivery/ui';
import { deliveryQuery } from '@/lib/portal-query';
import { DELIVERY_STAGES, createDeliveryJob, partnersNear, rateJobPartner, selectJobPartner, sendJobOffers, type JobView } from '@/lib/delivery-actions';
import { invoiceSum, itemsOf } from '@/lib/response-rules';
import type { BusinessInvoice, JobOffer } from '@/lib/types';
import { Loader2, Sparkles } from 'lucide-react';
import { useFlow } from '@/lib/flow';
import { getAiSettings, suggestDispatch, type DispatchSuggestion } from '@/services/llm-service';
import { AiApprovalGate } from '@/components/ai/approval-gate';
import { FlowMessage, ToneChip, useSvc } from '@/components/trust/kit';
import { useStepUp } from '@/components/security/step-up';
import { EscrowTimeline, LedgerRecordCard } from '@/components/ledger/ledger';

const offerTone: Record<JobOffer['status'], string> = { pending: 'bg-muted text-muted-foreground', accepted: 'bg-success/10 text-success', declined: 'bg-destructive/10 text-destructive', countered: 'bg-warning/15 text-warning', closed: 'bg-muted text-muted-foreground' };
const offerLabel: Record<JobOffer['status'], string> = { pending: 'Pending', accepted: 'Accepted', declined: 'Declined', countered: 'Counter-offer', closed: 'Job closed' };

/** Approved orders: create a delivery job, offer it to nearby partners, pick one, track it. Replaces "Mark dispatched". */
export function VendorOrders({ data, go }: { data: VendorData; go: VendorGo }) {
  const {t}=useT();
  const { data: delivery } = useQuery(deliveryQuery);
  useDispatchTick(true);
  const me = data.profile.id;
  const orders = data.invoices.filter(i => i.vendor_id === me && ['approved', 'dispatched', 'delivered'].includes(i.status));
  const [filter, setFilter] = useState<'active' | 'done'>('active');
  const list = useRef<HTMLDivElement>(null);
  useEnterOnChange(list, filter);
  const jobOf = (i: BusinessInvoice) => delivery?.jobs.find(j => j.invoice_id === i.id && j.status !== 'cancelled');
  const shown = orders.filter(i => filter === 'done' ? i.status === 'delivered' : i.status !== 'delivered');
  return <div>
    {deliveryDemo&&orders.length===0?<p className="text-sm text-muted-foreground">{t("job.separate")}</p>:<>
    <PageTitle title="Orders and delivery" subtitle="Approved orders. Create a delivery job, send it to nearby partners and pick one." />
    {orders.length === 0 ? <Empty icon={Truck} title="No approved orders yet" action={<Button onClick={() => go('requests')}>View incoming requests</Button>}>Approved orders appear here. Win a request and send an invoice first.</Empty> : <>
      <div className="has-indicator mb-4 flex gap-2"><SlidingIndicator selector='[aria-pressed="true"]' className="segment-pill" /><Button size="sm" aria-pressed={filter === 'active'} variant={filter === 'active' ? 'secondary' : 'ghost'} onClick={() => setFilter('active')}>Active ({orders.filter(i => i.status !== 'delivered').length})</Button><Button size="sm" aria-pressed={filter === 'done'} variant={filter === 'done' ? 'secondary' : 'ghost'} onClick={() => setFilter('done')}>Delivered ({orders.filter(i => i.status === 'delivered').length})</Button></div>
      <div ref={list}>{shown.length === 0 ? <Empty title="Nothing here" /> : <div className="space-y-5">{shown.map(i => <OrderCard key={i.id} data={data} invoice={i} job={jobOf(i)} go={go} />)}</div>}</div>
    </>}
    </>}
  </div>;
}

function OrderCard({ data, invoice, job, go }: { data: VendorData; invoice: BusinessInvoice; job: JobView | undefined; go: VendorGo }) {
  const request = data.requests.find(r => r.id === invoice.request_id);
  return <article className="rounded-xl border border-border bg-card p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0"><p className="font-semibold">{invoice.item}</p><p className="text-sm text-muted-foreground">{request?.company_name} · {inr(invoiceSum(invoice))} · Approved {shortDate(invoice.created_at)}</p></div>
      <span className="role-badge">{invoice.status === 'delivered' ? 'Delivered' : !job ? 'Needs a delivery job' : job.status === 'open' ? 'Finding a partner' : DELIVERY_STAGES[job.stage]}</span>
    </div>
    <div className="mt-4 grid gap-3 @2xl:grid-cols-2">
      <EscrowTimeline invoiceId={invoice.id} canAct={false} />
      <div className="space-y-2"><LedgerRecordCard kind="invoice_approved" refId={invoice.id} />{job?.status === 'completed' && <LedgerRecordCard kind="delivery_completed" refId={job.id} />}</div>
    </div>
    <div className="mt-4">
      {!job ? <CreateJob data={data} invoice={invoice} go={go} /> : job.status === 'open' ? <AssignPartner job={job} /> : <TrackJob job={job} go={go} />}
    </div>
  </article>;
}

function CreateJob({ data, invoice, go }: { data: VendorData; invoice: BusinessInvoice; go: VendorGo }) {
  const request = data.requests.find(r => r.id === invoice.request_id);
  const lines = invoice.lines?.length ? invoice.lines.map(l => `${l.name} × ${l.quantity} ${l.unit}`) : request ? itemsOf(request).map(l => `${l.name} × ${l.quantity} ${l.unit}`) : [invoice.item];
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ pickup: data.profile.address ?? '', drop: request?.delivery_address ?? '', items: lines.join('\n'), size: 'Small' as 'Small' | 'Medium' | 'Large', weight: '', requiredBy: request?.required_by ? `${request.required_by}T17:00` : '', fee: '' });
  const [busy, setBusy] = useState(false);
  const noLocation = data.profile.latitude == null || data.profile.longitude == null;
  const errors = { pickup: f.pickup.trim().length < 5, drop: f.drop.trim().length < 5, items: !f.items.trim(), weight: !(Number(f.weight) > 0), requiredBy: !f.requiredBy, fee: !(Number(f.fee) > 0) };
  const valid = !Object.values(errors).some(Boolean);
  async function submit() {
    if (!valid) { toast.error('Fill in every field.'); return; }
    setBusy(true);
    try {
      await createDeliveryJob({ data: { invoice_id: invoice.id, pickup_address: f.pickup, drop_address: f.drop, items: f.items.split('\n').map(s => s.trim()).filter(Boolean), size: f.size, weight_kg: Number(f.weight), required_by: new Date(f.requiredBy).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }), fee: Number(f.fee) } });
      toast.success('Delivery job created. Now send it to nearby partners.');
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not create the job.'); } finally { setBusy(false); }
  }
  if (!open) return <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-secondary/50 p-4"><p className="text-sm">The manager approved this invoice. Arrange delivery to {request?.company_name ?? 'the manager'}.</p><Button onClick={() => setOpen(true)}><Truck />Create delivery job</Button></div>;
  const err = (k: keyof typeof errors) => errors[k] ? 'border-destructive/60' : '';
  return <div className="space-y-4 rounded-lg border border-border p-4">
    <h3 className="font-semibold">Create delivery job</h3>
    {noLocation && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm"><AlertTriangle className="h-4 w-4 text-warning" /><span className="flex-1">Your shop location isn't saved, so partners can't be sorted by distance.</span><Button size="sm" variant="outline" onClick={() => go('profile')}><MapPin />Add location</Button></div>}
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-1.5"><Label>Pickup address</Label><Textarea rows={2} className={err('pickup')} value={f.pickup} onChange={e => setF({ ...f, pickup: e.target.value })} placeholder="Your shop address" />{!noLocation && <p className="text-xs text-muted-foreground">From your saved business location ({data.profile.latitude!.toFixed(4)}, {data.profile.longitude!.toFixed(4)})</p>}</div>
      <div className="space-y-1.5"><Label>Drop address</Label><Textarea rows={2} className={err('drop')} value={f.drop} onChange={e => setF({ ...f, drop: e.target.value })} /></div>
      <div className="space-y-1.5 sm:col-span-2"><Label>Items (one per line)</Label><Textarea rows={3} className={err('items')} value={f.items} onChange={e => setF({ ...f, items: e.target.value })} /></div>
      <div className="space-y-1.5"><Label>Package size</Label><div className="flex gap-2">{(['Small', 'Medium', 'Large'] as const).map(s => <Button key={s} type="button" size="sm" variant={f.size === s ? 'default' : 'outline'} onClick={() => setF({ ...f, size: s })}>{s}</Button>)}</div></div>
      <div className="space-y-1.5"><Label>Weight (kg)</Label><Input type="number" inputMode="decimal" min={0} step="0.1" className={err('weight')} value={f.weight} onChange={e => setF({ ...f, weight: e.target.value })} /></div>
      <div className="space-y-1.5"><Label>Required by</Label><Input type="datetime-local" className={err('requiredBy')} value={f.requiredBy} onChange={e => setF({ ...f, requiredBy: e.target.value })} /></div>
      <div className="space-y-1.5"><Label>Fee offer (₹)</Label><Input type="number" inputMode="decimal" min={1} className={err('fee')} value={f.fee} onChange={e => setF({ ...f, fee: e.target.value })} placeholder="e.g. 250" /></div>
    </div>
    <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={busy || !valid} onClick={submit}>{busy ? 'Creating…' : 'Create job'}</Button></div>
  </div>;
}

function AssignPartner({ job }: { job: JobView }) {
  const {t}=useT();
  const confirm = useConfirm();
  const stepUp = useStepUp();
  const dispatch = useFlow<DispatchSuggestion>();
  const ai = useSvc(['ai-settings'], getAiSettings);
  const dispatchOn = !deliveryDemo && (ai.data?.features.dispatch ?? true);
  const suggestion = dispatch.state.status === 'needs_approval' ? dispatch.state.data : undefined;
  const pickup = job.pickup_lat != null && job.pickup_lng != null ? { latitude: job.pickup_lat, longitude: job.pickup_lng } : null;
  // re-read whenever delivery data changes (partners move or go online)
  const partners = useMemo(() => partnersNear(pickup), [job, pickup?.latitude, pickup?.longitude]); // eslint-disable-line react-hooks/exhaustive-deps
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const offered = new Set(job.offers.map(o => o.partner_id));
  const available = partners.filter(p => !offered.has(p.id));
  const name = (id: string) => partners.find(p => p.id === id)?.name ?? 'Partner';
  async function send(ids: string[]) {
    if (!ids.length) return;
    setBusy(true);
    try { await sendJobOffers({ data: { job_id: job.id, partner_ids: ids } }); setPicked([]); toast.success(`Job sent to ${ids.length} partner${ids.length > 1 ? 's' : ''}.`); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not send.'); } finally { setBusy(false); }
  }
  async function choose(o: JobOffer) {
    const fee = o.status === 'countered' ? o.counter_fee ?? job.fee : job.fee;
    if (!await confirm({ title: `Assign ${name(o.partner_id)}?`, description: `Agreed fee ${inr(fee)}. Other partners will see “Job closed”. Pickup and delivery codes are created now.`, confirmLabel: 'Assign partner' })) return;
    if (!(await stepUp('Assign a paid delivery partner'))) return;
    try { await selectJobPartner({ data: { job_id: job.id, partner_id: o.partner_id } }); toast.success('Partner assigned. Show them the pickup code at handover.'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not assign.'); }
  }
  const pins: LiveMapPin[] = [...(pickup ? [{ id: 'pickup', ...pickup, label: 'Your shop', kind: 'pickup' as const }] : []), ...partners.flatMap(p => p.latitude == null || p.longitude == null ? [] : [{ id: p.id, latitude: p.latitude, longitude: p.longitude, label: `${p.name}${p.distance_km != null ? ` · ${p.distance_km} km` : ''}`, kind: 'partner' as const, live: p.live }])];
  return <div className="grid gap-4 @2xl:grid-cols-[1fr_1.1fr]">
    <div className="space-y-4">
      <JobSummary job={job} />
      <EnableDispatch job={job.id}/>
      {job.offers.length > 0 && <Panel title="Offers sent">
        <ul className="divide-y divide-border">{job.offers.map(o => <li key={o.partner_id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
          <span className="min-w-0 flex-1"><span className="font-medium">{name(o.partner_id)}</span>{o.distance_km != null && <span className="text-muted-foreground"> · {o.distance_km} km</span>}
            {o.status === 'countered' && <span className="block text-xs text-warning">Asks {inr(o.counter_fee ?? 0)}{o.note ? ` — ${o.note}` : ''}</span>}
            {o.status === 'declined' && <span className="block text-xs text-muted-foreground">{o.note || 'No reason given'}</span>}</span>
          <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${offerTone[o.status]}`}>{offerLabel[o.status]}</span>
          {(o.status === 'accepted' || o.status === 'countered') && <Button size="sm" onClick={() => choose(o)}><Check />Select</Button>}
        </li>)}</ul>
      </Panel>}
    </div>
    <Panel title={deliveryDemo?t("rider.list"):"Nearby delivery partners"} action={deliveryDemo?t("rider.demo"):<span className="text-xs text-muted-foreground">Nearest first</span>}>
      {dispatchOn && <div className="mb-4 space-y-2 rounded-lg border border-primary/25 bg-primary/5 p-3">
        <div className="flex flex-wrap items-center gap-2"><Sparkles className="h-4 w-4 text-primary" /><b className="text-sm">Dispatch suggestion</b>
          <Button size="sm" variant="outline" className="ml-auto" disabled={dispatch.state.status === 'loading'} onClick={() => void dispatch.run(() => suggestDispatch(job.id))}>{dispatch.state.status === 'loading' ? <><Loader2 className="animate-spin" />Thinking…</> : 'Suggest a partner'}</Button></div>
        <p className="text-xs text-muted-foreground">Ranks live partners by distance, rating and vehicle. You still choose who gets the offer.</p>
        <FlowMessage state={dispatch.state} onRetry={() => void dispatch.run(() => suggestDispatch(job.id))} />
        {suggestion && <AiApprovalGate feature="dispatch" summary={`Suggested ${suggestion.pick.name} for ${job.code}`} detail={suggestion.reasons.join(', ')} approveLabel={offered.has(suggestion.pick.partner_id) ? 'Already sent' : 'Select for offer'}
          approveDisabled={offered.has(suggestion.pick.partner_id)} onApprove={() => { setPicked(x => [...new Set([...x, suggestion.pick.partner_id])]); dispatch.reset(); }} onReject={() => dispatch.reset()}>
          <p className="text-sm"><b>{suggestion.pick.name}</b> · score {suggestion.pick.score}</p>
          <ul className="flex flex-wrap gap-1.5">{suggestion.reasons.map(r => <li key={r}><ToneChip tone="info">{r}</ToneChip></li>)}</ul>
          {suggestion.others.length > 0 && <p className="text-xs text-muted-foreground">Next best: {suggestion.others.map(o => `${o.name} (${o.score})`).join(', ')}</p>}
        </AiApprovalGate>}
      </div>}
      {!deliveryDemo && <LiveMap pins={pins} height="h-56" />}
      {partners.length === 0 ? <p className="mt-4 text-sm text-muted-foreground">{deliveryDemo?t("rider.none"):"No delivery partners have shared their live location yet. Partners appear here once they finish onboarding and turn on live location."}</p> : <>
        <ul className="mt-4 space-y-2">{partners.map(p => <li key={p.id}><label className={`flex items-center gap-3 rounded-lg border p-3 text-sm ${offered.has(p.id) ? 'border-border bg-muted/40' : 'cursor-pointer border-border hover:border-primary/50'}`}>
          <Checkbox disabled={offered.has(p.id)} checked={picked.includes(p.id)} onCheckedChange={v => setPicked(x => v ? [...x, p.id] : x.filter(y => y !== p.id))} aria-label={`Select ${p.name}`} />
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-secondary"><Bike className="h-4 w-4 text-primary" /></span>
          <span className="min-w-0 flex-1"><span className="flex items-center gap-2 font-medium">{p.name}{deliveryDemo?<span className="text-xs text-success">{t("rider.online")}</span>:p.live ? <LiveBadge /> : <span className="text-xs text-muted-foreground">Offline</span>}</span><span className="text-xs text-muted-foreground">{p.vehicle} · {p.rating != null ? `${p.rating} ★` : 'New'}</span></span>
          <span className="shrink-0 text-sm font-semibold">{p.distance_km != null ? `${p.distance_km} km` : '—'}</span>
          {offered.has(p.id) && <span className="text-xs text-muted-foreground">Sent</span>}
        </label></li>)}</ul>
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          {!deliveryDemo && <Button variant="outline" disabled={busy || !available.length} onClick={() => send(available.slice(0, 3).map(p => p.id))}><Navigation />Send to nearest {Math.min(3, available.length) || ''}</Button>}
          <Button disabled={busy || !picked.length} onClick={() => send(picked)}><Send />Send job ({picked.length})</Button>
        </div>
      </>}
    </Panel>
  </div>;
}

function JobSummary({ job }: { job: JobView }) {
  return <Panel title={`${job.code} · ${job.size} · ${job.weight_kg} kg`} action={<span className="font-semibold text-primary">{inr(job.agreed_fee ?? job.fee)}</span>}>
    <dl className="space-y-1.5 text-sm">
      <div className="flex gap-2"><MapPin className="h-4 w-4 shrink-0 text-primary" /><span><b>Pickup:</b> {job.pickup_address}</span></div>
      <div className="flex gap-2"><Navigation className="h-4 w-4 shrink-0 text-accent" /><span><b>Drop:</b> {job.drop_address}</span></div>
      <p className="text-muted-foreground">Required by {job.required_by} · {job.items.length} item line{job.items.length > 1 ? 's' : ''}</p>
    </dl>
  </Panel>;
}

function TrackJob({ job, go }: { job: JobView; go: VendorGo }) {
  const [rating, setRating] = useState(0), [feedback, setFeedback] = useState('');
  const done = job.status === 'completed';
  const pins: LiveMapPin[] = [];
  if (job.pickup_lat != null && job.pickup_lng != null) pins.push({ id: 'p', latitude: job.pickup_lat, longitude: job.pickup_lng, label: 'Pickup', kind: 'pickup' });
  if (job.drop_lat != null && job.drop_lng != null) pins.push({ id: 'd', latitude: job.drop_lat, longitude: job.drop_lng, label: 'Drop', kind: 'drop' });
  if (job.partner_position && !done) pins.push({ id: 'pt', ...job.partner_position, label: job.partner_name ?? 'Partner', kind: 'partner', live: job.partner_position.live });
  const route = job.pickup_lat != null && job.pickup_lng != null && job.drop_lat != null && job.drop_lng != null ? { from: { latitude: job.pickup_lat, longitude: job.pickup_lng }, to: { latitude: job.drop_lat, longitude: job.drop_lng } } : null;
  async function rate() {
    try { await rateJobPartner({ data: { job_id: job.id, rating, feedback } }); toast.success('Thanks for rating the partner.'); } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save.'); }
  }
  return <div className="grid gap-4 @2xl:grid-cols-[1fr_1.1fr]">
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-lg bg-secondary/50 p-3 text-sm">
        <Bike className="h-5 w-5 text-primary" /><span className="flex-1"><b>{job.partner_name}</b> · agreed {inr(job.agreed_fee ?? job.fee)}</span>
        {job.partner_id && <Button size="sm" variant="outline" onClick={() => go('messages', { with: job.partner_id! })}><MessageSquare />Message</Button>}
      </div>
      {!done && job.pickup_code && <div className="rounded-xl border-2 border-dashed border-primary/50 bg-secondary p-4 text-center">
        <p className="flex items-center justify-center gap-1 text-xs font-semibold uppercase tracking-widest text-secondary-foreground"><KeyRound className="h-3.5 w-3.5" />Pickup code</p>
        <p className="font-mono text-4xl font-extrabold tracking-[0.35em] text-primary">{job.pickup_code}</p>
        <p className="text-xs text-muted-foreground">{job.pickup_ok ? 'Confirmed by the partner' : 'Show this code to the partner at pickup'}</p>
      </div>}
      <Panel title="Progress"><StageTracker stage={done ? DELIVERY_STAGES.length - 1 : job.stage} history={job.history.map(h => ({ ...h, at: new Date(h.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) }))} paused={job.paused} /></Panel>
      {done && (job.partner_rating ? <p className="flex items-center gap-1 text-sm">You rated {job.partner_name} {job.partner_rating} <Star className="h-4 w-4 fill-warning text-warning" /></p> : <Panel title={`Rate ${job.partner_name}`}>
        <div className="flex gap-1">{[1, 2, 3, 4, 5].map(n => <button type="button" key={n} aria-label={`${n} stars`} onClick={() => setRating(n)}><Star className={`h-6 w-6 ${rating >= n ? 'fill-warning text-warning' : 'text-muted-foreground'}`} /></button>)}</div>
        <Textarea className="mt-3" rows={2} placeholder="Feedback (optional)" value={feedback} onChange={e => setFeedback(e.target.value)} maxLength={500} />
        <Button className="mt-3" disabled={!rating} onClick={rate}>Submit rating</Button>
      </Panel>)}
    </div>
    <div className="space-y-4"><JobSummary job={job} /><LiveMap pins={pins} route={route} height="h-64" /></div>
  </div>;
}
