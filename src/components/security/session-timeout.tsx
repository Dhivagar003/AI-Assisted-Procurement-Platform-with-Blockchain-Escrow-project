import { useEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Clock, LogOut } from 'lucide-react';
import { toast } from 'sonner';
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { getUser, signOut } from '@/lib/local/auth';
import { pickRole } from '@/lib/theme';
import { getIdleMinutes, lastActive, markActive, sessionStartedAt, sessionTimeoutState, timeoutMessage, type TimeoutState } from '@/lib/session-timeout';
import type { LoginRole } from '@/lib/business-rules';

const EVENTS = ['pointerdown', 'keydown', 'scroll', 'touchstart', 'mousemove', 'wheel'] as const;

/**
 * Idle auto-logout and maximum session length. 60 seconds before logout a styled dialog counts down
 * with "Stay signed in" and "Log out now". On timeout the session is cleared and the role's login page opens.
 */
export function SessionTimeout({ role }: { role: LoginRole }) {
  const navigate = useNavigate();
  const [state, setState] = useState<TimeoutState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const warning = state?.kind === 'warning';
  const warningRef = useRef(false);
  warningRef.current = warning;

  useEffect(() => {
    const u = getUser();
    if (!u) return;
    let lastWrite = 0;
    const onActivity = () => {
      if (warningRef.current) return; // during the warning only the buttons count
      const t = Date.now();
      if (t - lastWrite > 5000) { lastWrite = t; markActive(u.id, t); }
    };
    markActive(u.id);
    EVENTS.forEach(e => window.addEventListener(e, onActivity, { passive: true }));
    const tick = () => {
      const user = getUser();
      if (!user) return;
      const t = Date.now();
      const s = sessionTimeoutState({ now: t, lastActive: lastActive(user.id), startedAt: sessionStartedAt(user.id), idleMs: getIdleMinutes(user.id) * 60_000 });
      setNow(t);
      setState(s);
      if (s.kind === 'expired') {
        const idleMin = getIdleMinutes(user.id);
        signOut();
        pickRole(role);
        toast.info(timeoutMessage(s.reason, idleMin));
        void navigate({ to: '/login', search: { role }, replace: true });
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => { clearInterval(t); EVENTS.forEach(e => window.removeEventListener(e, onActivity)); };
  }, [navigate, role]);

  const left = state && state.kind !== 'expired' ? Math.max(0, Math.ceil((state.logout_at - now) / 1000)) : 0;
  const stay = () => { const u = getUser(); if (u) markActive(u.id); setState(null); };
  const logoutNow = () => { signOut(); pickRole(role); toast.success('You are logged out.'); void navigate({ to: '/login', search: { role }, replace: true }); };

  return <AlertDialog open={warning}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle className="flex items-center gap-2"><Clock className="h-5 w-5 text-warning" />{state?.reason === 'max' ? 'Your session is ending' : 'Are you still there?'}</AlertDialogTitle>
        <AlertDialogDescription>
          {state?.reason === 'max' ? 'Sessions last at most 8 hours. You will need to sign in again.' : 'You have not done anything for a while. For your safety you will be logged out.'}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <p className="py-2 text-center font-mono text-5xl font-bold tabular-nums" role="timer" aria-live="polite" aria-label={`${left} seconds left`}>0:{String(left).padStart(2, '0')}</p>
      <AlertDialogFooter>
        <Button variant="outline" onClick={logoutNow}><LogOut />Log out now</Button>
        {state?.reason !== 'max' && <Button onClick={stay} autoFocus>Stay signed in</Button>}
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
