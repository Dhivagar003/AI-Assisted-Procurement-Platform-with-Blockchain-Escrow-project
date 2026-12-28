import {AuditReport} from '@/components/audit-report';
import { ReviewPanel } from '@/components/payment/review-panel';
import { useState, type ComponentType, type ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { Blocks, BrainCircuit, CheckCircle2, Download, FileLock2, Link2, Loader2, LogOut, ScanSearch, ScrollText, ShieldAlert, ShieldCheck, Gavel } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Progress } from '@/components/ui/progress';
import { StackTable } from '@/components/portal/stack-table';
import { CopyHash, FlowMessage, LoadError, ToneChip, useSvc } from '@/components/trust/kit';
import { SessionTimeout } from '@/components/security/session-timeout';
import { download } from '@/components/security/security-centre';
import { signOut } from '@/lib/local/auth';
import { pickRole } from '@/lib/theme';
import { useFlow } from '@/lib/flow';
import { auditorCsv, listAuditorAudit, verifyAuditChain, type ChainCheck } from '@/services/security-service';
import { KIND_LABEL, listAuditorBlocks, listAuditorSealed, verifyCommitmentOnLedger, verifyLedger, type AuditorBlock, type CommitmentCheck, type SealedVendorState } from '@/services/blockchain-service';
import { AI_FEATURES, listAuditorAiRecords, verifyAiRecord } from '@/services/llm-service';

/**
 * Ledger auditor workspace. Read-only by design: it shows only hashes, block numbers, times and
 * pseudonymous IDs across all businesses, and has no approve, reject, edit or delete actions.
 */
export const AUDITOR_SECTIONS = ['ledger', 'chain', 'audit', 'commitments', 'ai', 'sealed'] as const;
export type AuditorSection = typeof AUDITOR_SECTIONS[number];
const NAV: { key: AuditorSection; label: string; Icon: ComponentType<{ className?: string }> }[] = [
  { key: 'ledger', label: 'Ledger explorer', Icon: Blocks },
  { key: 'chain', label: 'Chain check', Icon: Link2 },
  { key: 'audit', label: 'Audit log', Icon: ScrollText },
  { key: 'commitments', label: 'Price commitments', Icon: FileLock2 },
  { key: 'ai', label: 'AI decision records', Icon: BrainCircuit },
  { key: 'sealed', label: 'Sealed quote records', Icon: Gavel },
];
export const AUDIT_SCOPE = 'Audit scope: all businesses, hashes only';
const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function AuditorWorkspace({ section }: { section: AuditorSection }) {
  const navigate = useNavigate();
  const logout = () => { void signOut(); pickRole('auditor'); toast.success('You are logged out.'); void navigate({ to: '/login', search: { role: 'auditor' } }); };
  const active = NAV.find(n => n.key === section) ?? NAV[0]!;
  const tab = (n: typeof NAV[number], compact: boolean) => <Link key={n.key} to="/auditor" search={{ section: n.key }} aria-current={n.key === section ? 'page' : undefined}
    className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${n.key === section ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-secondary hover:text-foreground'} ${compact ? '' : 'w-full'}`}><n.Icon className="h-4 w-4" />{n.label}</Link>;
  return <div className="flex min-h-dvh flex-col bg-role-wash lg:flex-row">
    <aside className="hidden w-64 shrink-0 flex-col gap-1 border-r border-border bg-sidebar p-4 lg:flex" aria-label="Auditor sections">
      <p className="mb-3 flex items-center gap-2 font-display text-xl"><ScanSearch className="h-5 w-5 text-primary" />Storeverse</p>
      <span className="role-badge mb-4 self-start">Ledger auditor</span>
      <nav className="flex flex-col gap-1">{NAV.map(n => tab(n, false))}</nav>
    </aside>
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="sticky top-0 z-30 border-b border-border bg-background/85 pt-[var(--safe-top)] backdrop-blur-xl">
        <div className="flex flex-wrap items-center gap-2 px-[var(--page-pad)] py-3">
          <span className="font-semibold lg:hidden">Ledger auditor</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-secondary px-3 py-1 text-xs font-semibold text-secondary-foreground" data-testid="audit-scope"><ShieldCheck className="h-3.5 w-3.5" />{AUDIT_SCOPE}</span>
          <ToneChip tone="muted">Read-only</ToneChip>
          <Button variant="ghost" size="sm" className="ml-auto" onClick={logout}><LogOut />Log out</Button>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-[var(--page-pad)] pb-2 lg:hidden" aria-label="Auditor sections">{NAV.map(n => tab(n, true))}</nav>
      </header>
      <main id="main-content" tabIndex={-1} className="@container mx-auto w-full max-w-6xl flex-1 space-y-4 page-pad focus:outline-none">
        <div className="flex flex-wrap items-center gap-2"><h1 className="text-2xl font-extrabold tracking-tight">{active.label}</h1></div>
        {section === 'ledger' && <><LedgerPage /><ReviewPanel /></>}
        {section === 'chain' && <ChainPage />}
        {section === 'audit' && <AuditPage />}
        {section === 'commitments' && <CommitmentsPage />}
        {section === 'ai' && <AiPage />}
        {section === 'sealed' && <SealedPage />}
      </main>
    </div>
    <SessionTimeout role="auditor" />
  </div>;
}

const Card = ({ children }: { children: ReactNode }) => <section className="rounded-xl border border-border bg-card p-4 sm:p-5">{children}</section>;
const Loading = () => <div className="space-y-2">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-10" />)}</div>;
const Empty = ({ children }: { children: ReactNode }) => <p className="py-8 text-center text-sm text-muted-foreground">{children}</p>;

function LedgerPage() {
  const [q, setQ] = useState('');
  const list = useSvc(['auditor-blocks', q], () => listAuditorBlocks(q));
  return <Card>
    <div className="mb-3 flex flex-wrap items-center gap-2"><p className="text-sm text-muted-foreground">Every block across all businesses. References are pseudonymous; no names or prices are on the ledger.</p>
      <input className="input-premium ml-auto w-full py-2 sm:w-64" placeholder="Block, hash or acct-…" value={q} onChange={e => setQ(e.target.value)} aria-label="Search ledger" /></div>
    {list.isPending ? <Loading /> : list.isError ? <LoadError onRetry={() => void list.refetch()} what="the ledger" /> : list.data.length === 0 ? <Empty>{q ? 'No blocks match.' : 'No blocks yet.'}</Empty> :
      <StackTable><table className="w-full min-w-[640px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="py-2">Block</th><th>Event</th><th>Reference</th><th>Tx hash</th><th>Block hash</th><th>Time</th></tr></thead>
        <tbody>{list.data.map(b => <tr key={b.number} className="border-t border-border"><td className="py-2 font-mono">#{b.number}</td><td>{KIND_LABEL[b.kind]}</td><td className="font-mono text-xs">{b.ref}</td><td><CopyHash hash={b.tx_hash} label="transaction hash" /></td><td><CopyHash hash={b.hash} label="block hash" /></td><td className="text-xs text-muted-foreground">{when(b.at)}</td></tr>)}</tbody></table></StackTable>}
  </Card>;
}

function ChainPage() {
  const audit = useFlow<ChainCheck>();
  const ledger = useFlow<{ ok: true; count: number } | { ok: false; broken_at: number }>();
  const [pct, setPct] = useState(0), [lpct, setLpct] = useState(0);
  const run = (tamperTest = false) => { setPct(0); setLpct(0); void audit.run(() => verifyAuditChain(setPct, { tamperTest })); void ledger.run(() => verifyLedger(setLpct, { tamperTest })); };
  const a = audit.state.data, l = ledger.state.data;
  return <Card>
    <p className="text-sm text-muted-foreground">Recomputes every SHA-256 hash in the audit log and the ledger and checks each one points at the one before it.</p>
    <div className="my-4 flex flex-wrap items-center gap-2">
      <Button onClick={() => run()} disabled={audit.state.status === 'loading' || ledger.state.status === 'loading'}>{audit.state.status === 'loading' ? <Loader2 className="animate-spin" /> : <ShieldCheck />}Verify chain</Button>
      <Button variant="ghost" size="sm" className="ml-auto" onClick={() => run(true)} disabled={audit.state.status === 'loading' || ledger.state.status === 'loading'} title="Changes one entry in a copy of each chain to show that the check catches it">Run tamper test</Button>
    </div>
    {audit.state.status === 'loading' && <div className="mb-3 space-y-1"><Progress value={pct} aria-label="Verifying audit log" /><p className="text-xs text-muted-foreground">Audit log… {pct}%</p></div>}
    {ledger.state.status === 'loading' && <div className="mb-3 space-y-1"><Progress value={lpct} aria-label="Verifying ledger" /><p className="text-xs text-muted-foreground">Ledger… {lpct}%</p></div>}
    {audit.state.status === 'success' && a && (a.ok
      ? <div role="status" className="mb-3 flex items-center gap-2 rounded-lg border border-success/40 bg-success/10 p-3 text-sm"><CheckCircle2 className="h-5 w-5 text-success" /><b>Audit log verified</b> — all {a.count} entries link correctly.</div>
      : <div role="alert" className="mb-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm"><p className="flex items-center gap-2 font-semibold"><ShieldAlert className="h-5 w-5 text-destructive" />Tamper alert</p><p className="mt-1">Audit entry #{a.broken_at} does not match its recorded hash. Every entry after it can no longer be trusted.</p></div>)}
    {ledger.state.status === 'success' && l && (l.ok
      ? <div role="status" className="mb-3 flex items-center gap-2 rounded-lg border border-success/40 bg-success/10 p-3 text-sm"><CheckCircle2 className="h-5 w-5 text-success" /><b>Ledger verified</b> — all {l.count} blocks link correctly.</div>
      : <div role="alert" className="mb-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm"><p className="flex items-center gap-2 font-semibold"><ShieldAlert className="h-5 w-5 text-destructive" />Tamper alert</p><p className="mt-1">Block #{l.broken_at} is the first broken block.</p></div>)}
    <FlowMessage state={audit.state} onRetry={() => run()} />
    <FlowMessage state={ledger.state} onRetry={() => run()} />
  </Card>;
}

function AuditPage(){ return <AuditReport/> }

function CommitmentRow({ b }: { b: AuditorBlock }) {
  const check = useFlow<CommitmentCheck>();
  const r = check.state.data;
  return <tr className="border-t border-border"><td className="py-2 font-mono">#{b.number}</td><td className="font-mono text-xs">{b.ref}</td><td>{b.commitment && <CopyHash hash={b.commitment} label="commitment" />}</td><td className="text-xs text-muted-foreground">{when(b.at)}</td>
    <td className="text-right">{check.state.status === 'success' && r ? <ToneChip tone={r.ok ? 'good' : 'bad'}>{r.ok ? 'Hash intact' : 'Hash broken'}</ToneChip>
      : <Button size="sm" variant="outline" disabled={check.state.status === 'loading'} onClick={() => void check.run(() => verifyCommitmentOnLedger(b.number))}>{check.state.status === 'loading' && <Loader2 className="animate-spin" />}Verify hash</Button>}</td></tr>;
}
function CommitmentsPage() {
  const list = useSvc(['auditor-blocks', 'commitments'], () => listAuditorBlocks(''));
  const rows = list.data?.filter(b => b.kind === 'price_commitment') ?? [];
  return <Card>
    <p className="mb-3 text-sm text-muted-foreground">Each invoice puts SHA-256(request | vendor | salt | total) on the ledger. You can check the hash is intact; the price itself is never shown.</p>
    {list.isPending ? <Loading /> : list.isError ? <LoadError onRetry={() => void list.refetch()} what="price commitments" /> : rows.length === 0 ? <Empty>No price commitments yet. They appear when vendors send invoices.</Empty> :
      <StackTable><table className="w-full min-w-[560px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="py-2">Block</th><th>Invoice</th><th>Commitment</th><th>Time</th><th /></tr></thead><tbody>{rows.map(b => <CommitmentRow key={b.number} b={b} />)}</tbody></table></StackTable>}
  </Card>;
}

function AiRow({ r }: { r: Awaited<ReturnType<typeof listAuditorAiRecords>>[number] }) {
  const check = useFlow<{ ok: boolean; hash: string }>();
  const d = check.state.data;
  return <tr className="border-t border-border"><td className="py-2 font-mono">{r.seq}</td><td>{AI_FEATURES.find(f => f.key === r.feature)?.label ?? r.feature}</td><td className="capitalize">{r.decision}</td><td className="font-mono text-xs">{r.actor}</td>
    <td><CopyHash hash={r.input_hash} label="input hash" /></td><td><CopyHash hash={r.output_hash} label="output hash" /></td><td><CopyHash hash={r.prev_hash} label="previous hash" /></td>
    <td className="text-right">{check.state.status === 'success' && d ? <ToneChip tone={d.ok ? 'good' : 'bad'}>{d.ok ? 'Verified' : 'Does not match'}</ToneChip>
      : <Button size="sm" variant="outline" disabled={check.state.status === 'loading'} onClick={() => void check.run(() => verifyAiRecord(r.id))}>Verify</Button>}</td></tr>;
}
function AiPage() {
  const list = useSvc(['auditor-ai'], listAuditorAiRecords);
  return <Card>
    <p className="mb-3 text-sm text-muted-foreground">Every approve, edit or reject on an AI suggestion, chained by hash.</p>
    {list.isPending ? <Loading /> : list.isError ? <LoadError onRetry={() => void list.refetch()} what="AI decision records" /> : list.data.length === 0 ? <Empty>No AI decisions recorded yet.</Empty> :
      <StackTable><table className="w-full min-w-[760px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="py-2">#</th><th>Feature</th><th>Decision</th><th>Actor</th><th>Input</th><th>Output</th><th>Previous</th><th /></tr></thead><tbody>{list.data.map(r => <AiRow key={r.id} r={r} />)}</tbody></table></StackTable>}
  </Card>;
}

export const SEALED_LABEL: Record<SealedVendorState, { label: string; tone: 'good' | 'warn' | 'bad' | 'info' | 'muted' }> = {
  committing: { label: 'Committing', tone: 'info' }, waiting: { label: 'Committed · waiting', tone: 'info' }, reveal_open: { label: 'Reveal open', tone: 'warn' },
  revealed: { label: 'Verified', tone: 'good' }, mismatch: { label: 'Does not match', tone: 'bad' }, missed: { label: 'Missed deadline', tone: 'bad' },
};
function SealedPage() {
  const list = useSvc(['auditor-sealed'], listAuditorSealed);
  return <Card>
    <p className="mb-3 text-sm text-muted-foreground">Commitments from sealed-quote requests. Prices are never shown here.</p>
    {list.isPending ? <Loading /> : list.isError ? <LoadError onRetry={() => void list.refetch()} what="sealed quote records" /> : list.data.length === 0 ? <Empty>No sealed quotes yet.</Empty> :
      <StackTable><table className="w-full min-w-[560px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="py-2">Request</th><th>Vendor</th><th>Commitment</th><th>Committed</th><th>State</th></tr></thead>
        <tbody>{list.data.map(r => <tr key={r.commitment} className="border-t border-border"><td className="py-2 font-mono text-xs">{r.request}</td><td className="font-mono text-xs">{r.vendor}</td><td><CopyHash hash={r.commitment} label="commitment" /></td><td className="text-xs text-muted-foreground">{when(r.committed_at)}</td><td><ToneChip tone={SEALED_LABEL[r.state].tone}>{SEALED_LABEL[r.state].label}</ToneChip></td></tr>)}</tbody></table></StackTable>}
  </Card>;
}
