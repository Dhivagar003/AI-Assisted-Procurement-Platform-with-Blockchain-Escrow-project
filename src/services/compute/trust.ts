/**
 * Trust scores, anomaly detection, automatic verification and trust history — pure functions over a
 * data snapshot. The server runs them over the whole database (see src/lib/api/insights.functions.ts).
 */
import type { LocalDB } from '@/lib/local/store';
import type { PartnerProfile } from '@/lib/delivery/profile';
import { DOCS } from '@/lib/delivery/constants';
import { distanceKm } from '@/lib/sourcing-rules';
import { findApp } from '@/lib/business-type';
import { fairPriceFor } from './pricing';

type Db = Pick<LocalDB, 'inventory' | 'invoices' | 'requests' | 'responses' | 'jobs' | 'profiles' | 'accounts'>;
export type TrustCtx = {
  partnerProfile: (id: string) => PartnerProfile | null;
  /** Failed sign-ins for an account in the last day. */
  failedLogins: (id: string) => { at: string }[];
};

export type TrustFactorKey = 'documents' | 'history' | 'ratings' | 'response' | 'cancellations';
export type TrustFactor = { key: TrustFactorKey; label: string; score: number; weight: number; detail: string };
export type TrustScore = { subject_id: string; name: string; kind: 'vendor' | 'partner'; score: number; band: 'high' | 'medium' | 'low'; factors: TrustFactor[]; updated_at: string };
/** Documents 25%, delivery/order history 25%, ratings 20%, response time 15%, cancellations 15%. */
export const TRUST_WEIGHTS: Record<TrustFactorKey, number> = { documents: 0.25, history: 0.25, ratings: 0.2, response: 0.15, cancellations: 0.15 };
export const trustBand = (score: number): TrustScore['band'] => score >= 75 ? 'high' : score >= 50 ? 'medium' : 'low';
const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const speedScore = (h: number) => h < 1 ? 95 : h < 4 ? 85 : h < 12 ? 70 : h < 24 ? 55 : 40;
const NEUTRAL = 50;

export function computeTrust(db: Db, ctx: TrustCtx, subjectId: string, kind: 'vendor' | 'partner'): TrustScore {
  const p = db.profiles.find(x => x.id === subjectId);
  const f = {} as Record<TrustFactorKey, { score: number; detail: string }>;
  if (kind === 'vendor') {
    const fields = [p?.business_name, p?.phone, p?.address, p?.gstin, p?.latitude != null ? 'pin' : '', p?.logo];
    const filled = fields.filter(Boolean).length;
    f.documents = { score: filled / fields.length * 100, detail: `${filled} of ${fields.length} business details on file` };
    const done = db.invoices.filter(i => i.vendor_id === subjectId && i.status === 'delivered').length;
    f.history = { score: done ? Math.min(100, 45 + done * 11) : NEUTRAL, detail: done ? `${done} completed order${done === 1 ? '' : 's'}` : 'No completed orders yet' };
    const rated = db.invoices.filter(i => i.vendor_id === subjectId && typeof i.rating === 'number');
    const r = rated.length ? Math.round(rated.reduce((a, i) => a + (i.rating as number), 0) / rated.length * 10) / 10 : null;
    f.ratings = { score: r != null ? r / 5 * 100 : NEUTRAL, detail: r != null ? `${r} out of 5 from buyers` : 'No ratings yet' };
    const hours = db.responses.filter(x => x.vendor_id === subjectId).flatMap(x => { const q = db.requests.find(y => y.id === x.request_id); return q ? [(Date.parse(x.created_at) - Date.parse(q.created_at)) / 36e5] : []; });
    const avg = hours.length ? hours.reduce((a, b) => a + b, 0) / hours.length : null;
    f.response = { score: avg != null ? speedScore(avg) : NEUTRAL, detail: avg != null ? `Answers requests in about ${avg < 1 ? `${Math.max(1, Math.round(avg * 60))} min` : `${Math.round(avg)} h`}` : 'No answered requests yet' };
    const all = db.invoices.filter(i => i.vendor_id === subjectId).length, bad = db.invoices.filter(i => i.vendor_id === subjectId && i.status === 'rejected').length;
    f.cancellations = { score: all ? 100 - bad / all * 100 : NEUTRAL, detail: all ? `${bad} of ${all} invoices rejected` : 'Nothing cancelled' };
  } else {
    const pp = ctx.partnerProfile(subjectId);
    const req = DOCS.filter(d => d.required);
    const up = pp ? req.filter(d => (d.sides ?? ['File']).every(s => !!pp.docs?.[`${d.key}.${s}`])).length : 0;
    f.documents = { score: p?.partner_approved ? 100 : up / req.length * 100, detail: p?.partner_approved ? 'All documents verified' : `${up} of ${req.length} required documents uploaded` };
    const jobs = db.jobs.filter(j => j.partner_id === subjectId && j.status === 'completed');
    f.history = { score: jobs.length ? Math.min(100, 45 + jobs.length * 9) : NEUTRAL, detail: jobs.length ? `${jobs.length} completed deliver${jobs.length === 1 ? 'y' : 'ies'}` : 'No completed deliveries yet' };
    const rated = jobs.filter(j => typeof j.partner_rating === 'number');
    const r = rated.length ? Math.round(rated.reduce((s, j) => s + (j.partner_rating as number), 0) / rated.length * 10) / 10 : null;
    f.ratings = { score: r != null ? r / 5 * 100 : NEUTRAL, detail: r != null ? `${r} out of 5 from vendors` : 'No ratings yet' };
    const offers = db.jobs.flatMap(j => j.offers.filter(o => o.partner_id === subjectId));
    const answered = offers.filter(o => o.responded_at);
    const avg = answered.length ? answered.reduce((s, o) => s + (Date.parse(o.responded_at!) - Date.parse(o.sent_at)) / 36e5, 0) / answered.length : null;
    f.response = { score: avg != null ? speedScore(avg * 4) : NEUTRAL, detail: avg != null ? `Answers job offers in about ${Math.max(1, Math.round(avg * 60))} min` : 'No job offers answered yet' };
    const declined = offers.filter(o => o.status === 'declined').length;
    f.cancellations = { score: offers.length ? 100 - declined / offers.length * 60 : NEUTRAL, detail: offers.length ? `${declined} of ${offers.length} offers declined` : 'Nothing declined' };
  }
  const labels: Record<TrustFactorKey, string> = { documents: 'Documents', history: 'Order history', ratings: 'Ratings', response: 'Response time', cancellations: 'Cancellations' };
  const factors = (Object.keys(TRUST_WEIGHTS) as TrustFactorKey[]).map(k => ({ key: k, label: labels[k], score: clamp(f[k].score), weight: TRUST_WEIGHTS[k], detail: f[k].detail }));
  const score = clamp(factors.reduce((s, x) => s + x.score * x.weight, 0));
  return { subject_id: subjectId, name: p?.business_name || p?.display_name || 'Account', kind, score, band: trustBand(score), factors, updated_at: new Date().toISOString() };
}

// ---------- Anomalies ----------
export type AnomalyKind = 'odd_invoice' | 'duplicate_invoice' | 'suspicious_location' | 'unusual_login';
export type Anomaly = { id: string; kind: AnomalyKind; severity: 'low' | 'medium' | 'high'; title: string; explanation: string; at: string; ref?: string | undefined; status: 'open' | 'dismissed' | 'investigating'; note?: string | undefined };
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const nm = (db: Db, id: string, fallback = 'A vendor') => { const p = db.profiles.find(x => x.id === id); return p?.business_name || p?.display_name || fallback; };
const lineSum = (i: Db['invoices'][number]) => i.lines?.reduce((s, l) => s + l.quantity * l.unit_price, 0) ?? i.unit_price * i.quantity;

function loginAlert(ctx: TrustCtx, id: string, prefix: string): Anomaly[] {
  const fails = ctx.failedLogins(id);
  if (fails.length < 3) return [];
  return [{ id: `${prefix}login:${fails[0]!.at.slice(0, 13)}`, kind: 'unusual_login', severity: fails.length >= 5 ? 'high' : 'medium', title: `${fails.length} failed sign-ins on your account`, at: fails[fails.length - 1]!.at, status: 'open',
    explanation: `Someone typed a wrong password ${fails.length} times in the last day. If it wasn't you, change your password.` }];
}

export function detectAnomalies(db: Db, ctx: TrustCtx, managerId: string): Anomaly[] {
  const out: Anomaly[] = [];
  const inv = db.invoices.filter(i => i.manager_id === managerId && i.status !== 'rejected');
  for (const i of inv) {
    const f = fairPriceFor(db, i);
    if (f.position === 'above' && f.pct_from_mid >= 25) out.push({ id: `odd:${i.id}`, kind: 'odd_invoice', severity: f.pct_from_mid >= 60 ? 'high' : 'medium', title: `Invoice ${f.pct_from_mid}% above the usual price`, ref: i.id, at: i.created_at, status: 'open',
      explanation: `${nm(db, i.vendor_id)} billed ${inr(f.actual)} for items that usually cost ${inr(f.expected_min)}–${inr(f.expected_max)} (${f.basis}).` });
  }
  inv.forEach((a, k) => inv.slice(k + 1).forEach(b => {
    const close = Math.abs(lineSum(a) - lineSum(b)) <= Math.max(1, lineSum(a) * 0.02);
    if (a.vendor_id === b.vendor_id && Math.abs(Date.parse(a.created_at) - Date.parse(b.created_at)) < 24 * 36e5 && close)
      out.push({ id: `dup:${a.id}:${b.id}`, kind: 'duplicate_invoice', severity: 'medium', title: 'Two invoices with a similar amount', ref: b.id, at: b.created_at, status: 'open', explanation: `${nm(db, a.vendor_id)} sent two invoices for nearly the same amount within a day. Check it is not billed twice.` });
  }));
  for (const j of db.jobs.filter(x => x.manager_id === managerId && x.pickup_lat != null && x.drop_lat != null)) {
    const km = distanceKm({ latitude: j.pickup_lat!, longitude: j.pickup_lng! }, { latitude: j.drop_lat!, longitude: j.drop_lng! });
    if (km > 150) out.push({ id: `loc:${j.id}`, kind: 'suspicious_location', severity: 'low', title: `Delivery ${j.code} spans ${Math.round(km)} km`, ref: j.id, at: j.created_at, status: 'open', explanation: 'Pickup and drop are much further apart than usual for a local delivery. Confirm the drop address is right.' });
  }
  return [...out, ...loginAlert(ctx, managerId, '')];
}

export function detectVendorAnomalies(db: Db, ctx: TrustCtx, vendorId: string): Anomaly[] {
  const out: Anomaly[] = [];
  const inv = db.invoices.filter(i => i.vendor_id === vendorId);
  for (const i of inv.filter(x => x.status !== 'rejected')) {
    const f = fairPriceFor(db, i);
    if (f.position !== 'near' && Math.abs(f.pct_from_mid) >= 25) out.push({ id: `vodd:${i.id}`, kind: 'odd_invoice', severity: Math.abs(f.pct_from_mid) >= 60 ? 'high' : 'medium', ref: i.id, at: i.created_at, status: 'open',
      title: `Your invoice is ${Math.abs(f.pct_from_mid)}% ${f.position === 'above' ? 'above' : 'below'} the usual price`,
      explanation: `${i.item}: you billed ${inr(f.actual)} where the usual range is ${inr(f.expected_min)}–${inr(f.expected_max)} (${f.basis}). Check the unit prices before the manager does.` });
  }
  const rejected = inv.filter(i => i.status === 'rejected');
  if (rejected.length >= 2) out.push({ id: `vrej:${rejected.length}`, kind: 'duplicate_invoice', severity: 'low', at: rejected[rejected.length - 1]!.created_at, status: 'open', title: `${rejected.length} invoices rejected`, explanation: 'Managers rejected several of your invoices. Compare your prices with the fair-price range and add clear notes.' });
  const me = db.profiles.find(p => p.id === vendorId);
  for (const j of db.jobs.filter(x => x.vendor_id === vendorId)) {
    if (j.pickup_lat != null && j.drop_lat != null) {
      const km = distanceKm({ latitude: j.pickup_lat, longitude: j.pickup_lng! }, { latitude: j.drop_lat, longitude: j.drop_lng! });
      if (km > 150) out.push({ id: `vloc:${j.id}`, kind: 'suspicious_location', severity: 'low', ref: j.id, at: j.created_at, status: 'open', title: `Delivery ${j.code} spans ${Math.round(km)} km`, explanation: 'Pickup and drop are much further apart than a local delivery. Confirm the drop address with the manager.' });
    }
    if (me?.latitude != null && me.longitude != null && j.pickup_lat != null && j.pickup_lng != null) {
      const km = distanceKm({ latitude: me.latitude, longitude: me.longitude }, { latitude: j.pickup_lat, longitude: j.pickup_lng });
      if (km > 5) out.push({ id: `vpick:${j.id}`, kind: 'suspicious_location', severity: 'medium', ref: j.id, at: j.created_at, status: 'open', title: `Pickup for ${j.code} is ${Math.round(km)} km from your shop`, explanation: 'The pickup point is far from your saved business location. Check the shop pin is right.' });
    }
  }
  return [...out, ...loginAlert(ctx, vendorId, 'v')];
}

/** Partner position jumps: two positions further apart than a vehicle could travel (checked on the server from job history). */
export const IMPOSSIBLE_SPEED_KMH = 150;

export type AutoAlert = Anomaly & { owner_id: string; owner: string; owner_role: 'Manager' | 'Vendor'; action_taken: string };
const ACTIONS: Record<AnomalyKind, string> = { odd_invoice: 'Flagged on the invoice and the owner was alerted', duplicate_invoice: 'Second invoice marked for a check', suspicious_location: 'Delivery marked for confirmation', unusual_login: 'Sign-in paused for 15 minutes after 5 failures and the owner alerted' };

export function autoAlerts(db: Db, ctx: TrustCtx, decisions: (ownerId: string) => Record<string, { status: 'dismissed' | 'investigating'; note: string }>): AutoAlert[] {
  return db.accounts.filter(a => a.role === 'manager' || a.role === 'vendor').flatMap(a => {
    const dec = decisions(a.id);
    const found = a.role === 'vendor' ? detectVendorAnomalies(db, ctx, a.id) : detectAnomalies(db, ctx, a.id);
    return found.map(x => ({ ...x, ...(dec[x.id] ? { status: dec[x.id]!.status, note: dec[x.id]!.note } : {}),
      owner_id: a.id, owner: nm(db, a.id, 'Account'), owner_role: a.role === 'vendor' ? 'Vendor' as const : 'Manager' as const, action_taken: ACTIONS[x.kind] }));
  }).sort((a, b) => b.at.localeCompare(a.at));
}

// ---------- Automatic verification (rule-based, no human admin) ----------
export type VerificationEvent = { id: string; subject_id: string; subject: string; kind: 'Vendor' | 'Delivery Partner'; check: string; result: 'pass' | 'review' | 'fail'; reason: string; at: string };
const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;
const DL = /^[A-Z]{2}[ -]?\d{2}[ -]?\d{4}[ -]?\d{6,7}$/i;

export function verificationFeed(db: Db, ctx: TrustCtx, gstinOf: (id: string) => string): VerificationEvent[] {
  const out: VerificationEvent[] = [];
  for (const a of db.accounts) {
    const p = db.profiles.find(x => x.id === a.id); if (!p) continue;
    const name = p.business_name || p.display_name || p.username;
    if (a.role === 'vendor') {
      const gst = gstinOf(a.id).trim();
      out.push({ id: `${a.id}:gst`, subject_id: a.id, subject: name, kind: 'Vendor', check: 'GSTIN format', result: !gst ? 'review' : GSTIN.test(gst) ? 'pass' : 'fail', reason: !gst ? 'No GSTIN on file yet' : GSTIN.test(gst) ? 'Matches the 15-character pattern' : 'Does not match the GSTIN pattern', at: p.created_at });
      out.push({ id: `${a.id}:addr`, subject_id: a.id, subject: name, kind: 'Vendor', check: 'Business address and pin', result: p.address && p.latitude != null ? 'pass' : 'review', reason: p.address && p.latitude != null ? 'Address and map pin present' : 'Address or map pin missing', at: p.created_at });
      out.push({ id: `${a.id}:trade`, subject_id: a.id, subject: name, kind: 'Vendor', check: 'Business type chosen', result: p.business_type ? 'pass' : 'review', reason: p.business_type ? (findApp(p.business_type)?.name ?? p.business_type) : 'Onboarding not finished', at: p.created_at });
    } else if (a.role === 'delivery') {
      const pp = ctx.partnerProfile(a.id);
      for (const d of DOCS.filter(x => x.required)) {
        const up = !!pp && (d.sides ?? ['File']).every(s => !!pp.docs?.[`${d.key}.${s}`]);
        let result: VerificationEvent['result'] = up ? 'pass' : 'review';
        let reason = up ? 'Uploaded and checked automatically' : 'Not uploaded yet';
        const fields = pp?.docs ?? {};
        const expiryKey = d.key === 'dl' ? 'dlExpiry' : d.key === 'ins' ? 'insExpiry' : null;
        if (up && expiryKey && fields[expiryKey] && Date.parse(fields[expiryKey]!) < Date.now()) { result = 'fail'; reason = 'Expired'; }
        if (up && d.key === 'dl' && fields['dlNo'] && !DL.test(fields['dlNo'])) { result = 'fail'; reason = 'Licence number does not match the usual pattern'; }
        out.push({ id: `${a.id}:${d.key}`, subject_id: a.id, subject: name, kind: 'Delivery Partner', check: d.title, result, reason, at: p.created_at });
      }
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

export type TrustChange = { id: string; subject_id: string; subject: string; kind: 'Vendor' | 'Delivery Partner'; delta: number; reason: string; at: string };
export function trustChanges(db: Db): TrustChange[] {
  const out: TrustChange[] = [];
  db.invoices.forEach(i => {
    if (i.status === 'delivered') out.push({ id: `d:${i.id}`, subject_id: i.vendor_id, subject: nm(db, i.vendor_id, 'Account'), kind: 'Vendor', delta: +4, reason: 'Order delivered', at: i.created_at });
    if (typeof i.rating === 'number') out.push({ id: `r:${i.id}`, subject_id: i.vendor_id, subject: nm(db, i.vendor_id, 'Account'), kind: 'Vendor', delta: i.rating >= 4 ? +3 : -3, reason: `Rated ${i.rating} out of 5`, at: i.created_at });
    if (i.status === 'rejected') out.push({ id: `x:${i.id}`, subject_id: i.vendor_id, subject: nm(db, i.vendor_id, 'Account'), kind: 'Vendor', delta: -4, reason: 'Invoice rejected by the manager', at: i.created_at });
  });
  db.jobs.forEach(j => {
    if (j.status === 'completed' && j.partner_id) out.push({ id: `c:${j.id}`, subject_id: j.partner_id, subject: nm(db, j.partner_id, 'Account'), kind: 'Delivery Partner', delta: +3, reason: `Delivery ${j.code} completed`, at: j.completed_at ?? j.created_at });
    j.offers.filter(o => o.status === 'declined').forEach(o => out.push({ id: `o:${j.id}:${o.partner_id}`, subject_id: o.partner_id, subject: nm(db, o.partner_id, 'Account'), kind: 'Delivery Partner', delta: -1, reason: `Declined job ${j.code}`, at: o.responded_at ?? o.sent_at }));
  });
  return out.sort((a, b) => b.at.localeCompare(a.at));
}
