// Messages, profile and directory actions shared by every role.
// Reads come from the cloud cache; sends and saves go through server workflow functions.
import { z } from 'zod';
import { limit, tryAgainText } from './rate-limit';
import { messageSchema } from './validation';
import type { Partner } from './types';
import { read } from './local/store';
import { call, pause, profileOf, requireUser, roleOf, snap } from './local/helpers';

/** Everyone the signed-in account may talk to: any account with a different role. */
export function directoryFor(userId: string): Partner[] {
  const db = read();
  const me = roleOf(userId);
  return db.accounts
    .filter(a => a.id !== userId && a.role !== me && a.role !== 'user' && a.role !== 'auditor')
    .flatMap(a => {
      const p = profileOf(a.id);
      return p ? [{ id: a.id, username: p.username, display_name: p.display_name, business_name: p.business_name, role: a.role, latitude: p.latitude, longitude: p.longitude, business_type: p.business_type, supply_categories: p.supply_categories, photo: p.photo, address: p.address }] : [];
    });
}

export type Conversation = { partner: Partner; last: { body: string; created_at: string; mine: boolean } | null; unread: number };

/** Chat list for the signed-in account: people you have messaged, newest first. */
export async function listConversations() {
  await pause();
  const user = requireUser();
  const db = read();
  const people = directoryFor(user.id);
  const mine = db.messages.filter(m => m.sender_id === user.id || m.recipient_id === user.id);
  const conversations: Conversation[] = people.flatMap(p => {
    const thread = mine.filter(m => m.sender_id === p.id || m.recipient_id === p.id).sort((a, b) => a.created_at.localeCompare(b.created_at));
    if (!thread.length) return [];
    const last = thread[thread.length - 1]!;
    return [{ partner: p, last: { body: last.body, created_at: last.created_at, mine: last.sender_id === user.id }, unread: thread.filter(m => m.recipient_id === user.id && !m.read).length }];
  }).sort((a, b) => (b.last?.created_at ?? '').localeCompare(a.last?.created_at ?? ''));
  return snap({ me: user.id, conversations, contacts: people, messages: mine.slice().sort((a, b) => a.created_at.localeCompare(b.created_at)) });
}

/** Thrown when a rate limit blocks the action; `until` drives the countdown. */
export class RateLimitError extends Error { constructor(message: string, public until: number) { super(message); this.name = 'RateLimitError'; } }

export const sendMessage = async ({ data }: { data: unknown }) => {
  await pause();
  const raw = z.object({ recipient_id: z.string().uuid(), body: z.string() }).parse(data);
  const body = messageSchema.shape.body.parse(raw.body);
  const user = requireUser();
  const rl = limit('message', user.id);
  if (!rl.allowed) throw new RateLimitError(tryAgainText(rl), rl.until);
  await call('send_message', { p_recipient: raw.recipient_id, p_body: body }, ['messages']);
  return { success: true };
};

/** Mark every message from one person as read. */
export const markThreadRead = async ({ data }: { data: unknown }) => {
  const input = z.object({ partner_id: z.string().uuid() }).parse(data);
  const user = requireUser();
  const unread = read().messages.some(m => m.sender_id === input.partner_id && m.recipient_id === user.id && !m.read);
  if (unread) await call('mark_thread_read', { p_partner: input.partner_id }, ['messages']);
  return { success: true };
};

const profileSchema = z.object({
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,30}$/).optional(),
  display_name: z.string().trim().min(1).max(100),
  business_name: z.string().trim().max(150).default(''),
  phone: z.string().trim().max(30).default(''),
  address: z.string().trim().max(500).optional(),
  business_details: z.string().trim().max(1000).optional(),
  gstin: z.string().trim().max(30).optional(),
  photo: z.string().max(2_000_000).optional(),
  logo: z.string().max(2_000_000).optional(),
  banner: z.string().max(3_000_000).optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
});

/** Save profile details. Role and business type are never changed here. */
export const saveProfile = async ({ data }: { data: unknown }) => {
  await pause();
  const input = profileSchema.parse(data);
  requireUser();
  const clean = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
  await call('save_profile', { p: clean }, ['profiles', 'activity']);
  return { success: true };
};
