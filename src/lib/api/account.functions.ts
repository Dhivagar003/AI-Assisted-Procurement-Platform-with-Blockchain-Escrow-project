/**
 * Delete the signed-in account. Refused while the account still has money or deliveries in progress,
 * so nobody is left with a held payment or a parcel in transit. Business records that other people
 * rely on (invoices, ledger, audit log) stay; the profile, role and sign-in are removed.
 */
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export const deleteMyAccountFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ confirm: z.literal('DELETE') }).parse(d))
  .handler(async ({ context }) => {
    const uid = context.userId;
    // aal2 when an authenticator is set up (the same rule as money actions).
    const aal = (context.claims as { aal?: string } | undefined)?.aal ?? 'aal1';
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data: factors } = await supabaseAdmin.auth.admin.mfa.listFactors({ userId: uid });
    if ((factors?.factors ?? []).some(f => f.status === 'verified') && aal !== 'aal2') return { ok: false as const, message: 'Confirm with your authenticator code first.' };

    const [{ count: held }, { count: jobs }, { count: invoices }] = await Promise.all([
      supabaseAdmin.from('escrow').select('invoice_id', { count: 'exact', head: true }).or(`manager_id.eq.${uid},vendor_id.eq.${uid}`).in('state', ['held', 'disputed']),
      supabaseAdmin.from('delivery_jobs').select('id', { count: 'exact', head: true }).or(`manager_id.eq.${uid},vendor_id.eq.${uid},partner_id.eq.${uid}`).in('status', ['open', 'assigned']),
      supabaseAdmin.from('invoices').select('id', { count: 'exact', head: true }).or(`manager_id.eq.${uid},vendor_id.eq.${uid}`).in('status', ['pending', 'approved', 'dispatched']),
    ]);
    const open = (held ?? 0) + (jobs ?? 0) + (invoices ?? 0);
    if (open > 0) return { ok: false as const, message: `Finish or cancel your ${open} open invoice${open === 1 ? '' : 's'}, payment hold${open === 1 ? '' : 's'} or deliver${open === 1 ? 'y' : 'ies'} first.` };

    await supabaseAdmin.from('activity').insert({ user_id: uid, action: 'Deleted the account', detail: '' });
    await supabaseAdmin.from('user_kv').delete().eq('user_id', uid);
    await supabaseAdmin.from('mfa_backup_codes').delete().eq('user_id', uid);
    const { error } = await supabaseAdmin.auth.admin.deleteUser(uid);
    if (error) return { ok: false as const, message: 'The account could not be deleted. Try again.' };
    return { ok: true as const };
  });
