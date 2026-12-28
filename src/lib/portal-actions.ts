// Portal features shared by every role: notifications, activity log, settings and help tickets.
// Notifications and activity live in the database; settings are per-user saved state (user_kv).
import { z } from 'zod';
import { read, refresh, update } from './local/store';
import { call, logOwnActivity, pause, profileOf, requireUser, snap } from './local/helpers';
import type { NotificationType } from './types';

export type PortalSettings = {
  language: string; timezone: string;
  notify: Record<'request' | 'accepted' | 'invoice' | 'delivery' | 'message', boolean>;
  quietHours: { on: boolean; start: string; end: string };
  theme: 'light' | 'dark' | 'system'; textSize: 'sm' | 'md' | 'lg';
  currency: 'INR' | 'USD' | 'EUR'; dateFormat: 'DD MMM YYYY' | 'DD/MM/YYYY' | 'YYYY-MM-DD'; defaultView: string;
  twoStep: boolean;
};
export const defaultSettings: PortalSettings = {
  language: 'English', timezone: 'Asia/Kolkata',
  notify: { request: true, accepted: true, invoice: true, delivery: true, message: true },
  quietHours: { on: false, start: '22:00', end: '07:00' },
  theme: 'light', textSize: 'md', currency: 'INR', dateFormat: 'DD MMM YYYY', defaultView: 'overview', twoStep: false,
};
export const settingsKey = (userId: string) => `settings.${userId}`;

/** Read settings synchronously (used for theme and text size before data loads). */
export function readSettings(userId: string): PortalSettings {
  const saved = read().kv[settingsKey(userId)] as Partial<PortalSettings> | undefined;
  return { ...defaultSettings, ...saved, notify: { ...defaultSettings.notify, ...saved?.notify }, quietHours: { ...defaultSettings.quietHours, ...saved?.quietHours } };
}

/** Signed-in account, profile, settings, notifications and activity. */
export async function portalData() {
  await pause();
  const user = requireUser();
  const db = read();
  const profile = profileOf(user.id);
  if (!profile) throw new Error('Account details are missing.');
  const settings = readSettings(user.id);
  const notifications = db.notifications.filter(n => n.user_id === user.id && settings.notify[n.type as keyof PortalSettings['notify']] !== false)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  return snap({
    user, profile, settings, notifications,
    unread: notifications.filter(n => !n.read).length,
    unreadMessages: db.messages.filter(m => m.recipient_id === user.id && !m.read).length,
    activity: db.activity.filter(a => a.user_id === user.id).sort((a, b) => b.created_at.localeCompare(a.created_at)),
    sessions: (db.sessions ?? []).map(id => db.accounts.find(a => a.id === id)).filter(Boolean).map(a => ({ id: a!.id, email: a!.email, role: a!.role, current: a!.id === user.id })),
  });
}

export const markNotificationRead = async ({ data }: { data: unknown }) => {
  const input = z.object({ id: z.string().optional(), all: z.boolean().optional(), type: z.string().optional() }).parse(data);
  requireUser();
  await call('mark_notifications_read', { p_id: input.id && /^[0-9a-f-]{36}$/.test(input.id) ? input.id : null, p_all: !!input.all, p_type: input.type ?? null }, ['notifications']);
  return { success: true };
};

export const clearNotifications = async () => {
  const user = requireUser();
  const { supabase } = await import('@/integrations/supabase/client');
  await supabase.from('notifications').delete().eq('user_id', user.id).eq('read', true);
  await refresh(['notifications']);
  return { success: true };
};

export const saveSettings = async ({ data }: { data: unknown }) => {
  const input = z.record(z.unknown()).parse(data) as Partial<PortalSettings>;
  const user = requireUser();
  update(db => {
    db.kv[settingsKey(user.id)] = { ...readSettings(user.id), ...input };
  });
  return { success: true };
};

export const submitTicket = async ({ data }: { data: unknown }) => {
  await pause();
  const input = z.object({ kind: z.enum(['contact', 'problem']), subject: z.string().trim().min(3).max(150), body: z.string().trim().min(10).max(4000) }).parse(data);
  const user = requireUser();
  const { supabase } = await import('@/integrations/supabase/client');
  const { data: row, error } = await supabase.from('support_tickets').insert({ user_id: user.id, ...input }).select('id').single();
  if (error) throw new Error('Your message could not be sent. Try again.');
  await logOwnActivity(input.kind === 'contact' ? 'Contacted support' : 'Reported a problem', input.subject);
  await refresh(['tickets']);
  return { success: true, reference: `SV-${row.id.slice(0, 8).toUpperCase()}` };
};

/** Write a line into your own activity log (for UI-only actions such as saving a template). */
export const recordActivity = (action: string, detail: string) => {
  void logOwnActivity(action, detail);
};

export const notificationTypes: { key: NotificationType; label: string }[] = [
  { key: 'request', label: 'Requests' }, { key: 'accepted', label: 'Accepted' }, { key: 'invoice', label: 'Invoices' },
  { key: 'delivery', label: 'Delivery' }, { key: 'message', label: 'Messages' }, { key: 'system', label: 'System' },
];
