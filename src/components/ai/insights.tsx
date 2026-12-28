import { useState, type ReactNode } from 'react';
import { StackTable } from '@/components/portal/stack-table';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Copy, Gauge, Loader2, MapPin, Minus, Radar, ShieldAlert, TrendingDown, TrendingUp, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Link } from '@tanstack/react-router';
import { useFlow } from '@/lib/flow';
import { getDemandForecast, getFairPrice, getDeliveryEstimate, getManagerInsights, type FairPrice, type ForecastRow } from '@/services/ai-ml-service';
import { decideAnomaly, listAnomalies, type Anomaly } from '@/services/security-service';
import { AI_FEATURES, getAiSettings, getAiStatus, listAiActivity, saveAiSettings, verifyAiRecord, type AiActivity, type AiSettings } from '@/services/llm-service';
import { CopyHash, FlowMessage, LoadError, ScoreBar, ToneChip, useSvc, type Tone } from '@/components/trust/kit';

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const Card = ({ title, children }: { title: string; children: React.ReactNode }) =>
  <section className="rounded-xl border border-border bg-card p-4 sm:p-5"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{title}</h2></div>{children}</section>;

/** Manager analytics: spend by category, vendor performance, savings vs expected price (Group A). */
export function ManagerAnalytics({ managerId }: { managerId: string }) {
  const q = useSvc(['insights', managerId], () => getManagerInsights(managerId));
  if (q.isPending) return <div className="grid gap-4 @2xl:grid-cols-3"><Skeleton className="h-40" /><Skeleton className="h-40 @2xl:col-span-2" /><Skeleton className="h-48 @2xl:col-span-3" /></div>;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} what="analytics" />;
  const d = q.data, max = Math.max(1, ...d.spend_by_category.map(c => c.value));
  if (!d.savings.invoices) return <Card title="Analytics"><p className="py-6 text-center text-sm text-muted-foreground">No approved invoices yet. Analytics appear after your first approved invoice.</p></Card>;
  return <div className="grid gap-4 @2xl:grid-cols-3">
    <Card title="Savings vs expected"><p className={`text-3xl font-extrabold ${d.savings.saved >= 0 ? 'text-success' : 'text-destructive'}`}>{d.savings.saved >= 0 ? '' : '−'}{inr(Math.abs(d.savings.saved))}</p><p className="text-sm text-muted-foreground">Paid {inr(d.savings.actual)} vs expected {inr(d.savings.expected)} across {d.savings.invoices} invoices.</p></Card>
    <div className="@2xl:col-span-2"><Card title="Spend by category"><ul className="space-y-2">{d.spend_by_category.map(c => <li key={c.name} className="text-sm"><div className="flex justify-between gap-2"><span className="truncate">{c.name}</span><b>{inr(c.value)}</b></div><div className="mt-1 h-2 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${(c.value / max) * 100}%` }} /></div></li>)}</ul></Card></div>
    <div className="@2xl:col-span-3"><Card title="Vendor performance"><StackTable><table className="w-full min-w-[520px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="py-1">Vendor</th><th>Orders</th><th>Spend</th><th>Rating</th><th>On time</th><th>Avg reply</th></tr></thead>
      <tbody>{d.vendors.map(v => <tr key={v.id} className="border-t border-border"><td className="py-2 font-medium">{v.name}</td><td>{v.orders}</td><td>{inr(v.spend)}</td><td>{v.rating ?? '—'}</td><td>{v.on_time ? `${v.on_time}%` : '—'}</td><td>{v.response_hours != null ? `${v.response_hours} h` : '—'}</td></tr>)}</tbody></table></StackTable></Card></div>
  </div>;
}

const KIND: Record<Anomaly['kind'], { label: string; Icon: typeof AlertTriangle }> = { odd_invoice: { label: 'Odd invoice', Icon: AlertTriangle }, duplicate_invoice: { label: 'Duplicate invoice', Icon: Copy }, suspicious_location: { label: 'Suspicious location', Icon: MapPin }, unusual_login: { label: 'Unusual login', Icon: UserX } };
const SEV: Record<Anomaly['severity'], Tone> = { high: 'bad', medium: 'warn', low: 'info' };

/** Anomaly alerts with Dismiss / Investigate, each recorded in the audit log (Group B). */
export function AnomalyAlerts({ managerId }: { managerId: string }) {
  const qc = useQueryClient();
  const q = useSvc(['anomalies', managerId], () => listAnomalies());
  const decide = useFlow<{ status: 'dismissed' | 'investigating' }>();
  const [kind, setKind] = useState(''), [status, setStatus] = useState('open');
  const [open, setOpen] = useState<Anomaly | null>(null), [note, setNote] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['svc'] });
  const doDecide = async (d: 'dismissed' | 'investigating') => { if (!open) return; const r = await decide.run(() => decideAnomaly(open.id, d, note)); if (r?.status === 'success') { toast.success(d === 'dismissed' ? 'Alert dismissed and recorded in the audit log.' : 'Marked for investigation and recorded in the audit log.'); setOpen(null); setNote(''); await refresh(); } };
  const rows = (q.data ?? []).filter(a => (!kind || a.kind === kind) && (status === 'all' || a.status === status));
  return <Card title="Anomaly alerts">
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <select className="input-premium w-auto py-1.5 text-sm" value={kind} onChange={e => setKind(e.target.value)} aria-label="Alert type"><option value="">All types</option>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
      <select className="input-premium w-auto py-1.5 text-sm" value={status} onChange={e => setStatus(e.target.value)} aria-label="Alert status"><option value="open">Open</option><option value="investigating">Investigating</option><option value="dismissed">Dismissed</option><option value="all">All</option></select>
      <Button size="sm" variant="outline" className="ml-auto" disabled={q.isFetching} onClick={() => void q.refetch()}>{q.isFetching ? <Loader2 className="animate-spin" /> : <Radar />}Scan again</Button>
    </div>
    {q.isPending ? <div className="space-y-2">{[0, 1, 2].map(i => <Skeleton key={i} className="h-16" />)}</div> : q.isError ? <LoadError onRetry={() => void q.refetch()} what="alerts" /> : rows.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No alerts here. Nothing unusual was found.</p> :
      <ul className="space-y-2">{rows.map(a => { const K = KIND[a.kind]; return <li key={a.id}><button type="button" onClick={() => { setOpen(a); decide.reset(); }} className="flex w-full items-start gap-3 rounded-lg border border-border p-3 text-left hover:border-primary">
        <K.Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2"><b className="text-sm">{a.title}</b><ToneChip tone={SEV[a.severity]}>{a.severity}</ToneChip>{a.status !== 'open' && <ToneChip tone="muted">{a.status}</ToneChip>}</span><span className="mt-0.5 block text-xs text-muted-foreground">{K.label} · {when(a.at)}</span><span className="mt-1 block text-sm text-muted-foreground">{a.explanation}</span></span></button></li>; })}</ul>}
    <Sheet open={!!open} onOpenChange={o => { if (!o) setOpen(null); }}><SheetContent className="w-full overflow-y-auto sm:max-w-md">{open && <><SheetHeader><SheetTitle className="flex items-center gap-2"><ShieldAlert className="h-5 w-5 text-primary" />{open.title}</SheetTitle><SheetDescription>{KIND[open.kind].label} · severity {open.severity} · {when(open.at)}</SheetDescription></SheetHeader>
      <div className="space-y-3 px-4 text-sm"><p>{open.explanation}</p>{open.note && <p className="rounded-md bg-muted p-2 text-xs">Earlier note: {open.note}</p>}
        <label className="block"><span className="mb-1 block font-medium">Note (optional)</span><textarea className="input-premium min-h-20 py-2" value={note} onChange={e => setNote(e.target.value)} /></label>
        <FlowMessage state={decide.state} />
        <div className="flex flex-wrap gap-2"><Button disabled={decide.state.status === 'loading'} onClick={() => void doDecide('investigating')}>Investigate</Button><Button variant="outline" disabled={decide.state.status === 'loading'} onClick={() => void doDecide('dismissed')}>Dismiss</Button></div>
        <p className="text-xs text-muted-foreground">Your choice is written to the audit log.</p></div></>}</SheetContent></Sheet>
  </Card>;
}

const POS: Record<FairPrice['position'], { label: string; tone: Tone }> = { below: { label: 'Below expected', tone: 'info' }, near: { label: 'Fair price', tone: 'good' }, above: { label: 'Above expected', tone: 'bad' } };
/** Fair-price indicator with a range bar (Group A). */
export function FairPriceIndicator({ invoiceId }: { invoiceId: string }) {
  const q = useSvc(['fair', invoiceId], () => getFairPrice(invoiceId));
  if (q.isPending) return <Skeleton className="h-14" />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} what="the price check" />;
  if (!q.data) return null;
  const f = q.data, lo = Math.min(f.expected_min, f.actual) * 0.85, hi = Math.max(f.expected_max, f.actual) * 1.15, pct = (n: number) => ((n - lo) / (hi - lo)) * 100;
  return <div className="rounded-lg border border-border p-3 text-sm">
    <div className="flex flex-wrap items-center gap-2"><Gauge className="h-4 w-4 text-primary" /><b>Price check</b><ToneChip tone={POS[f.position].tone}>{POS[f.position].label}{f.position !== 'near' ? ` · ${f.pct_from_mid}%` : ''}</ToneChip></div>
    <div className="relative mt-3 h-2 rounded-full bg-muted" aria-label={`Expected ${inr(f.expected_min)} to ${inr(f.expected_max)}, invoiced ${inr(f.actual)}`} role="img">
      <div className="absolute h-full rounded-full bg-success/50" style={{ left: `${pct(f.expected_min)}%`, width: `${pct(f.expected_max) - pct(f.expected_min)}%` }} />
      <div className="absolute -top-1 h-4 w-1 rounded bg-foreground" style={{ left: `${pct(f.actual)}%` }} />
    </div>
    <p className="mt-2 text-xs text-muted-foreground">Invoiced {inr(f.actual)} · expected {inr(f.expected_min)}–{inr(f.expected_max)} ({f.basis})</p>
  </div>;
}

/** Is "AI route estimation" on for this account? Hidden while settings load, so the chip never flashes. */
export function useRouteEstimateOn() {
  const s = useSvc(['ai-settings'], getAiSettings);
  return s.data ? s.data.features.route_estimate : s.isError;
}

/** Delivery time estimate with confidence range (Group A). */
export function DeliveryEstimateChip({ jobId }: { jobId: string }) {
  const q = useSvc(['eta', jobId], () => getDeliveryEstimate(jobId));
  if (q.isPending) return <Skeleton className="h-6 w-40 rounded-full" />;
  if (q.isError || !q.data) return null;
  const e = q.data;
  return <span className="inline-flex flex-wrap items-center gap-1 text-xs" title={e.basis}><ToneChip tone={e.confidence >= 75 ? 'good' : e.confidence >= 50 ? 'warn' : 'bad'}>ETA {e.low}–{e.high} min</ToneChip><span className="text-muted-foreground">{e.confidence}% confident{e.distance_km != null ? ` · ${e.distance_km} km` : ''}</span></span>;
}

/** Tiny bar chart: 8 past weeks then 4 forecast weeks (lighter). */
function Spark({ history, forecast }: { history: number[]; forecast: number[] }) {
  const all = [...history, ...forecast], max = Math.max(1, ...all);
  return <svg viewBox={`0 0 ${all.length * 6} 24`} className="h-6 w-24" role="img" aria-label={`Last 8 weeks ${history.join(', ')}; next 4 weeks ${forecast.join(', ')}`}>
    {all.map((v, i) => <rect key={i} x={i * 6} y={24 - (v / max) * 22} width={4} height={Math.max(1, (v / max) * 22)} rx={1} className={i < history.length ? 'fill-primary' : 'fill-primary/35'} />)}
  </svg>;
}
const TREND: Record<ForecastRow['trend'], { label: string; Icon: typeof TrendingUp; tone: Tone }> = { up: { label: 'Rising', Icon: TrendingUp, tone: 'good' }, flat: { label: 'Steady', Icon: Minus, tone: 'muted' }, down: { label: 'Falling', Icon: TrendingDown, tone: 'warn' } };

/** Vendor demand forecast for each catalog item, with reorder suggestions (Group A). */
export function DemandForecast({ vendorId }: { vendorId: string }) {
  const q = useSvc(['forecast', vendorId], () => getDemandForecast(vendorId));
  const [all, setAll] = useState(false);
  if (q.isPending) return <Card title="Demand forecast"><div className="space-y-2">{[0, 1, 2].map(i => <Skeleton key={i} className="h-10" />)}</div></Card>;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} what="the demand forecast" />;
  const rows = q.data.filter(r => all || r.quantity > 0 || r.low_stock);
  return <Card title="Demand forecast">
    <p className="mb-3 text-sm text-muted-foreground">Expected orders for the next 4 weeks, worked out from past requests in your trade. Dark bars are past weeks, light bars the forecast.</p>
    {q.data.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No catalog items yet. Add items in My catalog to see a forecast.</p> : <>
      <StackTable><table className="w-full min-w-[620px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="py-1">Item</th><th>In stock</th><th>Weekly trend</th><th>Next 4 weeks</th><th>Trend</th><th>Suggested reorder</th></tr></thead>
        <tbody>{rows.slice(0, all ? undefined : 12).map(r => { const T = TREND[r.trend]; return <tr key={r.id} className="border-t border-border">
          <td className="py-2"><b className="font-medium">{r.item}</b><span className="block text-xs text-muted-foreground">{r.category}</span></td>
          <td>{r.quantity}{r.low_stock && <ToneChip tone="bad" className="ml-2">Low</ToneChip>}</td>
          <td><Spark history={r.history} forecast={r.forecast} /><small className="block text-muted-foreground">{r.method}</small></td>
          <td className="font-semibold">{r.next4}</td>
          <td><ToneChip tone={T.tone}><T.Icon className="h-3 w-3" />{T.label}</ToneChip></td>
          <td>{r.reorder > 0 ? <b>{r.reorder} more</b> : <span className="text-muted-foreground">Enough stock</span>}</td>
        </tr>; })}</tbody></table></StackTable>
      <Button size="sm" variant="ghost" className="mt-2" onClick={() => setAll(v => !v)}>{all ? 'Show stocked and low items only' : `Show all ${q.data.length} items`}</Button>
    </>}
  </Card>;
}

const DEC: Record<string, Tone> = { approved: 'good', edited: 'warn', rejected: 'bad' };
/** AI activity + settings pages for every role. */
export function AiActivityList({ auditLink }: { auditLink?: boolean | 'manager' | 'delivery' }) {
  const q = useSvc(['ai-activity'], listAiActivity);
  const audit = (id: string) => auditLink === 'delivery'
    ? <Link to="/delivery" search={{ section: 'security' }} hash={`audit-${id}`} className="text-xs text-primary underline">Audit entry</Link>
    : <Link to="/manager/security" hash={`audit-${id}`} className="text-xs text-primary underline">Audit entry</Link>;
  return <Card title="AI activity">{q.isPending ? <div className="space-y-2">{[0, 1, 2].map(i => <Skeleton key={i} className="h-12" />)}</div> : q.isError ? <LoadError onRetry={() => void q.refetch()} what="AI activity" /> : q.data.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No AI suggestions yet. Every approve, edit or reject decision shows up here.</p> :
    <ul className="space-y-2">{q.data.map(a => <AiActivityItem key={a.id} a={a} auditLink={auditLink ? audit(a.audit_id) : null} />)}</ul>}
    {auditLink && <p className="mt-3 text-xs text-muted-foreground">Every decision is also written to the hash-chained audit log. {auditLink === 'delivery' ? <Link to="/delivery" search={{ section: 'security' }} className="font-semibold text-primary underline">Open the audit log</Link> : <Link to="/manager/security" className="font-semibold text-primary underline">Open the audit log</Link>}</p>}</Card>;
}

function AiActivityItem({ a, auditLink }: { a: AiActivity; auditLink: ReactNode }) {
  const check = useFlow<{ ok: boolean; hash: string }>();
  const r = check.state.data;
  return <li className="rounded-lg border border-border p-3 text-sm">
    <div className="flex flex-wrap items-start gap-2"><span className="min-w-0 flex-1"><b>{a.summary}</b><span className="block text-xs text-muted-foreground">{AI_FEATURES.find(f => f.key === a.feature)?.label} · {when(a.at)}{a.detail ? ` · ${a.detail}` : ''}</span></span><ToneChip tone={DEC[a.decision] ?? 'muted'}>{a.decision}</ToneChip>{auditLink}</div>
    {a.hash ? <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <span>Input <CopyHash hash={a.input_hash!} label="input hash" /></span><span>Output <CopyHash hash={a.output_hash!} label="output hash" /></span><span>Prev <CopyHash hash={a.prev_hash!} label="previous hash" /></span>
      {check.state.status === 'success' && r ? <ToneChip tone={r.ok ? 'good' : 'bad'}>{r.ok ? 'Verified' : 'Does not match'}</ToneChip>
        : <Button size="sm" variant="outline" className="ml-auto h-7" disabled={check.state.status === 'loading'} onClick={() => void check.run(() => verifyAiRecord(a.id))}>Verify</Button>}
      <FlowMessage state={check.state} />
    </div> : <p className="mt-1 text-[11px] text-muted-foreground">Recorded before AI decisions were hashed.</p>}
  </li>;
}

export function AiSettingsPanel({ role }: { role: string }) {
  const qc = useQueryClient();
  const q = useSvc(['ai-settings'], getAiSettings);
  const st = useSvc(['ai-status'], getAiStatus);
  const save = async (s: AiSettings) => { await saveAiSettings(s); await qc.invalidateQueries({ queryKey: ['svc', 'ai-settings'] }); toast.success('AI settings saved.'); };
  if (q.isPending) return <Skeleton className="h-48" />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} what="AI settings" />;
  const s = q.data;
  return <div className="space-y-4">
    <Card title="AI features"><ul className="space-y-3">{AI_FEATURES.filter(f => f.roles.includes(role)).map(f => <li key={f.key} className="flex items-center justify-between gap-2 text-sm"><label htmlFor={`ai-${f.key}`}>{f.label}</label><Switch id={`ai-${f.key}`} checked={s.features[f.key]} onCheckedChange={v => void save({ ...s, features: { ...s.features, [f.key]: v } })} /></li>)}</ul>
      <label className="mt-4 block text-sm"><span className="mb-1 block font-medium">Language</span><select className="input-premium w-auto py-2" value={s.language} onChange={e => void save({ ...s, language: e.target.value as AiSettings['language'] })}><option value="en">EN — English</option><option value="ta">தமிழ் — Tamil</option></select></label></Card>
    <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm"><b>How AI works here.</b> {st.data ? <>Suggestions come from <b>{st.data.label}</b>{st.data.configured ? '' : ' (no language model is connected yet)'}; scores and forecasts use {st.data.ml_remote ? 'your ML server' : 'built-in models over your own data'}. </> : null}AI only drafts suggestions: nothing is sent, approved or paid without your click, and every decision is recorded.</div>
  </div>;
}

export function ScoreBarRow({ label, value }: { label: string; value: number }) { return <div className="text-sm"><div className="flex justify-between"><span>{label}</span><b>{value}</b></div><ScoreBar value={value} /></div>; }
