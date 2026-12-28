import {deliveryDemo} from './delivery/registration';
// Delivery jobs: vendor creates a job for an approved invoice, offers it to nearby partners,
// picks one, and the partner runs pickup → delivery with location-bound handover codes.
// Every change runs in a server workflow function; reads come from the cloud cache.
import { z } from 'zod';
import type { DeliveryJob, Profile } from './types';
import { flushKv, read } from './local/store';
import { call, nameOf, pause, profileOf, requireUser, snap } from './local/helpers';
import { distanceKm } from './sourcing-rules';

export const DELIVERY_STAGES = ['Job assigned', 'Reached pickup', 'Picked up', 'In transit', 'Reached drop', 'Delivered'] as const;
/** A partner counts as live when their position was shared in the last 10 minutes and they are online. */
export const LIVE_WINDOW_MS = 10 * 60 * 1000;
export const isLive = (p: Pick<Profile, 'online' | 'live_at'>, now = Date.now()) => !!p.online && !!p.live_at && now - Date.parse(p.live_at) < LIVE_WINDOW_MS;

const coords = (lat: number | null | undefined, lng: number | null | undefined) => lat != null && lng != null ? { latitude: lat, longitude: lng } : null;
/** Straight-line distance in km between two points, or null when either point is unknown. */
export function kmBetween(a: { latitude: number; longitude: number } | null, b: { latitude: number; longitude: number } | null) {
  return a && b ? Math.round(distanceKm(a, b) * 10) / 10 : null;
}

export type NearbyPartner = { id: string; name: string; vehicle: string; live: boolean; distance_km: number | null; latitude: number | null; longitude: number | null; rating: number | null };

/** Approved delivery partners with a shared position, nearest to the pickup point first. */
export function partnersNear(pickup: { latitude: number; longitude: number } | null): NearbyPartner[] {
  const db = read();
  return db.accounts.filter(a => a.role === 'delivery').flatMap(a => {
    const p = db.profiles.find(x => x.id === a.id);
    if (!p) return [];
    if (deliveryDemo ? (!p.online || !p.vehicle) : (!p.partner_approved || p.latitude == null || p.longitude == null)) return [];
    // Demo offers do not require GPS. Never send a partner's old position to the demo map.
    const point = deliveryDemo ? null : coords(p.latitude,p.longitude);
    return [{
      id: a.id, name: p.display_name || p.username, vehicle: p.vehicle || 'Vehicle not set', live: !!point && isLive(p),
      distance_km: kmBetween(pickup,point), latitude: point?.latitude ?? null, longitude: point?.longitude ?? null,
      rating: p.partner_rating ?? null,
    }];
  }).sort((x, y) => (x.distance_km ?? Infinity) - (y.distance_km ?? Infinity));
}

/** Jobs that matter to the signed-in account, with names and live distances filled in. Codes are already hidden by the server. */
export async function deliveryData() {
  await pause();
  const user = requireUser();
  const db = read();
  const me = profileOf(user.id);
  const myPos = coords(me?.latitude, me?.longitude);
  const jobs = db.jobs.map(j => ({
    ...j,
    vendor_name: nameOf(j.vendor_id), manager_name: nameOf(j.manager_id), partner_name: j.partner_id ? nameOf(j.partner_id) : null,
    vendor_phone: profileOf(j.vendor_id)?.phone ?? '', manager_phone: profileOf(j.manager_id)?.phone ?? '',
    /** For partners: distance from your live position to the pickup. */
    distance_to_pickup: user.role === 'delivery' ? kmBetween(myPos, coords(j.pickup_lat, j.pickup_lng)) : null,
    partner_position: j.partner_id ? (() => { const p = profileOf(j.partner_id!); return p && p.latitude != null && p.longitude != null ? { latitude: p.latitude, longitude: p.longitude, live: isLive(p) } : null; })() : null,
  })).sort((a, b) => b.created_at.localeCompare(a.created_at));
  return snap({ role: user.role, me: user.id, position: myPos, jobs });
}

export type DeliveryView = Awaited<ReturnType<typeof deliveryData>>;
export type JobView = DeliveryView['jobs'][number];

const jobSchema = z.object({
  invoice_id: z.string().uuid(), pickup_address: z.string().trim().min(5).max(500), drop_address: z.string().trim().min(5).max(500),
  items: z.array(z.string().trim().min(1).max(200)).min(1).max(100), size: z.enum(['Small', 'Medium', 'Large']),
  weight_kg: z.number().positive().max(10000), required_by: z.string().trim().min(1).max(40), fee: z.number().positive().max(1000000),
});

export const createDeliveryJob = async ({ data }: { data: unknown }) => {
  await pause();
  const input = jobSchema.parse(data);
  const id = await call<string>('create_delivery_job', { p: input }, ['jobs', 'activity', 'audit']);
  return { success: true, id };
};

export const sendJobOffers = async ({ data }: { data: unknown }) => {
  await pause();
  const input = z.object({ job_id: z.string().uuid(), partner_ids: z.array(z.string().uuid()).min(1).max(20) }).parse(data);
  await call('send_job_offers', { p_job: input.job_id, p_partners: input.partner_ids }, ['jobs', 'activity']);
  return { success: true };
};

export const respondToJob = async ({ data }: { data: unknown }) => {
  await pause();
  const input = z.object({ job_id: z.string().uuid(), action: z.enum(['accept', 'decline', 'counter']), note: z.string().trim().max(300).optional(), counter_fee: z.number().positive().max(1000000).optional() }).parse(data);
  if (input.action === 'counter' && !input.counter_fee) throw new Error('Enter your fee.');
  await call('respond_to_job', { p_job: input.job_id, p_action: input.action, p_note: input.note ?? null, p_counter_fee: input.counter_fee ?? null }, ['jobs', 'activity']);
  return { success: true };
};

export const selectJobPartner = async ({ data }: { data: unknown }) => {
  await pause();
  const input = z.object({ job_id: z.string().uuid(), partner_id: z.string().uuid() }).parse(data);
  await call('assign_job', { p_job: input.job_id, p_partner: input.partner_id }, ['jobs', 'activity', 'profiles']);
  return { success: true };
};

export type CodeResult = 'ok' | 'wrong_code' | 'locked' | 'too_far' | 'no_location';
/** Partner types the handover code; the server checks it against the code and the partner's last shared position. */
export const confirmJobCode = async ({ data }: { data: unknown }) => {
  await pause();
  const input = z.object({ job_id: z.string().uuid(), kind: z.enum(['pickup', 'delivery']), code: z.string().regex(/^\d{4}$/) }).parse(data);
  const result = await call<CodeResult>('confirm_job_code', { p_job: input.job_id, p_kind: input.kind, p_code: input.code }, ['jobs']);
  if (result === 'ok') return { success: true, result };
  const messages: Record<Exclude<CodeResult, 'ok'>, string> = {
    wrong_code: 'That code does not match. Ask again.',
    locked: 'Too many wrong codes. This code is locked for 15 minutes.',
    too_far: 'You are more than 200 m from the point. Move closer and try again.',
    no_location: 'Turn on location sharing (go online) so your position can be checked.',
  };
  const err = new Error(messages[result]) as Error & { reason?: CodeResult };
  err.reason = result;
  throw err;
};

export const setJobPhoto = async ({ data }: { data: unknown }) => {
  const input = z.object({ job_id: z.string().uuid(), kind: z.enum(['pickup', 'drop']), photo: z.string().max(200).regex(/^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,120}$/, 'Upload the photo first.') }).parse(data);
  await call('set_job_photo', { p_job: input.job_id, p_kind: input.kind, p_photo: input.photo }, ['jobs']);
  return { success: true };
};

/** Partner moves the job to its next stage. Pickup and delivery need the code and a photo. */
export const advanceJob = async ({ data }: { data: unknown }) => {
  await pause();
  const input = z.object({ job_id: z.string().uuid() }).parse(data);
  await call('advance_job', { p_job: input.job_id }, ['jobs', 'activity', 'audit']);
  return { success: true };
};

export const reportJobIssue = async ({ data }: { data: unknown }) => {
  const input = z.object({ job_id: z.string().uuid(), note: z.string().trim().min(2).max(500), resume: z.boolean().optional() }).parse(data);
  await call('report_job_issue', { p_job: input.job_id, p_note: input.note, p_resume: !!input.resume }, ['jobs', 'activity']);
  return { success: true };
};

export const rateJobPartner = async ({ data }: { data: unknown }) => {
  const input = z.object({ job_id: z.string().uuid(), rating: z.number().int().min(1).max(5), feedback: z.string().trim().max(500).optional() }).parse(data);
  await call('rate_partner', { p_job: input.job_id, p_rating: input.rating, p_feedback: input.feedback ?? null }, ['jobs', 'activity', 'profiles']);
  return { success: true };
};

/** Partner shares their live position and online status so vendors can find them. */
export const updatePartnerStatus = async ({ data }: { data: unknown }) => {
  const input = z.object({ latitude: z.number().min(-90).max(90).optional(), longitude: z.number().min(-180).max(180).optional(), online: z.boolean().optional(), vehicle: z.string().max(40).optional(), approved: z.boolean().optional(), display_name: z.string().max(100).optional() }).parse(data);
  const user = requireUser();
  if (user.role !== 'delivery') return { success: true };
  const { approved, ...rest } = input;
  await call('update_partner_status', { p: rest }, ['profiles']);
  // "approved" is never set by the browser: submitting onboarding runs the automatic document check.
  if (approved) await runPartnerChecks();
  return { success: true };
};

/** Run the automatic document checks on the server. Returns whether the partner is approved and what failed. */
export async function runPartnerChecks(): Promise<{ approved: boolean; problems: string[] }> {
  const user = requireUser();
  if (user.role !== 'delivery') return { approved: false, problems: ['Only delivery partners finish onboarding.'] };
  await flushKv();
  return call<{ approved: boolean; problems: string[] }>('check_partner_documents', {}, ['profiles', 'activity', 'audit']);
}

export type { DeliveryJob };
