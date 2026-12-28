/**
 * Shared pieces for the technology services (security, AI/ML, language model, ledger).
 */
import { read, update } from '@/lib/local/store';
import { sha256Hex } from '@/lib/crypto';
export { sha256Hex };

/** Outcome of a flow step. Screens switch on `status` and, when present, `reason`. */
export type ServiceResult<T> =
  | { status: 'success'; data: T }
  | { status: 'needs_approval'; data: T; message?: string | undefined }
  | { status: 'error'; reason?: string | undefined; message: string }
  | { status: 'blocked'; reason?: string | undefined; message: string; until?: number | undefined };

export const ok = <T,>(data: T): ServiceResult<T> => ({ status: 'success', data });
export const fail = <T,>(message: string, reason?: string): ServiceResult<T> => ({ status: 'error', message, reason });
export const blocked = <T,>(message: string, reason?: string, until?: number): ServiceResult<T> => ({ status: 'blocked', message, reason, until });

/** Stable pseudonymous ID (acct-xxxxxxxxxx) so the Ledger auditor never sees who someone is. */
export const pseudonym = async (id: string) => `acct-${(await sha256Hex(`pseudonym|${id}`)).slice(0, 10)}`;
export const shortHash = (h: string) => `0x${h.slice(0, 6)}…${h.slice(-4)}`;

/** Per-user saved settings (synced to the database). */
export function kvGet<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  const v = read().kv[key];
  return v === undefined || v === null ? fallback : v as T;
}
export const kvSet = (key: string, value: unknown) => update(d => { d.kv[key] = value; });
