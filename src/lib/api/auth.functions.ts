/**
 * Sign-in protection on the server.
 *
 * The password check runs here so the lockout cannot be skipped from the browser: 5 wrong passwords
 * for an email inside 15 minutes pause sign-in for 15 minutes. Every attempt is written to
 * `login_events` and the tamper-evident audit log. The browser receives the session tokens only after
 * a correct password, then the second step (authenticator code) runs if two-step verification is on.
 */
import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

import { isLocked, nextLoginGuard, LOGIN_LOCK_MS, LOGIN_WINDOW_MS, MAX_LOGIN_FAILS, type LoginGuard } from '@/lib/login-lock';

const toGuard = (g: { fails: number; locked_until: string | null; updated_at: string } | null): LoginGuard | null => g ? { fails: g.fails, locked_until: g.locked_until ? Date.parse(g.locked_until) : 0, updated_at: Date.parse(g.updated_at) } : null;
const fromGuard = (emailHash: string, g: LoginGuard) => ({ email_hash: emailHash, fails: g.fails, locked_until: g.locked_until ? new Date(g.locked_until).toISOString() : null, updated_at: new Date(g.updated_at).toISOString() });

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function publicClient() {
  const url = process.env['SUPABASE_URL']!;
  const key = process.env['SUPABASE_PUBLISHABLE_KEY']!;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, storage: undefined },
    global: {
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith('sb_') && h.get('Authorization') === `Bearer ${key}`) h.delete('Authorization');
        h.set('apikey', key);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
}

function clientInfo() {
  const req = getRequest();
  const ip = req?.headers.get('cf-connecting-ip') ?? req?.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
  const ua = (req?.headers.get('user-agent') ?? '').slice(0, 200);
  return { ip, ua };
}

export type PasswordSignInResult =
  | { status: 'ok'; access_token: string; refresh_token: string; user_id: string; role: string | null }
  | { status: 'locked'; until: number }
  | { status: 'wrong'; attempts_left: number }
  | { status: 'unconfirmed' }
  | { status: 'error'; message: string };

export const signInStatus = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => z.object({ email: z.string().trim().toLowerCase().email().max(255) }).parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const emailHash = await sha256(`email|${data.email}`);
    const { data: g } = await supabaseAdmin.from('login_guard').select('fails, locked_until').eq('email_hash', emailHash).maybeSingle();
    const until = g?.locked_until ? Date.parse(g.locked_until) : 0;
    return until > Date.now() ? { locked: true as const, until } : { locked: false as const, attempts_left: MAX_LOGIN_FAILS - (g?.fails ?? 0) };
  });

export const passwordSignIn = createServerFn({ method: 'POST' })
  .inputValidator((d: unknown) => z.object({ email: z.string().trim().toLowerCase().email().max(255), password: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data }): Promise<PasswordSignInResult> => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { ip, ua } = clientInfo();
    const emailHash = await sha256(`email|${data.email}`);
    const ipHash = ip ? await sha256(`ip|${ip}`) : null;
    const now = Date.now();

    const { data: g } = await supabaseAdmin.from('login_guard').select('fails, locked_until, updated_at').eq('email_hash', emailHash).maybeSingle();
    const guard = toGuard(g);
    if (guard && isLocked(guard, now)) return { status: 'locked', until: guard.locked_until };

    // Limit attempts per network address too (50 per 15 minutes).
    if (ipHash) {
      const { count } = await supabaseAdmin.from('login_events').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).eq('ok', false).gte('at', new Date(now - LOGIN_WINDOW_MS).toISOString());
      if ((count ?? 0) >= 50) return { status: 'locked', until: now + LOGIN_LOCK_MS };
    }

    const { data: auth, error } = await publicClient().auth.signInWithPassword({ email: data.email, password: data.password });
    const ok = !error && !!auth.session;

    if (!ok && error?.message?.toLowerCase().includes('email not confirmed')) return { status: 'unconfirmed' };

    const next = nextLoginGuard(guard, ok, now);
    await supabaseAdmin.from('login_guard').upsert(fromGuard(emailHash, next));
    const lockedUntil = next.locked ? next.locked_until : 0;

    let userId: string | null = auth?.user?.id ?? null;
    if (!userId) {
      // Link failed attempts to the account (if it exists) so its owner sees them in Security centre.
      const { data: found } = await supabaseAdmin.rpc('user_id_for_email', { p_email: data.email });
      userId = (found as string | null) ?? null;
    }
    await supabaseAdmin.from('login_events').insert({ user_id: userId, email_hash: emailHash, ip_hash: ipHash, ok, locked: !!lockedUntil, user_agent: ua });
    await supabaseAdmin.rpc('audit_sign_in', { p_who: userId ?? `unknown:${emailHash.slice(0, 16)}`, p_ok: ok, p_locked: !!lockedUntil });

    if (lockedUntil) return { status: 'locked', until: lockedUntil };
    if (!ok) return { status: 'wrong', attempts_left: next.attempts_left };
    const { data: role } = await supabaseAdmin.from('user_roles').select('role').eq('user_id', auth.user.id).maybeSingle();
    return { status: 'ok', access_token: auth.session.access_token, refresh_token: auth.session.refresh_token, user_id: auth.user.id, role: role?.role ?? null };
  });

/**
 * Sign in with a backup code when the authenticator app is lost. The code is checked against its
 * stored hash and burned; the lost authenticator is removed so the account can sign in and set up a
 * new one. Requires the password step to have passed (an aal1 session).
 */
export const redeemBackupCode = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ code: z.string().trim().min(8).max(20) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const clean = data.code.replace(/[^0-9a-z]/gi, '').toUpperCase();
    const hash = await sha256(`backup|${clean}`);
    const { data: row } = await supabaseAdmin.from('mfa_backup_codes').update({used_at:new Date().toISOString()}).eq('user_id', context.userId).eq('code_hash', hash).is('used_at', null).select('id').maybeSingle();
    if (!row) return { ok: false as const, message: 'That backup code is not right or was already used.' };
    const { data: factors,error:factorError } = await supabaseAdmin.auth.admin.mfa.listFactors({ userId: context.userId });
    if(factorError) throw Error("Could not check factors. Contact support.");
    for (const f of factors?.factors ?? []) if((await supabaseAdmin.auth.admin.mfa.deleteFactor({ userId: context.userId, id: f.id })).error) throw Error("Could not reset factor. Contact support.");
    const { count } = await supabaseAdmin.from('mfa_backup_codes').select('id', { count: 'exact', head: true }).eq('user_id', context.userId).is('used_at', null);
    await supabaseAdmin.from('activity').insert({ user_id: context.userId, action: 'Used a backup code to sign in', detail: `${count ?? 0} backup codes left · authenticator removed, set it up again` });
    return { ok: true as const, codes_left: count ?? 0 };
  });

/** Hash used for backup codes (same on both sides). */
export const backupCodeHashInput = (code: string) => `backup|${code.replace(/[^0-9a-z]/gi, '').toUpperCase()}`;
