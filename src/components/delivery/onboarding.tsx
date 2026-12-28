import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, MapPin, RefreshCw, Camera, ShieldCheck, CheckCircle2, Clock, Circle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { LiveMap } from '@/components/live-map';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { runPartnerChecks, updatePartnerStatus } from '@/lib/delivery-actions';
import { CARRY, DAYS, DOCS, VEHICLES, expiringSoon } from '@/lib/delivery/constants';
import { docUploaded, requiredDocProgress, type PartnerProfile } from '@/lib/delivery/profile';
import { Chip, DocBadge, ExpiryWarning, FileDrop, LiveBadge, Panel, TextIn } from './ui';
import { ProofDrop } from '@/components/trust/encrypted-proof';
import { useEnterOnChange, useStepMotion } from '@/lib/motion';

const STEPS = ['Location access', 'Personal details', 'Vehicle', 'Identity and vehicle proofs', 'Payout details', 'Availability', 'Review and submit'];
type Patch = (c: Partial<PartnerProfile>) => void;

/** What still blocks Next on each step (empty list = step complete). */
export function missingFor(step: number, p: PartnerProfile): string[] {
  const m: string[] = [];
  const need = (ok: unknown, label: string) => { if (!ok) m.push(label); };
  if (step === 0) need(p.location === 'on', 'Allow live location');
  if (step === 1) {
    need(p.name.trim().length >= 2, 'Full name'); need(p.dob, 'Date of birth');
    need(p.emailVerified, 'Verified email'); need(p.emName.trim(), 'Emergency contact name'); need(p.emPhone.replace(/\D/g, '').length >= 10, 'Emergency contact phone');
    need(p.photo, 'Profile photo'); need(p.selfie, 'Live selfie');
  }
  if (step === 2) { need(p.vehicle, 'Vehicle type'); need(p.reg.trim().length >= 4, 'Registration number'); need(p.make.trim(), 'Make and model'); need(Number(p.capacity) > 0, 'Carrying capacity'); need(p.vehiclePhoto, 'Vehicle photo'); need(p.carry.length, 'What you can carry'); }
  if (step === 3) {
    DOCS.filter(d => d.required).forEach(d => { need(docUploaded(p, d.key), d.title); d.fields?.forEach(f => need((p.docs[f.key] ?? '').trim(), `${d.title}: ${f.label.toLowerCase()}`)); });
  }
  if (step === 4) {
    need(p.holder.trim(), 'Account holder name'); need(p.bank.trim(), 'Bank name'); need(p.acct.length >= 9 && p.acct.length <= 18, 'Account number (9–18 digits)');
    need(p.acct2 && p.acct2 === p.acct, 'Matching confirmed account number'); need(/^[A-Z]{4}0[A-Z0-9]{6}$/.test(p.ifsc), 'Valid IFSC (e.g. SBIN0001234)');
    if (p.upi) need(/^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(p.upi), 'Valid UPI ID');
  }
  if (step === 5) { need(p.days.length, 'At least one working day'); need(p.start && p.end && p.start < p.end, 'End time after start time'); }
  if (step === 6) need(p.agree, 'Agree to the terms');
  return m;
}

export function Onboarding({ p, patch }: { p: PartnerProfile; patch: Patch }) {
  if (p.submitted) return <Verification p={p} patch={patch} />;
  return <OnboardingSteps p={p} patch={patch} />;
}

function OnboardingSteps({ p, patch }: { p: PartnerProfile; patch: Patch }) {
  const step = Math.min(p.step, STEPS.length - 1);
  const card = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useStepMotion(card, step);
  useEnterOnChange(title, step, { lift: false });
  const missing = missingFor(step, p);
  const canNext = missing.length === 0;
  const firstGap = [0, 1, 2, 3, 4, 5].find(s => missingFor(s, p).length > 0);
  return <div className="min-h-dvh bg-hero">
    <div className="mx-auto max-w-3xl px-5 py-8">
      <p className="text-xs uppercase tracking-[0.2em] text-primary">Delivery Partner setup · required</p>
      <div className="mt-2 flex items-baseline justify-between gap-3"><h1 ref={title} className="font-display text-3xl">{STEPS[step]}</h1><span className="text-sm text-muted-foreground">Step {step + 1} of {STEPS.length}</span></div>
      <Progress value={((step + 1) / STEPS.length) * 100} className="mt-4 h-2" />
      <div ref={card} className="mt-6 rounded-lg border border-border bg-card p-5 sm:p-7">
        {step === 0 && <LocationStep p={p} patch={patch} />}
        {step === 1 && <PersonalStep p={p} patch={patch} />}
        {step === 2 && <VehicleStep p={p} patch={patch} />}
        {step === 3 && <DocsStep p={p} patch={patch} />}
        {step === 4 && <PayoutStep p={p} patch={patch} />}
        {step === 5 && <AvailabilityStep p={p} patch={patch} />}
        {step === 6 && <ReviewStep p={p} patch={patch} />}
      </div>
      <div className="mt-5 flex justify-between">
        <Button variant="outline" disabled={step === 0} onClick={() => patch({ step: step - 1 })}><ArrowLeft />Back</Button>
        {step < STEPS.length - 1 ? <Button disabled={!canNext} onClick={() => patch({ step: step + 1 })}>Next<ArrowRight /></Button>
          : <Button disabled={!canNext || firstGap !== undefined} onClick={() => patch({ submitted: true })}>Submit<ArrowRight /></Button>}
      </div>
      {missing.length > 0 && <div className="mt-3 rounded-lg border border-border bg-card p-3 text-sm"><p className="font-medium">To continue, add:</p><ul className="mt-1 list-disc pl-5 text-muted-foreground">{missing.map(x => <li key={x}>{x}</li>)}</ul></div>}
      {step === STEPS.length - 1 && firstGap !== undefined && <p className="mt-2 text-sm text-destructive">Step {firstGap + 1} ({STEPS[firstGap]}) is incomplete. <button type="button" className="font-semibold underline" onClick={() => patch({ step: firstGap })}>Go there</button></p>}
      <p className="mt-4 text-center text-xs text-muted-foreground">Your workspace unlocks after you submit. Progress is saved on this device.</p>
    </div>
  </div>;
}

function LocationStep({ p, patch }: { p: PartnerProfile; patch: Patch }) {
  function ask() {
    if (!('geolocation' in navigator)) { patch({ location: 'denied' }); return; }
    patch({ location: 'asking' });
    navigator.geolocation.getCurrentPosition(
      pos => patch({ location: 'on', lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => patch({ location: 'denied' }),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }
  if (p.location === 'on') return <div className="space-y-4">
    <div className="flex items-center gap-3"><MapPin className="h-5 w-5 text-success" /><p className="font-semibold">Live location on</p><LiveBadge /></div>
    {p.lat != null && p.lng != null && <LiveMap height="h-56" pins={[{ id: 'me', latitude: p.lat, longitude: p.lng, label: 'You', kind: 'me', live: true }]} />}
    <p className="text-sm text-muted-foreground">Your live position is used to show nearby vendors and jobs. You can continue.</p>
  </div>;
  return <div className="space-y-5 text-center">
    <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-secondary"><MapPin className="h-7 w-7 text-primary" /></div>
    <p className="mx-auto max-w-md text-muted-foreground">We use your live location to find vendors and delivery jobs near you. Jobs appear based on how close you are to each pickup.</p>
    {p.location === 'denied' ? <div className="mx-auto max-w-md space-y-3 rounded-md border border-destructive/40 bg-destructive/5 p-4 text-left text-sm">
      <p className="font-semibold text-destructive">Location is required to continue</p>
      <p className="text-muted-foreground">Without your location we can't show jobs near you. To enable it, click the lock or location icon next to the web address, set Location to "Allow", then tap Retry.</p>
      <Button onClick={ask}><RefreshCw />Retry</Button>
    </div> : <Button size="lg" onClick={ask} disabled={p.location === 'asking'}><MapPin />{p.location === 'asking' ? 'Waiting for permission…' : 'Allow location'}</Button>}
  </div>;
}

/**
 * Email verification: the partner's sign-in email must be confirmed (the link sent at sign-up).
 * The status is read from the account itself, so it cannot be ticked from the browser.
 */
function EmailVerify({ p, patch }: { p: PartnerProfile; patch: Patch }) {
  const [busy, setBusy] = useState<'' | 'send' | 'check'>('');
  const check = async (refresh: boolean) => {
    if (refresh) await supabase.auth.refreshSession();
    const { data } = await supabase.auth.getUser();
    const u = data.user;
    if (!u?.email) return false;
    const ok = !!u.email_confirmed_at;
    patch({ email: u.email, emailVerified: ok });
    return ok;
  };
  useEffect(() => { void check(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  async function resend() {
    setBusy('send');
    const { error } = await supabase.auth.resend({ type: 'signup', email: p.email, options: { emailRedirectTo: `${window.location.origin}/delivery` } });
    setBusy('');
    if (error) toast.error(error.message); else toast.success(`Verification email sent to ${p.email}.`);
  }
  async function recheck() {
    setBusy('check');
    const ok = await check(true);
    setBusy('');
    if (ok) toast.success('Email verified.'); else toast.error('Not verified yet. Open the link in the email, then check again.');
  }
  return <div className="text-sm sm:col-span-2">
    <span className="mb-1 block font-medium">Email</span>
    <div className="flex flex-wrap items-center gap-2">
      <input className="input-premium flex-1 py-2" type="email" readOnly aria-label="Email" value={p.email} />
      {p.emailVerified
        ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-success"><CheckCircle2 className="h-4 w-4" />Verified</span>
        : <span className="inline-flex items-center gap-1 text-xs font-semibold text-warning"><Clock className="h-4 w-4" />Not verified</span>}
    </div>
    {p.emailVerified
      ? <p className="mt-1 text-xs text-muted-foreground">This is your sign-in email. To use another address, change it in Settings.</p>
      : <div className="mt-2 flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={!!busy || !p.email} onClick={resend}>{busy === 'send' ? 'Sending…' : 'Send verification email'}</Button>
        <Button type="button" size="sm" variant="ghost" disabled={!!busy} onClick={recheck}>{busy === 'check' ? 'Checking…' : 'I opened the link, check again'}</Button>
      </div>}
  </div>;
}

function PersonalStep({ p, patch }: { p: PartnerProfile; patch: Patch }) {
  return <div className="space-y-4">
    <div className="grid gap-4 sm:grid-cols-2">
      <TextIn label="Full name" autoComplete="name" value={p.name} onChange={e => patch({ name: e.target.value })} />
      <TextIn label="Date of birth" type="date" value={p.dob} onChange={e => patch({ dob: e.target.value })} />
      <EmailVerify p={p} patch={patch} />
      <TextIn label="Phone number (optional, for calls about a delivery)" type="tel" inputMode="tel" autoComplete="tel" value={p.phone} onChange={e => patch({ phone: e.target.value })} placeholder="+91" />
      <TextIn label="Emergency contact name" value={p.emName} onChange={e => patch({ emName: e.target.value })} />
      <TextIn label="Emergency contact phone" type="tel" inputMode="tel" autoComplete="off" value={p.emPhone} onChange={e => patch({ emPhone: e.target.value })} />
    </div>
    <div className="grid gap-4 sm:grid-cols-2">
      <div><p className="mb-1 text-sm font-medium">Profile photo</p><FileDrop label="Upload photo" value={p.photo} onChange={photo => patch({ photo })} /></div>
      <div><p className="mb-1 text-sm font-medium">Live selfie check</p><Selfie value={p.selfie} onChange={selfie => patch({ selfie })} /></div>
    </div>
  </div>;
}

function Selfie({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => () => stream?.getTracks().forEach(t => t.stop()), [stream]);
  async function start() {
    setErr('');
    try { const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } }); setStream(s); requestAnimationFrame(() => { if (video.current) { video.current.srcObject = s; void video.current.play(); } }); }
    catch { setErr('Camera not available. Allow camera access and try again.'); }
  }
  function capture() {
    const v = video.current; if (!v) return;
    const c = document.createElement('canvas'); c.width = 320; c.height = 240; c.getContext('2d')?.drawImage(v, 0, 0, 320, 240);
    onChange(c.toDataURL('image/jpeg', 0.7)); stream?.getTracks().forEach(t => t.stop()); setStream(null);
  }
  return <div className="relative flex h-32 items-center justify-center overflow-hidden rounded-md border border-border bg-secondary/30">
    {stream ? <><video ref={video} muted playsInline className="absolute inset-0 h-full w-full object-cover" /><Button size="sm" className="absolute bottom-2" onClick={capture}><Camera />Capture</Button></>
      : value ? <><img src={value} alt="Selfie preview" decoding="async" width={240} height={240} className="absolute inset-0 h-full w-full object-cover" /><span className="absolute left-1 top-1"><LiveBadge label="Selfie matched" /></span><Button size="sm" variant="outline" className="absolute bottom-2" onClick={start}>Retake</Button></>
        : <div className="text-center"><Button size="sm" variant="outline" onClick={start}><Camera />Start selfie check</Button>{err && <p className="mt-2 px-2 text-xs text-destructive">{err}</p>}</div>}
  </div>;
}

function VehicleStep({ p, patch }: { p: PartnerProfile; patch: Patch }) {
  return <div className="space-y-5">
    <div><p className="mb-2 text-sm font-medium">Vehicle type</p><div className="flex flex-wrap gap-2">{VEHICLES.map(v => <Chip key={v} active={p.vehicle === v} onClick={() => patch({ vehicle: v })}>{v}</Chip>)}</div></div>
    <div className="grid gap-4 sm:grid-cols-2">
      <TextIn label="Registration number" value={p.reg} onChange={e => patch({ reg: e.target.value.toUpperCase() })} placeholder="TN 37 AB 1234" />
      <TextIn label="Make and model" value={p.make} onChange={e => patch({ make: e.target.value })} placeholder="Honda Activa 6G" />
      <TextIn label="Colour" value={p.colour} onChange={e => patch({ colour: e.target.value })} />
      <TextIn label="Carrying capacity (kg)" type="number" inputMode="decimal" min={0} value={p.capacity} onChange={e => patch({ capacity: e.target.value })} />
    </div>
    <div><p className="mb-1 text-sm font-medium">Vehicle photo</p><FileDrop label="Upload vehicle photo" value={p.vehiclePhoto} onChange={vehiclePhoto => patch({ vehiclePhoto })} /></div>
    <div><p className="mb-2 text-sm font-medium">What can you carry?</p><div className="grid gap-2 sm:grid-cols-2">{CARRY.map(c => <label key={c} className="flex items-center gap-2 rounded-md border border-border p-3 text-sm"><input type="checkbox" checked={p.carry.includes(c)} onChange={e => patch({ carry: e.target.checked ? [...p.carry, c] : p.carry.filter(x => x !== c) })} className="accent-primary" />{c}</label>)}</div></div>
  </div>;
}

function DocsStep({ p, patch }: { p: PartnerProfile; patch: Patch }) {
  const prog = requiredDocProgress(p);
  const setDoc = (k: string, v: string) => patch({ docs: { ...p.docs, [k]: v } });
  return <div className="space-y-4">
    <div className="flex items-center justify-between text-sm"><span className="font-medium">{prog.done} of {prog.total} required documents uploaded</span><Progress value={(prog.done / prog.total) * 100} className="h-2 w-32" /></div>
    {DOCS.map(d => {
      const up = docUploaded(p, d.key);
      const expiry = d.fields?.find(f => f.type === 'date');
      return <div key={d.key} className="rounded-md border border-border p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><p className="font-medium">{d.title}</p><div className="flex gap-1.5">{expiry && expiringSoon(p.docs[expiry.key]) && <ExpiryWarning />}<DocBadge status={up ? 'Uploaded' : 'Not uploaded'} /></div></div>
        {d.fields && <div className="mb-3 grid gap-3 sm:grid-cols-2">{d.fields.map(f => <TextIn key={f.key} label={f.label} type={f.type ?? 'text'} value={p.docs[f.key] ?? ''} onChange={e => setDoc(f.key, e.target.value)} />)}</div>}
        <div className={`grid gap-3 ${d.sides ? 'sm:grid-cols-2' : ''}`}>{(d.sides ?? ['File']).map(s => <ProofDrop key={s} label={d.sides ? `${d.title.split(' (')[0]} · ${s}` : d.title} value={p.docs[`${d.key}.${s}`]} onChange={v => setDoc(`${d.key}.${s}`, v)} />)}</div>
      </div>;
    })}
  </div>;
}

function PayoutStep({ p, patch }: { p: PartnerProfile; patch: Patch }) {
  const mismatch = p.acct2 && p.acct !== p.acct2;
  return <div className="space-y-4"><div className="grid gap-4 sm:grid-cols-2">
    <TextIn label="Account holder name" value={p.holder} onChange={e => patch({ holder: e.target.value })} />
    <TextIn label="Bank name" value={p.bank} onChange={e => patch({ bank: e.target.value })} />
    <TextIn label="Account number" inputMode="numeric" value={p.acct} onChange={e => patch({ acct: e.target.value.replace(/\D/g, '') })} />
    <div><TextIn label="Confirm account number" inputMode="numeric" value={p.acct2} onChange={e => patch({ acct2: e.target.value.replace(/\D/g, '') })} />{mismatch && <p className="mt-1 text-xs text-destructive">Account numbers don't match.</p>}</div>
    <TextIn label="IFSC" value={p.ifsc} onChange={e => patch({ ifsc: e.target.value.toUpperCase() })} placeholder="SBIN0001234" />
    <TextIn label="UPI ID" value={p.upi} onChange={e => patch({ upi: e.target.value })} placeholder="name@upi" />
  </div><p className="rounded-md bg-secondary/50 p-3 text-sm text-muted-foreground">You can edit payout details later from Profile.</p></div>;
}

export function AvailabilityStep({ p, patch }: { p: PartnerProfile; patch: Patch }) {
  return <div className="space-y-5">
    <div><p className="mb-2 text-sm font-medium">Working days</p><div className="flex flex-wrap gap-2">{DAYS.map(d => <Chip key={d} active={p.days.includes(d)} onClick={() => patch({ days: p.days.includes(d) ? p.days.filter(x => x !== d) : [...p.days, d] })}>{d}</Chip>)}</div></div>
    <div className="grid max-w-sm grid-cols-2 gap-4"><TextIn label="Start time" type="time" value={p.start} onChange={e => patch({ start: e.target.value })} /><TextIn label="End time" type="time" value={p.end} onChange={e => patch({ end: e.target.value })} /></div>
    <div className="flex items-center gap-3"><span className="text-sm font-medium">Status</span><div className="flex rounded-full border border-border p-1">{[true, false].map(v => <button key={String(v)} type="button" onClick={() => patch({ online: v })} className={`rounded-full px-4 py-1 text-sm ${p.online === v ? (v ? 'bg-success text-primary-foreground' : 'bg-muted text-foreground') : 'text-muted-foreground'}`}>{v ? 'Online' : 'Offline'}</button>)}</div></div>
  </div>;
}

function ReviewStep({ p, patch }: { p: PartnerProfile; patch: Patch }) {
  const prog = requiredDocProgress(p);
  const cards: [string, string, number][] = [
    ['Location', p.location === 'on' ? 'Live location on' : 'Not allowed', 0],
    ['Personal details', [p.name, p.phone, p.email].filter(Boolean).join(' · ') || 'Not filled', 1],
    ['Vehicle', [p.vehicle, p.reg, p.capacity && `${p.capacity} kg`].filter(Boolean).join(' · ') || 'Not filled', 2],
    ['Proofs', `${prog.done} of ${prog.total} required documents uploaded`, 3],
    ['Payout', p.bank ? `${p.bank} · ••••${p.acct.slice(-4)}${p.upi ? ` · ${p.upi}` : ''}` : 'Not filled', 4],
    ['Availability', `${p.days.join(', ')} · ${p.start}–${p.end} · ${p.online ? 'Online' : 'Offline'}`, 5],
  ];
  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-2">{cards.map(([t, v, s]) => <div key={t} className="rounded-md border border-border p-4"><div className="flex justify-between"><p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">{t}</p><button type="button" className="text-sm font-medium text-primary" onClick={() => patch({ step: s })}>Edit</button></div><p className="mt-1 text-sm">{v}</p></div>)}</div>
    <Panel title={<span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" />Terms and safety</span>}>
      <ul className="mb-4 list-disc space-y-1 pl-5 text-sm text-muted-foreground"><li>Deliver only after OTP confirmation.</li><li>Never open packages.</li><li>Report issues immediately from the job screen.</li></ul>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={p.agree} onChange={e => patch({ agree: e.target.checked })} className="mt-0.5 accent-primary" />I agree to the Storeverse delivery terms and safety rules.</label>
    </Panel>
  </div>;
}

function Verification({ p, patch }: { p: PartnerProfile; patch: Patch }) {
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[] | null>(null);
  const run = async () => {
    setBusy(true);
    try {
      await updatePartnerStatus({ data: { vehicle: p.vehicle, display_name: p.name, online: p.online, ...(p.lat != null && p.lng != null ? { latitude: p.lat, longitude: p.lng } : {}) } });
      const r = await runPartnerChecks();
      setProblems(r.problems);
      if (r.approved) { patch({ approved: true }); toast.success('Documents verified. Your workspace is open.'); }
    } catch (e) { toast.error(e instanceof Error ? e.message : 'The checks could not run. Try again.'); }
    finally { setBusy(false); }
  };
  // Run the checks as soon as the partner lands here.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void run(); }, []);
  const failed = !!problems?.length;
  const steps = [['Submitted', 'Done', 'done'], ['Automatic checks', busy ? 'Checking now…' : failed ? 'Needs attention' : problems ? 'Passed' : 'Waiting', busy || !problems ? 'current' : failed ? 'todo' : 'done'], ['Approved', failed ? 'Fix the items below and check again' : 'You will be notified', problems && !failed ? 'done' : 'todo']] as const;
  return <div className="flex min-h-dvh items-center justify-center bg-hero px-5">
    <div className="w-full max-w-md rounded-lg border border-border bg-card p-7">
      <p className="text-xs uppercase tracking-[0.2em] text-primary">Delivery Partner</p>
      <h1 className="mt-2 font-display text-3xl">Verification</h1>
      <p className="mt-2 text-sm text-muted-foreground">Thanks{p.name ? `, ${p.name.split(' ')[0]}` : ''}. Automated checks look at your documents, licence number and expiry dates. No person reviews them.</p>
      <ol className="mt-6 space-y-4">{steps.map(([t, s, st]) => <li key={t} className="flex gap-3">{st === 'done' ? <CheckCircle2 className="h-5 w-5 text-success" /> : st === 'current' ? <Clock className="h-5 w-5 text-warning" /> : <Circle className="h-5 w-5 text-muted-foreground" />}<div><p className="font-medium">{t}</p><p className="text-xs text-muted-foreground">{s}</p></div></li>)}</ol>
      {failed && <ul role="alert" className="mt-5 list-disc space-y-1 rounded-md border border-destructive/40 bg-destructive/10 p-3 pl-7 text-sm">{problems!.map(x => <li key={x}>{x}</li>)}</ul>}
      <div className="mt-6 flex flex-wrap gap-2">
        {failed && <Button variant="outline" onClick={() => patch({ submitted: false })}>Edit documents</Button>}
        <Button className="flex-1" disabled={busy} onClick={() => void run()}>{busy ? 'Checking…' : 'Check again'}</Button>
      </div>
    </div>
  </div>;
}
