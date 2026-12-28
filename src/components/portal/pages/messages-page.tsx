import { ZodError } from 'zod';
import { useCountdown } from '@/lib/flow';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, MessageSquare, Plus, Search, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CommandDialog, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { conversationsQuery } from '@/lib/portal-query';
import { markThreadRead, RateLimitError, sendMessage } from '@/lib/business-actions';
import { roleLabels } from '@/lib/business-rules';
import { clock, Empty, ListSkeleton, PageTitle, timeAgo } from '../format';
import { initials } from '../portal-shell';
import { useDraft } from '@/hooks/use-draft';

/** Real chat: conversation list on the left, thread on the right, start a chat with anyone in another role. */
export function MessagesPage({ withId, onOpen, allowedRoles }: { withId?: string | undefined; onOpen?: (id: string | undefined) => void; allowedRoles?: string[] }) {
  const { data } = useQuery(conversationsQuery);
  const [openId, setOpenId] = useState<string | undefined>(withId);
  const [q, setQ] = useState('');
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const [text, setText] = useDraft(openId ? `message.${openId}` : null);
  const [blockedUntil, setBlockedUntil] = useState<number | undefined>(undefined);
  const [sendError, setSendError] = useState('');
  const blockedLeft = useCountdown(blockedUntil);
  useEffect(() => { setOpenId(withId); }, [withId]);
  const contacts = useMemo(() => (data?.contacts ?? []).filter(c => !allowedRoles || allowedRoles.includes(c.role)), [data, allowedRoles]);
  const convs = useMemo(() => (data?.conversations ?? []).filter(c => !allowedRoles || allowedRoles.includes(c.partner.role)).filter(c => `${c.partner.business_name} ${c.partner.display_name}`.toLowerCase().includes(q.toLowerCase())), [data, q, allowedRoles]);
  const partner = contacts.find(c => c.id === openId);
  const thread = useMemo(() => (data?.messages ?? []).filter(m => m.sender_id === openId || m.recipient_id === openId), [data, openId]);
  useEffect(() => { if (openId && thread.some(m => m.sender_id === openId && !m.read)) void markThreadRead({ data: { partner_id: openId } }); }, [openId, thread]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [thread.length, openId]);
  const open = (id: string | undefined) => { setOpenId(id); onOpen?.(id); };
  if (!data) return <ListSkeleton />;
  const label = (p: { business_name: string; display_name: string }) => p.business_name || p.display_name;

  async function send(e: FormEvent) {
    e.preventDefault();
    if (blockedLeft > 0) return;
    if (!openId || !text.trim()) return;
    setBusy(true);
    try { await sendMessage({ data: { recipient_id: openId, body: text.trim() } }); setText(''); setSendError(''); }
    catch (err) {
      if (err instanceof RateLimitError) { setBlockedUntil(err.until); return; }
      const m = err instanceof ZodError ? err.issues[0]?.message ?? 'Check the message.' : err instanceof Error ? err.message : 'Message could not be sent.';
      setSendError(m); toast.error(m);
    }
    finally { setBusy(false); }
  }

  return <div className="@container/msg">
    <PageTitle title="Messages" subtitle="Chat with the people you trade and deliver with." action={<Button onClick={() => setPicker(true)} disabled={!contacts.length}><Plus />New chat</Button>} />
    {!convs.length && !partner ? <Empty icon={MessageSquare} title="No conversations yet" action={contacts.length ? <Button onClick={() => setPicker(true)}><Plus />Start a chat</Button> : undefined}>
      {contacts.length ? 'Start a chat with anyone you work with. Their replies appear here.' : 'Nobody to chat with yet. People appear once they sign up in another role.'}</Empty> :
      <div className="grid h-[max(22rem,min(720px,calc(100dvh-var(--shell-header-h)-var(--safe-top)-var(--bottom-nav-h)-10rem)))] overflow-hidden rounded-xl border border-border bg-card @xl/msg:grid-cols-[minmax(14rem,18rem)_minmax(0,1fr)]">
        <aside aria-label="Conversations" className={`${partner ? 'hidden @xl/msg:flex' : 'flex'} min-h-0 flex-col border-r border-border`}>
          <div className="relative border-b border-border p-3"><Search className="pointer-events-none absolute left-6 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input type="search" enterKeyHint="search" aria-label="Search chats" className="pl-9" placeholder="Search chats" value={q} onChange={e => setQ(e.target.value)} /></div>
          <ul className="min-h-0 flex-1 overflow-y-auto">{convs.map(c => <li key={c.partner.id}>
            <button type="button" onClick={() => open(c.partner.id)} aria-current={c.partner.id === openId ? 'true' : undefined} className={`flex w-full items-center gap-3 border-b border-border p-3 text-left ${c.partner.id === openId ? 'bg-secondary' : 'hover:bg-muted'}`}>
              <Avatar className="h-10 w-10"><AvatarFallback className="bg-secondary text-xs font-bold text-secondary-foreground">{initials(label(c.partner))}</AvatarFallback></Avatar>
              <span className="min-w-0 flex-1"><span className="flex items-baseline justify-between gap-2"><span className="truncate text-sm font-semibold">{label(c.partner)}</span><span className="shrink-0 text-[11px] text-muted-foreground">{c.last ? timeAgo(c.last.created_at) : ''}</span></span>
                <span className="flex items-center justify-between gap-2"><span className="truncate text-xs text-muted-foreground">{c.last?.mine ? 'You: ' : ''}{c.last?.body}</span>{c.unread > 0 && <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">{c.unread}</span>}</span>
                <span className="text-[11px] text-primary">{roleLabels[c.partner.role]}</span></span>
            </button></li>)}
            {!convs.length && <li className="p-6 text-center text-sm text-muted-foreground">No chats match.</li>}
          </ul>
        </aside>
        <section aria-label={partner ? `Chat with ${label(partner)}` : 'Chat'} className={`${partner ? 'flex' : 'hidden @xl/msg:flex'} min-h-0 flex-col`}>
          {!partner ? <div className="m-auto p-8 text-center text-sm text-muted-foreground"><MessageSquare className="mx-auto mb-2 h-8 w-8" />Choose a chat or start a new one.</div> : <>
            <header className="flex items-center gap-3 border-b border-border p-3">
              <Button variant="ghost" size="icon" className="@xl/msg:hidden" aria-label="Back to chats" onClick={() => open(undefined)}><ArrowLeft /></Button>
              <Avatar className="h-9 w-9"><AvatarFallback className="bg-secondary text-xs font-bold text-secondary-foreground">{initials(label(partner))}</AvatarFallback></Avatar>
              <div className="min-w-0"><p className="truncate font-semibold">{label(partner)}</p><p className="text-xs text-muted-foreground">{roleLabels[partner.role]} · @{partner.username}</p></div>
            </header>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain bg-muted/30 p-4" role="log" aria-live="polite" aria-label="Messages">
              {thread.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">Say hello to {label(partner)}.</p>}
              {thread.map(m => { const mine = m.sender_id === data.me; return <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-sm shadow-sm ${mine ? 'rounded-br-md bg-primary text-primary-foreground' : 'rounded-bl-md bg-card'}`}><p className="whitespace-pre-wrap break-words">{m.body}</p><p className="mt-0.5 text-right text-[10px] opacity-70">{clock(m.created_at)}{mine ? (m.read ? ' · Seen' : ' · Sent') : ''}</p></div>
              </div>; })}
              <div ref={end} />
            </div>
            <form onSubmit={send} className="flex gap-2 border-t border-border p-3 pb-[calc(0.75rem)]"><Input value={text} onChange={e => setText(e.target.value)} placeholder="Type a message" maxLength={4000} aria-label="Message" enterKeyHint="send" autoComplete="off" /><Button type="submit" size="icon" disabled={busy || !text.trim() || blockedLeft > 0} aria-label="Send"><Send /></Button></form>
            {blockedLeft > 0 ? <p role="alert" className="px-3 pb-3 text-xs font-medium text-destructive">Too many messages. Try again in {blockedLeft} seconds.</p> : sendError ? <p role="alert" className="px-3 pb-3 text-xs text-destructive">{sendError}</p> : null}
          </>}
        </section>
      </div>}
    <CommandDialog open={picker} onOpenChange={setPicker}>
      <CommandInput placeholder="Search people" />
      <CommandList><CommandEmpty>No one found.</CommandEmpty>
        {contacts.map(c => <CommandItem key={c.id} value={`${label(c)} ${c.username} ${roleLabels[c.role]}`} onSelect={() => { setPicker(false); open(c.id); }}>
          <span className="truncate">{label(c)}</span><span className="ml-auto text-xs text-muted-foreground">{roleLabels[c.role]}</span></CommandItem>)}
      </CommandList>
    </CommandDialog>
  </div>;
}
