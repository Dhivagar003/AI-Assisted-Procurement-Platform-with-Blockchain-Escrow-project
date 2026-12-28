/**
 * Step-up check for accounts without an authenticator: re-check the account password on the server.
 * Wrong passwords count toward the same sign-in lockout as the sign-in page.
 */
import { createServerFn } from '@tanstack/react-start';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

import { isLocked, nextLoginGuard, type LoginGuard } from '@/lib/login-lock';

const toGuard = (g: { fails: number; locked_until: string | null; updated_at: string } | null): LoginGuard | null => g ? { fails: g.fails, locked_until: g.locked_until ? Date.parse(g.locked_until) : 0, updated_at: Date.parse(g.updated_at) } : null;
const fromGuard = (emailHash: string, g: LoginGuard) => ({ email_hash: emailHash, fails: g.fails, locked_until: g.locked_until ? new Date(g.locked_until).toISOString() : null, updated_at: new Date(g.updated_at).toISOString() });
async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export const verifyPasswordFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ password: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data: u } = await supabaseAdmin.auth.admin.getUserById(context.userId);
    const email = u.user?.email?.toLowerCase();
    if (!email) return { status: 'wrong' as const };
    const emailHash = await sha256(`email|${email}`);
    const now = Date.now();
    const { data: g } = await supabaseAdmin.from('login_guard').select('fails, locked_until, updated_at').eq('email_hash', emailHash).maybeSingle();
    const guard = toGuard(g);
    if (guard && isLocked(guard, now)) return { status: 'locked' as const, until: guard.locked_until };
    const key = process.env['SUPABASE_PUBLISHABLE_KEY']!;
    const client = createClient(process.env['SUPABASE_URL']!, key, {
      auth: { persistSession: false, autoRefreshToken: false, storage: undefined },
      global: { fetch: (input, init) => { const h = new Headers(init?.headers); if (key.startsWith('sb_') && h.get('Authorization') === `Bearer ${key}`) h.delete('Authorization'); h.set('apikey', key); return fetch(input, { ...init, headers: h }); } },
    });
    const { error } = await client.auth.signInWithPassword({ email, password: data.password });
    if (!error) {
      await supabaseAdmin.from('login_guard').upsert(fromGuard(emailHash, nextLoginGuard(guard, true, now)));
      // The session created for the check is dropped here only ('local'), so the browser stays signed in.
      await client.auth.signOut({ scope: 'local' });
      return { status: 'ok' as const };
    }
    const next = nextLoginGuard(guard, false, now);
    await supabaseAdmin.from('login_guard').upsert(fromGuard(emailHash, next));
    await supabaseAdmin.from('login_events').insert({ user_id: context.userId, email_hash: emailHash, ok: false, locked: next.locked, user_agent: 'step-up check' });
    return next.locked ? { status: 'locked' as const, until: next.locked_until } : { status: 'wrong' as const };
  });
