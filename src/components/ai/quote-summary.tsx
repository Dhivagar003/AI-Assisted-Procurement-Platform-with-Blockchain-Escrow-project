import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Award, Clock, Inbox, Scale, Sparkles } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { flowReducer, useFlow } from '@/lib/flow';
import type { PricePosition } from '@/services/ai-ml-service';
import { getAiSettings, summarizeQuotes, type QuoteSummary } from '@/services/llm-service';
import { AiApprovalGate } from './approval-gate';
import { TrustScoreBadge } from '@/components/trust/trust-score';
import { FlowMessage, ToneChip, useSvc, type Tone } from '@/components/trust/kit';

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const speed = (h: number | null) => h == null ? 'Delivery time not given' : h >= 24 ? `Delivers in about ${Math.round(h / 24)} day${Math.round(h / 24) === 1 ? '' : 's'}` : `Delivers in about ${Math.max(1, Math.round(h))} h`;
const POS: Record<PricePosition, { label: string; tone: Tone }> = { below: { label: 'Below expected', tone: 'info' }, near: { label: 'Near expected', tone: 'good' }, above: { label: 'Above expected', tone: 'bad' } };

/**
 * AI Quote Summary for the Manager: ranks accepted quotes, flags price against the usual range, delivery speed and trust.
 * Approving only opens the existing "Select vendor" confirmation; nothing is selected automatically.
 */
export function QuoteSummaryCard({ requestId, onlyVendors, canSelect, onSelect }: { requestId: string; onlyVendors?: string[]; canSelect: boolean; onSelect: (vendorId: string) => void }) {
  const settings = useSvc(['ai-settings'], getAiSettings);
  const flow = useFlow<QuoteSummary>({ status: 'loading' });
  const [choice, setChoice] = useState<string | null>(null);
  const [rejected, setRejected] = useState(false);
  const token = useRef(0);
  const only = onlyVendors?.join(',') ?? '';
  const { set } = flow;
  const run = useCallback(() => {
    const t = ++token.current;
    setChoice(null); setRejected(false);
    set({ status: 'loading' });
    summarizeQuotes(requestId, only ? only.split(',') : undefined)
      .then(r => { if (t === token.current) set(flowReducer<QuoteSummary>({ status: 'loading' }, { type: 'RESULT', result: r })); })
      .catch(e => { if (t === token.current) set({ status: 'error', message: e instanceof Error ? e.message : 'Could not summarise the quotes. Try again.' }); });
  }, [requestId, only, set]);
  const enabled = settings.data?.features.quote_summary;
  useEffect(() => { if (enabled) run(); }, [run, enabled]);

  const s = flow.state, data = s.status === 'needs_approval' || s.status === 'success' ? s.data : undefined;
  const tiedIds: string[] = data?.tie?.vendor_ids ?? [];
  const pick = data ? (data.tie ? choice ?? tiedIds[0]! : data.ranking[0]?.vendor_id) : undefined;
  const pickName = data?.ranking.find(r => r.vendor_id === pick)?.name ?? '';

  return <section aria-label="AI Quote Summary" className="space-y-3 rounded-xl border border-primary/30 bg-card p-4">
    <div className="flex flex-wrap items-center gap-2">
      <Sparkles className="h-4 w-4 text-primary" /><h3 className="font-semibold">AI Quote Summary</h3>
    </div>

    {settings.isPending ? <Skeleton className="h-24" />
    : enabled === false ? <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">Quote summary is turned off. Turn it on in <Link to="/manager/ai" className="font-semibold text-primary underline">AI activity → Settings</Link>.</p>
    : s.status === 'loading' || s.status === 'idle' ? <div className="space-y-2" role="status" aria-label="Comparing quotes"><p className="text-sm text-muted-foreground">Comparing quotes…</p><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
    : s.status === 'error' && s.reason === 'no_quotes' ? <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border p-6 text-center text-sm">
        <Inbox className="h-8 w-8 text-muted-foreground" /><p className="font-semibold">No quotes to summarise yet</p><p className="text-muted-foreground">The summary appears as soon as at least one vendor accepts.</p>
        <Button size="sm" variant="outline" onClick={run}>Check again</Button>
      </div>
    : s.status === 'error' || s.status === 'blocked' ? <FlowMessage state={s} onRetry={run} />
    : data ? <AiApprovalGate feature="quote_summary" summary={data.headline} detail={data.explanation.join(' ')} label="Automated suggestion, needs your approval"
        approveLabel={!canSelect ? 'Vendor already selected' : `Select ${pickName}`} approveDisabled={!canSelect || !pick}
        onApprove={() => { if (pick) onSelect(pick); }} onReject={() => setRejected(true)} quiet
        badge={data.tie ? <ToneChip tone="warn"><Scale className="h-3 w-3" />Tie</ToneChip> : null}>
        <p className="text-sm font-medium">{data.headline}</p>
        {data.tie && <p className="rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">{data.tie.reason}</p>}
        {data.expected && <p className="text-xs text-muted-foreground">Usual total for these items: {inr(data.expected.min)}–{inr(data.expected.max)} ({data.expected.basis}).</p>}
        <ul className="space-y-2">{data.ranking.map(r => {
          const tied = tiedIds.includes(r.vendor_id), recommended = !data.tie && r.rank === 1;
          return <li key={r.vendor_id} className={`rounded-lg border p-3 ${recommended || (tied && pick === r.vendor_id) ? 'border-primary bg-primary/5' : 'border-border bg-card'}`}>
            <div className="flex flex-wrap items-center gap-2">
              {data.tie && tied ? <label className="inline-flex items-center gap-2 font-semibold"><input type="radio" name={`tie-${requestId}`} className="h-4 w-4 accent-primary" checked={pick === r.vendor_id} onChange={() => setChoice(r.vendor_id)} />{r.name}</label>
                : <span className="font-semibold">{r.rank}. {r.name}</span>}
              {recommended && <ToneChip tone="good"><Award className="h-3 w-3" />Recommended</ToneChip>}
              {tied && <ToneChip tone="warn">Tied</ToneChip>}
              <TrustScoreBadge subjectId={r.vendor_id} kind="vendor" />
              <span className="ml-auto text-xs text-muted-foreground">Score {r.score}/100</span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="inline-flex items-center gap-2">{r.price != null ? <>From <b>{inr(r.price)}</b></> : <span className="text-muted-foreground">No price given</span>}{r.price_position && <ToneChip tone={POS[r.price_position].tone}>{POS[r.price_position].label}</ToneChip>}</span>
              <span className="inline-flex items-center gap-1 text-muted-foreground"><Clock className="h-3.5 w-3.5" />{speed(r.eta_hours)}</span>
              {r.distance_km != null && <span className="text-muted-foreground">{r.distance_km} km away</span>}
            </div>
          </li>;
        })}</ul>
        <p className="text-xs font-semibold text-muted-foreground">Automated suggestion. Review before confirming.</p>
        {!canSelect && <p className="text-xs text-muted-foreground">A vendor is already selected for this request.</p>}
        {rejected && <p className="text-xs text-muted-foreground">You rejected this suggestion. Compare the vendors yourself, or <button type="button" className="font-semibold text-primary underline" onClick={run}>run it again</button>.</p>}
      </AiApprovalGate>
    : null}
  </section>;
}
