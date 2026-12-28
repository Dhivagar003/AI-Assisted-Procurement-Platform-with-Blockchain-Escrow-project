import { supabase } from '@/integrations/supabase/client';
import { read, ready, refresh, type Table } from './store';
import { authReady, getUser } from './auth';

/** Wait until the signed-in account's data has loaded (replaces the old demo pause). */
export const pause = async () => { await authReady(); await ready(); };

/** Copy data out of the cache so React Query sees new objects. */
export const snap = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export function requireUser() {
  const user = getUser();
  if (!user) throw new Error('Please sign in again.');
  return user;
}

export const profileOf = (id: string) => read().profiles.find(x => x.id === id);
export const roleOf = (id: string) => read().accounts.find(a => a.id === id)?.role;
export const nameOf = (id: string) => { const p = profileOf(id); return p?.business_name || p?.display_name || p?.username || 'Someone'; };

/** Turn a database error into a plain message for the screen. */
export function friendly(message: string) {
  const m = message.replace(/^.*?ERROR:\s*/i, '').trim();
  if (/JWT|not authenticated|permission denied/i.test(m)) return 'Please sign in again.';
  if (/duplicate key|already exists/i.test(m)) return 'This already exists.';
  return m || 'Something went wrong. Please try again.';
}

/**
 * Call a server workflow function, throw a readable error when it refuses, then reload the tables it
 * changed so this screen updates at once (other devices get the change through Realtime).
 */
export async function call<T = unknown>(fn: string, args: Record<string, unknown>, tables: Table[]): Promise<T> {
  const { data, error } = await supabase.rpc(fn as never, args as never);
  if (error) throw new Error(friendly(error.message));
  await refresh(tables);
  return data as T;
}

/** Write a line in your own activity log (also sealed into the audit chain on the server). */
export async function logOwnActivity(action: string, detail: string) {
  const user = getUser();
  if (!user) return;
  await supabase.from('activity').insert({ user_id: user.id, action: action.slice(0, 120), detail: detail.slice(0, 500) });
  void refresh(['activity', 'audit']);
}

/** Actions call the server directly, so this just returns the function. */
export const useAction = <T extends (...args: never[]) => unknown>(fn: T): T => fn;
