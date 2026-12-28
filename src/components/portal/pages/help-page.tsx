import { useState } from 'react';
import { Bug, LifeBuoy, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { submitTicket } from '@/lib/portal-actions';
import type { LoginRole } from '@/lib/business-rules';
import { PageTitle, Panel } from '../format';
import { MyTickets } from '@/components/support/my-tickets';

const FAQ: Record<LoginRole | 'all', [string, string][]> = {
  auditor: [
    ['What can a Ledger auditor see?', 'Only hashes, block numbers, times and pseudonymous IDs across all businesses. Never names, addresses, prices or documents.'],
    ['Can I change anything?', 'No. The auditor role is read-only: there are no approve, reject, edit or delete buttons.'],
  ],
  admin: [
    ['Where do customer questions arrive?', 'In the Support desk inbox. Reply, set the status and keep internal notes that customers never see.'],
    ['How are UPI transfers verified?', 'Open Payments, match the UPI reference (UTR) with the escrow bank statement, then verify or reject it. Verified payments lock the invoice amount in escrow.'],
  ],
  all: [
    ['How do I switch to another role?', 'Each account has one role. Log out from the profile menu and sign in with a different account.'],
    ['Where is my data saved?', 'In your Storeverse account, on our servers. It syncs live across your devices, and each role sees only its own records.'],
    ['How do I change my photo or address?', 'Open My profile from the profile menu. Role and business type are locked.'],
  ],
  manager: [
    ['How do I get quotes?', 'Use New request. Vendors with the same business type see it, accept or reject, and you pick one vendor per request.'],
    ['Where do I find the delivery code?', 'Once the vendor assigns a delivery partner, open the request: the delivery code is shown there. Give it to the partner only when the goods arrive.'],
  ],
  vendor: [
    ['Why do stock badges say “Not in your catalog”?', 'Badges read your My catalog table. Switch items to In stock and set a quantity.'],
    ['How do I deliver an approved order?', 'In Orders, create a delivery job, send it to nearby partners and select one. Show the pickup code to the partner at handover.'],
  ],
  delivery: [
    ['Why don’t I see jobs?', 'Turn on live location and stay online. Jobs appear when a vendor near you sends one.'],
    ['What are the pickup and delivery codes?', 'The vendor tells you the pickup code at handover, and the manager gives you the delivery code at the drop. Enter each one on the active delivery screen.'],
  ],
};

export function HelpPage({ role }: { role: LoginRole }) {
  return <div className="space-y-5">
    <PageTitle title="Help centre" subtitle="Answers, support and problem reports." />
    <Panel title="Frequently asked questions">
      <Accordion type="single" collapsible>{[...FAQ[role], ...FAQ.all].map(([q, a], i) => <AccordionItem key={q} value={`q${i}`}><AccordionTrigger className="text-left">{q}</AccordionTrigger><AccordionContent className="text-muted-foreground">{a}</AccordionContent></AccordionItem>)}</Accordion>
    </Panel>
    <div className="grid gap-5 @xl:grid-cols-2">
      <TicketForm kind="contact" title="Contact support" icon={LifeBuoy} />
      <TicketForm kind="problem" title="Report a problem" icon={Bug} />
    </div>
    <MyTickets />
  </div>;
}

function TicketForm({ kind, title, icon: Icon }: { kind: 'contact' | 'problem'; title: string; icon: typeof Bug }) {
  const [subject, setSubject] = useState(''), [body, setBody] = useState(''), [busy, setBusy] = useState(false), [ref, setRef] = useState('');
  async function send() {
    setBusy(true);
    try { const r = await submitTicket({ data: { kind, subject, body } }); setRef(r.reference); setSubject(''); setBody(''); toast.success(kind === 'contact' ? 'Message saved for support.' : 'Problem report saved.'); }
    catch { toast.error('Add a subject (3+ characters) and details (10+ characters).'); }
    finally { setBusy(false); }
  }
  return <Panel title={<span className="flex items-center gap-2"><Icon className="h-4 w-4 text-primary" />{title}</span>}>
    <div className="space-y-3">
      <div className="space-y-1.5"><Label>Subject</Label><Input value={subject} onChange={e => setSubject(e.target.value)} maxLength={150} placeholder={kind === 'contact' ? 'What do you need help with?' : 'What went wrong?'} /></div>
      <div className="space-y-1.5"><Label>{kind === 'contact' ? 'Message' : 'Steps and what you expected'}</Label><Textarea rows={4} value={body} onChange={e => setBody(e.target.value)} maxLength={4000} /></div>
      <Button onClick={send} disabled={busy || subject.trim().length < 3 || body.trim().length < 10}><Send />{busy ? 'Sending…' : 'Send'}</Button>
      {ref && <p className="text-sm text-muted-foreground">Saved with reference <b className="text-foreground">{ref}</b>. Keep it to follow up with support.</p>}
    </div>
  </Panel>;
}
