/**
 * Cloud-synced data cache.
 *
 * Every record lives in the Supabase (PostgreSQL) database. This module keeps a read-only, in-memory copy of
 * the rows the signed-in account is allowed to see (row-level security decides which), so screens and
 * pure rules can keep reading synchronously with `read()`. Changes never happen here: actions call the
 * server workflow functions and then `refresh()` the affected tables. Live updates arrive through
 * Realtime and refresh the matching table, so every device sees the same data within a second or two.
 *
 * The only thing written locally is `kv` (small per-user saved state such as settings, templates and
 * the partner onboarding form). `update(d => { d.kv[k] = v })` saves those keys to the `user_kv`
 * table in the background. Keys listed in DEVICE_KEYS stay on this device only.
 */
import { supabase } from '@/integrations/supabase/client';
import { settleDisputesFn } from '../api/payment.functions';
import type {
  Account, ActivityEntry, AppNotification, BusinessInvoice, BusinessMessage, DeliveryJob, InventoryItem, Profile,
  PurchaseOrder, SourcingRequest, SupportTicket, VendorResponse,
} from '../types';

let lastRefundRun = 0;

export type EscrowRow = { invoice_id: string; manager_id: string; vendor_id: string; amount: number; amount_paise?: number | undefined; funding?: 'cod' | 'online' | undefined; payment_id?: string | null | undefined; locked_at?: string | null | undefined; state: 'held' | 'released' | 'disputed' | 'refunded'; reason: string | null; disputed_at: string | null; updated_at: string };
export type PaymentRow = { id: string; invoice_id: string; manager_id: string; vendor_id: string; created_by: string; provider: 'plural' | 'upi_manual'; amount_paise: number; merchant_txn_id: string; gateway_txn_id: string | null; upi_reference: string | null; status: 'created' | 'pending_verification' | 'captured' | 'failed' | 'cancelled'; failure_reason: string | null; refund_status: 'pending' | 'initiated' | 'succeeded' | 'failed' | 'manual_sent' | null; refund_reference: string | null; payout_status: 'due' | 'paid' | null; created_at: string; updated_at: string };
export type SealedRow = { id: string; request_id: string; vendor_id: string; commitment: string; committed_at: string; revealed: { price_range: string; amount: number; at: string; verified: boolean } | null };
export type AuditRow = { seq: number; id: string; who_id: string; action: string; detail: string; at_iso: string; prev_hash: string; hash: string };
export type AiDecisionRow = { seq: number; id: string; actor: string; feature: string; decision: 'approved' | 'edited' | 'rejected'; summary: string; detail: string; input_hash: string; output_hash: string; at_iso: string; prev_hash: string; hash: string; audit_id: string };
export type LoginRow = { id: string; ok: boolean; locked: boolean; user_agent: string; at: string };

export type LocalDB = {
  version: 4;
  /** The signed-in account (null when signed out). */
  session: string | null;
  sessions: string[];
  accounts: Account[];
  profiles: Profile[];
  requests: SourcingRequest[];
  responses: VendorResponse[];
  invoices: BusinessInvoice[];
  orders: PurchaseOrder[];
  messages: BusinessMessage[];
  inventory: InventoryItem[];
  jobs: DeliveryJob[];
  notifications: AppNotification[];
  activity: ActivityEntry[];
  tickets: SupportTicket[];
  escrow: EscrowRow[];
  payments: PaymentRow[];
  /** Team the signed-in manager belongs to (their own business when they are the owner). */
  team: { tenant_id: string; team_role: 'owner' | 'admin' | 'buyer' | 'viewer'; owner_name: string } | null;
  sealed: SealedRow[];
  audit: AuditRow[];
  aiDecisions: AiDecisionRow[];
  logins: LoginRow[];
  backupCodesLeft: number;
  /** Small per-user saved state, keyed by name. */
  kv: Record<string, unknown>;
};

/** Saved state that belongs to this device only (rate-limit counters, session timers, sign-in pause screen). */
const DEVICE_KEYS = ['ratelimit.', 'security.session_started.', 'security.login.', 'security.signin.'];
const isDeviceKey = (k: string) => DEVICE_KEYS.some(p => k.startsWith(p));
const DEVICE_STORE = 'storeverse.device.v1';

export const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/[x]/g, () => Math.floor(Math.random() * 16).toString(16));

const empty = (): LocalDB => ({
  version: 4, session: null, sessions: [], accounts: [], profiles: [], requests: [], responses: [], invoices: [], orders: [], messages: [],
  inventory: [], jobs: [], notifications: [], activity: [], tickets: [], escrow: [], payments: [], team: null, sealed: [], audit: [], aiDecisions: [], logins: [], backupCodesLeft: 0, kv: loadDeviceKv(),
});

function loadDeviceKv(): Record<string, unknown> {
  if (typeof window === 'undefined') return {};
  try { return JSON.parse(window.localStorage.getItem(DEVICE_STORE) ?? '{}') as Record<string, unknown>; } catch { return {}; }
}
function saveDeviceKv(kv: Record<string, unknown>) {
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(DEVICE_STORE, JSON.stringify(Object.fromEntries(Object.entries(kv).filter(([k]) => isDeviceKey(k))))); } catch { /* storage blocked */ }
}

let db: LocalDB = empty();
let me: { id: string; email: string } | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());

/** Read the current data. Treat the result as read-only. */
export const read = (): LocalDB => db;

/**
 * Change saved state (`kv`) in one step. Other collections are server-owned: changes to them made here
 * stay in memory only until the next refresh, so actions must call server functions instead.
 */
export function update<T>(change: (data: LocalDB) => T): T {
  const before = { ...db.kv };
  const result = change(db);
  const after = db.kv;
  const changed = new Set<string>();
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) if (before[k] !== after[k]) changed.add(k);
  if (changed.size) {
    saveDeviceKv(after);
    const synced = [...changed].filter(k => !isDeviceKey(k));
    if (synced.length && me) void persistKv(me.id, synced.map(k => [k, after[k]] as const));
  }
  emit();
  return result;
}

const pendingKv = new Map<string, unknown>();
let kvTimer: ReturnType<typeof setTimeout> | null = null;
let kvUser: string | null = null;
let kvWrite: Promise<void> = Promise.resolve();
async function writeKv(userId: string) {
  const batch = [...pendingKv.entries()]; pendingKv.clear();
  const upserts = batch.filter(([, v]) => v !== undefined).map(([key, value]) => ({ user_id: userId, key, value: value as never, updated_at: new Date().toISOString() }));
  const deletes = batch.filter(([, v]) => v === undefined).map(([k]) => k);
  if (upserts.length) { const { error } = await supabase.from('user_kv').upsert(upserts); if (error) console.error('Saving settings failed', error.message); }
  if (deletes.length) await supabase.from('user_kv').delete().eq('user_id', userId).in('key', deletes);
}
async function persistKv(userId: string, entries: (readonly [string, unknown])[]) {
  entries.forEach(([k, v]) => pendingKv.set(k, v));
  kvUser = userId;
  if (kvTimer) return;
  kvTimer = setTimeout(() => { kvTimer = null; kvWrite = kvWrite.then(() => writeKv(userId)); }, 250);
}
/** Write saved settings now (before a server check reads them). */
export async function flushKv() {
  if (kvTimer) { clearTimeout(kvTimer); kvTimer = null; if (kvUser) kvWrite = kvWrite.then(() => writeKv(kvUser!)); }
  await kvWrite;
}

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// ---------------- loading from the database ----------------
export type Table = 'profiles' | 'requests' | 'responses' | 'invoices' | 'messages' | 'inventory' | 'jobs' | 'notifications' | 'activity' | 'tickets' | 'escrow' | 'payments' | 'team' | 'sealed' | 'audit' | 'aiDecisions' | 'logins' | 'kv' | 'backup';
export const ALL_TABLES: Table[] = ['team', 'profiles', 'requests', 'responses', 'invoices', 'messages', 'inventory', 'jobs', 'notifications', 'activity', 'tickets', 'escrow', 'payments', 'sealed', 'audit', 'aiDecisions', 'logins', 'kv', 'backup'];

const und = <T,>(v: T | null | undefined): T | undefined => (v === null ? undefined : v);
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));
type Row = Record<string, unknown>;

async function rows(q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Row[]> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data as Row[] | null) ?? [];
}

const loaders: Record<Table, (uid: string) => Promise<(d: LocalDB) => void>> = {
  async profiles(uid) {
    const [dir, own] = await Promise.all([rows(supabase.rpc('directory')), rows(supabase.from('profiles').select('*').eq('id', uid))]);
    const ownRow = own[0];
    return d => {
      d.accounts = dir.map(r => ({ id: r['id'] as string, email: r['id'] === uid ? me?.email ?? '' : '', role: r['role'] as Account['role'] }));
      if (!d.accounts.some(a => a.id === uid) && me) d.accounts.push({ id: uid, email: me.email, role: 'auditor' });
      d.profiles = dir.map(r => {
        const src = r['id'] === uid && ownRow ? { ...r, ...ownRow } : r;
        return {
          id: src['id'] as string, username: src['username'] as string, display_name: (src['display_name'] as string) ?? '', business_name: (src['business_name'] as string) ?? '',
          phone: (src['phone'] as string) ?? '', latitude: numOrNull(src['latitude']), longitude: numOrNull(src['longitude']),
          business_type: (src['business_type'] as string | null) ?? null, supply_categories: (src['supply_categories'] as string[] | null) ?? [],
          address: (src['address'] as string) ?? '', business_details: (src['business_details'] as string | undefined) ?? '', gstin: (src['gstin'] as string) ?? '',
          photo: (src['photo'] as string) ?? '', logo: (src['logo'] as string) ?? '', banner: (src['banner'] as string | undefined) ?? '',
          online: !!src['online'], live_at: (src['live_at'] as string | null) ?? null, vehicle: (src['vehicle'] as string) ?? '',
          partner_approved: !!src['partner_approved'], created_at: src['created_at'] as string,
          vendor_rating: numOrNull(r['vendor_rating']), partner_rating: numOrNull(r['partner_rating']),
        } satisfies Profile;
      });
      if (ownRow && !d.profiles.some(p => p.id === uid)) {
        d.profiles.push({ id: uid, username: ownRow['username'] as string, display_name: ownRow['display_name'] as string, business_name: ownRow['business_name'] as string, phone: ownRow['phone'] as string, latitude: null, longitude: null, created_at: ownRow['created_at'] as string });
      }
    };
  },
  async requests() {
    const r = await rows(supabase.from('requests').select('*').order('created_at', { ascending: false }).limit(1000));
    return d => { d.requests = r.map(x => ({ ...x, quantity: num(x['quantity']), items: (x['items'] as never) ?? [], sealed: und(x['sealed'] as never), required_by: (x['required_by'] as string | null) ?? null, selected_vendor_id: (x['selected_vendor_id'] as string | null) ?? null } as unknown as SourcingRequest)); };
  },
  async responses() {
    const r = await rows(supabase.from('vendor_responses').select('*').limit(1000));
    return d => { d.responses = r.map(x => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === 'free_delivery_above' ? numOrNull(v) : und(v)])) as unknown as VendorResponse); };
  },
  async invoices() {
    const r = await rows(supabase.from('invoices').select('*').order('created_at', { ascending: false }).limit(1000));
    return d => {
      d.invoices = r.map(x => ({
        ...x, quantity: num(x['quantity']), unit_price: num(x['unit_price']), delivery_charge: num(x['delivery_charge']), gst_percent: num(x['gst_percent']),
        lines: ((x['lines'] as { name: string; quantity: unknown; unit: string; unit_price: unknown }[] | null) ?? []).map(l => ({ ...l, quantity: num(l.quantity), unit_price: num(l.unit_price) })),
        rating: numOrNull(x['rating']), price_commitment: und(x['price_commitment']), price_salt: und(x['price_salt']),
      } as unknown as BusinessInvoice));
    };
  },
  async messages() {
    const r = await rows(supabase.from('messages').select('*').order('created_at', { ascending: true }).limit(1000));
    return d => { d.messages = r as unknown as BusinessMessage[]; };
  },
  async inventory() {
    const r = await rows(supabase.from('inventory').select('*').limit(1000));
    return d => { d.inventory = r.map(x => ({ ...x, unit_price: num(x['unit_price']), quantity: num(x['quantity']) } as unknown as InventoryItem)); };
  },
  async jobs() {
    const [jobs, offers, codes] = await Promise.all([
      rows(supabase.from('delivery_jobs').select('*').order('created_at', { ascending: false }).limit(1000)),
      rows(supabase.from('job_offers').select('*').limit(1000)),
      rows(supabase.from('job_codes').select('job_id, kind, code')),
    ]);
    return d => {
      d.jobs = jobs.map(j => ({
        ...j,
        fee: num(j['fee']), weight_kg: num(j['weight_kg']), agreed_fee: numOrNull(j['agreed_fee']), stage: num(j['stage']),
        pickup_lat: numOrNull(j['pickup_lat']), pickup_lng: numOrNull(j['pickup_lng']), drop_lat: numOrNull(j['drop_lat']), drop_lng: numOrNull(j['drop_lng']),
        items: (j['items'] as string[] | null) ?? [], history: (j['history'] as never) ?? [], paused: (j['paused'] as string | null) ?? null,
        partner_rating: numOrNull(j['partner_rating']), partner_feedback: und(j['partner_feedback']), assigned_at: und(j['assigned_at']), completed_at: und(j['completed_at']),
        offers: offers.filter(o => o['job_id'] === j['id']).map(o => ({ partner_id: o['partner_id'] as string, status: o['status'] as never, note: und(o['note'] as string | null), counter_fee: o['counter_fee'] == null ? undefined : Number(o['counter_fee']), distance_km: numOrNull(o['distance_km']), sent_at: o['sent_at'] as string, responded_at: und(o['responded_at'] as string | null) })),
        pickup_code: (codes.find(c => c['job_id'] === j['id'] && c['kind'] === 'pickup')?.['code'] as string | undefined) ?? null,
        delivery_code: (codes.find(c => c['job_id'] === j['id'] && c['kind'] === 'delivery')?.['code'] as string | undefined) ?? null,
      } as unknown as DeliveryJob));
    };
  },
  async notifications() {
    const r = await rows(supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(300));
    return d => { d.notifications = r.map(x => ({ ...x, link: und(x['link']) } as unknown as AppNotification)); };
  },
  async activity() {
    const r = await rows(supabase.from('activity').select('*').order('created_at', { ascending: false }).limit(500));
    return d => { d.activity = r as unknown as ActivityEntry[]; };
  },
  async tickets() {
    const r = await rows(supabase.from('support_tickets').select('*').order('created_at', { ascending: false }).limit(100));
    return d => { d.tickets = r as unknown as SupportTicket[]; };
  },
  async escrow() {
    // Decide any dispute whose 24-hour review has ended before reading.
    try { await supabase.rpc('settle_due_disputes'); } catch (e) { console.error('Settling disputes failed', e); }
    const r = await rows(supabase.from('escrow').select('*'));
    return d => { d.escrow = r.map(x => ({ ...x, amount: num(x['amount']), amount_paise: num(x['amount_paise']) } as unknown as EscrowRow)); };
  },
  async payments() {
    const r = await rows(supabase.from('payments').select('id, invoice_id, manager_id, vendor_id, created_by, provider, amount_paise, merchant_txn_id, gateway_txn_id, upi_reference, status, failure_reason, refund_status, refund_reference, payout_status, created_at, updated_at').order('created_at', { ascending: false }).limit(1000));
    // Escrow decided for the buyer on a Pine Labs payment: start the gateway refund (at most once a minute per device).
    if (r.some(x => x['provider'] === 'plural' && x['refund_status'] === 'pending') && Date.now() - lastRefundRun > 60_000) {
      lastRefundRun = Date.now();
      void settleDisputesFn().then(res => { if (res.refunds) void refresh(['payments', 'escrow']); }).catch(e => console.error('Starting refunds failed', e));
    }
    return d => { d.payments = r.map(x => ({ ...x, amount_paise: num(x['amount_paise']) } as unknown as PaymentRow)); };
  },
  async team() {
    const { data } = await supabase.rpc('my_team');
    return d => { d.team = (data as LocalDB['team']) ?? null; };
  },
  async sealed() {
    const r = await rows(supabase.from('sealed_quotes').select('*'));
    return d => { d.sealed = r as unknown as SealedRow[]; };
  },
  async audit() {
    const entries: AuditRow[] = [];
    for (;;) {
      const r = await rows(supabase.from('audit_log').select('seq, id, who_id, action, detail, at_iso, prev_hash, hash').order('seq', { ascending: true }).range(entries.length,entries.length+999));
      if(!r.length)break;
      entries.push(...r.map(x => ({ ...x, seq: num(x['seq']) } as unknown as AuditRow)));
    }
    return d => { d.audit = entries; };
  },
  async aiDecisions() {
    const r = await rows(supabase.from('ai_decisions').select('*').order('seq', { ascending: true }).limit(500));
    return d => { d.aiDecisions = r.map(x => ({ ...x, seq: num(x['seq']) } as unknown as AiDecisionRow)); };
  },
  async logins() {
    const r = await rows(supabase.from('login_events').select('id, ok, locked, user_agent, at').order('at', { ascending: false }).limit(50));
    return d => { d.logins = r as unknown as LoginRow[]; };
  },
  async kv(uid) {
    const r = await rows(supabase.from('user_kv').select('key, value').eq('user_id', uid));
    return d => {
      const device = Object.fromEntries(Object.entries(d.kv).filter(([k]) => isDeviceKey(k)));
      // Keep values written in the last moment that have not reached the server yet.
      const pending = Object.fromEntries(pendingKv.entries());
      d.kv = { ...Object.fromEntries(r.map(x => [x['key'] as string, x['value']])), ...device, ...pending };
    };
  },
  async backup() {
    const { count } = await supabase.from('mfa_backup_codes').select('id', { count: 'exact', head: true }).is('used_at', null);
    return d => { d.backupCodesLeft = count ?? 0; };
  },
};

let hydrated: Promise<void> | null = null;
let hydratedFor: string | null = null;

/** Reload some tables (or all) from the database and refresh the screens. */
export async function refresh(tables: Table[] = ALL_TABLES) {
  if (!me) return;
  const uid = me.id;
  const results = await Promise.allSettled(tables.map(t => loaders[t](uid)));
  if (me?.id !== uid) return; // signed out meanwhile
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') r.value(db);
    else console.error(`Loading ${tables[i]} failed:`, r.reason);
  });
  emit();
}

/** Load everything for the signed-in account (called by the auth module). */
export function hydrate(user: { id: string; email: string }) {
  if (hydratedFor === user.id && hydrated) return hydrated;
  me = user;
  hydratedFor = user.id;
  db = { ...empty(), session: user.id, sessions: [user.id] };
  hydrated = refresh().then(() => startRealtime(user.id));
  return hydrated;
}

/** Resolves once the first load for the signed-in account has finished. */
export const ready = () => hydrated ?? Promise.resolve();

/** Forget everything (sign-out). Device-only keys stay. */
export function clearCache() {
  stopRealtime();
  me = null; hydrated = null; hydratedFor = null;
  db = empty();
  emit();
}

// ---------------- live updates ----------------
type Channel = ReturnType<typeof supabase.channel>;
let channel: Channel | null = null;
let liveState: 'off' | 'connecting' | 'live' = 'off';
const liveListeners = new Set<(s: typeof liveState) => void>();
export const liveStatus = () => liveState;
export function onLiveStatus(l: (s: typeof liveState) => void) { liveListeners.add(l); return () => { liveListeners.delete(l); }; }
const setLive = (s: typeof liveState) => { liveState = s; liveListeners.forEach(l => l(s)); };

const TABLE_FOR: Record<string, Table[]> = {
  requests: ['requests'], vendor_responses: ['responses'], invoices: ['invoices', 'escrow'], escrow: ['escrow'], payments: ['payments', 'escrow', 'invoices'], team_members: ['team', 'profiles'], inventory: ['inventory'],
  delivery_jobs: ['jobs', 'profiles'], job_offers: ['jobs'], job_codes: ['jobs'], messages: ['messages'], notifications: ['notifications'],
  activity: ['activity', 'audit'], sealed_quotes: ['sealed'], user_kv: ['kv'],
};
const queued = new Set<Table>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
function queue(tables: Table[]) {
  tables.forEach(t => queued.add(t));
  if (flushTimer) return;
  flushTimer = setTimeout(() => { flushTimer = null; const t = [...queued]; queued.clear(); void refresh(t); }, 300);
}

let directoryTimer: ReturnType<typeof setInterval> | null = null;
function startRealtime(uid: string) {
  if (typeof window === 'undefined') return;
  stopRealtime();
  setLive('connecting');
  let ch = supabase.channel(`storeverse-${uid}-${Math.random().toString(36).slice(2)}`);
  for (const table of Object.keys(TABLE_FOR)) {
    ch = ch.on('postgres_changes', { event: '*', schema: 'public', table }, () => queue(TABLE_FOR[table]!));
  }
  channel = ch.subscribe(status => {
    if (status === 'SUBSCRIBED') setLive('live');
    else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      setLive('connecting');
      queue(['requests', 'responses', 'invoices', 'jobs', 'messages', 'notifications']); // catch up on anything missed
    }
  });
  // Partner positions and online status come from the directory, refreshed regularly.
  directoryTimer = setInterval(() => queue(['profiles']), 20_000);
}
function stopRealtime() {
  if (channel) { void supabase.removeChannel(channel); channel = null; }
  if (directoryTimer) { clearInterval(directoryTimer); directoryTimer = null; }
  setLive('off');
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => queue(ALL_TABLES));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && me) queue(['requests', 'responses', 'invoices', 'jobs', 'messages', 'notifications', 'profiles']); });
}

/** Test helper: reset the in-memory cache. */
export function __forgetLocalCache() { clearCache(); }
/** Test helper: put rows straight into the cache (no server). */
export function __seedCache(user: { id: string; email: string } | null, change: (d: LocalDB) => void) {
  me = user;
  if (user) { db.session = user.id; db.sessions = [user.id]; }
  change(db);
  emit();
}
