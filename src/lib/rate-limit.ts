/**
 * Client-side rate limits kept in the browser local store.
 * Browser-side guard for a quick response; the server applies its own limits.
 */
import { read, update } from './local/store';

export type RateResult = { allowed: true; remaining: number } | { allowed: false; remaining: 0; retry_in_ms: number; until: number };
export const RATE_LIMITS = {
  signin_code: { max: 5, windowMs: 60_000 },
  stepup_code: { max: 5, windowMs: 60_000 },
  handover_code: { max: 5, windowMs: 60_000 },
  message: { max: 20, windowMs: 60_000 },
  ai: { max: 10, windowMs: 60_000 },
} as const;

const k = (key: string) => `ratelimit.${key}`;

/** Pure sliding-window check. Returns the hits to keep and the verdict. */
export function slidingWindow(hits: number[], max: number, windowMs: number, now: number): { hits: number[]; result: RateResult } {
  const recent = hits.filter(t => now - t < windowMs);
  if (recent.length >= max) {
    const until = recent[0]! + windowMs;
    return { hits: recent, result: { allowed: false, remaining: 0, retry_in_ms: until - now, until } };
  }
  recent.push(now);
  return { hits: recent, result: { allowed: true, remaining: max - recent.length } };
}

/** Count one attempt for `key`; blocked once `max` attempts happen inside `windowMs`. */
export function rateLimit(key: string, max: number, windowMs: number, now = Date.now()): RateResult {
  const prev = (read().kv[k(key)] as number[] | undefined) ?? [];
  const { hits, result } = slidingWindow(prev, max, windowMs, now);
  update(d => { d.kv[k(key)] = hits; });
  return result;
}

/** Apply a named limit. */
export const limit = (name: keyof typeof RATE_LIMITS, who: string, now = Date.now()) =>
  rateLimit(`${name}.${who.trim().toLowerCase()}`, RATE_LIMITS[name].max, RATE_LIMITS[name].windowMs, now);

export const tryAgainText = (r: Extract<RateResult, { allowed: false }>) => `Too many tries. Try again in ${Math.ceil(r.retry_in_ms / 1000)} seconds.`;
