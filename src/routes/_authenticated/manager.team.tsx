import { useState, type FormEvent } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Loader2, Mail, RefreshCw, Trash2, UserPlus, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { PageHeader } from '@/components/app/manager-ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { useStepUp } from '@/components/security/step-up';
import { pageHead } from '@/lib/page-head';
import { refresh } from '@/lib/local/store';
import { getUser } from '@/lib/local/auth';
import { INVITE_ROLES, teamCan, teamRoleHelp, teamRoleLabel, type InviteRole, type TeamRole } from '@/lib/team-rules';
import { inviteTeamMemberFn, resendTeamInviteFn, revokeTeamInviteFn } from '@/lib/api/team.functions';

export const Route = createFileRoute('/_authenticated/manager/team')({
  head: () => pageHead('Team', 'Invite colleagues to your business account as Admin, Buyer or Viewer.'),
  component: TeamPage,
});

type Overview = {
  tenant_id: string; my_role: TeamRole;
  owner: { id: string; name: string; email: string | null };
  members: { id: string; name: string; email: string; role: InviteRole; joined_at: string }[];
  invites: { id: string; email: string; role: InviteRole; created_at: string }[];
};

const date = (s: string) => new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const plain = (m: string) => m.replace(/^.*?ERROR:\s*/i, '');

function TeamPage() {
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const invite = useServerFn(inviteTeamMemberFn), resend = useServerFn(resendTeamInviteFn), revoke = useServerFn(revokeTeamInviteFn);
  const me = getUser()?.id;
  const { data, isLoading, error } = useQuery({
    queryKey: ['team-overview'],
    queryFn: async () => { const { data: d, error: e } = await supabase.rpc('team_overview'); if (e) throw new Error(plain(e.message)); return d as unknown as Overview; },
  });
  const [email, setEmail] = useState(''), [role, setRole] = useState<InviteRole>('buyer'), [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Overview['members'][number] | null>(null);
  const reload = async () => { await qc.invalidateQueries({ queryKey: ['team-overview'] }); void refresh(['team', 'profiles']); };
  const act = async (key: string, task: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try { await task(); toast.success(ok); await reload(); return true; }
    catch (e) { toast.error(e instanceof Error ? plain(e.message) : 'Could not save. Try again.'); return false; }
    finally { setBusy(null); }
  };

  if (isLoading) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading your team…</p>;
  if (error || !data) return <p className="text-sm text-destructive">{error instanceof Error ? error.message : 'Could not load the team.'}</p>;
  const manage = teamCan(data.my_role, 'team');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!(await stepUp('Invite a team member'))) return;
    setBusy('invite');
    try {
      const r = await invite({ data: { email, role } });
      if (r.email_error) toast.warning(r.email_error); else toast.success(`Invite sent to ${email}.`);
      setEmail(''); await reload();
    } catch (err) { toast.error(err instanceof Error ? plain(err.message) : 'Could not send the invite.'); }
    finally { setBusy(null); }
  }

  return <div className="space-y-6">
    <PageHeader title="Team" subtitle={`People who work on ${data.owner.name}'s requests, invoices and deliveries.`} />

    {manage && <form onSubmit={submit} className="rounded-xl border border-border bg-card p-5">
      <h2 className="flex items-center gap-2 font-semibold"><UserPlus className="h-4 w-4 text-primary" />Invite a colleague</h2>
      <p className="mt-1 text-sm text-muted-foreground">They get an email to set a password. After confirming, they join this business automatically.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto_auto]">
        <Input type="email" required autoComplete="off" placeholder="colleague@business.in" aria-label="Colleague's email" value={email} onChange={e => setEmail(e.target.value)} />
        <select aria-label="Role" value={role} onChange={e => setRole(e.target.value as InviteRole)} className="h-9 rounded-md border border-input bg-background px-3 text-sm">
          {INVITE_ROLES.map(r => <option key={r} value={r}>{teamRoleLabel[r]}</option>)}
        </select>
        <Button type="submit" disabled={busy === 'invite' || !email}>{busy === 'invite' ? <Loader2 className="animate-spin" /> : <Mail />}Send invite</Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{teamRoleHelp[role]}</p>
    </form>}

    <section className="rounded-xl border border-border bg-card">
      <h2 className="flex items-center gap-2 border-b border-border p-4 font-semibold"><Users className="h-4 w-4 text-primary" />Members ({data.members.length + 1})</h2>
      <ul className="divide-y divide-border">
        <li className="flex flex-wrap items-center gap-3 p-4 text-sm"><span className="min-w-0 flex-1"><b>{data.owner.name}</b>{data.owner.id === me && ' (you)'}<span className="block text-muted-foreground">{data.owner.email}</span></span><span className="rounded-md bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">Owner</span></li>
        {data.members.map(m => <li key={m.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
          <span className="min-w-0 flex-1"><b>{m.name}</b>{m.id === me && ' (you)'}<span className="block text-muted-foreground">{m.email} · joined {date(m.joined_at)}</span></span>
          {manage && m.id !== me ? <select aria-label={`Role for ${m.name}`} value={m.role} disabled={busy === m.id} className="h-8 rounded-md border border-input bg-background px-2 text-sm"
            onChange={e => void act(m.id, async () => { const { error: er } = await supabase.rpc('set_team_role', { p_member: m.id, p_role: e.target.value }); if (er) throw new Error(er.message); }, 'Role updated.')}>
            {INVITE_ROLES.map(r => <option key={r} value={r}>{teamRoleLabel[r]}</option>)}</select>
            : <span className="rounded-md bg-secondary px-2 py-0.5 text-xs font-semibold">{teamRoleLabel[m.role]}</span>}
          {(manage || m.id === me) && <Button size="sm" variant="ghost" aria-label={m.id === me ? 'Leave team' : `Remove ${m.name}`} onClick={() => setRemoving(m)}><Trash2 />{m.id === me ? 'Leave' : 'Remove'}</Button>}
        </li>)}
      </ul>
    </section>

    {manage && data.invites.length > 0 && <section className="rounded-xl border border-border bg-card">
      <h2 className="border-b border-border p-4 font-semibold">Pending invites</h2>
      <ul className="divide-y divide-border">{data.invites.map(i => <li key={i.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
        <span className="min-w-0 flex-1"><b>{i.email}</b><span className="block text-muted-foreground">{teamRoleLabel[i.role]} · sent {date(i.created_at)}</span></span>
        <Button size="sm" variant="outline" disabled={busy === i.id} onClick={() => void act(i.id, () => resend({ data: { invite_id: i.id } }), 'Invite email sent again.')}><RefreshCw />Resend</Button>
        <Button size="sm" variant="ghost" disabled={busy === i.id} onClick={() => void act(i.id, () => revoke({ data: { invite_id: i.id } }), 'Invite cancelled.')}><X />Cancel</Button>
      </li>)}</ul>
    </section>}

    <section className="rounded-xl border border-border bg-card p-5 text-sm">
      <h2 className="font-semibold">What each role can do</h2>
      <dl className="mt-3 grid gap-3 sm:grid-cols-2">{(['owner', 'admin', 'buyer', 'viewer'] as const).map(r => <div key={r}><dt className="font-medium">{teamRoleLabel[r]}</dt><dd className="text-muted-foreground">{teamRoleHelp[r]}</dd></div>)}</dl>
    </section>

    <AlertDialog open={!!removing} onOpenChange={o => { if (!o) setRemoving(null); }}>
      <AlertDialogContent>
        <AlertDialogTitle>{removing?.id === me ? 'Leave this team?' : `Remove ${removing?.name}?`}</AlertDialogTitle>
        <AlertDialogDescription>{removing?.id === me ? 'You will lose access to this business’s requests and invoices.' : 'They lose access to this business’s requests, invoices and deliveries straight away.'}</AlertDialogDescription>
        <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => { const m = removing; setRemoving(null); if (m) void act(m.id, async () => { const { error: er } = await supabase.rpc('remove_team_member', { p_member: m.id }); if (er) throw new Error(er.message); }, m.id === me ? 'You left the team.' : 'Removed from the team.'); }}>Confirm</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}
