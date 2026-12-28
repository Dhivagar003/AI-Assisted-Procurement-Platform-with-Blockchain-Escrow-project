import { useT } from '@/lib/i18n';
import { useState } from 'react';
import { StackTable } from '@/components/portal/stack-table';
import { useQueryClient } from '@tanstack/react-query';
import { Blocks, CheckCircle2, Clock, Loader2, Lock, RotateCcw, ShieldAlert, Unlock } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useFlow } from '@/lib/flow';
import { canDispute, canRelease, disputeEscrow, getEscrow, getLedgerRecord, KIND_LABEL, listBlocks, releaseEscrow, verifyInvoicePrice, type Escrow, type LedgerBlock, type PriceCheck } from '@/services/blockchain-service';
import { CopyHash, FlowMessage, LoadError, ToneChip, useSvc } from '@/components/trust/kit';
import { useStepUp } from '@/components/security/step-up';
import { DisputeEvidence } from './dispute-evidence';

const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const inr = (n: number | null) => n == null ? '—' : `₹${n.toLocaleString('en-IN')}`;

/** Ledger explorer: recent blocks with search and a detail drawer (Group A). */
export function LedgerExplorer({ readOnly }: { readOnly?: boolean }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<LedgerBlock | null>(null);
  const { t } = useT();
  const chain = useSvc(['hybrid-status'], async () => {
    const { hybridStatusFn } = await import('@/lib/api/insights.functions');
    return hybridStatusFn();
  });
  const list = useSvc(['blocks', q], () => listBlocks(q));
  return <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
    <div className="mb-3 flex flex-wrap items-center gap-2"><h2 className="flex items-center gap-2 font-semibold"><Blocks className="h-5 w-5 text-primary" />Ledger explorer</h2>{readOnly && <ToneChip tone="muted">Read-only</ToneChip>}
      <input className="input-premium ml-auto w-full py-2 sm:w-64" placeholder="Block, hash or item" value={q} onChange={e => setQ(e.target.value)} aria-label="Search ledger" /></div>
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-muted/50 p-3 text-sm">
      <strong>{t('hybrid.title')}</strong>
      {chain.isFetching ? <Loader2 className="size-4 animate-spin" /> :
        <ToneChip tone={chain.data?.state === 'verified' ? 'good' : chain.data?.state === 'invalid' ? 'bad' : 'muted'}>
          {t('hybrid.' + (chain.data?.state ?? 'offline'), { count: chain.data?.count ?? 0 })}
        </ToneChip>}
      <Button className="ml-auto" size="sm" variant="outline" disabled={chain.isFetching}
        onClick={() => { void chain.refetch(); void list.refetch(); }}>{t('hybrid.retry')}</Button>
    </div>
    {list.isPending ? <div className="space-y-2">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-10" />)}</div> : list.isError ? <LoadError onRetry={() => void list.refetch()} what="the ledger" /> : list.data.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">{q ? 'No blocks match.' : 'No blocks yet. Approved invoices and completed deliveries are recorded here.'}</p> :
      <StackTable><table className="w-full min-w-[560px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="py-2">Block</th><th>Event</th><th>Hash</th><th>When</th></tr></thead>
        <tbody>{list.data.map(b => <tr key={b.number} className="cursor-pointer border-t border-border hover:bg-muted/50" tabIndex={0} onClick={() => setOpen(b)} onKeyDown={e => { if (e.key === 'Enter') setOpen(b); }}>
          <td className="py-2 font-mono">#{b.number}</td><td>{KIND_LABEL[b.txs[0]!.kind]} · <span className="text-muted-foreground">{b.txs[0]!.label}</span></td><td onClick={e => e.stopPropagation()}><CopyHash hash={b.hash} label="block hash" /></td><td className="text-xs text-muted-foreground">{when(b.at)}</td></tr>)}</tbody></table></StackTable>}
    <Sheet open={!!open} onOpenChange={o => { if (!o) setOpen(null); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">{open && <><SheetHeader><SheetTitle>Block #{open.number}</SheetTitle><SheetDescription>Recorded {when(open.at)}. Each block points at the one before it.</SheetDescription></SheetHeader>
        <dl className="mt-4 space-y-3 px-4 text-sm"><div><dt className="text-xs text-muted-foreground">Block hash</dt><dd><CopyHash hash={open.hash} /></dd></div><div><dt className="text-xs text-muted-foreground">Previous hash</dt><dd><CopyHash hash={open.prev_hash} /></dd></div>
          {open.txs.map(t => <div key={t.tx_hash} className="rounded-lg border border-border p-3"><p className="font-semibold">{KIND_LABEL[t.kind]}</p><p className="text-muted-foreground">{t.label}</p>{t.commitment && <p className="mt-1 text-xs">Commitment <CopyHash hash={t.commitment} label="price commitment" /></p>}<p className="mt-1 text-xs text-muted-foreground">Prices are never written to the ledger.</p><p className="mt-1 text-xs">Transaction <CopyHash hash={t.tx_hash} label="transaction hash" /></p></div>)}</dl></>}</SheetContent>
    </Sheet>
  </section>;
}

/** "Recorded on ledger" card for approved invoices and completed deliveries (Group A). */
export function LedgerRecordCard({ kind, refId, compact = false }: { kind: 'invoice_approved' | 'delivery_completed'; refId: string; compact?: boolean }) {
  const q = useSvc(['ledger-rec', kind, refId], () => getLedgerRecord(kind, refId));
  if (compact) {
    if (q.isPending) return <Skeleton className="h-5 w-24 rounded-full" />;
    if (q.isError || !q.data) return <span className="text-xs text-muted-foreground">Not recorded</span>;
    return <span className="inline-flex flex-wrap items-center gap-1 text-xs"><ToneChip tone="good"><CheckCircle2 className="h-3 w-3" />Block #{q.data.block_number}</ToneChip><CopyHash hash={q.data.tx_hash} label="transaction hash" /></span>;
  }
  if (q.isPending) return <Skeleton className="h-16" />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} what="the ledger record" />;
  if (!q.data) return <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">Not recorded on the ledger yet.</p>;
  return <div className="rounded-lg border border-success/40 bg-success/5 p-3 text-sm"><p className="flex flex-wrap items-center gap-2 font-semibold"><CheckCircle2 className="h-4 w-4 text-success" />Recorded on ledger</p>
    <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">Block #{q.data.block_number} · Tx <CopyHash hash={q.data.tx_hash} label="transaction hash" /> · {when(q.data.at)}</p></div>;
}

const STATE: Record<Escrow['state'], { label: string; tone: 'good' | 'warn' | 'bad' | 'info' | 'muted' }> = {
  not_started: { label: 'Starts when the invoice is approved', tone: 'muted' }, funds_held: { label: 'Funds held', tone: 'info' }, waiting_delivery: { label: 'Waiting for delivery', tone: 'warn' },
  delivery_confirmed: { label: 'Delivery confirmed by code', tone: 'good' }, released: { label: 'Funds released', tone: 'good' }, disputed: { label: 'Dispute raised', tone: 'bad' }, refunded: { label: 'Funds refunded', tone: 'warn' },
};

/** One-line escrow status for tables (Group A). */
export function EscrowChip({ invoiceId }: { invoiceId: string }) {
  const q = useSvc(['escrow', invoiceId], () => getEscrow(invoiceId));
  if (q.isPending) return <Skeleton className="h-5 w-24 rounded-full" />;
  if (q.isError || !q.data) return <span className="text-xs text-muted-foreground">—</span>;
  return <ToneChip tone={STATE[q.data.state].tone}>{STATE[q.data.state].label}</ToneChip>;
}

/** Smart escrow timeline. Release unlocks only after the delivery code is accepted (Group B). */
export function EscrowTimeline({ invoiceId, canAct = true }: { invoiceId: string; canAct?: boolean }) {
  const qc = useQueryClient();
  const stepUp = useStepUp();
  const q = useSvc(['escrow', invoiceId], () => getEscrow(invoiceId));
  const act = useFlow<Escrow>();
  const [disputing, setDisputing] = useState(false), [reason, setReason] = useState('');
  if (q.isPending) return <Skeleton className="h-28" />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} what="the payment hold" />;
  if (!q.data) return null;
  const e = act.state.data ?? q.data;
  const done = (k: string) => ({ held: e.state !== 'not_started', confirmed: ['delivery_confirmed', 'released'].includes(e.state), released: e.state === 'released' } as Record<string, boolean>)[k];
  const after = async (r: Awaited<ReturnType<typeof releaseEscrow>> | null, msg: string) => { if (r?.status === 'success') { toast.success(msg); await qc.invalidateQueries({ queryKey: ['svc'] }); } };
  const release = async () => { if (!(await stepUp('Release held payment'))) return; await after(await act.run(() => releaseEscrow(invoiceId)), 'Payment released to the vendor.'); };
  const dispute = async () => { if (reason.trim().length < 5) return; setDisputing(false); await after(await act.run(() => disputeEscrow(invoiceId, reason)), 'Dispute raised. It is decided automatically within 24 hours.'); setReason(''); };
  const steps = [{ k: 'held', label: 'Funds held', Icon: Lock }, { k: 'confirmed', label: 'Delivery confirmed by code', Icon: CheckCircle2 }, { k: 'released', label: 'Funds released', Icon: Unlock }];
  return <div className="rounded-lg border border-border p-3 text-sm">
    <div className="mb-3 flex flex-wrap items-center gap-2"><b>Payment hold</b><ToneChip tone={STATE[e.state].tone}>{STATE[e.state].label}</ToneChip><span className="ml-auto font-semibold">{inr(e.amount)}</span></div>
    <ol className="grid gap-2 sm:grid-cols-3">{steps.map(s => <li key={s.k} className={`flex items-center gap-2 rounded-md border p-2 text-xs ${done(s.k) ? 'border-success/40 bg-success/10' : 'border-border text-muted-foreground'}`}><s.Icon className={`h-4 w-4 ${done(s.k) ? 'text-success' : ''}`} />{s.label}</li>)}</ol>
    {e.state === 'waiting_delivery' && <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground"><Clock className="h-3.5 w-3.5" />Release unlocks after the delivery code is accepted.</p>}
    {e.state === 'disputed' && <p className="mt-2 flex items-center gap-1 text-xs"><ShieldAlert className="h-3.5 w-3.5 text-destructive" />Under automated review{e.reason ? `: “${e.reason}”` : ''}. Decided {e.review_ends_at ? `by ${when(new Date(e.review_ends_at).toISOString())}` : 'within 24 hours'}: refunded if the delivery code was never accepted, otherwise released to the vendor.</p>}
    {e.state === 'refunded' && <p className="mt-2 flex items-center gap-1 text-xs"><RotateCcw className="h-3.5 w-3.5 text-warning" />Funds were returned to the manager.</p>}
    <p className="mt-2 text-[11px] text-muted-foreground">{e.funding === 'online' ? `Paid online${e.locked_at ? ` on ${when(e.locked_at)}` : ''} and locked in escrow. It is paid out to the vendor only on release, or refunded if a dispute is decided for you.` : 'Payment is cash on delivery. This hold records who may release it and when.'}</p>
    {(e.state === 'disputed' || canDispute(e.state)) && <DisputeEvidence invoiceId={invoiceId} canAdd={canAct && (e.state === 'disputed' || canDispute(e.state))} />}
    <div className="mt-2"><FlowMessage state={act.state} /></div>
    {canAct && <div className="mt-3 flex flex-wrap items-center gap-2">
      <Button size="sm" disabled={!canRelease(e.state) || act.state.status === 'loading'} onClick={() => void release()}>{act.state.status === 'loading' ? <Loader2 className="animate-spin" /> : canRelease(e.state) ? <Unlock /> : <Lock />}Release funds</Button>
      {canDispute(e.state) && <Button size="sm" variant="outline" onClick={() => setDisputing(true)}>Raise dispute</Button>}
    </div>}
    <Dialog open={disputing} onOpenChange={setDisputing}><DialogContent className="sm:max-w-md"><DialogTitle>Raise a dispute</DialogTitle><DialogDescription>Funds stay held. After 24 hours the dispute is decided automatically from the delivery record: refund if the delivery code was never accepted, otherwise release.</DialogDescription>
      <textarea className="input-premium min-h-24 py-2" autoFocus placeholder="What went wrong?" value={reason} onChange={ev => setReason(ev.target.value)} />
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setDisputing(false)}>Cancel</Button><Button disabled={reason.trim().length < 5} onClick={() => void dispute()}>Raise dispute</Button></div></DialogContent></Dialog>
  </div>;
}

/** "Price commitment: 0x…" with a Verify price button that recomputes the hash from the invoice as it is now. */
export function PriceCommitmentCard({ invoiceId, commitment }: { invoiceId: string; commitment?: string | undefined }) {
  const check = useFlow<PriceCheck>();
  if (!commitment) return <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">This invoice has no price commitment.</p>;
  const r = check.state.data;
  return <div className="rounded-lg border border-border bg-card p-3 text-sm">
    <p className="flex flex-wrap items-center gap-2"><Lock className="h-4 w-4 text-primary" /><b>Price commitment:</b><CopyHash hash={commitment} label="price commitment" /></p>
    <p className="mt-1 text-xs text-muted-foreground">Only this hash is on the ledger, never the price. Verify recomputes SHA-256(request | vendor | salt | total in paise).</p>
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" disabled={check.state.status === 'loading'} onClick={() => void check.run(() => verifyInvoicePrice(invoiceId))}>{check.state.status === 'loading' ? <Loader2 className="animate-spin" /> : <ShieldAlert />}Verify price</Button>
      {check.state.status === 'success' && r && <ToneChip tone={r.matches ? 'good' : 'bad'}>{r.matches ? 'Matches' : 'Changed'}</ToneChip>}
    </div>
    <FlowMessage state={check.state} />
  </div>;
}
