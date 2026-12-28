import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Eye, EyeOff, ArrowRight, BriefcaseBusiness, Store, Bike, ScanSearch, Lock, KeyRound, Loader2, CheckCircle2, ShieldAlert, Clock, LifeBuoy, History, MailCheck } from 'lucide-react';
import { homeFor, getUser, checkPassword, completeSignIn, cancelSignIn } from '@/lib/local/auth';
import { pickRole } from '@/lib/theme';
import { useCountdown, useFlow } from '@/lib/flow';
import { verifyBackupCode, verifySignInCode } from '@/services/security-service';
import { kvGet, kvSet } from '@/services/kit';
import { CodeInput } from '@/components/portal/code-input';
import { FlowMessage } from '@/components/trust/kit';
import { AuthShell, Field } from './auth-shell';
import { Button } from './ui/button';
import { signInSchema, validate } from '@/lib/validation';
import { roleLabels, type LoginRole } from '@/lib/business-rules';

const roleIcon = { manager: BriefcaseBusiness, vendor: Store, delivery: Bike, auditor: ScanSearch, admin: LifeBuoy } as const;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
/** This browser remembers a sign-in pause so the timer survives a refresh (the server enforces it either way). */
const LOCK_KEY = 'security.login.last_locked';
type SavedLock = { email: string; until: number; role: LoginRole };

type Stage = { kind: 'form' } | { kind: 'locked'; email: string; until: number } | { kind: 'code'; email: string };

export function RoleLogin({ role }: { role: LoginRole }) {
  const [stage, setStage] = useState<Stage>({ kind: 'form' });
  const navigate = useNavigate();
  const Icon = roleIcon[role];

  useEffect(() => {
    pickRole(role); // the login page opens in the chosen role's colour
    const u = getUser();
    if (u && u.role === role) { void navigate({ to: homeFor(u.role), replace: true }); return; }
    const lock = kvGet<SavedLock | null>(LOCK_KEY, null);
    if (lock && lock.role === role && lock.until > Date.now()) setStage({ kind: 'locked', email: lock.email, until: lock.until });
  }, [role, navigate]);

  async function finish() {
    const user = await completeSignIn();
    await navigate({ to: homeFor(user.role) });
  }
  const locked = (email: string, until: number) => { kvSet(LOCK_KEY, { email, until, role } satisfies SavedLock); setStage({ kind: 'locked', email, until }); };

  if (stage.kind === 'locked') return <LockoutScreen role={role} email={stage.email} until={stage.until} onDone={() => { kvSet(LOCK_KEY, undefined); setStage({ kind: 'form' }); }} />;

  const badge = <span className="role-badge"><Icon className="h-3.5 w-3.5" />{roleLabels[role]}</span>;
  if (stage.kind === 'code') return <AuthShell badge={badge} title="Enter your sign-in code" subtitle="Two-step verification is on for this account." art={<KeyRound className="h-10 w-10" />}>
    <CodeScreen email={stage.email} onSuccess={finish} onBack={() => { void cancelSignIn(); setStage({ kind: 'form' }); }} />
  </AuthShell>;

  return <AuthShell badge={badge} title={`${roleLabels[role]} sign in`} subtitle={role === 'vendor' ? 'Your wholesale business, connected.' : role === 'delivery' ? 'Pick up and deliver orders near you.' : role === 'auditor' ? 'Read-only checks on hashes, blocks and commitments.' : role === 'admin' ? 'Support inbox, payment checks and refunds.' : 'Welcome back to your business workspace.'} art={<Icon className="h-10 w-10" />}>
    <PasswordForm role={role} onLocked={locked} onNeedsCode={email => setStage({ kind: 'code', email })} onPassed={finish} />
  </AuthShell>;
}

function PasswordForm({ role, onLocked, onNeedsCode, onPassed }: {
  role: LoginRole; onLocked: (email: string, until: number) => void; onNeedsCode: (email: string) => void; onPassed: () => Promise<void>;
}) {
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [unconfirmed, setUnconfirmed] = useState('');
  const [fe, setFe] = useState<Record<string, string>>({});

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(''); setUnconfirmed('');
    const fields = new FormData(event.currentTarget);
    const v = validate(signInSchema, { email: fields.get('email'), password: fields.get('password') });
    if (!v.ok) { setFe(v.errors); setBusy(false); return; }
    setFe({});
    const { email, password } = v.data;
    try {
      const r = await checkPassword(email, password);
      if (r.status === 'locked') { onLocked(email, r.until); return; }
      if (r.status === 'wrong') { setError(r.attempts_left > 0 ? `Wrong email or password. ${r.attempts_left} ${r.attempts_left === 1 ? 'try' : 'tries'} left before sign-in pauses.` : 'Wrong email or password.'); return; }
      if (r.status === 'unconfirmed') { setUnconfirmed(email); return; }
      if (r.status === 'error') { setError(r.message); return; }
      if (r.user.role !== role) { await cancelSignIn(); setError(`This account is not a ${roleLabels[role]} account. Use the matching sign-in.`); return; }
      if (r.needsCode) { onNeedsCode(email); return; }
      await onPassed();
    } catch (err) { setError(err instanceof Error ? err.message : 'Sign-in failed. Please try again.'); }
    finally { setBusy(false); }
  }
  return <form method="post" onSubmit={submit} noValidate className="space-y-5">
    <Field label="Email" name="email" error={fe['email']} type="email" inputMode="email" autoComplete="username email" placeholder="you@business.com" />
    <div className="relative"><Field label="Password" name="password" error={fe['password']} type={show ? 'text' : 'password'} autoComplete="current-password" enterKeyHint="go" placeholder="Your password" /><Button type="button" variant="ghost" size="icon" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)} className="absolute bottom-1.5 right-1.5" aria-pressed={show}>{show ? <EyeOff /> : <Eye />}</Button></div>
    <Link to="/reset-password" className="block text-right text-sm text-primary hover:underline">Forgot password?</Link>
    {unconfirmed && <p role="alert" className="flex gap-2 rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm"><MailCheck className="mt-0.5 h-4 w-4 shrink-0 text-warning" /><span>Confirm your email first. Open the link we sent to <b>{unconfirmed}</b> (check spam too), then sign in.</span></p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Button type="submit" disabled={busy} aria-busy={busy} size="lg" className="w-full">{busy ? <><Loader2 className="animate-spin" />Checking…</> : <>Sign in<ArrowRight /></>}</Button>
    {role === 'auditor' || role === 'admin' ? <p className="text-center text-sm text-muted-foreground">{role === 'admin' ? 'Support admin' : 'Auditor'} accounts are created by Storeverse. They cannot be self-registered.</p>
      : <p className="text-center text-sm text-muted-foreground">New to Storeverse? <Link to="/signup" search={{ role }} className="font-semibold text-primary hover:underline">Create account</Link></p>}
    <p className="text-center text-xs text-muted-foreground"><Link to="/" className="hover:text-primary">Choose a different role</Link></p>
  </form>;
}

/** Full-screen pause after too many wrong passwords. The server enforces it; the timer survives a refresh. */
function LockoutScreen({ role, email, until, onDone }: { role: LoginRole; email: string; until: number; onDone: () => void }) {
  const left = useCountdown(until);
  const Icon = roleIcon[role];
  const tips = [
    { Icon: Clock, title: 'Wait 15 minutes', body: 'Sign-in opens again by itself when the timer ends.' },
    { Icon: KeyRound, title: 'Reset your password', body: <>If you forgot it, <Link to="/reset-password" className="font-semibold text-primary underline">reset your password</Link> instead of guessing.</> },
    { Icon: History, title: 'Check for sign-ins you do not know', body: 'After you sign in, open Security centre and look at the sign-in history. Change your password if anything looks wrong.' },
    { Icon: LifeBuoy, title: 'Contact support', body: 'If you did not make these attempts, contact Storeverse support so they can secure your account.' },
  ];
  return <div className="fixed inset-0 z-50 overflow-y-auto bg-role-wash">
    <main id="main-content" className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 px-[var(--page-pad)] py-10" role="alert" aria-live="assertive">
      <span className="role-badge self-start"><Icon className="h-3.5 w-3.5" />{roleLabels[role]}</span>
      <div className="flex items-center gap-4">
        <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-destructive/10 text-destructive"><Lock className="h-8 w-8" /></span>
        <div><h1 className="font-display text-3xl text-foreground">Sign-in paused</h1><p className="mt-1 text-sm text-muted-foreground">Too many wrong passwords for <b className="text-foreground">{email}</b>.</p></div>
      </div>
      <div className="rounded-2xl border border-border bg-card p-6 text-center shadow-glow">
        {left > 0 ? <>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">Try again in</p>
          <p className="mt-2 font-mono text-6xl font-bold tabular-nums text-foreground" aria-label={`${Math.floor(left / 60)} minutes ${left % 60} seconds left`}>{mmss(left)}</p>
        </> : <>
          <CheckCircle2 className="mx-auto h-10 w-10 text-success" />
          <p className="mt-2 font-semibold">You can sign in again.</p>
          <Button className="mt-4" onClick={onDone}>Back to sign in<ArrowRight /></Button>
        </>}
      </div>
      <section aria-label="What to do now" className="space-y-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold"><ShieldAlert className="h-4 w-4 text-primary" />What to do now</h2>
        <ul className="space-y-2">{tips.map(t => <li key={t.title} className="flex gap-3 rounded-xl border border-border bg-card p-3 text-sm"><t.Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span><b className="block">{t.title}</b><span className="text-muted-foreground">{t.body}</span></span></li>)}</ul>
      </section>
    </main>
  </div>;
}

/** Second step at sign-in: 6-digit authenticator code, or a backup code. */
function CodeScreen({ email, onSuccess, onBack }: { email: string; onSuccess: () => Promise<void>; onBack: () => void }) {
  const check = useFlow<{ ok: true; codes_left?: number }>();
  const [code, setCode] = useState('');
  const [backup, setBackup] = useState(false);
  const [backupCode, setBackupCode] = useState('');
  const [tries, setTries] = useState(0); // remounts the code boxes so focus returns after a wrong code
  const blockedLeft = useCountdown(check.state.status === 'blocked' ? check.state.until : undefined);

  const verify = async (value: string) => {
    if (backup ? value.replace(/\D/g, '').length < 8 : value.length !== 6) return;
    const r = await check.run(() => backup ? verifyBackupCode(value) : verifySignInCode(value));
    if (r?.status === 'success') setTimeout(() => void onSuccess().catch(() => undefined), 500);
    else if (!backup) { setCode(''); setTries(t => t + 1); }
  };
  const checking = check.state.status === 'loading', done = check.state.status === 'success', isBlocked = check.state.status === 'blocked' && blockedLeft > 0;

  if (done) return <div className="flex flex-col items-center gap-2 py-6 text-center" role="status"><CheckCircle2 className="h-12 w-12 text-success" /><p className="text-lg font-semibold">Verified</p><p className="text-sm text-muted-foreground">{backup ? 'Your old authenticator was removed. Set up a new one in Security centre.' : 'Signing you in…'}</p></div>;

  return <div className="space-y-4">
    {!backup ? <>
      <p className="text-sm">Enter the 6-digit code for <b>{email}</b>.</p>
      <p className="rounded-md border border-border bg-secondary/60 px-3 py-2 text-xs">Open your authenticator app (Google Authenticator, Microsoft Authenticator…) and type the 6-digit code it shows for Storeverse. Codes change every 30 seconds.</p>
      <div className="flex justify-center"><CodeInput key={tries} length={6} size="md" value={code} onChange={setCode} autoFocus onComplete={v => void verify(v)} disabled={checking || isBlocked} label="Six digit sign-in code" /></div>
    </> : <>
      <p className="text-sm">Enter one of the backup codes you saved when you turned on two-step verification. Each code works once.</p>
      <label className="block"><span className="mb-2 block text-xs font-medium uppercase tracking-[0.15em] text-muted-foreground">Backup code</span>
        <input className="input-premium font-mono tracking-widest" value={backupCode} onChange={e => setBackupCode(e.target.value)} placeholder="1234-5678" autoComplete="one-time-code" autoFocus onKeyDown={e => { if (e.key === 'Enter') void verify(backupCode); }} /></label>
    </>}
    {checking && <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" />Checking the code…</p>}
    {isBlocked ? <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm"><b>Too many attempts.</b> Try again in <span className="font-mono tabular-nums">{blockedLeft}</span> seconds.</div> : <FlowMessage state={check.state} />}
    <div className="flex flex-wrap items-center justify-end gap-2">
      <Button variant="link" size="sm" onClick={() => { setBackup(b => !b); check.reset(); }}>{backup ? 'Use the 6-digit code instead' : 'Use backup code'}</Button>
    </div>
    <div className="flex gap-2">
      <Button variant="outline" onClick={onBack} disabled={checking}>Back</Button>
      <Button className="flex-1" onClick={() => void verify(backup ? backupCode : code)} disabled={checking || isBlocked || (backup ? backupCode.replace(/\D/g, '').length < 8 : code.length !== 6)}>{checking ? <Loader2 className="animate-spin" /> : null}Verify and sign in</Button>
    </div>
  </div>;
}
