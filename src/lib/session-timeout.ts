/**
 * Session timeout rules: idle auto-logout (5, 15 or 30 minutes, default 15) and an 8-hour maximum session.
 * A warning shows 60 seconds before either limit.
 */
import { read, update } from './local/store';

export const IDLE_CHOICES = [5, 15, 30] as const;
export type IdleMinutes = typeof IDLE_CHOICES[number];
export const DEFAULT_IDLE_MIN: IdleMinutes = 15;
export const MAX_SESSION_MS = 8 * 60 * 60_000;
export const WARN_BEFORE_MS = 60_000;

export type TimeoutState =
  | { kind: 'active'; logout_at: number; reason: 'idle' | 'max' }
  | { kind: 'warning'; logout_at: number; reason: 'idle' | 'max' }
  | { kind: 'expired'; reason: 'idle' | 'max' };

/** Pure: where the session stands now. The earlier of the two limits wins. */
export function sessionTimeoutState(i: { now: number; lastActive: number; startedAt: number; idleMs: number; maxMs?: number; warnMs?: number }): TimeoutState {
  const idleAt = i.lastActive + i.idleMs, maxAt = i.startedAt + (i.maxMs ?? MAX_SESSION_MS);
  const reason = maxAt <= idleAt ? 'max' : 'idle';
  const at = Math.min(idleAt, maxAt);
  if (i.now >= at) return { kind: 'expired', reason };
  if (i.now >= at - (i.warnMs ?? WARN_BEFORE_MS)) return { kind: 'warning', logout_at: at, reason };
  return { kind: 'active', logout_at: at, reason };
}

export const timeoutMessage = (reason: 'idle' | 'max', idleMin: number) => reason === 'max'
  ? 'You were signed out because your session reached the 8-hour limit. Please sign in again.'
  : `You were signed out after ${idleMin} minutes without activity. Please sign in again.`;

const idleKey = (uid: string) => `security.idle_minutes.${uid}`;
const startKey = (uid: string) => `security.session_started.${uid}`;
const activeKey = (uid: string) => `storeverse.last_active.${uid}`;

export function getIdleMinutes(uid: string): IdleMinutes {
  const v = read().kv[idleKey(uid)];
  return (IDLE_CHOICES as readonly number[]).includes(v as number) ? v as IdleMinutes : DEFAULT_IDLE_MIN;
}
export function setIdleMinutes(uid: string, m: IdleMinutes) { update(d => { d.kv[idleKey(uid)] = m; }); }

export function sessionStartedAt(uid: string): number {
  const v = read().kv[startKey(uid)];
  if (typeof v === 'number') return v;
  const now = Date.now();
  update(d => { d.kv[startKey(uid)] = now; });
  return now;
}
export function markSessionStart(uid: string, now = Date.now()) {
  update(d => { d.kv[startKey(uid)] = now; });
  markActive(uid, now);
}
export function clearSessionTimes(uid: string) { update(d => { delete d.kv[startKey(uid)]; }); try { localStorage.removeItem(activeKey(uid)); } catch { /* blocked */ } }

/** Last activity is shared by every window of this browser (kept outside the store so it can be written often). */
export function lastActive(uid: string): number {
  try { const v = Number(localStorage.getItem(activeKey(uid))); return v > 0 ? v : Date.now(); } catch { return Date.now(); }
}
export function markActive(uid: string, now = Date.now()) { try { localStorage.setItem(activeKey(uid), String(now)); } catch { /* blocked */ } }
