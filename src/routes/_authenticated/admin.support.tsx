import {AuditReport} from '@/components/audit-report';
import {useT} from '@/lib/i18n';
import {Evaluation} from "@/components/payment/evaluation";
import { useMemo, useState } from 'react';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { CheckCircle2, Inbox, LifeBuoy, Loader2, LogOut, RefreshCw, Search, Send, Wallet, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { pageHead } from '@/lib/page-head';
import { signOut } from '@/lib/local/auth';
import { formatPaise } from '@/lib/money';
import { filterTickets, sortTickets, ticketStatusLabel, TICKET_STATUSES, type TicketStatus } from '@/lib/support-rules';
import { settleDisputesFn } from '@/lib/api/payment.functions';

export const Route = createFileRoute('/_authenticated/admin/support')({
  validateSearch: z.object({ tab: z.enum(['inbox', 'payments', 'audit']).optional(), ticket: z.string().uuid().optional() }),
  beforeLoad: ({ context }) => { if (context.user.role !== 'admin') throw redirect({ to: '/not-allowed', search: { area: 'support' } }); },
  head: () => pageHead('Support desk', 'Storeverse support inbox: customer questions, problem reports, UPI payment checks, refunds and payouts.'),
  component: SupportDesk,
});

type Ticket = {
  id: string; kind: 'contact' | 'problem'; subject: string; body: string; status: TicketStatus; created_at: string; updated_at: string;
  requester: { id: string; name: string; email: string | null; role: string | null };
  internal_note: string; assigned_to: string | null; assigned_name: string | null;
  replies: { id: string; from_staff: boolean; author: string; body: string; created_at: string }[];
};
type Payment = {
  id: string; invoice_id: string; item: string; provider: 'plural' | 'upi_manual'; amount_paise: number; status: string; merchant_txn_id: string;
  gateway_txn_id: string | null; upi_reference: string | null; refund_status: string | null; refund_reason: string | null; refund_reference: string | null;
  payout_status: string | null; payout_reference: string | null; buyer: string; vendor: string; created_at: string; updated_at: string;
};
const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const plain = (m: string) => m.replace(/^.*?ERROR:\s*/i, '');
async function rpc(fn: string, args: Record<string, unknown>) { const { data, error } = await supabase.rpc(fn as never, args as never); if (error) throw new Error(plain(error.message)); return data; }

import { ReviewPanel } from '@/components/payment/review-panel';
function SupportDesk() {
  const { t } = useT();
  const search = Route.useSearch(); const navigate = Route.useNavigate();
  const tab = search.tab ?? 'inbox';
  return <div className="min-h-dvh bg-background">
    <header className="sticky top-0 z-10 border-b border-border bg-card/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-[var(--page-pad)] py-3 pt-[calc(0.75rem+var(--safe-top))]">
        <LifeBuoy className="h-5 w-5 text-primary" /><span className="font-bold">Storeverse support desk</span>
        <nav className="ml-auto flex flex-wrap gap-1" aria-label="Support sections">
          <Button size="sm" variant={tab === 'inbox' ? 'secondary' : 'ghost'} aria-current={tab === 'inbox' ? 'page' : undefined} onClick={() => void navigate({ search: { tab: 'inbox' } })}><Inbox />Inbox</Button>
          <Button size="sm" variant={tab === 'payments' ? 'secondary' : 'ghost'} aria-current={tab === 'payments' ? 'page' : undefined} onClick={() => void navigate({ search: { tab: 'payments' } })}><Wallet />Payments</Button>
          <Button size="sm" variant={tab === 'audit' ? 'secondary' : 'ghost'} aria-current={tab === 'audit' ? 'page' : undefined} onClick={() => void navigate({ search: { tab: 'audit' } })}>{t('audit.title')}</Button>
        </nav>
        <Button size="sm" variant="outline" onClick={() => void signOut().then(() => { window.location.href = '/login?role=admin'; })}><LogOut />Sign out</Button>
      </div>
    </header>
    <main className="mx-auto max-w-6xl px-[var(--page-pad)] py-6">{tab === 'audit' ? <AuditReport/> : tab === 'inbox' ? <InboxView openId={search.ticket ?? null} onOpen={id => void navigate({ search: { tab: 'inbox', ...(id ? { ticket: id } : {}) } })} /> : <><Evaluation/><ReviewPanel voting/><PaymentsView /></>}</main>
  </div>;
}

function InboxView({ openId, onOpen }: { openId: string | null; onOpen: (id: string | null) => void }) {
  const qc = useQueryClient();
  const { data = [], isLoading, error, refetch, isFetching } = useQuery({ queryKey: ['support-inbox'], queryFn: async () => (await rpc('support_inbox', {})) as Ticket[], refetchInterval: 30_000 });
  const [status, setStatus] = useState<TicketStatus | 'all'>('all'), [q, setQ] = useState('');
  const shown = useMemo(() => sortTickets(filterTickets(data, status, q)), [data, status, q]);
  const open = data.find(t => t.id === openId) ?? null;
  const counts = Object.fromEntries(TICKET_STATUSES.map(s => [s, data.filter(t => t.status === s).length])) as Record<TicketStatus, number>;
  if (isLoading) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading the inbox…</p>;
  if (error) return <p className="text-sm text-destructive">{error instanceof Error ? error.message : 'Could not load the inbox.'}</p>;
  return <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
    <section aria-label="Tickets" className={open ? 'max-lg:hidden' : ''}>
      <div className="mb-3 flex items-center gap-2"><h1 className="text-xl font-bold">Inbox</h1><span className="text-sm text-muted-foreground">{counts.open} open · {counts.in_progress} in progress</span>
        <Button size="icon" variant="ghost" className="ml-auto" aria-label="Refresh" onClick={() => void refetch()}><RefreshCw className={isFetching ? 'animate-spin' : ''} /></Button></div>
      <div className="relative mb-2"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input type="search" className="pl-9" placeholder="Search subject, person or SV- reference" aria-label="Search tickets" value={q} onChange={e => setQ(e.target.value)} /></div>
      <div className="mb-3 flex flex-wrap gap-1">{(['all', ...TICKET_STATUSES] as const).map(s => <Button key={s} size="sm" variant={status === s ? 'secondary' : 'ghost'} aria-pressed={status === s} onClick={() => setStatus(s)}>{s === 'all' ? 'All' : ticketStatusLabel[s]}</Button>)}</div>
      {shown.length === 0 ? <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No tickets here.</p>
        : <ul className="space-y-2">{shown.map(t => <li key={t.id}><button type="button" onClick={() => onOpen(t.id)} aria-current={t.id === openId ? 'true' : undefined}
          className={`w-full rounded-lg border p-3 text-left text-sm ${t.id === openId ? 'border-primary bg-primary/5' : 'border-border bg-card hover:border-primary/50'}`}>
          <span className="flex items-center gap-2"><StatusDot s={t.status} /><b className="min-w-0 flex-1 truncate">{t.subject}</b><span className="shrink-0 text-xs text-muted-foreground">{when(t.updated_at)}</span></span>
          <span className="mt-1 block truncate text-xs text-muted-foreground">{t.requester.name} · {t.requester.role ?? 'user'} · {t.kind === 'problem' ? 'Problem report' : 'Question'}{t.replies.length ? ` · ${t.replies.length} replies` : ''}</span>
        </button></li>)}</ul>}
    </section>
    <section aria-label="Ticket">{open ? <TicketView key={open.id} t={open} onBack={() => onOpen(null)} onChanged={() => qc.invalidateQueries({ queryKey: ['support-inbox'] })} />
      : <div className="flex h-60 items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted-foreground max-lg:hidden">Choose a ticket to read and reply.</div>}</section>
  </div>;
}

function StatusDot({ s }: { s: TicketStatus }) {
  return <span aria-label={ticketStatusLabel[s]} className={`h-2.5 w-2.5 shrink-0 rounded-full ${s === 'open' ? 'bg-info' : s === 'in_progress' ? 'bg-warning' : 'bg-success'}`} />;
}

function TicketView({ t, onBack, onChanged }: { t: Ticket; onBack: () => void; onChanged: () => unknown }) {
  const [reply, setReply] = useState(''), [note, setNote] = useState(t.internal_note), [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, task: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try { await task(); toast.success(ok); await onChanged(); return true; }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save.'); return false; }
    finally { setBusy(null); }
  };
  return <article className="space-y-4 rounded-xl border border-border bg-card p-5">
    <Button variant="ghost" size="sm" className="-ml-2 lg:hidden" onClick={onBack}>← All tickets</Button>
    <header className="flex flex-wrap items-start gap-3">
      <div className="min-w-0 flex-1"><h2 className="break-words text-lg font-bold">{t.subject}</h2>
        <p className="text-sm text-muted-foreground">SV-{t.id.slice(0, 8).toUpperCase()} · {t.requester.name} ({t.requester.role ?? 'user'}){t.requester.email ? ` · ${t.requester.email}` : ''} · {when(t.created_at)}</p>
        <p className="text-xs text-muted-foreground">{t.assigned_name ? `Assigned to ${t.assigned_name}` : 'Not assigned'}</p></div>
      <label className="text-sm"><span className="sr-only">Status</span>
        <select value={t.status} disabled={!!busy} className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          onChange={e => void run('status', () => rpc('update_support_ticket', { p_ticket: t.id, p_status: e.target.value }), `Marked ${ticketStatusLabel[e.target.value as TicketStatus].toLowerCase()}.`)}>
          {TICKET_STATUSES.map(s => <option key={s} value={s}>{ticketStatusLabel[s]}</option>)}</select></label>
      {!t.assigned_to && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void run('assign', () => rpc('update_support_ticket', { p_ticket: t.id, p_assign_to_me: true }), 'Assigned to you.')}>Assign to me</Button>}
    </header>
    <div className="space-y-2 text-sm">
      <p className="whitespace-pre-wrap rounded-lg bg-muted/50 p-3">{t.body}</p>
      {t.replies.map(r => <p key={r.id} className={`whitespace-pre-wrap rounded-lg p-3 ${r.from_staff ? 'ml-6 border border-primary/30 bg-primary/5' : 'mr-6 bg-muted/50'}`}><span className="mb-1 block text-xs font-semibold text-muted-foreground">{r.from_staff ? `Support · ${r.author}` : r.author} · {when(r.created_at)}</span>{r.body}</p>)}
    </div>
    <div className="space-y-2">
      <label htmlFor="reply" className="text-sm font-medium">Reply to {t.requester.name}</label>
      <Textarea id="reply" rows={4} maxLength={4000} value={reply} onChange={e => setReply(e.target.value)} placeholder="The customer sees this reply and gets a notification." />
      <div className="flex justify-end"><Button disabled={!reply.trim() || !!busy} onClick={() => void run('reply', () => rpc('reply_support_ticket', { p_ticket: t.id, p_body: reply }), 'Reply sent.').then(ok => { if (ok) setReply(''); })}>{busy === 'reply' ? <Loader2 className="animate-spin" /> : <Send />}Send reply</Button></div>
    </div>
    <div className="space-y-2 rounded-lg border border-dashed border-warning/50 bg-warning/5 p-3">
      <label htmlFor="note" className="text-sm font-medium">Internal resolution notes <span className="font-normal text-muted-foreground">(only support staff see these)</span></label>
      <Textarea id="note" rows={3} maxLength={4000} value={note} onChange={e => setNote(e.target.value)} />
      <div className="flex justify-end"><Button size="sm" variant="outline" disabled={note === t.internal_note || !!busy} onClick={() => void run('note', () => rpc('update_support_ticket', { p_ticket: t.id, p_note: note }), 'Note saved.')}>Save note</Button></div>
    </div>
  </article>;
}

function PaymentsView() {
  const qc = useQueryClient();
  const settle = useServerFn(settleDisputesFn);
  const { data = [], isLoading, error } = useQuery({ queryKey: ['admin-payments'], queryFn: async () => (await rpc('admin_payment_queue', {})) as Payment[], refetchInterval: 30_000 });
  const [refs, setRefs] = useState<Record<string, string>>({}), [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, task: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try { await task(); toast.success(ok); await qc.invalidateQueries({ queryKey: ['admin-payments'] }); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save.'); }
    finally { setBusy(null); }
  };
  if (isLoading) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading payments…</p>;
  if (error) return <p className="text-sm text-destructive">{error instanceof Error ? error.message : 'Could not load payments.'}</p>;
  const verify = data.filter(p => p.status === 'pending_verification');
  const refunds = data.filter(p => p.refund_status === 'pending' || p.refund_status === 'failed' || p.refund_status === 'initiated');
  const payouts = data.filter(p => p.payout_status === 'due');
  const ref = (id: string) => refs[id] ?? '';
  const refInput = (id: string, label: string) => <Input className="h-8 max-w-56 font-mono" placeholder={label} aria-label={label} value={ref(id)} onChange={e => setRefs(r => ({ ...r, [id]: e.target.value }))} />;
  const row = (p: Payment, actions: React.ReactNode, extra?: string) => <li key={p.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
    <span className="min-w-0 flex-1"><b>{formatPaise(p.amount_paise)}</b> · {p.item}<span className="block text-xs text-muted-foreground">{p.buyer} → {p.vendor} · {p.provider === 'plural' ? 'Pine Labs' : 'UPI transfer'} · {p.merchant_txn_id}{extra ? ` · ${extra}` : ''}</span></span>
    {actions}</li>;
  return <div className="space-y-6">
    <h1 className="text-xl font-bold">Escrow payments</h1>
    <Section title="UPI transfers to verify" empty="No UPI references are waiting." count={verify.length}>
      {verify.map(p => row(p, <>{refInput(p.id, 'Reason if rejecting')}
        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void run(p.id, () => rpc('admin_verify_upi_payment', { p_payment: p.id, p_approve: false, p_note: ref(p.id) }), 'Marked not verified. The buyer was told.')}><XCircle />Reject</Button>
        <Button size="sm" disabled={!!busy} onClick={() => void run(p.id, () => rpc('admin_verify_upi_payment', { p_payment: p.id, p_approve: true }), 'Verified. The amount is locked in escrow.')}><CheckCircle2 />Verify &amp; lock</Button></>, `UTR ${p.upi_reference}`))}
    </Section>
    <Section title="Refunds" empty="No refunds are waiting." count={refunds.length}>
      {refunds.map(p => row(p, p.provider === 'plural' && p.refund_status !== 'failed'
        ? <span className="text-xs text-muted-foreground">{p.refund_status === 'initiated' ? 'Refund started at Pine Labs' : 'Starts automatically at Pine Labs'}</span>
        : <>{p.provider === 'plural' && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void run(p.id, async () => { await rpc('admin_retry_refund', { p_payment: p.id }); await settle(); }, 'Refund retried at Pine Labs.')}><RefreshCw />Retry at Pine Labs</Button>}
          {refInput(p.id, 'Bank reference of refund')}<Button size="sm" disabled={!!busy || ref(p.id).trim().length < 4} onClick={() => void run(p.id, () => rpc('admin_mark_refund_sent', { p_payment: p.id, p_reference: ref(p.id) }), 'Refund recorded. The buyer was told.')}>Mark refund sent</Button></>,
        `${p.refund_status}${p.refund_reason ? ` · ${p.refund_reason}` : ''}`))}
    </Section>
    <Section title="Vendor payouts due" empty="No payouts are due." count={payouts.length}>
      {payouts.map(p => row(p, <>{refInput(p.id, 'Bank reference of payout')}<Button size="sm" disabled={!!busy || ref(p.id).trim().length < 4} onClick={() => void run(p.id, () => rpc('admin_mark_payout', { p_payment: p.id, p_reference: ref(p.id) }), 'Payout recorded. The vendor was told.')}>Mark paid</Button></>))}
    </Section>
  </div>;
}

function Section({ title, count, empty, children }: { title: string; count: number; empty: string; children: React.ReactNode }) {
  return <section className="rounded-xl border border-border bg-card"><h2 className="border-b border-border p-4 font-semibold">{title} <span className="text-muted-foreground">({count})</span></h2>
    {count === 0 ? <p className="p-4 text-sm text-muted-foreground">{empty}</p> : <ul className="divide-y divide-border">{children}</ul>}</section>;
}
