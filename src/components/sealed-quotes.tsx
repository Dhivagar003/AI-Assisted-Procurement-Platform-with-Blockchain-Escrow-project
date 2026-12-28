import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, Loader2, Lock, ShieldAlert, Timer, Unlock } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { CopyHash, FlowMessage, ToneChip, useSvc } from '@/components/trust/kit';
import { useCountdown, useFlow } from '@/lib/flow';
import { commitSealedQuote, getSealedQuotes, revealSealedQuote, type SealedVendorState } from '@/services/blockchain-service';
import { sanitizeText } from '@/lib/validation';

const LABEL: Record<SealedVendorState, { label: string; tone: 'good' | 'warn' | 'bad' | 'info' | 'muted' }> = {
  committing: { label: 'Not committed yet', tone: 'muted' }, waiting: { label: 'Committed', tone: 'info' }, reveal_open: { label: 'Reveal open', tone: 'warn' },
  revealed: { label: 'Verified', tone: 'good' }, mismatch: { label: 'Does not match', tone: 'bad' }, missed: { label: 'Missed deadline', tone: 'bad' },
};
const left = (s: number) => s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min` : s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`;
const Note = () => <p className="mt-2 text-[11px] text-muted-foreground">Checked on the server: prices stay hidden until the deadline, and each reveal must match what was locked in.</p>;

function PriceFields({ range, amount, setRange, setAmount, errors }: { range: string; amount: string; setRange: (v: string) => void; setAmount: (v: string) => void; errors: Record<string, string> }) {
  return <div className="grid gap-2 sm:grid-cols-2">
    <label className="block text-sm"><span className="mb-1 block font-medium">Price range</span><input className="input-premium py-2" value={range} onChange={e => setRange(e.target.value)} placeholder="₹40,000 – ₹45,000" maxLength={80} aria-invalid={!!errors['range']} />{errors['range'] && <span role="alert" className="mt-1 block text-xs text-destructive">{errors['range']}</span>}</label>
    <label className="block text-sm"><span className="mb-1 block font-medium">Total amount (₹)</span><input className="input-premium py-2" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ''))} placeholder="42500" aria-invalid={!!errors['amount']} />{errors['amount'] && <span role="alert" className="mt-1 block text-xs text-destructive">{errors['amount']}</span>}</label>
  </div>;
}
function checkFields(range: string, amount: string) {
  const e: Record<string, string> = {};
  if (!sanitizeText(range, 80)) e['range'] = 'Enter a price range.';
  const n = Number(amount);
  if (!amount || !(n > 0)) e['amount'] = 'Enter an amount above ₹0.';
  else if (n > 100_000_000) e['amount'] = 'That amount is too large.';
  return e;
}

/** Vendor side: commit a hidden price before the deadline, then reveal the same values after it. */
export function SealedVendorPanel({ requestId }: { requestId: string }) {
  const qc = useQueryClient();
  const q = useSvc(['sealed', requestId], () => getSealedQuotes(requestId));
  const commit = useFlow<{ commitment: string }>();
  const reveal = useFlow<{ verified: boolean }>();
  const [range, setRange] = useState(''), [amount, setAmount] = useState(''), [errors, setErrors] = useState<Record<string, string>>({});
  const v = q.data;
  const toDeadline = useCountdown(v ? Date.parse(v.deadline) : undefined);
  const toClose = useCountdown(v ? Date.parse(v.reveal_closes_at) : undefined);
  if (q.isPending) return <Skeleton className="h-24" />;
  if (!v || !v.mine) return null;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['svc', 'sealed', requestId] });
  // The clock may have moved past a phase boundary since the last read.
  const st: SealedVendorState = v.mine.state === 'committing' && toDeadline === 0 ? 'missed' : v.mine.state === 'waiting' && toDeadline === 0 ? 'reveal_open' : v.mine.state === 'reveal_open' && toClose === 0 ? 'missed' : v.mine.state;
  const submit = async (kind: 'commit' | 'reveal') => {
    const e = checkFields(range, amount); setErrors(e); if (Object.keys(e).length) return;
    const r = kind === 'commit' ? await commit.run(() => commitSealedQuote(requestId, sanitizeText(range, 80), Number(amount))) : await reveal.run(() => revealSealedQuote(requestId, sanitizeText(range, 80), Number(amount)));
    if (r?.status === 'success') { toast.success(kind === 'commit' ? 'Sealed quote committed.' : 'Reveal checked.'); setRange(''); setAmount(''); refresh(); }
  };
  return <section aria-label="Sealed quote" className="mt-4 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
    <div className="flex flex-wrap items-center gap-2"><Lock className="h-4 w-4 text-primary" /><b>Sealed quote</b><ToneChip tone={LABEL[st].tone}>{LABEL[st].label}</ToneChip></div>
    {st === 'committing' && <>
      <p className="mt-2 text-muted-foreground">Enter your price now. Only a hash is stored; nobody sees the price until the deadline. You will re-enter the same values to reveal. Closes in <b className="text-foreground">{left(toDeadline)}</b>.</p>
      <div className="mt-3"><PriceFields range={range} amount={amount} setRange={setRange} setAmount={setAmount} errors={errors} /></div>
      <FlowMessage state={commit.state} />
      <Button className="mt-3" size="sm" onClick={() => void submit('commit')} disabled={commit.state.status === 'loading'}>{commit.state.status === 'loading' ? <><Loader2 className="animate-spin" />Committing…</> : <><Lock />Commit sealed quote</>}</Button>
    </>}
    {st === 'waiting' && <p className="mt-2 flex flex-wrap items-center gap-2"><CheckCircle2 className="h-4 w-4 text-success" />Committed <CopyHash hash={v.mine.commitment} label="commitment" /> · <Timer className="h-4 w-4" />Reveal opens in <b>{left(toDeadline)}</b></p>}
    {st === 'reveal_open' && <>
      <p className="mt-2 text-muted-foreground"><Unlock className="mr-1 inline h-4 w-4" />Reveal is open for <b className="text-foreground">{left(toClose)}</b>. Enter exactly the range and amount you committed.</p>
      <div className="mt-3"><PriceFields range={range} amount={amount} setRange={setRange} setAmount={setAmount} errors={errors} /></div>
      <FlowMessage state={reveal.state} />
      <Button className="mt-3" size="sm" onClick={() => void submit('reveal')} disabled={reveal.state.status === 'loading'}>{reveal.state.status === 'loading' ? <Loader2 className="animate-spin" /> : <Unlock />}Reveal</Button>
    </>}
    {st === 'revealed' && <p className="mt-2 flex items-center gap-2 text-success"><CheckCircle2 className="h-4 w-4" />Revealed and verified against your commitment.</p>}
    {st === 'mismatch' && <p role="alert" className="mt-2 flex items-center gap-2 text-destructive"><ShieldAlert className="h-4 w-4" />Your reveal does not match your commitment. The manager sees this quote as flagged.</p>}
    {st === 'missed' && <p role="alert" className="mt-2 flex items-center gap-2 text-destructive"><Clock className="h-4 w-4" />{v.mine.commitment ? 'The reveal window closed before you revealed.' : 'The deadline passed before you committed.'}</p>}
    <Note />
  </section>;
}

/** Manager side: only a count before the deadline; verified, mismatched and missed quotes after it. */
export function SealedManagerPanel({ requestId, vendorName }: { requestId: string; vendorName: (id: string) => string }) {
  const q = useSvc(['sealed', requestId], () => getSealedQuotes(requestId));
  const v = q.data;
  const toDeadline = useCountdown(v ? Date.parse(v.deadline) : undefined);
  if (q.isPending) return <Skeleton className="h-20" />;
  if (!v) return null;
  const sealed = v.phase === 'committing' && toDeadline > 0;
  return <section aria-label="Sealed quotes" className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm">
    <div className="flex flex-wrap items-center gap-2"><Lock className="h-4 w-4 text-primary" /><b>Sealed quotes</b></div>
    {sealed ? <p className="mt-2"><b>{v.count} sealed quote{v.count === 1 ? '' : 's'}</b>, reveal opens in <b>{left(toDeadline)}</b>. Prices stay hidden from everyone until then.</p>
      : v.vendors.length === 0 ? <p className="mt-2 text-muted-foreground">No vendor committed a sealed quote before the deadline.</p>
      : <ul className="mt-2 space-y-1.5">{v.vendors.map(x => <li key={x.vendor_id} className={`flex flex-wrap items-center gap-2 rounded-md border p-2 ${x.flagged ? 'border-destructive/50 bg-destructive/5' : 'border-border bg-card'}`}>
        <b>{vendorName(x.vendor_id)}</b><ToneChip tone={LABEL[x.state].tone}>{x.state === 'waiting' || x.state === 'reveal_open' ? 'Waiting for reveal' : LABEL[x.state].label}</ToneChip>
        {x.flagged && <ToneChip tone="bad"><ShieldAlert className="h-3 w-3" />Flagged</ToneChip>}
        {x.state === 'revealed' && <span className="ml-auto font-semibold">{x.price_range} · ₹{x.amount?.toLocaleString('en-IN')}</span>}
      </li>)}</ul>}
    <Note />
  </section>;
}
