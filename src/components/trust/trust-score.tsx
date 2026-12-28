import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { getTrustScore, type TrustScore } from '@/services/security-service';
import { LoadError, ScoreBar, useSvc, type Tone } from './kit';

const bandTone: Record<TrustScore['band'], Tone> = { high: 'good', medium: 'warn', low: 'bad' };
const bandLabel: Record<TrustScore['band'], string> = { high: 'High trust', medium: 'Building trust', low: 'Low trust' };
const toneCls: Record<Tone, string> = { good: 'border-success/40 bg-success/10', warn: 'border-warning/50 bg-warning/10', bad: 'border-destructive/40 bg-destructive/10', info: '', muted: '' };
const iconCls: Record<Tone, string> = { good: 'text-success', warn: 'text-warning', bad: 'text-destructive', info: 'text-primary', muted: '' };

/** Small trust score badge; tap it to see how the score is made. */
export function TrustScoreBadge({ subjectId, kind, size = 'sm' }: { subjectId: string; kind: 'vendor' | 'partner'; size?: 'sm' | 'lg' }) {
  const [open, setOpen] = useState(false);
  const q = useSvc(['trust', subjectId, kind], () => getTrustScore(subjectId, kind));
  if (q.isPending) return <Skeleton className={size === 'lg' ? 'h-16 w-40 rounded-xl' : 'h-6 w-20 rounded-full'} />;
  if (q.isError || !q.data) return size === 'lg' ? <LoadError onRetry={() => void q.refetch()} what="the trust score" /> : null;
  const t = q.data, tone = bandTone[t.band];
  return <>
    {size === 'lg'
      ? <button type="button" onClick={() => setOpen(true)} className={`flex items-center gap-3 rounded-xl border p-3 text-left transition hover:-translate-y-0.5 ${toneCls[tone]}`} aria-label={`Trust score ${t.score} out of 100. Show breakdown`}>
          <ShieldCheck className={`h-8 w-8 ${iconCls[tone]}`} /><span><span className="block text-2xl font-extrabold leading-none">{t.score}<span className="text-sm font-semibold text-muted-foreground">/100</span></span><span className="text-xs font-semibold">{bandLabel[t.band]} · see why</span></span>
        </button>
      : <button type="button" onClick={e => { e.stopPropagation(); setOpen(true); }} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${toneCls[tone]}`} aria-label={`Trust score ${t.score} out of 100. Show breakdown`}>
          <ShieldCheck className={`h-3.5 w-3.5 ${iconCls[tone]}`} />Trust {t.score}
        </button>}
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader><SheetTitle>Trust score · {t.name}</SheetTitle><SheetDescription>Worked out automatically from the five parts below. Nobody sets it by hand.</SheetDescription></SheetHeader>
        <div className="mt-4 space-y-5 px-4 pb-6">
          <div className="flex items-center gap-4"><span className="text-5xl font-extrabold">{t.score}</span><div><p className="font-semibold">{bandLabel[t.band]}</p><p className="text-xs text-muted-foreground">Out of 100</p></div></div>
          <ScoreBar value={t.score} tone={tone} />
          <ul className="space-y-4">{t.factors.map(f => <li key={f.key}>
            <div className="mb-1 flex items-center justify-between text-sm"><span className="font-semibold">{f.label}</span><span className="text-muted-foreground">{f.score} · counts {Math.round(f.weight * 100)}%</span></div>
            <ScoreBar value={f.score} /><p className="mt-1 text-xs text-muted-foreground">{f.detail}</p>
          </li>)}</ul>
          <p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">Green is 75 and up, amber 50–74, red below 50. The score updates as orders, ratings and documents change.</p>
        </div>
      </SheetContent>
    </Sheet>
  </>;
}
