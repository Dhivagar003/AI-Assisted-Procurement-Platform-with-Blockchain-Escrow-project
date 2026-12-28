/**
 * Team accounts: invitations by email. The database decides who may invite (team_can 'team') and
 * records the invite; the server then sends the sign-up email. When the colleague confirms their
 * email, the database attaches them to the inviting business with the chosen role.
 */
import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

const plain = (m: string) => m.replace(/^.*?ERROR:\s*/i, '').trim() || 'Something went wrong. Please try again.';
function origin() {
  const fixed = process.env['APP_BASE_URL']?.trim();
  if (fixed) return fixed.replace(/\/+$/, '');
  const req = getRequest();
  return req.headers.get('origin') ?? new URL(req.url).origin;
}

async function sendInviteEmail(email: string, role: string, inviter: string) {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { error } = await supabaseAdmin.auth.admin.inviteUserByEmail(email, {
    redirectTo: `${origin()}/reset-password?type=invite`,
    data: { role: 'manager', invited_role: role, invited_by: inviter },
  });
  return error ? error.message : null;
}

export const inviteTeamMemberFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ email: z.string().trim().toLowerCase().email().max(254), role: z.enum(['admin', 'buyer', 'viewer']) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: id, error } = await context.supabase.rpc('invite_team_member', { p_email: data.email, p_role: data.role });
    if (error) throw new Error(plain(error.message));
    const { data: me } = await context.supabase.from('profiles').select('display_name, business_name').eq('id', context.userId).maybeSingle();
    const emailError = await sendInviteEmail(data.email, data.role, me?.business_name || me?.display_name || 'Your colleague');
    if (emailError) console.error('Invite email failed', emailError);
    return { id: String(id), emailed: !emailError, email_error: emailError ? 'The invite is saved, but the email could not be sent. Ask them to sign up with this email address.' : null };
  });

export const resendTeamInviteFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ invite_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    // Visible only to team admins of this business (row rules).
    const { data: inv } = await context.supabase.from('team_invites').select('email, team_role, status').eq('id', data.invite_id).maybeSingle();
    if (!inv || inv.status !== 'pending') throw new Error('Invite not found.');
    const err = await sendInviteEmail(inv.email, inv.team_role, 'Your team');
    if (err) throw new Error(/already been registered|already registered/i.test(err) ? 'They already have an account. They join your team as soon as they confirm their email.' : `The email could not be sent: ${err}`);
    return { ok: true };
  });

export const revokeTeamInviteFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ invite_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: inv } = await context.supabase.from('team_invites').select('email').eq('id', data.invite_id).maybeSingle();
    const { error } = await context.supabase.rpc('revoke_team_invite', { p_invite: data.invite_id });
    if (error) throw new Error(plain(error.message));
    // Remove the account the invite email created if it was never opened.
    if (inv?.email) {
      const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
      const { data: found } = await supabaseAdmin.rpc('unopened_invited_user', { _email: inv.email });
      if (found) await supabaseAdmin.auth.admin.deleteUser(String(found)).catch(e => console.error('Could not remove unopened invite account', e));
    }
    return { ok: true };
  });
