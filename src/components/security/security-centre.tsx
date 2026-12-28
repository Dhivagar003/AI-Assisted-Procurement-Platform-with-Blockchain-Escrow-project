import { useEffect, useState } from 'react';
import { StackTable } from '@/components/portal/stack-table';
import { useQueryClient } from '@tanstack/react-query';
import { Check, CheckCircle2, Copy, Download, KeyRound, Loader2, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Progress } from '@/components/ui/progress';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { useConfirm } from '@/components/portal/confirm';
import { useCountdown, useFlow } from '@/lib/flow';
import {
  auditCsv, disableMfa, getDataScope, getMfaStatus, getSecurityOverview, listAuditLog, markBackupSaved, regenerateBackupCodes, startMfaSetup, verifyAuditChain, verifyMfaSetup,
  type ChainCheck, type MfaChallenge,
} from '@/services/security-service';
import { CopyHash, FlowMessage, LoadError, ToneChip, useSvc } from '@/components/trust/kit';
import { useStepUp } from './step-up';
import { getUser } from '@/lib/local/auth';
import { DEFAULT_IDLE_MIN, getIdleMinutes, IDLE_CHOICES, setIdleMinutes, type IdleMinutes } from '@/lib/session-timeout';

type Role = 'manager' | 'vendor' | 'delivery' | 'auditor';
const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const download = (name: string, text: string, type = 'text/plain') => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};
const Panel = ({ title, children }: { title: string; children: React.ReactNode }) =>
  <section className="rounded-xl border border-border bg-card p-4 sm:p-5"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{title}</h2></div>{children}</section>;

/** Security centre for every role: overview, data access, two-step verification and audit log. */
export function SecurityCentre({ role, businessType }: { role: Role; businessType?: string | null | undefined }) {
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h1 className="text-2xl font-extrabold tracking-tight">Security centre</h1><p className="text-sm text-muted-foreground">Your account protection, who can see what, and a tamper-evident record of actions.</p></div>
    </div>
    <Tabs defaultValue={typeof window !== 'undefined' && window.location.hash.startsWith('#audit-') ? 'audit' : 'overview'}>
      <TabsList className="flex h-auto flex-wrap justify-start"><TabsTrigger value="overview">Overview</TabsTrigger><TabsTrigger value="access">Data access</TabsTrigger><TabsTrigger value="mfa">Two-step verification</TabsTrigger><TabsTrigger value="audit">Audit log</TabsTrigger><TabsTrigger value="protections">Protections</TabsTrigger><TabsTrigger value="session">Session timeout</TabsTrigger></TabsList>
      <TabsContent value="overview" className="mt-4"><Overview /></TabsContent>
      <TabsContent value="access" className="mt-4"><DataAccess role={role} businessType={businessType} /></TabsContent>
      <TabsContent value="mfa" className="mt-4"><MfaSetup /></TabsContent>
      <TabsContent value="audit" className="mt-4"><AuditLog /></TabsContent>
      <TabsContent value="protections" className="mt-4"><Protections /></TabsContent>
      <TabsContent value="session" className="mt-4"><SessionSettings /></TabsContent>
    </Tabs>
  </div>;
}

function Ring({ value }: { value: number }) {
  const r = 42, c = 2 * Math.PI * r, tone = value >= 75 ? 'text-success' : value >= 50 ? 'text-warning' : 'text-destructive';
  return <div className="relative h-28 w-28 shrink-0" role="img" aria-label={`Security score ${value} out of 100`}>
    <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90"><circle cx="50" cy="50" r={r} className="fill-none stroke-muted" strokeWidth="10" /><circle cx="50" cy="50" r={r} className={`fill-none stroke-current ${tone} transition-all duration-700`} strokeWidth="10" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c - (c * value) / 100} /></svg>
    <span className="absolute inset-0 flex flex-col items-center justify-center"><b className="text-2xl">{value}</b><span className="text-[10px] text-muted-foreground">of 100</span></span>
  </div>;
}

function Overview() {
  const q = useSvc(['sec-overview'], getSecurityOverview);
  if (q.isPending) return <div className="grid gap-4 @xl:grid-cols-2"><Skeleton className="h-56" /><Skeleton className="h-56" /><Skeleton className="h-48 @xl:col-span-2" /></div>;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} what="your security overview" />;
  const o = q.data;
  return <div className="grid gap-4 @xl:grid-cols-2">
    <Panel title="Security score"><div className="flex items-center gap-4"><Ring value={o.score} /><p className="text-sm text-muted-foreground">{o.score >= 75 ? 'Well protected.' : 'Finish the checklist to raise your score.'} Turning on two-step verification adds the most.</p></div></Panel>
    <Panel title="Checklist"><ul className="space-y-2">{o.checklist.map(c => <li key={c.key} className="flex items-start gap-2 text-sm">{c.done ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" /> : <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />}<span><b className="font-medium">{c.label}</b><span className="block text-xs text-muted-foreground">{c.hint}</span></span></li>)}</ul></Panel>
    <Panel title="Sign-in history">{o.logins.length === 0 ? <p className="text-sm text-muted-foreground">No sign-ins recorded yet.</p> :
      <StackTable><table className="w-full min-w-[420px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="py-1">When</th><th>Result</th><th>Device</th></tr></thead><tbody>{o.logins.map(l => <tr key={l.id} className="border-t border-border"><td className="py-1.5">{when(l.at)}</td><td>{l.ok ? <ToneChip tone="good">Success</ToneChip> : l.locked ? <ToneChip tone="bad">Locked</ToneChip> : <ToneChip tone="warn">Failed</ToneChip>}</td><td className="text-xs">{l.device}</td></tr>)}</tbody></table></StackTable>}</Panel>
    <Panel title="Active sessions">{o.sessions.length === 0 ? <p className="text-sm text-muted-foreground">No active sessions.</p> :
      <ul className="space-y-2">{o.sessions.map(s => <li key={s.id} className="flex items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"><span><b>{s.label}</b><span className="block text-xs text-muted-foreground">{s.device}</span></span>{s.current && <ToneChip tone="good">This device</ToneChip>}</li>)}</ul>}</Panel>
  </div>;
}

function DataAccess({ role, businessType }: { role: Role; businessType?: string | null | undefined }) {
  const q = useSvc(['scope', role, businessType], () => getDataScope(role, businessType));
  if (q.isPending) return <Skeleton className="h-48" />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} what="data access" />;
  return <Panel title={`Data scope: ${q.data.label}`}><p className="mb-3 text-sm text-muted-foreground">Read-only. Each business only sees its own data.</p><div className="grid gap-4 sm:grid-cols-2">
    <div><h3 className="mb-2 text-sm font-semibold">You can see</h3><ul className="space-y-1.5 text-sm">{q.data.can_see.map(x => <li key={x} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />{x}</li>)}</ul></div>
    <div><h3 className="mb-2 text-sm font-semibold">You cannot see</h3><ul className="space-y-1.5 text-sm">{q.data.cannot_see.map(x => <li key={x} className="flex gap-2"><X className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />{x}</li>)}</ul></div>
  </div></Panel>;
}

/** Real QR code for the otpauth:// link, drawn into an image (no HTML injection). Falls back to the secret and link only. */
function OtpQr({ url }: { url: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    import('qrcode').then(m => m.toDataURL(url, { margin: 1, width: 176, errorCorrectionLevel: 'M' })).then(d => { if (live) setSrc(d); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [url]);
  if (failed) return <p className="w-40 rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">QR code unavailable here. Type the key or open the link instead.</p>;
  return src ? <img src={src} alt="QR code for your authenticator app" width={176} height={176} className="h-44 w-44 rounded-lg border border-border bg-card p-1" /> : <Skeleton className="h-44 w-44" />;
}

const copy = (text: string, what: string) => void navigator.clipboard?.writeText(text).then(() => toast.success(`${what} copied`), () => toast.error('Copy is not available here.'));

function MfaSetup() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const stepUp = useStepUp();
  const status = useSvc(['mfa'], getMfaStatus);
  const start = useFlow<MfaChallenge>();
  const verify = useFlow<{ backup_codes: string[] }>();
  const [code, setCode] = useState('');
  const [newCodes, setNewCodes] = useState<string[] | null>(null);
  const ch = start.state.data, left = useCountdown(ch?.expires_at);
  const codes = verify.state.data?.backup_codes ?? newCodes;
  const blockedLeft = useCountdown(verify.state.status === 'blocked' ? verify.state.until : undefined);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['svc'] });
  const begin = () => { setCode(''); verify.reset(); void start.run(() => startMfaSetup('app')); };
  const submit = async () => { if (code.length !== 6) return; const r = await verify.run(() => verifyMfaSetup(code)); if (r?.status === 'success') { toast.success('Two-step verification is on.'); refresh(); } else setCode(''); };
  if (status.isPending) return <Skeleton className="h-48" />;
  if (status.isError) return <LoadError onRetry={() => void status.refetch()} what="two-step verification" />;
  if (codes) return <Panel title="Save your backup codes"><p className="mb-3 text-sm text-muted-foreground">Each code works once if you lose your phone. Keep them somewhere safe. They are shown only now.</p>
    <ul className="grid grid-cols-2 gap-2 font-mono text-sm sm:grid-cols-4">{codes.map(c => <li key={c} className="rounded-md border border-border bg-muted/40 px-2 py-1 text-center">{c}</li>)}</ul>
    <div className="mt-4 flex flex-wrap gap-2"><Button variant="outline" onClick={() => copy(codes.join('\n'), 'Backup codes')}><Copy />Copy</Button><Button variant="outline" onClick={() => download('storeverse-backup-codes.txt', codes.join('\n'))}><Download />Download</Button><Button onClick={async () => { await markBackupSaved(); verify.reset(); start.reset(); setNewCodes(null); refresh(); toast.success('Backup codes saved.'); }}>I've saved them</Button></div></Panel>;
  if (status.data.enabled) return <Panel title="Two-step verification"><div className="flex flex-wrap items-center justify-between gap-3"><p className="flex items-center gap-2 text-sm"><ShieldCheck className="h-5 w-5 text-success" />On · Authenticator app {status.data.enabled_at && `since ${when(status.data.enabled_at)}`} · {status.data.backup_left} backup code{status.data.backup_left === 1 ? '' : 's'} left</p>
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={async () => { if (!(await stepUp('Create new backup codes'))) return; const r = await regenerateBackupCodes(); if (r.status === 'success') setNewCodes(r.data.backup_codes); else toast.error(r.message); }}>New backup codes</Button>
      <Button variant="outline" onClick={async () => { if (!(await confirm({ title: 'Turn off two-step verification?', description: 'Your account will only be protected by your password.', confirmLabel: 'Turn off', destructive: true }))) return; if (!(await stepUp('Turn off two-step verification'))) return; const r = await disableMfa(); if (r.success) { refresh(); toast.success('Two-step verification is off.'); } else toast.error(r.message ?? 'Could not turn it off.'); }}>Turn off</Button>
    </div></div></Panel>;
  return <Panel title="Set up two-step verification">
    {!ch ? <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-xl border border-primary bg-secondary p-4"><KeyRound className="mt-0.5 h-5 w-5 text-primary" /><span><b className="block text-sm">Authenticator app</b><span className="text-xs text-muted-foreground">Google Authenticator, Microsoft Authenticator or any app that shows 6-digit codes. You will be asked for a code at sign-in and before money actions.</span></span></div>
      <FlowMessage state={start.state} onRetry={begin} />
      <Button onClick={begin} disabled={start.state.status === 'loading'}>{start.state.status === 'loading' && <Loader2 className="animate-spin" />}Continue</Button>
    </div> : <div className="space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">{ch.otpauth_url && <OtpQr url={ch.otpauth_url} />}<div className="min-w-0 space-y-2 text-sm">
        <p>1. Scan this QR code with your authenticator app — or type the key:</p>
        <p className="break-all font-mono font-semibold tracking-wider">{ch.secret.replace(/(.{4})/g, '$1 ').trim()}</p>
        <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => copy(ch.secret, 'Key')}><Copy />Copy key</Button>{ch.otpauth_url && <Button size="sm" variant="ghost" asChild><a href={ch.otpauth_url}>Open in app</a></Button>}</div>
        <p>2. Enter the 6-digit code your app shows. Setup finishes only when the code is right.</p>
        <p className="text-xs text-muted-foreground">{left > 0 ? `Finish within ${Math.ceil(left / 60)} min.` : 'Setup took too long. Start again for a new key.'}</p>
      </div></div>
      <InputOTP maxLength={6} value={code} onChange={setCode} onComplete={() => void submit()} autoFocus disabled={verify.state.status === 'loading' || (verify.state.status === 'blocked' && blockedLeft > 0)} aria-label="Six digit code"><InputOTPGroup>{[0, 1, 2, 3, 4, 5].map(i => <InputOTPSlot key={i} index={i} />)}</InputOTPGroup></InputOTP>
      {verify.state.status === 'blocked' && blockedLeft > 0 ? <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm"><b>Too many attempts.</b> Try again in <span className="font-mono tabular-nums">{blockedLeft}</span> seconds.</div>
        : <FlowMessage state={verify.state} onRetry={verify.state.reason === 'expired' ? begin : undefined} />}
      <div className="flex flex-wrap gap-2"><Button onClick={() => void submit()} disabled={code.length !== 6 || verify.state.status === 'loading'}>{verify.state.status === 'loading' && <Loader2 className="animate-spin" />}Verify</Button><Button variant="ghost" onClick={begin}>New key</Button><Button variant="ghost" onClick={() => { start.reset(); verify.reset(); }}>Back</Button></div>
    </div>}
  </Panel>;
}

function AuditLog() {
  const [q, setQ] = useState(''), [action, setAction] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState('');
  const list = useSvc(['audit', q, action, from, to], () => listAuditLog({ q: q || undefined, action: action || undefined, from: from || undefined, to: to || undefined }));
  const check = useFlow<ChainCheck>();
  const [pct, setPct] = useState(0);
  const run = (tamperTest = false) => { setPct(0); void check.run(() => verifyAuditChain(setPct, { tamperTest })); };
  const res = check.state.data;
  return <Panel title="Audit log">
    <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <input className="input-premium py-2" placeholder="Search actions and details" value={q} onChange={e => setQ(e.target.value)} aria-label="Search audit log" />
      <select className="input-premium py-2" value={action} onChange={e => setAction(e.target.value)} aria-label="Action filter"><option value="">All actions</option>{list.data?.actions.map(a => <option key={a}>{a}</option>)}</select>
      <input type="date" className="input-premium py-2" value={from} onChange={e => setFrom(e.target.value)} aria-label="From date" />
      <input type="date" className="input-premium py-2" value={to} onChange={e => setTo(e.target.value)} aria-label="To date" />
    </div>
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <Button onClick={() => run()} disabled={check.state.status === 'loading'}>{check.state.status === 'loading' ? <Loader2 className="animate-spin" /> : <ShieldCheck />}Verify chain</Button>
      <Button variant="outline" disabled={!list.data?.entries.length} onClick={() => download('audit-log.csv', auditCsv(list.data!.entries), 'text/csv')}><Download />Export CSV</Button>
      <Button variant="ghost" size="sm" className="ml-auto" onClick={() => run(true)} disabled={check.state.status === 'loading'} title="Edits one entry in a copy of the chain to show that the check catches it">Run tamper test</Button>
    </div>
    <p className="mb-3 text-xs text-muted-foreground">The database seals every entry with hash = SHA-256(seq | actor | action | detail | time | prev_hash) and never lets it be edited. "Verify chain" recomputes the whole chain on the server. Below are your own entries.</p>
    {check.state.status === 'loading' && <div className="mb-4 mt-3 space-y-1"><Progress value={pct} aria-label="Verifying chain" /><p className="text-xs text-muted-foreground">Checking every link… {pct}%</p></div>}
    {check.state.status === 'success' && res && (res.ok
      ? <div role="status" className="mb-4 flex items-center gap-2 rounded-lg border border-success/40 bg-success/10 p-3 text-sm"><CheckCircle2 className="h-5 w-5 text-success" /><b>Chain verified</b> — all {res.count} entries link correctly.</div>
      : <div role="alert" className="mb-4 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm"><p className="flex items-center gap-2 font-semibold"><ShieldAlert className="h-5 w-5 text-destructive" />Tamper alert</p><p className="mt-1">Entry #{res.broken_at} does not match its recorded hash. Every entry after it can no longer be trusted.</p></div>)}
    <FlowMessage state={check.state} onRetry={() => run()} />
    {list.isPending ? <div className="space-y-2">{[0, 1, 2].map(i => <Skeleton key={i} className="h-16" />)}</div> : list.isError ? <LoadError onRetry={() => void list.refetch()} what="the audit log" /> : list.data.entries.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No entries match.</p> :
      <ol className="relative space-y-2 border-l border-border pl-4">{list.data.entries.map(e => <li key={e.id} id={`audit-${e.id}`} className={`scroll-mt-24 rounded-lg border p-3 text-sm target:ring-2 target:ring-primary ${res && !res.ok && res.entry_id === e.id ? 'border-destructive bg-destructive/5' : 'border-border'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2"><b>#{e.seq} · {e.action}</b><span className="text-xs text-muted-foreground">{when(e.at)}</span></div>
        <p className="text-muted-foreground">{e.detail}</p>
        <p className="mt-1 text-xs text-muted-foreground">{e.who} ({e.role})</p>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-xs">Hash <CopyHash hash={e.hash} /> Prev <CopyHash hash={e.prev_hash} label="previous hash" /></p>
      </li>)}</ol>}
  </Panel>;
}


const PROTECTIONS: { title: string; body: string }[] = [
  { title: 'SHA-256 audit log and ledger', body: 'The database seals every audit entry with SHA-256 and links it to the one before it; entries cannot be edited or deleted. Ledger blocks are hashed the same way. "Verify chain" recomputes every hash on the server.' },
  { title: 'Passwords and sign-in lockout', body: 'Passwords are stored by the sign-in service as salted hashes. Five wrong passwords within 15 minutes pause sign-in for 15 minutes, checked on the server.' },
  { title: 'Authenticator app codes (TOTP)', body: 'Two-step verification uses codes from your own authenticator app (30-second steps). Money actions in the database refuse to run until your session is confirmed with a code. Backup codes are stored only as hashes and work once.' },
  { title: 'Session timeout', body: 'You are logged out after the idle time you choose (5, 15 or 30 minutes) and after 8 hours at most. A warning counts down for the last 60 seconds.' },
  { title: 'Strict validation and safe uploads', body: 'Forms check every field and strip control characters. Uploads accept only JPG, PNG, WebP and PDF up to 5 MB, and the first bytes of the file must match its type. SVG and HTML are refused.' },
  { title: 'Rate limits', body: 'Sign-in attempts are limited per account and per network, AI requests to 10 a minute per account on the server, and code entry to 5 a minute.' },
  { title: 'Row-level access rules', body: 'Every table in the database has access rules: you can only read rows that belong to you or your deals. Status changes go through checked database functions, never direct edits.' },
  { title: 'Price commitments', body: 'An invoice puts only SHA-256(request | vendor | salt | total in paise) on the ledger, never the price. Prices are locked once sent. "Verify price" recomputes it.' },
  { title: 'AI decision records', body: 'Every approve, edit or reject on an AI suggestion is recorded with input, output and previous hashes in an append-only chain.' },
  { title: 'Sealed quotes', body: 'Vendors commit a hidden price before the deadline and reveal it after. The database recomputes each reveal and flags any that do not match.' },
];
function Protections() {
  return <div className="grid gap-3 @xl:grid-cols-2">{PROTECTIONS.map(p => <section key={p.title} className="rounded-xl border border-border bg-card p-4"><h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-4 w-4 text-primary" />{p.title}</h2><p className="mt-1 text-sm text-muted-foreground">{p.body}</p></section>)}</div>;
}

function SessionSettings() {
  const u = getUser();
  const [min, setMin] = useState<IdleMinutes>(() => u ? getIdleMinutes(u.id) : DEFAULT_IDLE_MIN);
  if (!u) return null;
  return <Panel title="Session timeout">
    <p className="text-sm text-muted-foreground">Log out automatically when this browser is left idle. Sessions also end after 8 hours, whatever you choose.</p>
    <div role="radiogroup" aria-label="Idle time before logout" className="mt-3 flex flex-wrap gap-2">{IDLE_CHOICES.map(m => <Button key={m} role="radio" aria-checked={min === m} variant={min === m ? 'default' : 'outline'} onClick={() => { setIdleMinutes(u.id, m); setMin(m); toast.success(`You will be logged out after ${m} minutes without activity.`); }}>{m} minutes</Button>)}</div>
  </Panel>;
}
