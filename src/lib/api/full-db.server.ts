/**
 * Server only: load the whole database into the same snapshot shape the browser cache uses, so the
 * pure scoring functions in src/services/compute/* can run over every account. Callers must check the
 * caller's role first and return only the projection that role may see.
 */
import type { LocalDB } from '@/lib/local/store';
import type { PartnerProfile } from '@/lib/delivery/profile';
import type { TrustCtx } from '@/services/compute/trust';

type Row = Record<string, unknown>;
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const und = <T,>(v: T | null | undefined) => (v === null ? undefined : v);

export type FullDb = LocalDB & { gstin: Record<string, string>; partnerProfiles: Record<string, PartnerProfile>; failedLogins: Record<string, { at: string }[]>; decisions: Record<string, Record<string, { status: 'dismissed' | 'investigating'; note: string }>> };

export async function loadFullDb(): Promise<FullDb> {
  const { supabaseAdmin: a } = await import('@/integrations/supabase/client.server');
  const all = async (q: PromiseLike<{ data: unknown; error: { message: string } | null }>) => { const { data, error } = await q; if (error) throw new Error(error.message); return (data as Row[] | null) ?? []; };
  const since = new Date(Date.now() - 864e5).toISOString();
  const [profiles, roles, requests, responses, invoices, inventory, jobs, offers, escrow, kv, logins, decisions] = await Promise.all([
    all(a.from('profiles').select('*').limit(5000)), all(a.from('user_roles').select('user_id, role').limit(5000)),
    all(a.from('requests').select('*').limit(5000)), all(a.from('vendor_responses').select('*').limit(5000)),
    all(a.from('invoices').select('*').limit(5000)), all(a.from('inventory').select('*').limit(10000)),
    all(a.from('delivery_jobs').select('*').limit(5000)), all(a.from('job_offers').select('*').limit(10000)),
    all(a.from('escrow').select('*').limit(5000)), all(a.from('user_kv').select('user_id, key, value').like('key', 'storeverse.delivery.%').limit(5000)),
    all(a.from('login_events').select('user_id, at').eq('ok', false).gte('at', since).limit(5000)),
    all(a.from('user_kv').select('user_id, value').like('key', 'security.anomaly.decisions.%').limit(5000)),
  ]);
  const roleOf = new Map(roles.map(r => [r['user_id'] as string, r['role'] as string]));
  const partnerProfiles: Record<string, PartnerProfile> = {};
  for (const r of kv) partnerProfiles[r['user_id'] as string] = r['value'] as PartnerProfile;
  const failedLogins: Record<string, { at: string }[]> = {};
  for (const r of logins) if (r['user_id']) (failedLogins[r['user_id'] as string] ??= []).push({ at: r['at'] as string });
  const dec: FullDb['decisions'] = {};
  for (const r of decisions) dec[r['user_id'] as string] = (r['value'] as FullDb['decisions'][string]) ?? {};
  const rating = (rows: Row[], key: string, field: string, id: string) => { const xs = rows.filter(r => r[key] === id && r[field] != null).map(r => Number(r[field])); return xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length * 10) / 10 : null; };

  return {
    version: 4, session: null, sessions: [], orders: [], messages: [], notifications: [], activity: [], tickets: [], payments: [], team: null, sealed: [], audit: [], aiDecisions: [], logins: [], backupCodesLeft: 0, kv: {},
    accounts: profiles.map(p => ({ id: p['id'] as string, email: '', role: (roleOf.get(p['id'] as string) ?? 'manager') as never })),
    profiles: profiles.map(p => ({
      id: p['id'] as string, username: p['username'] as string, display_name: p['display_name'] as string, business_name: p['business_name'] as string, phone: p['phone'] as string,
      latitude: numOrNull(p['latitude']), longitude: numOrNull(p['longitude']), business_type: (p['business_type'] as string | null) ?? null, supply_categories: (p['supply_categories'] as string[]) ?? [],
      address: p['address'] as string, gstin: p['gstin'] as string, photo: '', logo: (p['logo'] as string) ? 'yes' : '', online: !!p['online'], live_at: (p['live_at'] as string | null) ?? null,
      vehicle: p['vehicle'] as string, partner_approved: !!p['partner_approved'], created_at: p['created_at'] as string,
      vendor_rating: rating(invoices, 'vendor_id', 'rating', p['id'] as string), partner_rating: rating(jobs, 'partner_id', 'partner_rating', p['id'] as string),
    })),
    requests: requests.map(x => ({ ...x, quantity: num(x['quantity']), items: (x['items'] as never) ?? [], sealed: und(x['sealed'] as never) }) as never),
    responses: responses.map(x => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, und(v)])) as never),
    invoices: invoices.map(x => ({ ...x, quantity: num(x['quantity']), unit_price: num(x['unit_price']), delivery_charge: num(x['delivery_charge']), gst_percent: num(x['gst_percent']),
      lines: ((x['lines'] as { name: string; quantity: unknown; unit: string; unit_price: unknown }[] | null) ?? []).map(l => ({ ...l, quantity: num(l.quantity), unit_price: num(l.unit_price) })),
      rating: numOrNull(x['rating']), price_commitment: und(x['price_commitment']), price_salt: undefined }) as never),
    inventory: inventory.map(x => ({ ...x, unit_price: num(x['unit_price']), quantity: num(x['quantity']) }) as never),
    jobs: jobs.map(j => ({ ...j, fee: num(j['fee']), weight_kg: num(j['weight_kg']), agreed_fee: numOrNull(j['agreed_fee']), stage: num(j['stage']),
      pickup_lat: numOrNull(j['pickup_lat']), pickup_lng: numOrNull(j['pickup_lng']), drop_lat: numOrNull(j['drop_lat']), drop_lng: numOrNull(j['drop_lng']),
      pickup_photo: '', drop_photo: '', pickup_code: null, delivery_code: null, partner_rating: numOrNull(j['partner_rating']), completed_at: und(j['completed_at']),
      offers: offers.filter(o => o['job_id'] === j['id']).map(o => ({ partner_id: o['partner_id'], status: o['status'], distance_km: numOrNull(o['distance_km']), sent_at: o['sent_at'], responded_at: und(o['responded_at']) })) }) as never),
    escrow: escrow.map(x => ({ ...x, amount: num(x['amount']) }) as never),
    gstin: Object.fromEntries(profiles.map(p => [p['id'] as string, (p['gstin'] as string) ?? ''])),
    partnerProfiles, failedLogins, decisions: dec,
  };
}

export const ctxOf = (db: FullDb): TrustCtx => ({
  partnerProfile: id => db.partnerProfiles[id] ?? null,
  failedLogins: id => db.failedLogins[id] ?? [],
});
