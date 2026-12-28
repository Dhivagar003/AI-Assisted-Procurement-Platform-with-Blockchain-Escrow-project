import { useMemo, useState, type ReactNode } from 'react';
import { Activity, AlertTriangle, BadgeCheck, Blocks, CheckCircle2, Clock, Download, FileSearch, Gavel, Loader2, ScrollText, ShieldAlert, ShieldCheck, TrendingDown, TrendingUp, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Progress } from '@/components/ui/progress';
import { StackTable } from '@/components/portal/stack-table';
import { useFlow } from '@/lib/flow';
import {
  AUTO_RULES, auditCsv, getSystemHealth, listAuditLog, listAutoAlerts, listTrustChanges, listTrustScores, listVerificationFeed, verifyAuditChain,
  type AutoAlert, type ChainCheck, type VerificationEvent,
} from '@/services/security-service';
import { listBlocks, listDisputes, type EscrowState } from '@/services/blockchain-service';
import { CopyHash, FlowMessage, LoadError, ScoreBar, ToneChip, useSvc, type Tone } from '@/components/trust/kit';
import { LedgerExplorer } from '@/components/ledger/ledger';
import { download } from '@/components/security/security-centre';

const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export function AdminTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-fluid-title font-extrabold tracking-tight">{title}</h1><p className="mt-1 text-sm text-muted-foreground">{subtitle}</p></div><div className="flex items-center gap-2"><ToneChip tone="muted">Read-only</ToneChip></div></div>;
}
const Card = ({ title, children, action }: { title: ReactNode; children: ReactNode; action?: ReactNode }) =>
  <section className="min-w-0 rounded-xl border border-border bg-card p-4 sm:p-5"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{title}</h2>{action}</div>{children}</section>;
const Tile = ({ label, value, hint, Icon }: { label: string; value: ReactNode; hint?: string | undefined; Icon: typeof Activity }) =>
  <div className="rounded-xl border border-border bg-card p-4"><div className="flex items-center justify-between text-sm text-muted-foreground"><span>{label}</span><Icon className="h-4 w-4 text-primary" /></div><p className="mt-2 text-2xl font-extrabold tabular-nums">{value}</p>{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>;
const Rows = ({ n = 4 }: { n?: number }) => <div className="space-y-2">{Array.from({ length: n }, (_, i) => <Skeleton key={i} className="h-12" />)}</div>;
const Nothing = ({ children }: { children: ReactNode }) => <p className="py-8 text-center text-sm text-muted-foreground">{children}</p>;

const RESULT: Record<VerificationEvent['result'], { tone: Tone; label: string; Icon: typeof CheckCircle2 }> = { pass: { tone: 'good', label: 'Passed', Icon: CheckCircle2 }, review: { tone: 'warn', label: 'Waiting', Icon: Clock }, fail: { tone: 'bad', label: 'Failed', Icon: XCircle } };
const SEV: Record<AutoAlert['severity'], Tone> = { high: 'bad', medium: 'warn', low: 'info' };

// ---------------- Overview ----------------
export function AdminOverview() {
  const health = useSvc(['admin-health'], getSystemHealth);
  const feed = useSvc(['admin-feed'], listVerificationFeed);
  const alerts = useSvc(['admin-alerts'], listAutoAlerts);
  const disputes = useSvc(['admin-disputes'], listDisputes);
  const blocks = useSvc(['blocks', ''], () => listBlocks(''));
  const trust = useSvc(['admin-trust-changes'], listTrustChanges);
  const count = (r: VerificationEvent['result']) => feed.data?.filter(x => x.result === r).length ?? 0;
  return <div className="space-y-4">
    <AdminTitle title="Automated admin" subtitle="There is no human admin. Checks, scores, alerts and dispute reviews run by fixed rules, and every step is logged. You see the items about your own account." />
    {health.isError ? <LoadError onRetry={() => void health.refetch()} what="system health" /> : <div className="grid-tiles">
      <Tile label="Database response" value={health.data ? `${health.data.db_ms} ms` : '…'} hint="Measured just now" Icon={Activity} />
      <Tile label="Audit entries" value={health.data?.audit_entries ?? '…'} hint={health.data ? `${health.data.open_jobs} deliveries in progress` : undefined} Icon={Clock} />
      <Tile label="Checks waiting" value={feed.data ? count('review') : '…'} hint={feed.data ? `${count('pass')} passed · ${count('fail')} failed` : undefined} Icon={BadgeCheck} />
      <Tile label="Open alerts" value={alerts.data ? alerts.data.filter(a => a.status === 'open').length : '…'} hint={alerts.data ? `${alerts.data.length} in total` : undefined} Icon={ShieldAlert} />
      <Tile label="Disputes in review" value={disputes.data ? disputes.data.filter(d => d.state === 'disputed').length : '…'} hint={disputes.data ? `${disputes.data.filter(d => d.state === 'refunded' || d.state === 'released').length} decided` : undefined} Icon={Gavel} />
      <Tile label="Ledger blocks" value={blocks.data?.length ?? '…'} hint={trust.data ? `${trust.data.length} trust score changes` : undefined} Icon={Blocks} />
    </div>}
    <div className="grid gap-4 @3xl:grid-cols-2">
      <Card title="Services">{health.isPending ? <Rows n={4} /> : health.data ? <ul className="divide-y divide-border">{health.data.services.map(s => <li key={s.name} className="flex items-center justify-between gap-2 py-2 text-sm"><span className="font-medium">{s.name}{s.detail && <span className="block text-xs font-normal text-muted-foreground">{s.detail}</span>}</span><span className="flex gap-2"><ToneChip tone="muted">{s.mode}</ToneChip><ToneChip tone={s.status === 'Healthy' ? 'good' : 'warn'}>{s.status}</ToneChip></span></li>)}</ul> : null}
        <p className="mt-2 text-xs text-muted-foreground">Live means a connected service; Rules means the built-in models over your own data.</p></Card>
      <Card title="Latest automatic actions">{alerts.isPending ? <Rows /> : alerts.isError ? <LoadError onRetry={() => void alerts.refetch()} what="alerts" /> : alerts.data.length === 0 ? <Nothing>Nothing needed action yet.</Nothing> :
        <ul className="space-y-2">{alerts.data.slice(0, 5).map(a => <li key={`${a.owner}-${a.id}`} className="rounded-lg border border-border p-3 text-sm"><p className="flex flex-wrap items-center gap-2"><b>{a.title}</b><ToneChip tone={SEV[a.severity]}>{a.severity}</ToneChip></p><p className="mt-1 text-xs text-muted-foreground">{a.owner_role} · {a.owner} · {when(a.at)}</p><p className="mt-1 flex items-center gap-1.5 text-xs"><ShieldCheck className="h-3.5 w-3.5 text-primary" />{a.action_taken}</p></li>)}</ul>}</Card>
    </div>
  </div>;
}

// ---------------- Verification feed ----------------
export function AdminVerification() {
  const q = useSvc(['admin-feed'], listVerificationFeed);
  const [kind, setKind] = useState(''), [result, setResult] = useState('');
  const rows = (q.data ?? []).filter(r => (!kind || r.kind === kind) && (!result || r.result === result));
  return <div className="space-y-4">
    <AdminTitle title="Automatic verification feed" subtitle="Your business details or partner documents are checked automatically. Nobody approves or rejects by hand." />
    <Card title="Checks" action={<div className="flex flex-wrap gap-2">
      <select className="input-premium w-auto py-1.5 text-sm" value={kind} onChange={e => setKind(e.target.value)} aria-label="Account type"><option value="">All accounts</option><option>Vendor</option><option>Delivery Partner</option></select>
      <select className="input-premium w-auto py-1.5 text-sm" value={result} onChange={e => setResult(e.target.value)} aria-label="Result"><option value="">All results</option><option value="pass">Passed</option><option value="review">Waiting</option><option value="fail">Failed</option></select></div>}>
      {q.isPending ? <Rows /> : q.isError ? <LoadError onRetry={() => void q.refetch()} what="the verification feed" /> : rows.length === 0 ? <Nothing>No checks for your account. Vendors and delivery partners see their automatic checks here.</Nothing> :
        <StackTable><table className="w-full min-w-[640px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="py-2">Account</th><th>Check</th><th>Result</th><th>Why</th><th>When</th></tr></thead>
          <tbody>{rows.map(r => { const R = RESULT[r.result]; return <tr key={r.id} className="border-t border-border"><td className="py-2"><b className="font-medium">{r.subject}</b><span className="block text-xs text-muted-foreground">{r.kind}</span></td><td>{r.check}</td><td><ToneChip tone={R.tone}><R.Icon className="h-3 w-3" />{R.label}</ToneChip></td><td className="text-xs text-muted-foreground">{r.reason}</td><td className="text-xs text-muted-foreground">{when(r.at)}</td></tr>; })}</tbody></table></StackTable>}
    </Card>
  </div>;
}

// ---------------- Trust score changes ----------------
export function AdminTrust() {
  const scores = useSvc(['admin-trust-scores'], listTrustScores);
  const changes = useSvc(['admin-trust-changes'], listTrustChanges);
  return <div className="space-y-4">
    <AdminTitle title="Trust score changes" subtitle="Scores move automatically with documents, orders, ratings, response time and cancellations." />
    <div className="grid gap-4 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <Card title="Current scores">{scores.isPending ? <Rows /> : scores.isError ? <LoadError onRetry={() => void scores.refetch()} what="trust scores" /> : scores.data.length === 0 ? <Nothing>No vendors or delivery partners yet.</Nothing> :
        <ul className="space-y-3">{scores.data.map(s => <li key={s.subject_id} className="text-sm"><div className="mb-1 flex items-center justify-between gap-2"><span className="min-w-0 truncate"><b>{s.name}</b> <span className="text-xs text-muted-foreground">· {s.kind === 'vendor' ? 'Vendor' : 'Delivery Partner'}</span></span><b className="tabular-nums">{s.score}</b></div><ScoreBar value={s.score} />
          <p className="mt-1 text-xs text-muted-foreground">{s.factors.map(f => `${f.label} ${f.score}`).join(' · ')}</p></li>)}</ul>}</Card>
      <Card title="Recent changes">{changes.isPending ? <Rows /> : changes.isError ? <LoadError onRetry={() => void changes.refetch()} what="trust changes" /> : changes.data.length === 0 ? <Nothing>No changes yet. Scores move when orders are delivered, rated or rejected and when partners finish or decline jobs.</Nothing> :
        <ul className="divide-y divide-border">{changes.data.map(c => <li key={c.id} className="flex items-center gap-3 py-2.5 text-sm">{c.delta >= 0 ? <TrendingUp className="h-4 w-4 shrink-0 text-success" /> : <TrendingDown className="h-4 w-4 shrink-0 text-destructive" />}<span className="min-w-0 flex-1"><b>{c.subject}</b> <span className="text-xs text-muted-foreground">· {c.kind}</span><span className="block text-xs text-muted-foreground">{c.reason} · {when(c.at)}</span></span><ToneChip tone={c.delta >= 0 ? 'good' : 'bad'}>{c.delta > 0 ? `+${c.delta}` : c.delta}</ToneChip></li>)}</ul>}</Card>
    </div>
  </div>;
}

// ---------------- Automatic alerts ----------------
export function AdminAlerts() {
  const q = useSvc(['admin-alerts'], listAutoAlerts);
  const [sev, setSev] = useState('');
  const rows = (q.data ?? []).filter(a => !sev || a.severity === sev);
  return <div className="space-y-4">
    <AdminTitle title="Automatic alerts" subtitle="Unusual invoices, duplicates, odd locations and sign-ins — and what the system did about each one." />
    <Card title="Alerts" action={<select className="input-premium w-auto py-1.5 text-sm" value={sev} onChange={e => setSev(e.target.value)} aria-label="Severity"><option value="">All severities</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select>}>
      {q.isPending ? <Rows /> : q.isError ? <LoadError onRetry={() => void q.refetch()} what="alerts" /> : rows.length === 0 ? <Nothing>No alerts. Nothing unusual has been found.</Nothing> :
        <StackTable><table className="w-full min-w-[720px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="py-2">Alert</th><th>Raised for</th><th>Severity</th><th>Owner's choice</th><th>Action taken automatically</th><th>When</th></tr></thead>
          <tbody>{rows.map(a => <tr key={`${a.owner}-${a.id}`} className="border-t border-border align-top"><td className="py-2"><b className="font-medium">{a.title}</b><span className="block text-xs text-muted-foreground">{a.explanation}</span></td><td className="text-xs">{a.owner}<span className="block text-muted-foreground">{a.owner_role}</span></td><td><ToneChip tone={SEV[a.severity]}>{a.severity}</ToneChip></td><td><ToneChip tone="muted">{a.status}</ToneChip></td><td className="text-xs"><span className="inline-flex items-start gap-1.5"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />{a.action_taken}</span></td><td className="text-xs text-muted-foreground">{when(a.at)}</td></tr>)}</tbody></table></StackTable>}
    </Card>
  </div>;
}

// ---------------- Disputes ----------------
const DSTATE: Partial<Record<EscrowState, { label: string; tone: Tone }>> = { disputed: { label: 'Automated review', tone: 'warn' }, refunded: { label: 'Refunded', tone: 'good' }, released: { label: 'Released to vendor', tone: 'good' } };
export function AdminDisputes() {
  const q = useSvc(['admin-disputes'], listDisputes);
  return <div className="space-y-4">
    <AdminTitle title="Dispute handling" subtitle="Disputes you are part of. Funds stay held for 24 hours, then the delivery record decides: refund if the delivery code was never accepted, otherwise release." />
    {q.isPending ? <Rows n={3} /> : q.isError ? <LoadError onRetry={() => void q.refetch()} what="disputes" /> : q.data.length === 0 ? <Card title="Disputes"><Nothing>No disputes. They appear when a manager raises one on a held payment.</Nothing></Card> :
      <div className="grid gap-3 @3xl:grid-cols-2">{q.data.map(d => { const st = DSTATE[d.state] ?? { label: d.state, tone: 'muted' as Tone }; return <Card key={d.invoice_id} title={<span className="flex flex-wrap items-center gap-2"><FileSearch className="h-4 w-4 text-primary" />{d.item}</span>} action={<ToneChip tone={st.tone}>{st.label}</ToneChip>}>
        <p className="text-sm">{inr(d.amount)} · raised {when(d.raised_at)}</p>{d.reason && <p className="mt-1 rounded-md bg-muted p-2 text-xs">“{d.reason}”</p>}
        <ol className="mt-3 space-y-1.5">{d.steps.map(s => <li key={s.label} className="flex items-center gap-2 text-sm">{s.done ? <CheckCircle2 className="h-4 w-4 text-success" /> : <Clock className="h-4 w-4 text-muted-foreground" />}<span className={s.done ? '' : 'text-muted-foreground'}>{s.label}</span></li>)}</ol>
      </Card>; })}</div>}
  </div>;
}

// ---------------- Audit log and ledger ----------------
export function AdminAudit() {
  const [q, setQ] = useState('');
  const [page,go]=useState(0);
  const list = useSvc(['admin-audit', q], () => listAuditLog({ q: q || undefined }));
  const check = useFlow<ChainCheck>();
  const [pct, setPct] = useState(0);
  const run = () => { setPct(0); void check.run(() => verifyAuditChain(setPct)); };
  const res = check.state.data;
  const shown = useMemo(() => (list.data?.entries ?? []).slice(page*100, (page+1)*100), [list.data,page]);
  return <div className="space-y-4">
    <AdminTitle title="Audit log and ledger" subtitle="Your actions in the shared hash-chained log (the check covers every account), plus the ledger of approved invoices, payment holds and deliveries." />
    <Card title={<span className="flex items-center gap-2"><ScrollText className="h-4 w-4 text-primary" />Audit log</span>} action={<div className="flex flex-wrap gap-2">
      <Button size="sm" onClick={run} disabled={check.state.status === 'loading'}>{check.state.status === 'loading' ? <Loader2 className="animate-spin" /> : <ShieldCheck />}Verify chain</Button>
      <Button size="sm" variant="outline" disabled={!list.data?.entries.length} onClick={() => download('audit-log.csv', auditCsv(list.data!.entries), 'text/csv')}><Download />Export CSV</Button></div>}>
      <input className="input-premium mb-3 py-2" placeholder="Search actions and details" value={q} onChange={e => {go(0); setQ(e.target.value)}} aria-label="Search audit log" />
      {check.state.status === 'loading' && <div className="mb-3 space-y-1"><Progress value={pct} aria-label="Verifying chain" /><p className="text-xs text-muted-foreground">Checking every link… {pct}%</p></div>}
      {check.state.status === 'success' && res && (res.ok ? <p role="status" className="mb-3 flex items-center gap-2 rounded-lg border border-success/40 bg-success/10 p-3 text-sm"><CheckCircle2 className="h-5 w-5 text-success" /><b>Chain verified</b> — all {res.count} entries link correctly.</p>
        : <p role="alert" className="mb-3 flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm"><AlertTriangle className="h-5 w-5 text-destructive" />Entry #{res.broken_at} does not match its hash.</p>)}
      <FlowMessage state={check.state} onRetry={run} />
      {list.isPending ? <Rows /> : list.isError ? <LoadError onRetry={() => void list.refetch()} what="the audit log" /> : shown.length === 0 ? <Nothing>No entries yet.</Nothing> :
        <StackTable><table className="w-full min-w-[720px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="py-2">#</th><th>Action</th><th>Who</th><th>Hash</th><th>When</th></tr></thead>
          <tbody>{shown.map(e => <tr key={e.id} className="border-t border-border align-top"><td className="py-2 font-mono text-xs">{e.seq}</td><td><b className="font-medium">{e.action}</b><span className="block text-xs text-muted-foreground">{e.detail}</span></td><td className="text-xs">{e.who}<span className="block capitalize text-muted-foreground">{e.role}</span></td><td><CopyHash hash={e.hash} /></td><td className="text-xs text-muted-foreground">{when(e.at)}</td></tr>)}</tbody></table></StackTable>}
      {(list.data?.entries.length ?? 0) > shown.length && <p className="mt-2 text-xs text-muted-foreground"><Button size="sm" disabled={!page} onClick={()=>go(page-1)}>Previous</Button> {page+1} / {Math.ceil(list.data!.entries.length/100)} <Button size="sm" disabled={(page+1)*100>=list.data!.entries.length} onClick={()=>go(page+1)}>Next</Button></p>}
    </Card>
    <LedgerExplorer readOnly />
  </div>;
}

// ---------------- Rules ----------------
export function AdminRules() {
  const areas = [...new Set(AUTO_RULES.map(r => r.area))];
  return <div className="space-y-4">
    <AdminTitle title="Rules" subtitle="The rules the automated admin follows. They are the same for every account and cannot be overridden by hand." />
    <div className="grid gap-4 @3xl:grid-cols-2">{areas.map(a => <Card key={a} title={a}><ul className="space-y-3">{AUTO_RULES.filter(r => r.area === a).map(r => <li key={r.id} className="text-sm"><p className="font-semibold">{r.title}</p><p className="text-muted-foreground">{r.rule}</p></li>)}</ul></Card>)}</div>
  </div>;
}
