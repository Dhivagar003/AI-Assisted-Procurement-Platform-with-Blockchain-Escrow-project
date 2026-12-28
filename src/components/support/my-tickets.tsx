import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageCircle, Send } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { getUser } from '@/lib/local/auth';
import { ticketStatusLabel, type TicketStatus } from '@/lib/support-rules';

type Ticket = { id: string; kind: string; subject: string; body: string; status: TicketStatus; created_at: string; updated_at: string };
type Reply = { id: string; ticket_id: string; from_staff: boolean; body: string; created_at: string };
const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** The signed-in person's support requests and the replies from Storeverse support. */
export function MyTickets() {
  const me = getUser();
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const { data } = useQuery({
    queryKey: ['my-tickets', me?.id], enabled: !!me, refetchInterval: 30_000,
    queryFn: async () => {
      const [t, r] = await Promise.all([
        supabase.from('support_tickets').select('id, kind, subject, body, status, created_at, updated_at').eq('user_id', me!.id).order('updated_at', { ascending: false }).limit(50),
        supabase.from('support_replies').select('id, ticket_id, from_staff, body, created_at').order('created_at').limit(1000),
      ]);
      return { tickets: (t.data ?? []) as Ticket[], replies: (r.data ?? []) as Reply[] };
    },
  });
  if (!data?.tickets.length) return null;
  const send = async (id: string) => {
    setBusy(true);
    const { error } = await supabase.rpc('reply_support_ticket', { p_ticket: id, p_body: text });
    setBusy(false);
    if (error) { toast.error(error.message.replace(/^.*ERROR:\s*/i, '')); return; }
    setText(''); await qc.invalidateQueries({ queryKey: ['my-tickets'] });
  };
  return <section className="rounded-lg border border-border bg-card p-5">
    <h2 className="mb-3 flex items-center gap-2 font-semibold"><MessageCircle className="h-4 w-4 text-primary" />Your support requests</h2>
    <ul className="divide-y divide-border">{data.tickets.map(t => {
      const replies = data.replies.filter(r => r.ticket_id === t.id);
      return <li key={t.id} className="py-3 text-sm">
        <button type="button" className="flex w-full items-start justify-between gap-3 text-left" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)}>
          <span className="min-w-0"><b className="block truncate">{t.subject}</b><span className="text-xs text-muted-foreground">SV-{t.id.slice(0, 8).toUpperCase()} · {when(t.updated_at)} · {replies.length} {replies.length === 1 ? 'reply' : 'replies'}</span></span>
          <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${t.status === 'resolved' ? 'bg-success/10 text-success' : t.status === 'in_progress' ? 'bg-warning/15 text-warning' : 'bg-info/10 text-info'}`}>{ticketStatusLabel[t.status]}</span>
        </button>
        {open === t.id && <div className="mt-3 space-y-2">
          <p className="whitespace-pre-wrap rounded-md bg-muted/50 p-3">{t.body}</p>
          {replies.map(r => <p key={r.id} className={`whitespace-pre-wrap rounded-md p-3 ${r.from_staff ? 'border border-primary/30 bg-primary/5' : 'bg-muted/50'}`}><span className="mb-1 block text-xs font-semibold text-muted-foreground">{r.from_staff ? 'Storeverse support' : 'You'} · {when(r.created_at)}</span>{r.body}</p>)}
          <Textarea rows={3} maxLength={4000} placeholder={t.status === 'resolved' ? 'Reply to reopen this request' : 'Write a reply'} value={text} onChange={e => setText(e.target.value)} />
          <div className="flex justify-end"><Button size="sm" disabled={busy || !text.trim()} onClick={() => void send(t.id)}><Send />Send reply</Button></div>
        </div>}
      </li>;
    })}</ul>
  </section>;
}
