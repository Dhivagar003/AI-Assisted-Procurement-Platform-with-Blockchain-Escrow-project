import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useState, type FormEvent } from 'react';
import { AuthShell, Field } from '@/components/auth-shell';
import { Button } from '@/components/ui/button';
import { pageHead } from '@/lib/page-head';
import { supabase } from '@/integrations/supabase/client';
import { sendPasswordReset } from '@/lib/local/auth';

export const Route = createFileRoute('/reset-password')({ head: () => pageHead('Reset password', 'Recover access to your Storeverse business account.'), component: Reset });

/**
 * Two steps on one page: ask for the email and send a reset link, then — when the visitor arrives
 * from that link (type=recovery) — set the new password.
 */
function Reset() {
  const [recovery, setRecovery] = useState(false);
  const [invited, setInvited] = useState(false);
  const [sent, setSent] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const type = new URLSearchParams(window.location.search).get('type');
    if (window.location.hash.includes('type=recovery') || type === 'recovery') setRecovery(true);
    // Team invite links sign the colleague in; they choose their password here.
    if (window.location.hash.includes('type=invite') || type === 'invite') { setRecovery(true); setInvited(true); }
    const { data } = supabase.auth.onAuthStateChange(event => { if (event === 'PASSWORD_RECOVERY') setRecovery(true); });
    return () => data.subscription.unsubscribe();
  }, []);

  async function ask(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError('');
    const email = String(new FormData(e.currentTarget).get('email') ?? '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError('Enter the email you signed up with.'); return; }
    setBusy(true);
    try { await sendPasswordReset(email); setSent(email); }
    catch (err) { setError(err instanceof Error ? err.message : 'The reset link could not be sent. Try again.'); }
    finally { setBusy(false); }
  }

  async function setNew(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError('');
    const f = new FormData(e.currentTarget);
    const password = String(f.get('password') ?? ''), again = String(f.get('again') ?? '');
    if (password.length < 8) { setError('Use at least 8 characters.'); return; }
    if (password !== again) { setError('The two passwords do not match.'); return; }
    setBusy(true);
    try {
      const { error: err } = await supabase.auth.updateUser({ password });
      if (err) throw new Error(err.message);
      await supabase.auth.signOut();
      setDone(true);
    } catch (err) { setError(err instanceof Error ? err.message : 'The password could not be changed. Open the link from your email again.'); }
    finally { setBusy(false); }
  }

  if (done) return <AuthShell title="Password changed" subtitle="Sign in with your new password.">
    <Button asChild className="w-full"><Link to="/login" search={{ role: 'manager' }}>Go to sign in</Link></Button>
  </AuthShell>;

  if (recovery) return <AuthShell title={invited ? 'Welcome to your team — set a password' : 'Choose a new password'} subtitle={invited ? 'At least 8 characters. You will use it with your email to sign in.' : 'At least 8 characters.'}>
    <form method="post" onSubmit={setNew} noValidate className="space-y-5">
      <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={8} />
      <Field label="Confirm new password" name="again" type="password" autoComplete="new-password" enterKeyHint="go" />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={busy} className="w-full">{busy ? 'Saving…' : 'Save new password'}</Button>
    </form>
  </AuthShell>;

  return <AuthShell title="Forgot your password?" subtitle="We'll email you a link to choose a new one.">
    {sent ? <p role="status" className="text-sm">If an account uses <b>{sent}</b>, a reset link is on its way. Open it on this device to choose a new password.</p>
      : <form onSubmit={ask} noValidate className="space-y-5">
        <Field label="Email" name="email" type="email" inputMode="email" autoComplete="email" enterKeyHint="send" />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={busy} className="w-full">{busy ? 'Sending…' : 'Send reset link'}</Button>
      </form>}
    <Link to="/login" search={{ role: 'manager' }} className="mt-6 block text-center text-sm text-primary">Back to sign in</Link>
  </AuthShell>;
}
