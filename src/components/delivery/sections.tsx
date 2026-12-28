import {deliveryDemo} from '@/lib/delivery/registration';
import { useState } from 'react';
import { StackTable } from '@/components/portal/stack-table';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarClock, Car, FileCheck, Image as ImageIcon, IndianRupee, Inbox, Lock, MapPin, Package, Phone, Plus, Share2, ShieldAlert, Star, Trash2, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Empty, PageTitle, Panel, Stat, inr, shortDate, timeAgo } from '@/components/portal/format';
import { Bars, lastWeeks } from '@/components/portal/charts';
import { useConfirm } from '@/components/portal/confirm';
import { LiveMap, type LiveMapPin } from '@/components/live-map';
import { deliveryQuery, portalQuery } from '@/lib/portal-query';
import { updatePartnerStatus, type JobView } from '@/lib/delivery-actions';
import { recordActivity } from '@/lib/portal-actions';
import { useLocalList } from '@/lib/delivery/ui-state';
import { DOCS, VEHICLES, daysUntil, type DocStatus } from '@/lib/delivery/constants';
import { docUploaded, type PartnerProfile } from '@/lib/delivery/profile';
import { Chip, DocBadge, LiveBadge, TextIn } from './ui';
import { EncryptedNote, EncryptedProof, ProofDrop } from '@/components/trust/encrypted-proof';
import { PrivateImage } from '@/components/storage/private-file';
import { LedgerRecordCard } from '@/components/ledger/ledger';
import { TrustScoreBadge } from '@/components/trust/trust-score';
import { SecurityCentre } from '@/components/security/security-centre';
import { useStepUp } from '@/components/security/step-up';
import { AvailabilityStep } from './onboarding';
import { ActiveDelivery, JobRequests } from './jobs';
import type { DeliveryGo, PartnerPatch } from './workspace';

export const shiftsKey = (id: string) => `delivery.shifts.${id}`;
export const vehicleLogKey = (id: string) => `delivery.vehicleLog.${id}`;
type Shift = { id: string; date: string; start: string; end: string; note: string };
type LogEntry = { id: string; date: string; kind: 'Fuel' | 'Service' | 'Repair' | 'Odometer'; amount: number; odometer: number | null; note: string };

const fee = (j: JobView) => j.agreed_fee ?? j.fee;
function useMine() {
  const { data } = useQuery(deliveryQuery);
  const me = data?.me ?? '';
  const jobs = data?.jobs ?? [];
  return { me, jobs, done: jobs.filter(j => j.partner_id === me && j.status === 'completed').sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? '')) };
}
/** Document status from what the partner uploaded and the expiry dates entered. */
export function docStatus(p: PartnerProfile, key: string): { status: DocStatus; expiry?: string | undefined; days: number | null } {
  const d = DOCS.find(x => x.key === key)!;
  const expiry = d.fields?.find(f => f.type === 'date') ? p.docs[d.fields.find(f => f.type === 'date')!.key] : undefined;
  const days = daysUntil(expiry);
  if (!docUploaded(p, key)) return { status: 'Not uploaded', expiry, days };
  if (days !== null && days < 0) return { status: 'Expired', expiry, days };
  return { status: p.approved ? 'Verified' : 'Under review', expiry, days };
}

export function DeliverySections({ section, p, patch, go, demo }: { demo?:{open:number;active:number}; section: string; p: PartnerProfile; patch: PartnerPatch; go: DeliveryGo }) {
  if (section === 'jobs') return <JobRequests p={p} go={go} />;
  if (section === 'active') return <ActiveDelivery p={p} go={go} />;
  if (section === 'history') return <TripHistory go={go} />;
  if (section === 'earnings') return <Earnings />;
  if (section === 'shifts') return <Shifts p={p} patch={patch} />;
  if (section === 'documents') return <Documents p={p} patch={patch} />;
  if (section === 'vehicle') return <VehicleLog p={p} />;
  if (section === 'safety') return <Safety p={p} />;
  if (section === 'ratings') return <Ratings />;
  if (section === 'security') return <SecurityCentre role="delivery" />;
  if (section === 'partner') return <PartnerDetails p={p} patch={patch} />;
  return <Overview p={p} go={go} extraOpen={demo?.open??0} extraActive={demo?.active??0} />;
}

function Overview({ p, go,extraOpen,extraActive }: { p: PartnerProfile; go: DeliveryGo; extraOpen:number;extraActive:number }) {
  const { me, jobs, done } = useMine();
  const { data: portal } = useQuery(portalQuery);
  const offers = jobs.filter(j => j.status === 'open' && j.offers.some(o => o.partner_id === me && o.status === 'pending'));
  const active = jobs.filter(j => j.status === 'assigned' && j.partner_id === me);
  const today = new Date().toDateString();
  const todayEarn = done.filter(j => j.completed_at && new Date(j.completed_at).toDateString() === today).reduce((s, j) => s + fee(j), 0);
  const rated = done.filter(j => typeof j.partner_rating === 'number');
  const avg = rated.length ? (rated.reduce((s, j) => s + (j.partner_rating as number), 0) / rated.length).toFixed(1) : null;
  const expiring = DOCS.map(d => ({ d, s: docStatus(p, d.key) })).filter(x => x.s.days !== null && x.s.days <= 30);
  const pins: LiveMapPin[] = [...(p.lat != null && p.lng != null ? [{ id: 'me', latitude: p.lat, longitude: p.lng, label: 'You', kind: 'me' as const, live: p.online }] : []),
    ...[...offers, ...active].flatMap(j => j.pickup_lat != null && j.pickup_lng != null ? [{ id: j.id, latitude: j.pickup_lat, longitude: j.pickup_lng, label: `${j.vendor_name}${j.distance_to_pickup != null ? ` · ${j.distance_to_pickup} km` : ''}`, kind: 'vendor' as const }] : [])];
  return <div className="space-y-5">
    <PageTitle title={`Hi ${p.name.split(' ')[0] || 'there'}`} subtitle={<span className="inline-flex items-center gap-2">{p.online ? <LiveBadge label="Online" /> : 'Offline'} · {p.vehicle || 'Vehicle not set'}</span>} />
    {!deliveryDemo && expiring.length > 0 && <div className="flex flex-wrap items-center gap-3 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm"><AlertTriangle className="h-4 w-4 text-warning" /><span className="flex-1">{expiring.map(x => `${x.d.title} ${x.s.days! < 0 ? 'has expired' : `expires in ${x.s.days} day${x.s.days === 1 ? '' : 's'}`}`).join(' · ')}</span><Button size="sm" variant="outline" onClick={() => go('documents')}>Update</Button></div>}
    <div className="grid-tiles">
      <Stat label="New job requests" value={offers.length+extraOpen} icon={Inbox} onClick={() => go('jobs')} />
      <Stat label="Active deliveries" value={active.length+extraActive} icon={Truck} onClick={() => go('active')} />
      <Stat label="Today's earnings" value={inr(todayEarn)} icon={IndianRupee} onClick={() => go('earnings')} />
      <Stat label="Rating" value={avg ? `${avg} ★` : 'New'} hint={`${rated.length} rating${rated.length === 1 ? '' : 's'}`} icon={Star} onClick={() => go('ratings')} />
    </div>
    {(!deliveryDemo||pins.length>0) && <Panel title="Around you" action={<LiveBadge label={p.location === 'on' && p.online ? 'Live' : 'Location off'} />}><LiveMap pins={pins} height="h-[max(16rem,45svh)] sm:h-72" /></Panel>}
    <Panel title="Recent activity">{portal?.activity.length ? <ul className="space-y-2">{portal.activity.slice(0, 6).map(a => <li key={a.id} className="flex justify-between gap-3 text-sm"><span><b className="font-semibold">{a.action}</b> <span className="text-muted-foreground">· {a.detail}</span></span><span className="shrink-0 text-xs text-muted-foreground">{timeAgo(a.created_at)}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">Your trips and actions will appear here.</p>}</Panel>
  </div>;
}

function TripHistory({ go }: { go: DeliveryGo }) {
  const { done } = useMine();
  const [proof, setProof] = useState<JobView | null>(null);
  if (!done.length) return <><PageTitle title="Trip history" /><Empty icon={Package} title="No regular database trips yet" action={<Button onClick={() => go('jobs')}>See job requests</Button>}>Completed deliveries appear here with their proof photos.</Empty></>;
  return <div><PageTitle title="Trip history" subtitle={`${done.length} completed deliver${done.length === 1 ? 'y' : 'ies'}`} />
    <StackTable className="rounded-xl border border-border bg-card"><table className="w-full min-w-[760px] text-sm"><thead className="border-b border-border text-left text-muted-foreground"><tr>{['Job', 'Date', 'Route', 'Fee', 'Rating', 'Ledger proof', 'Photos'].map(h => <th key={h} className="p-3 font-medium">{h}</th>)}</tr></thead>
      <tbody>{done.map(j => <tr key={j.id} className="border-b border-border last:border-0"><td className="p-3 font-medium">{j.code}</td><td className="p-3">{shortDate(j.completed_at)}</td><td className="max-w-64 p-3 text-muted-foreground">{j.vendor_name} → {j.manager_name}</td><td className="p-3">{inr(fee(j))}</td><td className="p-3">{j.partner_rating ? `${j.partner_rating} ★` : '—'}</td><td className="p-3"><LedgerRecordCard compact kind="delivery_completed" refId={j.id} /></td><td className="p-3"><button type="button" className="inline-flex items-center gap-1 rounded-md font-medium text-primary" onClick={() => setProof(j)}><ImageIcon className="h-4 w-4" />View</button></td></tr>)}</tbody></table></StackTable>
    <Dialog open={!!proof} onOpenChange={o => !o && setProof(null)}><DialogContent><DialogTitle>Proof · {proof?.code}</DialogTitle><DialogDescription>Photos taken at pickup and delivery, and the ledger record of the completed trip.</DialogDescription>
      <div className="grid grid-cols-2 gap-3">{([['Pickup', proof?.pickup_photo], ['Delivery', proof?.drop_photo]] as const).map(([l, src]) => <figure key={l}><PrivateImage bucket="pod-photos" path={src || null} alt={`${l} proof`} className="h-40 w-full rounded-lg" /><figcaption className="mt-1 text-xs text-muted-foreground">{l}</figcaption></figure>)}</div>
      {proof && <LedgerRecordCard kind="delivery_completed" refId={proof.id} />}
    </DialogContent></Dialog>
  </div>;
}

function Earnings() {
  const { done } = useMine();
  if (!done.length) return <><PageTitle title="Earnings and payouts" /><Empty icon={IndianRupee} title="No regular database earnings yet">Fees from completed deliveries add up here, with weekly payout statements.</Empty></>;
  const at = (j: JobView) => Date.parse(j.completed_at ?? j.created_at);
  const weeks = lastWeeks(8);
  const chart = weeks.map(w => ({ name: w.name, Earnings: done.filter(j => at(j) >= w.start && at(j) < w.end).reduce((s, j) => s + fee(j), 0) }));
  const thisWeek = weeks[weeks.length - 1]!;
  const days = Array.from({ length: 7 }, (_, i) => { const s = thisWeek.start + i * 864e5; return { name: new Date(s).toLocaleDateString('en-IN', { weekday: 'short' }), Earnings: done.filter(j => at(j) >= s && at(j) < s + 864e5).reduce((t, j) => t + fee(j), 0) }; });
  const total = done.reduce((s, j) => s + fee(j), 0);
  const statements = weeks.slice().reverse().map(w => ({ w, jobs: done.filter(j => at(j) >= w.start && at(j) < w.end) })).filter(x => x.jobs.length);
  return <div className="space-y-5"><PageTitle title="Earnings and payouts" subtitle="From the agreed fee on each completed delivery." />
    <div className="grid-tiles"><Stat label="This week" value={inr(chart[chart.length - 1]!.Earnings)} icon={IndianRupee} /><Stat label="All time" value={inr(total)} hint={`${done.length} deliveries`} /><Stat label="Average per trip" value={inr(total / done.length)} /></div>
    <div className="grid gap-4 @xl:grid-cols-2"><Panel title="This week by day"><Bars data={days} bars={[{ key: 'Earnings', label: 'Earnings' }]} money /></Panel><Panel title="Last 8 weeks"><Bars data={chart} bars={[{ key: 'Earnings', label: 'Earnings' }]} money /></Panel></div>
    <Panel title="Payout history"><StackTable><table className="w-full text-sm"><thead className="text-left text-muted-foreground"><tr>{['Week of', 'Trips', 'Amount', 'Status'].map(h => <th key={h} className="pb-2 font-medium">{h}</th>)}</tr></thead>
      <tbody>{statements.map(({ w, jobs }) => <tr key={w.start} className="border-t border-border"><td className="py-2">{w.name}</td><td>{jobs.length}</td><td className="font-semibold">{inr(jobs.reduce((s, j) => s + fee(j), 0))}</td><td><span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${w === thisWeek ? 'bg-warning/15 text-warning' : 'bg-secondary text-secondary-foreground'}`}>{w === thisWeek ? 'This week' : 'Statement ready'}</span></td></tr>)}</tbody></table></StackTable>
      <p className="mt-3 text-xs text-muted-foreground">Bank payouts are not connected yet; statements show what you earned each week.</p></Panel>
  </div>;
}

function Shifts({ p, patch }: { p: PartnerProfile; patch: PartnerPatch }) {
  const [shifts, setShifts] = useLocalList<Shift>(shiftsKey(p.email || 'me'));
  const [f, setF] = useState({ date: new Date().toISOString().slice(0, 10), start: p.start, end: p.end, note: '' });
  const upcoming = shifts.filter(s => s.date >= new Date().toISOString().slice(0, 10)).sort((a, b) => `${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`));
  return <div className="space-y-5"><PageTitle title="Shift scheduler" subtitle="Plan when you'll be online." />
    <Panel title="Usual availability"><AvailabilityStep p={p} patch={patch} /></Panel>
    <div className="grid gap-4 @xl:grid-cols-2">
      <Panel title="Add a shift"><div className="grid gap-3 sm:grid-cols-3"><TextIn label="Date" type="date" value={f.date} onChange={e => setF({ ...f, date: e.target.value })} /><TextIn label="Start" type="time" value={f.start} onChange={e => setF({ ...f, start: e.target.value })} /><TextIn label="End" type="time" value={f.end} onChange={e => setF({ ...f, end: e.target.value })} /></div>
        <div className="mt-3"><TextIn label="Note (optional)" value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="e.g. Morning rush, Gandhipuram" /></div>
        <Button className="mt-3" disabled={!f.date || f.start >= f.end} onClick={() => { setShifts(x => [...x, { id: crypto.randomUUID(), ...f }]); recordActivity('Planned a shift', `${f.date} ${f.start}–${f.end}`); toast.success('Shift added.'); }}><Plus />Add shift</Button></Panel>
      <Panel title="Upcoming shifts">{upcoming.length === 0 ? <p className="text-sm text-muted-foreground">No shifts planned.</p> : <ul className="divide-y divide-border">{upcoming.map(s => <li key={s.id} className="flex items-center gap-3 py-2.5 text-sm"><CalendarClock className="h-4 w-4 text-primary" /><span className="flex-1"><b>{new Date(s.date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</b> · {s.start}–{s.end}{s.note && <span className="block text-xs text-muted-foreground">{s.note}</span>}</span><Button size="icon" variant="ghost" aria-label="Remove shift" onClick={() => setShifts(x => x.filter(y => y.id !== s.id))}><Trash2 /></Button></li>)}</ul>}</Panel>
    </div>
  </div>;
}

function Documents({ p, patch }: { p: PartnerProfile; patch: PartnerPatch }) {
  const [open, setOpen] = useState<string | null>(null);
  const doc = DOCS.find(d => d.key === open);
  const setDoc = (k: string, v: string) => patch(cur => ({ docs: { ...cur.docs, [k]: v } }));
  return <div className="space-y-3"><PageTitle title="Documents" subtitle="Keep your documents current. Reminders start 30 days before expiry." />
    {DOCS.map(d => { const s = docStatus(p, d.key); const sides = (d.sides ?? ['File']).map(x => ({ side: x, src: p.docs[`${d.key}.${x}`] })).filter(x => x.src); return <div key={d.key} className="space-y-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3"><FileCheck className="h-5 w-5 shrink-0 text-primary" /><div><p className="font-medium">{d.title}</p><p className="text-xs text-muted-foreground">{s.expiry ? `Expires ${shortDate(s.expiry)}` : 'No expiry date'}</p></div></div>
        <div className="flex items-center gap-2">{s.days !== null && s.days <= 30 && <span className="inline-flex items-center gap-1 rounded-md bg-warning/15 px-2 py-0.5 text-xs font-semibold text-warning"><AlertTriangle className="h-3 w-3" />{s.days < 0 ? 'Expired' : `${s.days} days left`}</span>}<DocBadge status={s.status} /><Button size="sm" variant="outline" onClick={() => setOpen(d.key)}>{s.status === 'Not uploaded' ? 'Upload' : 'Update'}</Button></div>
      </div>
      {sides.length > 0 && <div className="grid max-w-md grid-cols-2 gap-2">{sides.map(x => <EncryptedProof key={x.side} compact src={x.src!} label={d.sides ? x.side : 'Document'} />)}</div>}
      <EncryptedNote />
    </div>; })}
    <Dialog open={!!doc} onOpenChange={o => !o && setOpen(null)}><DialogContent className="max-h-[90dvh] overflow-y-auto"><DialogTitle>{doc?.title}</DialogTitle><DialogDescription>Upload a clear photo or take one with the camera, and keep the details current.</DialogDescription>
      {doc?.fields && <div className="grid gap-3 sm:grid-cols-2">{doc.fields.map(f => <TextIn key={f.key} label={f.label} type={f.type ?? 'text'} value={p.docs[f.key] ?? ''} onChange={e => setDoc(f.key, e.target.value)} />)}</div>}
      {doc && <div className={`grid gap-3 ${doc.sides ? 'sm:grid-cols-2' : ''}`}>{(doc.sides ?? ['File']).map(s => <ProofDrop key={s} label={doc.sides ? s : 'Document'} value={p.docs[`${doc.key}.${s}`]} onChange={v => setDoc(`${doc.key}.${s}`, v)} />)}</div>}
      <Button onClick={() => { setOpen(null); recordActivity('Updated a document', doc?.title ?? ''); toast.success('Document saved.'); }}>Done</Button>
    </DialogContent></Dialog>
  </div>;
}

function VehicleLog({ p }: { p: PartnerProfile }) {
  const [log, setLog] = useLocalList<LogEntry>(vehicleLogKey(p.email || 'me'));
  const [f, setF] = useState({ date: new Date().toISOString().slice(0, 10), kind: 'Fuel' as LogEntry['kind'], amount: '', odometer: '', note: '' });
  const month = new Date().toISOString().slice(0, 7);
  const spent = log.filter(e => e.date.startsWith(month)).reduce((s, e) => s + e.amount, 0);
  const odo = Math.max(0, ...log.map(e => e.odometer ?? 0));
  return <div className="space-y-5"><PageTitle title="Vehicle log" subtitle={`${p.vehicle || 'Vehicle'}${p.reg ? ` · ${p.reg}` : ''}`} />
    <div className="grid-tiles"><Stat label="Spent this month" value={inr(spent)} icon={IndianRupee} /><Stat label="Entries" value={log.length} icon={Car} /><Stat label="Last odometer" value={odo ? `${odo.toLocaleString('en-IN')} km` : '—'} /></div>
    <Panel title="Add entry"><div className="grid gap-3 sm:grid-cols-5">
      <TextIn label="Date" type="date" value={f.date} onChange={e => setF({ ...f, date: e.target.value })} />
      <label className="block text-sm"><span className="mb-1 block font-medium">Type</span><select className="input-premium py-2" value={f.kind} onChange={e => setF({ ...f, kind: e.target.value as LogEntry['kind'] })}>{['Fuel', 'Service', 'Repair', 'Odometer'].map(k => <option key={k}>{k}</option>)}</select></label>
      <TextIn label="Amount (₹)" type="number" inputMode="decimal" min={0} value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} />
      <TextIn label="Odometer (km)" type="number" inputMode="decimal" min={0} value={f.odometer} onChange={e => setF({ ...f, odometer: e.target.value })} />
      <TextIn label="Note" value={f.note} onChange={e => setF({ ...f, note: e.target.value })} />
    </div><Button className="mt-3" disabled={!f.date || (f.kind !== 'Odometer' && !(Number(f.amount) > 0)) || (f.kind === 'Odometer' && !(Number(f.odometer) > 0))} onClick={() => { setLog(x => [{ id: crypto.randomUUID(), date: f.date, kind: f.kind, amount: Number(f.amount) || 0, odometer: f.odometer ? Number(f.odometer) : null, note: f.note }, ...x]); recordActivity('Added a vehicle log entry', `${f.kind} · ${f.date}`); setF({ ...f, amount: '', odometer: '', note: '' }); }}><Plus />Add entry</Button></Panel>
    {log.length === 0 ? <Empty icon={Car} title="No entries yet">Track fuel, service and repairs to see what your vehicle costs each month.</Empty> :
      <StackTable className="rounded-xl border border-border bg-card"><table className="w-full text-sm"><thead className="border-b border-border text-left text-muted-foreground"><tr>{['Date', 'Type', 'Amount', 'Odometer', 'Note', ''].map(h => <th key={h} className="p-3 font-medium">{h}</th>)}</tr></thead>
        <tbody>{log.map(e => <tr key={e.id} className="border-b border-border last:border-0"><td className="p-3">{shortDate(e.date)}</td><td className="p-3">{e.kind}</td><td className="p-3">{e.amount ? inr(e.amount) : '—'}</td><td className="p-3">{e.odometer ? `${e.odometer.toLocaleString('en-IN')} km` : '—'}</td><td className="p-3 text-muted-foreground">{e.note}</td><td className="p-3 text-right"><Button size="icon" variant="ghost" aria-label="Delete entry" onClick={() => setLog(x => x.filter(y => y.id !== e.id))}><Trash2 /></Button></td></tr>)}</tbody></table></StackTable>}
  </div>;
}

function Safety({ p }: { p: PartnerProfile }) {
  const confirm = useConfirm();
  const [sos, setSos] = useState(false);
  const mapLink = p.lat != null && p.lng != null ? `https://maps.google.com/?q=${p.lat},${p.lng}` : null;
  async function trigger() {
    if (!await confirm({ title: 'Open SOS?', description: 'Use this only in an emergency. Your emergency contact and live location are shown so you can call and share right away.', confirmLabel: 'Open SOS', destructive: true })) return;
    recordActivity('SOS triggered', mapLink ?? 'Location unavailable'); setSos(true);
  }
  return <div className="space-y-5"><PageTitle title="Safety centre" subtitle="Help when you need it." />
    <section className="flex flex-col items-center gap-4 rounded-2xl border border-destructive/30 bg-destructive/5 p-8 text-center">
      <button type="button" onClick={trigger} className="flex h-32 w-32 items-center justify-center rounded-full bg-destructive text-2xl font-extrabold text-destructive-foreground shadow-[0_20px_50px_-15px_var(--destructive)] transition hover:scale-105 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-destructive/40" aria-label="SOS emergency">SOS</button>
      <p className="max-w-sm text-sm text-muted-foreground">Press in an emergency. It shows your emergency contact, a one-tap call to 112 and your location to share.</p>
    </section>
    <div className="grid gap-4 @xl:grid-cols-2">
      <Panel title="Emergency contact">{p.emName ? <div className="flex items-center justify-between gap-3"><div><p className="font-semibold">{p.emName}</p><p className="text-sm text-muted-foreground">{p.emPhone}</p></div><Button asChild variant="outline"><a href={`tel:${p.emPhone}`}><Phone />Call</a></Button></div> : <p className="text-sm text-muted-foreground">Add one in Partner details.</p>}</Panel>
      <Panel title="Safety tips"><ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground"><li>Hand over goods only after the code is confirmed.</li><li>Never open packages.</li><li>Report problems from the active delivery screen — the job pauses.</li><li>Keep live location on while working.</li></ul></Panel>
    </div>
    <Dialog open={sos} onOpenChange={setSos}><DialogContent><DialogTitle className="flex items-center gap-2 text-destructive"><ShieldAlert />Get help now</DialogTitle><DialogDescription>Call your contact and share your live location.</DialogDescription>
      <div className="space-y-2">{p.emPhone && <Button asChild className="w-full" variant="destructive"><a href={`tel:${p.emPhone}`}><Phone />Call {p.emName || 'emergency contact'}</a></Button>}<Button asChild className="w-full" variant="outline"><a href="tel:112"><Phone />Call 112</a></Button>
        {mapLink ? <Button className="w-full" variant="outline" onClick={() => { void navigator.clipboard?.writeText(mapLink); toast.success('Location link copied.'); }}><Share2 />Copy my location link</Button> : <p className="text-sm text-muted-foreground"><MapPin className="mr-1 inline h-4 w-4" />Location unavailable.</p>}</div>
    </DialogContent></Dialog>
  </div>;
}

function Ratings() {
  const { me, done } = useMine();
  const rated = done.filter(j => typeof j.partner_rating === 'number');
  const avg = rated.length ? rated.reduce((s, j) => s + (j.partner_rating as number), 0) / rated.length : null;
  const counts = [5, 4, 3, 2, 1].map(n => ({ n, c: rated.filter(j => j.partner_rating === n).length }));
  return <div className="space-y-4"><PageTitle title="Trust score and ratings" subtitle={avg != null ? `${avg.toFixed(1)} ★ from ${rated.length} rating${rated.length > 1 ? 's' : ''}` : 'Your trust score is worked out automatically. Ratings appear after vendors rate a delivery.'} />
    <div className="grid gap-4 @xl:grid-cols-2">
      <Panel title="Trust score">{me ? <TrustScoreBadge subjectId={me} kind="partner" size="lg" /> : null}<p className="mt-3 text-xs text-muted-foreground">Tap the score to see the five parts: documents, deliveries done, ratings, response time and declined jobs.</p></Panel>
      <Panel title="Rating breakdown">
        <ul className="space-y-2">{counts.map(({ n, c }) => <li key={n} className="flex items-center gap-3 text-sm"><span className="inline-flex w-10 shrink-0 items-center gap-1 font-semibold">{n}<Star className="h-3.5 w-3.5 fill-warning text-warning" /></span>
          <span className="h-2 flex-1 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${c} rating${c === 1 ? '' : 's'} of ${n} stars`}><span className="block h-full rounded-full bg-warning" style={{ width: `${rated.length ? (c / rated.length) * 100 : 0}%` }} /></span>
          <span className="w-6 shrink-0 text-right text-muted-foreground">{c}</span></li>)}</ul>
      </Panel>
    </div>
    {!rated.length ? <Empty icon={Star} title="No ratings yet">Vendors can rate you after each delivery. Ratings show to vendors choosing a partner.</Empty> :
      <ul className="space-y-3">{rated.map(j => <li key={j.id} className="rounded-xl border border-border bg-card p-4"><div className="flex items-center justify-between"><p className="font-semibold">{j.vendor_name}</p><span className="inline-flex">{[1, 2, 3, 4, 5].map(k => <Star key={k} className={`h-4 w-4 ${k <= (j.partner_rating ?? 0) ? 'fill-warning text-warning' : 'text-muted-foreground'}`} />)}</span></div><p className="text-xs text-muted-foreground">{j.code} · {shortDate(j.completed_at)}</p>{j.partner_feedback && <p className="mt-2 text-sm">“{j.partner_feedback}”</p>}</li>)}</ul>}
  </div>;
}

function PartnerDetails({ p, patch }: { p: PartnerProfile; patch: PartnerPatch }) {
  return <div className="space-y-4"><PageTitle title="Partner details" subtitle="Vehicle, emergency contact and payout details." />
    <Panel title="Account"><div className="grid gap-3 sm:grid-cols-2">{[['Role', 'Delivery Partner'], ['Status', p.approved ? 'Approved' : 'Under review']].map(([l, v]) => <div key={l} className="flex items-center justify-between rounded-md border border-border bg-muted/50 p-3 text-sm"><div><p className="text-xs text-muted-foreground">{l}</p><p className="font-medium">{v}</p></div><span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Lock className="h-3.5 w-3.5" />Locked</span></div>)}</div></Panel>
    <Panel title="Vehicle"><div className="mb-3 flex flex-wrap gap-2">{VEHICLES.map(v => <Chip key={v} active={p.vehicle === v} onClick={() => { patch({ vehicle: v }); void updatePartnerStatus({ data: { vehicle: v } }); }}>{v}</Chip>)}</div><div className="grid gap-3 sm:grid-cols-3"><TextIn label="Registration number" value={p.reg} onChange={e => patch({ reg: e.target.value.toUpperCase() })} /><TextIn label="Make and model" value={p.make} onChange={e => patch({ make: e.target.value })} /><TextIn label="Capacity (kg)" type="number" inputMode="decimal" value={p.capacity} onChange={e => patch({ capacity: e.target.value })} /></div></Panel>
    <Panel title="Emergency contact"><div className="grid gap-3 sm:grid-cols-2"><TextIn label="Name" value={p.emName} onChange={e => patch({ emName: e.target.value })} /><TextIn label="Phone" type="tel" inputMode="tel" value={p.emPhone} onChange={e => patch({ emPhone: e.target.value })} /></div></Panel>
    <PayoutDetails p={p} patch={patch} />
  </div>;
}

/** Payout details are shown masked. Changing them needs the step-up check first. */
function PayoutDetails({ p, patch }: { p: PartnerProfile; patch: PartnerPatch }) {
  const stepUp = useStepUp();
  const [f, setF] = useState<null | { holder: string; bank: string; acct: string; ifsc: string; upi: string }>(null);
  const mask = (v: string) => v ? `•••• ${v.slice(-4)}` : 'Not set';
  const start = async () => { if (await stepUp('Change payout details')) setF({ holder: p.holder, bank: p.bank, acct: p.acct, ifsc: p.ifsc, upi: p.upi }); };
  const valid = !!f && f.holder.trim() && f.bank.trim() && f.acct.length >= 9 && f.acct.length <= 18 && /^[A-Z]{4}0[A-Z0-9]{6}$/.test(f.ifsc) && (!f.upi || /^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(f.upi));
  return <Panel title="Payout details" action={<Button size="sm" variant="outline" onClick={() => void start()}><Lock />Change payout details</Button>}>
    <dl className="grid gap-3 text-sm sm:grid-cols-2">{[['Account holder', p.holder || 'Not set'], ['Bank', p.bank || 'Not set'], ['Account number', mask(p.acct)], ['IFSC', p.ifsc || 'Not set'], ['UPI ID', p.upi || 'Not set']].map(([l, v]) => <div key={l} className="rounded-md border border-border bg-muted/40 p-3"><dt className="text-xs text-muted-foreground">{l}</dt><dd className="font-medium">{v}</dd></div>)}</dl>
    <p className="mt-3 text-xs text-muted-foreground">For your safety, changing payout details needs a fresh code.</p>
    <Dialog open={!!f} onOpenChange={o => !o && setF(null)}><DialogContent><DialogTitle>Change payout details</DialogTitle><DialogDescription>Check the details carefully. Payouts go to this account.</DialogDescription>
      {f && <div className="grid gap-3 sm:grid-cols-2"><TextIn label="Account holder" value={f.holder} onChange={e => setF({ ...f, holder: e.target.value })} /><TextIn label="Bank name" value={f.bank} onChange={e => setF({ ...f, bank: e.target.value })} /><TextIn label="Account number" inputMode="numeric" value={f.acct} onChange={e => setF({ ...f, acct: e.target.value.replace(/\D/g, '') })} /><TextIn label="IFSC" value={f.ifsc} onChange={e => setF({ ...f, ifsc: e.target.value.toUpperCase() })} placeholder="SBIN0001234" /><TextIn label="UPI ID" value={f.upi} onChange={e => setF({ ...f, upi: e.target.value })} placeholder="name@upi" /></div>}
      {!valid && <p className="text-xs text-muted-foreground">Account number 9–18 digits and a valid IFSC (e.g. SBIN0001234) are needed.</p>}
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setF(null)}>Cancel</Button><Button disabled={!valid} onClick={() => { if (!f) return; patch({ ...f, acct2: f.acct }); recordActivity('Changed payout details', `${f.bank} · ••••${f.acct.slice(-4)}`); setF(null); toast.success('Payout details saved.'); }}>Save</Button></div>
    </DialogContent></Dialog>
  </Panel>;
}
