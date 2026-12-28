/** Sign-in lockout rule, shared by the sign-in page and password step-up checks (runs on the server). */
export const MAX_LOGIN_FAILS = 5;
export const LOGIN_WINDOW_MS = 15 * 60_000;
export const LOGIN_LOCK_MS = 15 * 60_000;

export type LoginGuard = { fails: number; locked_until: number; updated_at: number };

/** Is the account paused at `now`? */
export const isLocked = (g: LoginGuard | null, now: number) => !!g && g.locked_until > now;

/**
 * Next guard state after one attempt. Failures older than the window stop counting; the 5th recent
 * failure pauses sign-in for 15 minutes and resets the counter; a correct password clears it.
 */
export function nextLoginGuard(prev: LoginGuard | null, ok: boolean, now: number): LoginGuard & { locked: boolean; attempts_left: number } {
  if (ok) return { fails: 0, locked_until: 0, updated_at: now, locked: false, attempts_left: MAX_LOGIN_FAILS };
  const recent = prev && prev.updated_at > now - LOGIN_WINDOW_MS ? prev.fails : 0;
  const fails = recent + 1;
  if (fails >= MAX_LOGIN_FAILS) return { fails: 0, locked_until: now + LOGIN_LOCK_MS, updated_at: now, locked: true, attempts_left: 0 };
  return { fails, locked_until: 0, updated_at: now, locked: false, attempts_left: MAX_LOGIN_FAILS - fails };
}
