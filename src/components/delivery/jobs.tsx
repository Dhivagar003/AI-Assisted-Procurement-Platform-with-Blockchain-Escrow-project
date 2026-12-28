import {useT} from '@/lib/i18n';
import {deliveryDemo} from '@/lib/delivery/registration';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useElementWidth } from '@/hooks/use-element-width';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Camera, Check, Clock, HandCoins, List, Loader2, LocateFixed, LocateOff, Lock, Map as MapIcon, MapPin, MapPinOff, MessageSquare, Navigation, Package, Phone, Play, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { useFlow } from '@/lib/flow';
import { checkProximity, confirmHandoverCode, type Proximity } from '@/services/security-service';
import { FlowMessage } from '@/components/trust/kit';
import { DeliveryEstimateChip, useRouteEstimateOn } from '@/components/ai/insights';
import { useStepUp } from '@/components/security/step-up';
import { CodeInput } from '@/components/portal/code-input';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Empty, PageTitle, Panel, inr } from '@/components/portal/format';
import { LiveMap, type LiveMapPin } from '@/components/live-map';
import { deliveryQuery } from '@/lib/portal-query';
import { PrivateFileDrop } from '@/components/storage/private-file';
import { updatePartnerStatus, DELIVERY_STAGES, advanceJob, reportJobIssue, respondToJob, setJobPhoto, type JobView } from '@/lib/delivery-actions';
import { DECLINE_REASONS, ISSUE_REASONS } from '@/lib/delivery/constants';
import type { PartnerProfile } from '@/lib/delivery/profile';
import { LiveBadge, StageTracker } from './ui';
import type { DeliveryGo } from './workspace';
import { SlidingIndicator } from '@/components/motion/sliding-indicator';
import { useEnterOnChange } from '@/lib/motion';

const run = async (task: () => Promise<unknown>, ok: string) => { try { await task(); toast.success(ok); return true; } catch (e) { toast.error(e instanceof Error ? e.message : 'Something went wrong.'); return false; } };
const myOffer = (j: JobView, me: string) => j.offers.find(o => o.partner_id === me);

/** Job offers sent to this partner by vendors, nearest pickup first. */
export function JobRequests({ p, go }: { p: PartnerProfile; go: DeliveryGo }) {
  const etaOn = useRouteEstimateOn(); // hidden when "AI route estimation" is off
  const { data } = useQuery(deliveryQuery);
  const {t}=useT();
  const [tab, setTab] = useState<'open' | 'responded' | 'closed'>('open');
  const [minFee, setMinFee] = useState(0);
  const [declining, setDeclining] = useState<JobView | null>(null);
  const [countering, setCountering] = useState<JobView | null>(null);
  const me = data?.me ?? '';
  const offered = useMemo(() => (data?.jobs ?? []).filter(j => myOffer(j, me)), [data, me]);
  const bucket = (j: JobView) => { const o = myOffer(j, me)!; if (o.status === 'closed' || (j.status !== 'open' && j.partner_id !== me)) return 'closed'; if (j.partner_id === me) return 'won'; return o.status === 'pending' ? 'open' : o.status === 'declined' ? 'closed' : 'responded'; };
  const list = offered.filter(j => bucket(j) === tab && (j.agreed_fee ?? j.fee) >= minFee).sort((a, b) => (a.distance_to_pickup ?? Infinity) - (b.distance_to_pickup ?? Infinity));
  const won = offered.filter(j => bucket(j) === 'won' && j.status === 'assigned');
  const wrap = useRef<HTMLDivElement>(null);
  const wide = useElementWidth(wrap, 1024) >= 600; // room for list + map side by side
  const [view, setView] = useState<'list' | 'map'>('list');
  const [focus, setFocus] = useState<string | null>(null);
  useEnterOnChange(wrap, `${tab}-${view}`);
  const focused = list.find(j => j.id === focus);
  const pins: LiveMapPin[] = focused ? [
    ...(focused.pickup_lat != null && focused.pickup_lng != null ? [{ id: 'p', latitude: focused.pickup_lat, longitude: focused.pickup_lng, label: `Pickup · ${focused.vendor_name}`, kind: 'pickup' as const }] : []),
    ...(focused.drop_lat != null && focused.drop_lng != null ? [{ id: 'd', latitude: focused.drop_lat, longitude: focused.drop_lng, label: 'Drop', kind: 'drop' as const }] : []),
  ] : list.filter(j => j.pickup_lat != null && j.pickup_lng != null).map(j => ({ id: j.id, latitude: j.pickup_lat!, longitude: j.pickup_lng!, label: `${j.code} · ${inr(j.agreed_fee ?? j.fee)}`, kind: 'pickup' as const }));
  if (p.lat != null && p.lng != null) pins.push({ id: 'me', latitude: p.lat, longitude: p.lng, label: 'You', kind: 'me', live: p.online });
  const route = focused && focused.pickup_lat != null && focused.pickup_lng != null && focused.drop_lat != null && focused.drop_lng != null ? { from: { latitude: focused.pickup_lat, longitude: focused.pickup_lng }, to: { latitude: focused.drop_lat, longitude: focused.drop_lng } } : null;
  const mapRef = useRef<HTMLDivElement>(null);
  const openMap = () => { setView('map'); requestAnimationFrame(() => mapRef.current?.scrollIntoView({ block: 'start' })); };
  const showOnMap = (id: string) => { setFocus(id); if (!wide) openMap(); };
  const mapPanel = <div ref={mapRef} className={wide ? 'sticky top-[calc(var(--shell-header-h)+var(--safe-top)+1rem)]' : 'scroll-mt-[calc(var(--shell-header-h)+var(--safe-top)+0.75rem)]'}>
    {focused && <div className="mb-2 flex items-center justify-between gap-2 text-sm"><span className="min-w-0 truncate font-medium">{focused.code} · {focused.vendor_name}</span><Button size="sm" variant="ghost" onClick={() => setFocus(null)}>Show all</Button></div>}
    <LiveMap pins={pins} route={route} height={wide ? 'h-[min(36rem,70dvh)]' : 'h-[max(18rem,calc(100svh-var(--shell-header-h)-var(--safe-top)-var(--bottom-nav-h)-2rem))]'} />
  </div>;
  return <div className="space-y-4">
    <PageTitle title="Job requests" subtitle={deliveryDemo?t("rider.waiting"):"Jobs vendors near you have sent. Distance is from your live position to the pickup."} />
    {!p.online && <p className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">You are offline. Turn on Online (top bar) so vendors can find you.</p>}
    {!deliveryDemo && p.location !== 'on' && <p className="rounded-xl border border-border bg-secondary/50 p-3 text-sm">Live location is off, so distances can't be measured. It turns on when you allow location in your browser.</p>}
    {won.length > 0 && <div className="flex flex-wrap items-center gap-3 rounded-xl border border-success/40 bg-success/10 p-3 text-sm"><Check className="h-4 w-4 text-success" /><span className="flex-1">{won.length === 1 ? `${won[0]!.code} was assigned to you.` : `${won.length} jobs assigned to you.`}</span><Button size="sm" onClick={() => go('active')}>Open active delivery</Button></div>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div role="group" aria-label="Job status" className="has-indicator snap-row max-w-full rounded-lg border border-border p-1"><SlidingIndicator selector='[aria-pressed="true"]' className="segment-pill" />{([['open', 'New'], ['responded', 'Waiting for vendor'], ['closed', 'Closed']] as const).map(([k, l]) => <button type="button" key={k} aria-pressed={tab === k} onClick={() => { setTab(k); setFocus(null); }} className={`rounded-md px-3 py-1.5 text-sm ${tab === k ? 'bg-secondary font-semibold text-secondary-foreground' : 'text-muted-foreground'}`}>{l} <span className="text-xs">({offered.filter(j => bucket(j) === k).length})</span></button>)}</div>
      <div className="flex items-center gap-2">
        {!wide && list.length > 0 && <div role="group" aria-label="View" className="has-indicator flex rounded-lg border border-border p-1"><SlidingIndicator selector='[aria-pressed="true"]' className="segment-pill" />{([['list', 'List', List], ['map', 'Map', MapIcon]] as const).map(([k, l, I]) => <button type="button" key={k} aria-pressed={view === k} onClick={() => (k === 'map' ? openMap() : setView(k))} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ${view === k ? 'bg-secondary font-semibold text-secondary-foreground' : 'text-muted-foreground'}`}><I className="h-4 w-4" />{l}</button>)}</div>}
        <select aria-label="Minimum fee" value={minFee} onChange={e => setMinFee(Number(e.target.value))} className="h-9 rounded-md border border-input bg-background px-3 text-sm"><option value={0}>Any fee</option><option value={200}>₹200+</option><option value={300}>₹300+</option><option value={500}>₹500+</option></select>
      </div>
    </div>
    <div ref={wrap}>
    {list.length === 0 ? <Empty icon={MapPin} title={tab === 'open' ? 'No job requests right now' : 'Nothing here yet'}>{tab === 'open' ? deliveryDemo?t('rider.waiting'):'Stay online with live location on. Jobs appear when a vendor near you sends one.' : 'Jobs you respond to show up here.'}</Empty> :
      <div className={wide ? 'grid grid-cols-[minmax(0,1fr)_minmax(16rem,42%)] gap-4' : ''}>
      {(wide || view === 'list') && <div className="grid content-start gap-4">{list.map(j => { const o = myOffer(j, me)!; return <article key={j.id} className={`rounded-xl border bg-card p-[clamp(1rem,3cqi,1.25rem)] ${focus === j.id ? 'border-primary ring-2 ring-primary/20' : 'border-border'}`}>
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="text-xs text-muted-foreground">{j.code}</p><h3 className="font-semibold">{j.vendor_name}</h3></div><div className="text-right"><p className="text-xl font-extrabold text-primary">{inr(j.fee)}</p><p className="text-xs text-muted-foreground">fee offered</p></div></div>
        <div className="mt-3 space-y-1.5 text-sm"><p className="flex gap-2"><MapPin className="h-4 w-4 shrink-0 text-primary" /><span><b>Pickup:</b> {j.pickup_address}</span></p><p className="flex gap-2"><Navigation className="h-4 w-4 shrink-0 text-accent" /><span><b>Drop:</b> {j.drop_address}</span></p></div>
        <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
          <span className="rounded-md bg-success/10 px-2 py-0.5 font-semibold text-success">{j.distance_to_pickup != null ? `${j.distance_to_pickup} km to pickup` : 'Distance unknown'}</span>
          <span className="rounded-md bg-secondary px-2 py-0.5">{j.size} · {j.weight_kg} kg</span>
          <span className="rounded-md bg-secondary px-2 py-0.5">{j.items.length} item line{j.items.length > 1 ? 's' : ''}</span>
          <span className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5"><Clock className="h-3 w-3" />{j.required_by}</span>
        </div>
        {etaOn && <div className="mt-2"><DeliveryEstimateChip jobId={j.id} /></div>}
        {o.status === 'countered' && <p className="mt-2 text-sm text-warning">Your counter-offer: {inr(o.counter_fee ?? 0)}{o.note ? ` — ${o.note}` : ''}</p>}
        {o.status === 'accepted' && tab === 'responded' && <p className="mt-2 text-sm text-muted-foreground">You accepted. Waiting for the vendor to choose.</p>}
        {tab === 'closed' && <p className="mt-2 text-sm text-muted-foreground">{o.status === 'declined' ? `You declined: ${o.note ?? ''}` : 'Job closed — the vendor chose another partner.'}</p>}
        {tab === 'open' && <div className="mt-4 flex flex-wrap gap-2"><Button size="sm" onClick={() => run(() => respondToJob({ data: { job_id: j.id, action: 'accept' } }), 'Accepted. Check Active delivery for assignment.')}><Check />Accept</Button><Button size="sm" variant="outline" onClick={() => setCountering(j)}><HandCoins />Counter-offer</Button><Button size="sm" variant="ghost" onClick={() => setDeclining(j)}><X />Decline</Button></div>}
        <div className="mt-3"><Button size="sm" variant="ghost" className="-ml-2" onClick={() => showOnMap(j.id)} aria-pressed={focus === j.id}><MapIcon />{focus === j.id ? 'Shown on map' : 'Show on map'}</Button></div>
      </article>; })}</div>}
      {(wide || view === 'map') && <div className="min-w-0">{mapPanel}</div>}
      </div>}
    </div>
    <DeclineDialog job={declining} onClose={() => setDeclining(null)} />
    <CounterDialog job={countering} onClose={() => setCountering(null)} />
  </div>;
}

function DeclineDialog({ job, onClose }: { job: JobView | null; onClose: () => void }) {
  const [reason, setReason] = useState<string>(DECLINE_REASONS[0]);
  const [note, setNote] = useState('');
  return <Dialog open={!!job} onOpenChange={o => !o && onClose()}><DialogContent><DialogTitle>Decline job</DialogTitle><DialogDescription>Tell the vendor why so they can find someone else.</DialogDescription>
    <div className="space-y-2">{DECLINE_REASONS.map(r => <label key={r} className="flex items-center gap-2 rounded-md border border-border p-2.5 text-sm"><input type="radio" checked={reason === r} onChange={() => setReason(r)} className="accent-primary" />{r}</label>)}</div>
    {reason === 'Other' && <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} className="input-premium" placeholder="Add a note" aria-label="Note" />}
    <Button disabled={reason === 'Other' && !note.trim()} onClick={async () => { if (job && await run(() => respondToJob({ data: { job_id: job.id, action: 'decline', note: reason === 'Other' ? note : reason } }), 'Job declined.')) onClose(); }}>Decline job</Button>
  </DialogContent></Dialog>;
}

function CounterDialog({ job, onClose }: { job: JobView | null; onClose: () => void }) {
  const [fee, setFee] = useState(''), [msg, setMsg] = useState('');
  return <Dialog open={!!job} onOpenChange={o => !o && onClose()}><DialogContent><DialogTitle>Counter-offer</DialogTitle><DialogDescription>Offered: {job ? inr(job.fee) : ''}. Suggest your fee.</DialogDescription>
    <label className="text-sm"><span className="mb-1 block font-medium">Your fee (₹)</span><input type="number" inputMode="decimal" enterKeyHint="next" min={1} value={fee} onChange={e => setFee(e.target.value)} className="input-premium py-2" /></label>
    <label className="text-sm"><span className="mb-1 block font-medium">Message (optional)</span><textarea value={msg} onChange={e => setMsg(e.target.value)} rows={2} className="input-premium" placeholder="e.g. Heavy load, needs mini truck" /></label>
    <Button disabled={!(Number(fee) > 0)} onClick={async () => { if (job && await run(() => respondToJob({ data: { job_id: job.id, action: 'counter', counter_fee: Number(fee), note: msg.trim() || undefined } }), 'Counter-offer sent to the vendor.')) { onClose(); setFee(''); setMsg(''); } }}>Send counter-offer</Button>
  </DialogContent></Dialog>;
}

/** The job assigned to this partner: stages, handover codes, photos, route and contacts. */
export function ActiveDelivery({ p, go }: { p: PartnerProfile; go: DeliveryGo }) {
  const { data } = useQuery(deliveryQuery);
  const jobs = (data?.jobs ?? []).filter(j => j.partner_id === data?.me && j.status === 'assigned');
  const [pick, setPick] = useState<string | null>(null);
  const j = jobs.find(x => x.id === pick) ?? jobs[0];
  if (!j) return <><PageTitle title="Active delivery" /><Empty icon={Package} title="No active delivery" action={<Button onClick={() => go('jobs')}>See job requests</Button>}>When a vendor selects you for a job, it appears here with the route and handover steps.</Empty></>;
  return <div className="space-y-4">
    <PageTitle title="Active delivery" subtitle={`${j.code} · ${j.vendor_name}`} action={jobs.length > 1 ? <select aria-label="Choose active job" className="h-9 rounded-md border border-input bg-background px-3 text-sm" value={j.id} onChange={e => setPick(e.target.value)}>{jobs.map(x => <option key={x.id} value={x.id}>{x.code}</option>)}</select> : undefined} />
    <ActiveJob key={j.id} j={j} p={p} go={go} />
  </div>;
}

function ActiveJob({ j, p, go }: { j: JobView; p: PartnerProfile; go: DeliveryGo }) {
  const etaOn = useRouteEstimateOn(); // hidden when "AI route estimation" is off
  const [issueOpen, setIssueOpen] = useState(false);
  const [call, setCall] = useState<string | null>(null);
  const next = DELIVERY_STAGES[j.stage + 1];
  const needPickup = next === 'Picked up', needDrop = next === 'Delivered';
  const blocked = !!j.paused || (needPickup && (!j.pickup_ok || !j.pickup_photo)) || (needDrop && (!j.delivery_ok || !j.drop_photo));
  const pins: LiveMapPin[] = [];
  if (j.pickup_lat != null && j.pickup_lng != null) pins.push({ id: 'p', latitude: j.pickup_lat, longitude: j.pickup_lng, label: `Pickup · ${j.vendor_name}`, kind: 'pickup' });
  if (j.drop_lat != null && j.drop_lng != null) pins.push({ id: 'd', latitude: j.drop_lat, longitude: j.drop_lng, label: `Drop · ${j.manager_name}`, kind: 'drop' });
  if (p.lat != null && p.lng != null) pins.push({ id: 'me', latitude: p.lat, longitude: p.lng, label: 'You', kind: 'me', live: p.online });
  const route = j.pickup_lat != null && j.pickup_lng != null && j.drop_lat != null && j.drop_lng != null ? { from: { latitude: j.pickup_lat, longitude: j.pickup_lng }, to: { latitude: j.drop_lat, longitude: j.drop_lng } } : null;
  const stepUp = useStepUp();
  const me = p.lat != null && p.lng != null ? { latitude: p.lat, longitude: p.lng } : null;
  const pickupPt = j.pickup_lat != null && j.pickup_lng != null ? { latitude: j.pickup_lat, longitude: j.pickup_lng } : null;
  const dropPt = j.drop_lat != null && j.drop_lng != null ? { latitude: j.drop_lat, longitude: j.drop_lng } : null;
  const advance = async () => {
    if (needDrop && !(await stepUp('Confirm delivery'))) return;
    await run(() => advanceJob({ data: { job_id: j.id } }), `Marked ${next!.toLowerCase()}.`);
  };
  return <div className="grid gap-4 @3xl:grid-cols-[minmax(0,1fr)_20rem]">
    <div className="space-y-4">
      <Panel title="Progress" action={j.paused ? <span className="rounded-md bg-warning/15 px-2 py-0.5 text-xs font-semibold text-warning">Paused</span> : <LiveBadge label="In progress" />}>
        <StageTracker stage={j.stage} history={j.history.map(h => ({ ...h, at: new Date(h.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) }))} paused={j.paused} />
      </Panel>
      {next && <Panel title={`Next: ${next}`}>
        {needPickup && <div className="space-y-3">
          <LocationCode jobId={j.id} kind="pickup" label="Pickup code — ask the vendor for it at handover" ok={j.pickup_ok} point={pickupPt} position={me} />
          <div><p className="mb-1 flex items-center gap-1.5 text-sm font-medium"><Camera className="h-4 w-4" />Photo proof at pickup</p><PrivateFileDrop bucket="pod-photos" folder={j.id} label="Pickup photo" path={j.pickup_photo} onChange={photo => run(() => setJobPhoto({ data: { job_id: j.id, kind: 'pickup', photo } }), 'Pickup photo saved.')} /></div>
        </div>}
        {needDrop && <div className="space-y-3">
          <LocationCode jobId={j.id} kind="delivery" label="Delivery code — ask the manager for it at the drop" ok={j.delivery_ok} point={dropPt} position={me} />
          <div><p className="mb-1 flex items-center gap-1.5 text-sm font-medium"><Camera className="h-4 w-4" />Photo proof at delivery</p><PrivateFileDrop bucket="pod-photos" folder={j.id} label="Delivery photo" path={j.drop_photo} onChange={photo => run(() => setJobPhoto({ data: { job_id: j.id, kind: 'drop', photo } }), 'Delivery photo saved.')} /></div>
        </div>}
        <div className="mt-4 flex flex-wrap gap-2">
          {j.paused ? <Button onClick={() => run(() => reportJobIssue({ data: { job_id: j.id, note: 'resume', resume: true } }), 'Job resumed.')}><Play />Resume job</Button>
            : <Button disabled={blocked} onClick={() => void advance()}><Check />Mark as {next.toLowerCase()}</Button>}
          <Button variant="outline" onClick={() => setIssueOpen(true)}><AlertTriangle />Report an issue</Button>
        </div>
        {blocked && !j.paused && <p className="mt-2 text-xs text-muted-foreground">Confirm the code and upload a photo to continue.</p>}
      </Panel>}
      <Panel title="Route" action={<span className="flex items-center gap-2 text-xs text-muted-foreground"><Navigation className="h-3.5 w-3.5 text-success" />{p.online && p.location === 'on' ? 'Sharing live location' : 'Live location off'}</span>}><LiveMap pins={pins} route={route} height="h-[max(18rem,55svh)] @3xl:h-80" /></Panel>
    </div>
    <div className="space-y-4">
      <Panel title="Summary"><dl className="space-y-2 text-sm">
        <div><dt className="text-muted-foreground">Pickup</dt><dd>{j.pickup_address}</dd></div><div><dt className="text-muted-foreground">Drop</dt><dd>{j.drop_address}</dd></div>
        <div><dt className="text-muted-foreground">Items</dt><dd><ul className="list-disc pl-4">{j.items.map(i => <li key={i}>{i}</li>)}</ul></dd></div>
        <div className="flex justify-between"><dt className="text-muted-foreground">Package</dt><dd>{j.size} · {j.weight_kg} kg</dd></div>
        <div className="flex justify-between"><dt className="text-muted-foreground">Required by</dt><dd>{j.required_by}</dd></div>
        {etaOn && <div><dt className="text-muted-foreground">Estimated time</dt><dd className="mt-1"><DeliveryEstimateChip jobId={j.id} /></dd></div>}
        <div className="flex justify-between"><dt className="text-muted-foreground">Fee</dt><dd className="font-semibold text-primary">{inr(j.agreed_fee ?? j.fee)}</dd></div>
      </dl></Panel>
      <Panel title="Contacts">
        {([['Vendor', j.vendor_name, j.vendor_phone, j.vendor_id], ['Manager', j.manager_name, j.manager_phone, j.manager_id]] as const).map(([r, n, ph, id]) => <div key={r} className="flex items-center justify-between gap-2 border-b border-border py-2 last:border-0"><div className="min-w-0"><p className="text-xs text-muted-foreground">{r}</p><p className="truncate text-sm font-medium">{n}</p></div><div className="flex gap-1">{ph ? <Button asChild size="icon" variant="outline"><a href={`tel:${ph.replace(/[^\d+]/g, '')}`} aria-label={`Call ${r}`}><Phone className="h-4 w-4" /></a></Button> : <Button size="icon" variant="outline" aria-label={`Call ${r}`} onClick={() => setCall(`${n} has not added a phone number.`)}><Phone className="h-4 w-4" /></Button>}<Button size="icon" variant="outline" aria-label={`Message ${r}`} onClick={() => go('messages', { with: id })}><MessageSquare className="h-4 w-4" /></Button></div></div>)}
        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="h-3.5 w-3.5" />Numbers come from each profile. Calls use your phone.</p>
      </Panel>
    </div>
    <IssueDialog open={issueOpen} onClose={() => setIssueOpen(false)} onDone={note => run(() => reportJobIssue({ data: { job_id: j.id, note } }), 'Job paused. The vendor and manager were notified.')} />
    <Dialog open={!!call} onOpenChange={o => !o && setCall(null)}><DialogContent><DialogTitle>Call</DialogTitle><DialogDescription>{call}</DialogDescription><Button variant="outline" onClick={() => setCall(null)}>Close</Button></DialogContent></Dialog>
  </div>;
}

type Pt = { latitude: number; longitude: number };
const freshPosition = () => new Promise<Pt | null>(res => {
  if (typeof navigator === 'undefined' || !navigator.geolocation) { res(null); return; }
  navigator.geolocation.getCurrentPosition(p => res({ latitude: p.coords.latitude, longitude: p.coords.longitude }), () => res(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 10000 });
});

/**
 * Location-bound handover code. The code box unlocks only within NEAR_METERS of the pickup or drop pin.
 * States: checking → near (unlocked) | too far | permission off | no pin (allowed, noted) → code expired / wrong / confirmed.
 */
function LocationCode({ jobId, kind, label, ok, point, position }: { jobId: string; kind: 'pickup' | 'delivery'; label: string; ok: boolean; point: Pt | null; position: Pt | null }) {
  const qc = useQueryClient();
  const {t}=useT();
  const near = useFlow<Proximity>();
  const code = useFlow<{ confirmed: true }>();
  const [otp, setOtp] = useState('');
  const check = async (fresh: boolean) => {
    const pos = fresh ? await freshPosition() : position;
    await near.run(() => checkProximity(point, pos));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!ok) void check(false); }, [ok, point?.latitude, point?.longitude, position?.latitude, position?.longitude]);
  const unlocked = near.state.status === 'success' || (kind==='pickup' && near.state.status === 'blocked' && near.state.reason === 'no_pin');
  const submit = async () => {
    const r = await code.run(async () => {
      if(deliveryDemo){
        const pos=await freshPosition();
        const result=await checkProximity(point,pos);
        if(!pos || (result.status!=='success' && !(kind==='pickup' && !point))){
          await near.run(()=>checkProximity(point,pos));
          throw Error(t("rider.gpsError"));
        }
        await updatePartnerStatus({data:pos});
      }
      return confirmHandoverCode(jobId, kind, otp);
    });
    if (r?.status === 'success') { setOtp(''); toast.success(`${kind === 'pickup' ? 'Pickup' : 'Delivery'} code confirmed.`); await qc.invalidateQueries(); }
    else setOtp('');
  };
  if (ok) return <div className="text-sm"><p className="mb-2 font-medium">{label}</p><p role="status" className="flex items-center gap-1.5 font-semibold text-success"><Check className="h-4 w-4" />Code confirmed</p></div>;
  const s = near.state;
  return <div className="space-y-2 text-sm">
    <p className="font-medium">{label}</p>
    {s.status === 'loading' || s.status === 'idle' ? <p role="status" className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Checking you are at the {kind === 'pickup' ? 'pickup' : 'drop'} point…</p>
      : s.status === 'success' ? <p role="status" className="flex items-center gap-2 rounded-lg border border-success/40 bg-success/10 p-2"><LocateFixed className="h-4 w-4 text-success" />You are {s.data?.distance_m ?? 0} m from the point. Code unlocked.</p>
      : s.status==='blocked' && s.reason==='no_pin' && kind==='delivery'?<p role="alert">{t("rider.pin")}</p>
      : s.status === 'blocked' && s.reason === 'no_pin' ? <p className="flex items-start gap-2 rounded-lg border border-warning/50 bg-warning/10 p-2"><MapPinOff className="mt-0.5 h-4 w-4 shrink-0 text-warning" />{s.message} The code is accepted and the missing pin is noted.</p>
      : <div role="alert" className={`flex flex-wrap items-start gap-2 rounded-lg border p-2 ${s.reason === 'denied' ? 'border-destructive/40 bg-destructive/10' : 'border-warning/50 bg-warning/10'}`}>
          {s.reason === 'denied' ? <LocateOff className="mt-0.5 h-4 w-4 shrink-0 text-destructive" /> : <Lock className="mt-0.5 h-4 w-4 shrink-0 text-warning" />}
          <span className="min-w-0 flex-1"><b className="block">{s.reason === 'denied' ? 'Location permission is off' : s.reason === 'too_far' ? 'Code locked — too far from the point' : 'Could not check your location'}</b>
            <span className="text-muted-foreground">{s.reason === 'denied' ? 'Allow location from the lock icon next to the web address, then check again.' : s.message}</span></span>
          <Button size="sm" variant="outline" onClick={() => void check(true)}><RefreshCw />Check again</Button>
        </div>}
    <div className="flex flex-wrap items-center gap-3">
      <CodeInput length={4} value={otp} onChange={setOtp} label="4-digit code" disabled={!unlocked || code.state.status === 'loading'} />
      <Button variant="outline" disabled={!unlocked || otp.length !== 4 || code.state.status === 'loading'} onClick={() => void submit()}>{code.state.status === 'loading' ? <Loader2 className="animate-spin" /> : unlocked ? null : <Lock />}Confirm</Button>
    </div>
    <FlowMessage state={code.state} />
  </div>;
}

function IssueDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (note: string) => void }) {
  const [reason, setReason] = useState<string>(ISSUE_REASONS[0]);
  const [note, setNote] = useState('');
  return <Dialog open={open} onOpenChange={o => !o && onClose()}><DialogContent><DialogTitle>Report an issue</DialogTitle><DialogDescription>The job pauses and the vendor and manager get a notification.</DialogDescription>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-2">{ISSUE_REASONS.map(r => <label key={r} className="flex items-center gap-2 rounded-md border border-border p-2.5 text-sm"><input type="radio" checked={reason === r} onChange={() => setReason(r)} className="accent-primary" />{r}</label>)}</div>
    <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} className="input-premium" placeholder="Describe what happened" aria-label="What happened" />
    <Button onClick={() => { onDone(`${reason}${note ? `: ${note}` : ''}`); onClose(); setNote(''); }}>Report and pause job</Button>
  </DialogContent></Dialog>;
}
