/**
 * Security service: trust scores, data scope, two-step verification (authenticator app), step-up checks
 * before sensitive actions, location-locked handover codes, sign-in history, the audit log and alerts.
 *
 * Everything here is enforced by the Supabase backend: sign-in lockout and backup codes run on the server
 * (src/lib/api/auth.functions.ts), authenticator codes are checked by Supabase Auth, money actions in
 * the database require a session confirmed with the authenticator (aal2), and the audit log is an
 * append-only SHA-256 chain written by the database.
 */
import { supabase } from '@/integrations/supabase/client';
import { read, refresh, update } from '@/lib/local/store';
import { getUser } from '@/lib/local/auth';
import { logOwnActivity } from '@/lib/local/helpers';
import { confirmJobCode } from '@/lib/delivery-actions';
import { distanceKm } from '@/lib/sourcing-rules';
import { findApp } from '@/lib/business-type';
import type { LoginRole as BusinessRole } from '@/lib/business-rules';
import { constantTimeEqual, randomBytes, sha256Hex, verifyTotp, TOTP_STEP_S } from '@/lib/crypto';
import { limit, tryAgainText } from '@/lib/rate-limit';
import { blocked, fail, kvGet, kvSet, ok, pseudonym, type ServiceResult } from './kit';
import type { TrustScore, Anomaly, AutoAlert, VerificationEvent, TrustChange } from './compute/trust';
export { pseudonym };
export { trustBand, TRUST_WEIGHTS } from './compute/trust';
export type { TrustScore, TrustFactor, TrustFactorKey, Anomaly, AnomalyKind, AutoAlert, VerificationEvent, TrustChange } from './compute/trust';

const businessLabel = (slug: string) => findApp(slug)?.name ?? slug;
const me = () => { const u = getUser(); if (!u) throw new Error('Please sign in again.'); return u; };
const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
const insights = () => import('@/lib/api/insights.functions');

// ====================== Trust score ======================
export async function getTrustScore(subjectId: string, kind: 'vendor' | 'partner'): Promise<TrustScore> {
  const { getTrustScoreFn } = await insights();
  return getTrustScoreFn({ data: { subject_id: subjectId, kind } });
}
export async function listTrustScores(): Promise<TrustScore[]> {
  const { listTrustScoresFn } = await insights();
  return listTrustScoresFn();
}

// ====================== Data scope ======================
export type DataScope = { label: string; can_see: string[]; cannot_see: string[] };
export async function getDataScope(role: BusinessRole, businessType?: string | null): Promise<DataScope> {
  const trade = businessType ? businessLabel(businessType) : '';
  if (role === 'manager') return { label: trade ? `${trade} only` : 'Your requests only',
    can_see: ['Your own requests and drafts', 'Quotes vendors sent to you', 'Invoices addressed to you', 'Delivery status and the delivery code for your orders', `Vendors who supply ${trade || 'your trade'}`],
    cannot_see: ["Other managers' requests and invoices", 'Prices vendors quote to other buyers', "Vendors' stock counts", "A partner's position outside your delivery", 'Pickup codes'] };
  if (role === 'vendor') return { label: trade ? `${trade} only` : 'Your shop only',
    can_see: [`Requests for ${trade || 'your trade'}`, 'Your own quotes, invoices and orders', 'Your catalog and price lists', 'Partners near your shop while you assign a delivery', 'The pickup code for your orders'],
    cannot_see: ["Other vendors' quotes and prices", "Other vendors' catalogs", "The manager's delivery code", 'Manager spend reports'] };
  if (role === 'auditor') return { label: 'All businesses, hashes only',
    can_see: ['Ledger block numbers and hashes', 'Audit log hashes and actions', 'Price commitments (hashes)', 'AI decision record hashes', 'Sealed quote commitments', 'Pseudonymous account IDs'],
    cannot_see: ['Names, emails and phone numbers', 'Addresses and locations', 'Prices and invoice totals', 'Documents and photos', 'Messages'] };
  return { label: 'Your deliveries only',
    can_see: ['Jobs offered to you', 'Pickup and drop addresses of jobs you accepted', 'Your earnings, trips and documents'],
    cannot_see: ['Invoice prices', "Other partners' jobs and earnings", 'Handover codes (you type the code you are given)', 'Manager and vendor reports'] };
}

// ====================== Two-step verification (authenticator app) ======================
export type MfaMethod = 'app';
export const MFA_CODE_TTL_MS = 5 * 60_000, MFA_MAX_ATTEMPTS = 5, MFA_BLOCK_MS = 30_000;
/** Time to finish authenticator setup before it has to be started again. */
export const TOTP_SETUP_TTL_MS = 10 * 60_000;

export type TotpVerdict = 'ok' | 'expired' | 'wrong_code' | 'reused';
/** Check an authenticator code locally (used in tests and by the code-format checks). */
export async function checkTotp(secret: string, code: string, nowMs = Date.now(), lastStep?: number): Promise<{ verdict: TotpVerdict; step: number | null }> {
  const now = nowMs / 1000;
  const step = await verifyTotp(secret, code, now, 1);
  if (step !== null) return lastStep !== undefined && step <= lastStep ? { verdict: 'reused', step } : { verdict: 'ok', step };
  const old = await verifyTotp(secret, code, now - 6 * TOTP_STEP_S, 4);
  return { verdict: old !== null ? 'expired' : 'wrong_code', step: null };
}

async function verifiedFactor() {
  const { data } = await supabase.auth.mfa.listFactors();
  return data?.totp?.find(f => f.status === 'verified') ?? null;
}
const backupSavedKey = (uid: string) => `security.mfa.backup_saved.${uid}`;

export type MfaStatus = { enabled: boolean; method: MfaMethod | null; enabled_at: string | null; backup_saved: boolean; backup_left: number };
export async function getMfaStatus(): Promise<MfaStatus> {
  const u = me();
  const f = await verifiedFactor();
  return { enabled: !!f, method: f ? 'app' : null, enabled_at: f?.updated_at ?? null, backup_saved: !!kvGet<boolean>(backupSavedKey(u.id), false), backup_left: read().backupCodesLeft };
}

export type MfaChallenge = { method: MfaMethod; secret: string; expires_at: number; sent_to: string; otpauth_url?: string | undefined; qr_svg?: string | undefined };
let pendingFactor: { id: string; expires_at: number; attempts: number; blocked_until: number } | null = null;

export async function startMfaSetup(method: MfaMethod = 'app'): Promise<ServiceResult<MfaChallenge>> {
  if (method !== 'app') return fail('Use an authenticator app for two-step verification.', 'unsupported');
  me();
  // Remove a half-finished setup before starting a new one.
  const { data: list } = await supabase.auth.mfa.listFactors();
  for (const f of list?.all ?? []) if (f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Storeverse ${new Date().toISOString().slice(0, 16)}` });
  if (error || !data) return fail(error?.message ?? 'Could not start setup. Try again.', 'network');
  const expires_at = Date.now() + TOTP_SETUP_TTL_MS;
  pendingFactor = { id: data.id, expires_at, attempts: 0, blocked_until: 0 };
  return ok({ method: 'app', secret: data.totp.secret, expires_at, sent_to: 'Authenticator app', otpauth_url: data.totp.uri, qr_svg: data.totp.qr_code });
}

const cleanBackup = (code: string) => code.replace(/[^0-9a-z]/gi, '').toUpperCase();
const newBackupCode = () => { const b = randomBytes(5); const n = (Array.from(b).reduce((s, x) => s * 256 + x, 0) % 1e8).toString().padStart(8, '0'); return `${n.slice(0, 4)}-${n.slice(4)}`; };

export async function verifyMfaSetup(code: string): Promise<ServiceResult<{ backup_codes: string[] }>> {
  const u = me();
  const p = pendingFactor;
  if (!p) return fail('Start setup again.', 'expired');
  const now = Date.now();
  if (p.blocked_until > now) return blocked('Too many wrong codes. Wait before trying again.', 'too_many', p.blocked_until);
  if (now > p.expires_at) { pendingFactor = null; return fail('Setup took too long. Start again for a new secret.', 'expired'); }
  if (!/^\d{6}$/.test(code.trim())) return fail('Enter the 6-digit code from your app.', 'wrong_code');
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: p.id, code: code.trim() });
  if (error) {
    p.attempts++;
    if (p.attempts >= MFA_MAX_ATTEMPTS) { p.attempts = 0; p.blocked_until = now + MFA_BLOCK_MS; return blocked('Too many wrong codes. Wait before trying again.', 'too_many', p.blocked_until); }
    return fail(`That code is not right. ${MFA_MAX_ATTEMPTS - p.attempts} tries left.`, 'wrong_code');
  }
  pendingFactor = null;
  const codes = Array.from({ length: 8 }, newBackupCode);
  const { backupCodeHashInput } = await import('@/lib/api/auth.functions');
  const hashes = await Promise.all(codes.map(c => sha256Hex(backupCodeHashInput(c))));
  const { error: e2 } = await supabase.rpc('create_backup_codes', { p_hashes: hashes });
  if (e2) return fail('Two-step verification is on, but backup codes could not be saved. Create them again from Security centre.', 'network');
  kvSet(backupSavedKey(u.id), false);
  await refresh(['backup', 'activity', 'audit']);
  return ok({ backup_codes: codes });
}

/** New set of backup codes (old ones stop working). Needs a session confirmed with the authenticator. */
export async function regenerateBackupCodes(): Promise<ServiceResult<{ backup_codes: string[] }>> {
  const u = me();
  const codes = Array.from({ length: 8 }, newBackupCode);
  const { backupCodeHashInput } = await import('@/lib/api/auth.functions');
  const hashes = await Promise.all(codes.map(c => sha256Hex(backupCodeHashInput(c))));
  const { error } = await supabase.rpc('create_backup_codes', { p_hashes: hashes });
  if (error) return fail(error.message, 'network');
  kvSet(backupSavedKey(u.id), false);
  await refresh(['backup']);
  return ok({ backup_codes: codes });
}

export async function markBackupSaved() { kvSet(backupSavedKey(me().id), true); return { success: true }; }

export async function disableMfa(): Promise<{ success: boolean; message?: string }> {
  const f = await verifiedFactor();
  if (!f) return { success: true };
  const { error } = await supabase.auth.mfa.unenroll({ factorId: f.id });
  if (error) return { success: false, message: /aal2|assurance/i.test(error.message) ? 'Confirm with your authenticator code first.' : error.message };
  await logOwnActivity('Turned off two-step verification', '');
  return { success: true };
}

// ====================== Step-up check before sensitive actions ======================
export const STEP_TTL_MS = 5 * 60_000, STEP_MAX_ATTEMPTS = 3, STEP_BLOCK_MS = 30_000;
export type StepUpChallenge = { challenge_id: string; action: string; channel: string; expires_at: number; method: 'totp' | 'password' };
let step: { id: string; factor: string | null; action: string; attempts: number; blocked_until: number; expires_at: number } | null = null;

/** Ask for a fresh authenticator code (or, without one, the account password) before a sensitive action. */
export async function requestStepUp(action: string): Promise<ServiceResult<StepUpChallenge>> {
  me();
  if (step && step.blocked_until > Date.now()) return blocked('Too many wrong codes. Wait before trying again.', 'too_many', step.blocked_until);
  const f = await verifiedFactor();
  const expires_at = Date.now() + STEP_TTL_MS;
  if (f) {
    const { data, error } = await supabase.auth.mfa.challenge({ factorId: f.id });
    if (error || !data) return fail('Could not start the check. Try again.', 'network');
    step = { id: data.id, factor: f.id, action, attempts: 0, blocked_until: 0, expires_at };
    return ok({ challenge_id: data.id, action, channel: 'your authenticator app', expires_at, method: 'totp' });
  }
  step = { id: crypto.randomUUID(), factor: null, action, attempts: 0, blocked_until: 0, expires_at };
  return ok({ challenge_id: step.id, action, channel: 'your password', expires_at, method: 'password' });
}

export async function verifyStepUp(challengeId: string, code: string): Promise<ServiceResult<{ verified_at: string }>> {
  const u = me();
  const s = step;
  if (!s || s.id !== challengeId) return fail('This check has ended. Start again.', 'expired');
  const now = Date.now();
  const rl = limit('stepup_code', u.id, now);
  if (!rl.allowed) return blocked(tryAgainText(rl), 'rate_limited', rl.until);
  if (s.blocked_until > now) return blocked('Too many wrong tries. Wait before trying again.', 'too_many', s.blocked_until);
  if (now > s.expires_at) { step = null; return fail('Time ran out. Start again.', 'timeout'); }
  let good = false;
  if (s.factor) {
    const { error } = await supabase.auth.mfa.verify({ factorId: s.factor, challengeId: s.id, code: code.trim() });
    good = !error;
  } else {
    const { verifyPasswordFn } = await import('@/lib/api/stepup.functions');
    const r = await verifyPasswordFn({ data: { password: code } });
    if (r.status === 'locked') { s.blocked_until = r.until; return blocked('Too many wrong passwords. Sign-in and checks are paused.', 'too_many', r.until); }
    good = r.status === 'ok';
  }
  if (!good) {
    s.attempts++;
    if (s.attempts >= STEP_MAX_ATTEMPTS) { s.attempts = 0; s.blocked_until = now + STEP_BLOCK_MS; return blocked('Too many wrong tries. Wait before trying again.', 'too_many', s.blocked_until); }
    return fail(`${s.factor ? 'That code' : 'That password'} is not right. ${STEP_MAX_ATTEMPTS - s.attempts} tries left.`, 'wrong_code');
  }
  step = null;
  await logOwnActivity('Confirmed a sensitive action', s.action);
  return ok({ verified_at: new Date().toISOString() });
}

// ====================== Location-locked handover codes ======================
export const NEAR_METERS = 200;
type Pt = { latitude: number; longitude: number };
/** Metres between two points. */
export const metresBetween = (a: Pt, b: Pt) => Math.round(distanceKm(a, b) * 1000);
export const isNearPoint = (a: Pt, b: Pt, max = NEAR_METERS) => metresBetween(a, b) <= max;

export type Proximity = { distance_m: number | null; near: boolean };
export async function checkProximity(point: Pt | null, position: Pt | null): Promise<ServiceResult<Proximity>> {
  if (!position) return blocked('Location permission is off.', 'denied');
  if (!point) return blocked('This point has no map pin, so your position cannot be matched.', 'no_pin');
  const d = metresBetween(point, position);
  return d <= NEAR_METERS ? ok({ distance_m: d, near: true }) : { status: 'blocked', reason: 'too_far', message: `You are ${d >= 1000 ? `${(d / 1000).toFixed(1)} km` : `${d} m`} away. Move within ${NEAR_METERS} m to unlock the code.` };
}

export async function confirmHandoverCode(jobId: string, kind: 'pickup' | 'delivery', code: string): Promise<ServiceResult<{ confirmed: true }>> {
  const rl = limit('handover_code', `${getUser()?.id ?? 'anon'}.${jobId}`);
  if (!rl.allowed) return blocked(tryAgainText(rl), 'rate_limited', rl.until);
  try { await confirmJobCode({ data: { job_id: jobId, kind, code } }); return ok({ confirmed: true }); }
  catch (e) { const m = errText(e, 'Enter the 4-digit code.'); return fail(m, /expired/i.test(m) ? 'expired' : 'wrong_code'); }
}

// ====================== Sign-in protection ======================
export { MAX_LOGIN_FAILS, LOGIN_LOCK_MS } from '@/lib/login-lock';
import { MAX_LOGIN_FAILS, LOGIN_LOCK_MS } from '@/lib/login-lock';

/** Second step at sign-in: check the authenticator code and raise the session to aal2. */
export async function verifySignInCode(code: string): Promise<ServiceResult<{ ok: true }>> {
  const rl = limit('signin_code', 'session');
  if (!rl.allowed) return blocked(tryAgainText(rl), 'rate_limited', rl.until);
  if (!/^\d{6}$/.test(code.trim())) return fail('Enter the 6-digit code from your authenticator app.', 'wrong_code');
  const f = await verifiedFactor();
  if (!f) return fail('Two-step verification is not on for this account.', 'no_mfa');
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: f.id, code: code.trim() });
  if (error) return fail(/expired/i.test(error.message) ? 'That code has expired. Enter the code your app shows now.' : 'That code is not right. Try the code your app shows now.', 'wrong_code');
  return ok({ ok: true });
}

/** Sign in with one of the saved backup codes. The lost authenticator is removed so a new one can be set up. */
export async function verifyBackupCode(code: string): Promise<ServiceResult<{ ok: true; codes_left: number }>> {
  const given = cleanBackup(code);
  if (given.length < 8) return fail('Enter the 8-digit backup code, for example 1234-5678.', 'wrong_code');
  const { redeemBackupCode } = await import('@/lib/api/auth.functions');
  const r = await redeemBackupCode({ data: { code } });
  if (!r.ok) return fail(r.message, 'wrong_code');
  // The factor was removed on the server: refresh the session so it no longer asks for the code.
  await supabase.auth.refreshSession();
  return ok({ ok: true, codes_left: r.codes_left });
}

// ====================== Security overview ======================
export type SecurityOverview = {
  score: number;
  checklist: { key: string; label: string; done: boolean; hint: string }[];
  logins: { id: string; at: string; ok: boolean; locked: boolean; device: string }[];
  sessions: { id: string; label: string; device: string; current: boolean }[];
};
export function deviceFrom(ua: string): string {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /iPhone|iPad/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'device';
  return `${browser} on ${os}`;
}
export async function getSecurityOverview(): Promise<SecurityOverview> {
  const u = me();
  await refresh(['logins', 'backup', 'profiles']);
  const db = read();
  const p = db.profiles.find(x => x.id === u.id);
  const mfa = await getMfaStatus();
  const logins = [...db.logins].sort((a, b) => b.at.localeCompare(a.at));
  const recentFails = logins.filter(l => !l.ok && Date.now() - Date.parse(l.at) < 864e5).length;
  const checklist = [
    { key: 'mfa', label: 'Two-step verification is on', done: mfa.enabled, hint: 'Adds a code from your phone at sign-in and before money actions.' },
    { key: 'backup', label: 'Backup codes saved', done: mfa.enabled && mfa.backup_saved && mfa.backup_left > 0, hint: 'Lets you sign in if you lose your phone.' },
    { key: 'phone', label: 'Phone number added', done: !!p?.phone, hint: 'Used to reach you about orders and account recovery.' },
    { key: 'photo', label: 'Profile photo added', done: !!(p?.photo || p?.logo), hint: 'Helps others recognise your account.' },
    { key: 'location', label: u.role === 'delivery' ? 'Live location shared' : 'Business location pinned', done: p?.latitude != null, hint: 'Needed for handover codes and distances.' },
    { key: 'fails', label: 'No failed sign-ins in the last day', done: recentFails === 0, hint: recentFails ? `${recentFails} failed attempt${recentFails === 1 ? '' : 's'} — change your password if this wasn't you.` : 'All recent sign-ins were yours.' },
  ];
  const weights = [30, 10, 15, 5, 15, 25];
  const score = checklist.reduce((s, c, i) => s + (c.done ? weights[i]! : 0), 0);
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  return { score, checklist, logins: logins.slice(0, 30).map(l => ({ id: l.id, at: l.at, ok: l.ok, locked: l.locked, device: deviceFrom(l.user_agent) })), sessions: [{ id: 'this', label: 'This browser', device: deviceFrom(ua), current: true }] };
}

// ====================== Audit log ======================
export type AuditEntry = { id: string; seq: number; who: string; who_id: string; role: string; action: string; detail: string; at: string; hash: string; prev_hash: string };
export const GENESIS_HASH = '0'.repeat(64);
type HashFields = Pick<AuditEntry, 'seq' | 'who_id' | 'action' | 'detail' | 'at'>;
/** The exact text that is hashed: seq | actor | action | detail | time | prev_hash (same as the database). */
export const auditHashInput = (prev: string, e: HashFields) => `${e.seq}|${e.who_id}|${e.action}|${e.detail}|${e.at}|${prev}`;
export const entryHash = (prev: string, e: HashFields) => sha256Hex(auditHashInput(prev, e));

/** Recompute hashes and links of a run of entries (each entry's prev_hash must match the one before it). */
export async function verifyChain(entries: Pick<AuditEntry, 'id' | 'seq' | 'who_id' | 'action' | 'detail' | 'at' | 'hash' | 'prev_hash'>[], onProgress?: (pct: number) => void, start = GENESIS_HASH): Promise<{ ok: true; count: number } | { ok: false; broken_at: number; entry_id: string }> {
  let prev = start;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!;
    if (e.prev_hash !== prev || !constantTimeEqual(await entryHash(prev, e), e.hash)) return { ok: false, broken_at: e.seq, entry_id: e.id };
    prev = e.hash;
    onProgress?.(Math.round((i + 1) / entries.length * 100));
  }
  onProgress?.(100);
  return { ok: true, count: entries.length };
}

export type AuditQuery = { q?: string | undefined; action?: string | undefined; from?: string | undefined; to?: string | undefined };
/** Your own entries in the shared audit chain. */
export async function listAuditLog(query: AuditQuery): Promise<{ entries: AuditEntry[]; actions: string[] }> {
  const u = me();
  await refresh(['audit']);
  const db = read();
  const p = db.profiles.find(x => x.id === u.id);
  const who = p?.business_name || p?.display_name || p?.username || 'You';
  const all: AuditEntry[] = db.audit.map(r => ({ id: r.id, seq: r.seq, who, who_id: r.who_id, role: u.role, action: r.action, detail: r.detail, at: r.at_iso, hash: r.hash, prev_hash: r.prev_hash }));
  const q = query.q?.trim().toLowerCase();
  const entries = all.filter(e => (!q || `${e.action} ${e.detail}`.toLowerCase().includes(q))
    && (!query.action || e.action === query.action)
    && (!query.from || e.at.slice(0, 10) >= query.from) && (!query.to || e.at.slice(0, 10) <= query.to)).sort((a, b) => b.seq - a.seq);
  return { entries, actions: [...new Set(all.map(e => e.action))].sort() };
}

export type ChainCheck = { ok: true; count: number } | { ok: false; broken_at: number; entry_id: string; count: number };
/** The server recomputes every hash in the whole chain. `tamperTest` edits one entry in a copy to show the failure state. */
export async function verifyAuditChain(onProgress: (pct: number) => void, opts?: { tamperTest?: boolean }): Promise<ServiceResult<ChainCheck>> {
  onProgress(10);
  try {
    const { verifyAuditChainFn } = await insights();
    const r = await verifyAuditChainFn({ data: { tamper_test: !!opts?.tamperTest } });
    onProgress(100);
    return ok(r);
  } catch (e) { return fail(errText(e, 'Could not reach the audit store. Try again.'), 'network'); }
}

export type AuditorEntry = { seq: number; actor: string; action: string; at: string; hash: string; prev_hash: string };
export async function listAuditorAudit(): Promise<AuditorEntry[]> {
  const { auditorDataFn } = await insights();
  return ((await auditorDataFn({ data: { view: 'audit' } })) as { audit: AuditorEntry[] }).audit;
}
export const auditorCsv = (rows: AuditorEntry[]) => ['seq,time,actor,action,hash,prev_hash',
  ...rows.map(e => [e.seq, e.at, e.actor, e.action, e.hash, e.prev_hash].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))].join('\n');
export const auditCsv = (rows: AuditEntry[]) => ['seq,when,who,role,action,detail,hash',
  ...rows.map(e => [e.seq, e.at, e.who, e.role, e.action, e.detail, e.hash].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))].join('\n');

// ====================== Anomaly alerts ======================
type Decision = { status: 'dismissed' | 'investigating'; note: string; at: string };
const decKey = (uid: string) => `security.anomaly.decisions.${uid}`;

/** Alerts for the signed-in manager or vendor, computed on the server with market-wide prices. */
export async function listAnomalies(): Promise<Anomaly[]> {
  const { myAnomaliesFn } = await insights();
  const local = kvGet<Record<string, Decision>>(decKey(me().id), {});
  return (await myAnomaliesFn()).map(a => local[a.id] ? { ...a, status: local[a.id]!.status, note: local[a.id]!.note } : a);
}

export async function decideAnomaly(id: string, decision: 'dismissed' | 'investigating', note: string): Promise<ServiceResult<{ status: Decision['status'] }>> {
  const u = me();
  update(d => {
    const all = { ...((d.kv[decKey(u.id)] as Record<string, Decision> | undefined) ?? {}) };
    all[id] = { status: decision, note: note.trim().slice(0, 500), at: new Date().toISOString() };
    d.kv[decKey(u.id)] = all;
  });
  await logOwnActivity(decision === 'dismissed' ? 'Dismissed an alert' : 'Marked an alert for investigation', note.trim().slice(0, 200) || id);
  return ok({ status: decision });
}

// ====================== Automated monitoring (read-only admin area) ======================
export async function listVerificationFeed(): Promise<VerificationEvent[]> {
  const { adminFeedFn } = await insights();
  return ((await adminFeedFn({ data: { feed: 'verification' } })) as { verification: VerificationEvent[] }).verification;
}
export async function listTrustChanges(): Promise<TrustChange[]> {
  const { adminFeedFn } = await insights();
  return ((await adminFeedFn({ data: { feed: 'trust_changes' } })) as { trust_changes: TrustChange[] }).trust_changes;
}
export async function listAutoAlerts(): Promise<AutoAlert[]> {
  const { adminFeedFn } = await insights();
  return ((await adminFeedFn({ data: { feed: 'alerts' } })) as { alerts: AutoAlert[] }).alerts;
}

export type SystemHealth = { db_ms: number; audit_entries: number; open_jobs: number; services: { name: string; mode: 'Live' | 'Rules'; status: 'Healthy' | 'Degraded'; detail?: string | undefined }[] };
export async function getSystemHealth(): Promise<SystemHealth> {
  const { systemHealthFn } = await insights();
  return systemHealthFn();
}

export type AutoRule = { id: string; area: string; title: string; rule: string };
export const AUTO_RULES: AutoRule[] = [
  { id: 'r1', area: 'Sign-in', title: 'Sign-in lockout', rule: `${MAX_LOGIN_FAILS} wrong passwords within 15 minutes pause sign-in for ${LOGIN_LOCK_MS / 60_000} minutes. Checked on the server.` },
  { id: 'r2', area: 'Sign-in', title: 'Two-step codes', rule: 'Authenticator codes change every 30 seconds. Each backup code works once.' },
  { id: 'r3', area: 'Money', title: 'Step-up check', rule: 'Approving an invoice, releasing held payment, creating a delivery and assigning a partner need a fresh authenticator code (or your password when two-step verification is off).' },
  { id: 'r4', area: 'Delivery', title: 'Location-locked codes', rule: `Pickup and delivery codes unlock only within ${NEAR_METERS} m of the point.` },
  { id: 'r5', area: 'Money', title: 'Escrow release', rule: 'Held funds are released after the delivery code is accepted. A dispute is decided automatically after 24 hours: refund when the delivery code was never accepted, release otherwise.' },
  { id: 'r6', area: 'Pricing', title: 'Fair price flag', rule: 'Invoices 25% or more above the usual range (from catalog and past invoice prices) raise an alert.' },
  { id: 'r7', area: 'Trust', title: 'Trust score', rule: 'Documents 25%, order history 25%, ratings 20%, response time 15%, cancellations 15%.' },
  { id: 'r8', area: 'AI', title: 'AI never acts alone', rule: 'Every AI suggestion waits for a person to approve, edit or reject it, and the choice is recorded with hashes.' },
];
