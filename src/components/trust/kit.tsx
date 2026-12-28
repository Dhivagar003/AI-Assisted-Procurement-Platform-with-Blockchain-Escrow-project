import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Check, Copy, Lock, RotateCcw, ShieldCheck, Timer } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useCountdown, type FlowState } from '@/lib/flow';
import { shortHash } from '@/services/kit';

/** Read data from a service with loading and error states. */
export function useSvc<T>(key: unknown[], fn: () => Promise<T>, enabled = true) {
  return useQuery({ queryKey: ['svc', ...key], queryFn: fn, enabled, staleTime: 0 });
}

export type Tone = 'good' | 'warn' | 'bad' | 'info' | 'muted';
const TONES: Record<Tone, string> = {
  good: 'border-success/40 bg-success/10 text-foreground [&_svg]:text-success',
  warn: 'border-warning/50 bg-warning/10 text-foreground [&_svg]:text-warning',
  bad: 'border-destructive/40 bg-destructive/10 text-foreground [&_svg]:text-destructive',
  info: 'border-primary/30 bg-primary/10 text-foreground [&_svg]:text-primary',
  muted: 'border-border bg-muted text-muted-foreground',
};
export function ToneChip({ tone, children, className = '' }: { tone: Tone; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${TONES[tone]} ${className}`}>{children}</span>;
}
export const toneDot: Record<Tone, string> = { good: 'bg-success', warn: 'bg-warning', bad: 'bg-destructive', info: 'bg-primary', muted: 'bg-muted-foreground' };

/** Shows the error or blocked state of a flow, with a countdown when blocked for a while. */
export function FlowMessage({ state, onRetry, recovery }: { state: FlowState<unknown>; onRetry?: (() => void) | undefined; recovery?: ReactNode }) {
  const left = useCountdown(state.status === 'blocked' ? state.until : undefined);
  if (state.status !== 'error' && state.status !== 'blocked') return null;
  const isBlocked = state.status === 'blocked';
  return <div role="alert" className={`flex flex-wrap items-start gap-3 rounded-lg border p-3 text-sm ${isBlocked ? TONES.warn : TONES.bad}`}>
    {isBlocked ? <Lock className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
    <div className="min-w-0 flex-1">
      <p className="font-semibold">{state.message}</p>
      {isBlocked && left > 0 && <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground"><Timer className="h-3 w-3" />Try again in {left}s</p>}
      {recovery}
    </div>
    {onRetry && (!isBlocked || left === 0) && <Button size="sm" variant="outline" onClick={onRetry}><RotateCcw />Try again</Button>}
  </div>;
}

/** "This stays private" note on screens that show other people's details. */
export function PrivacyBanner({ children }: { children: ReactNode }) {
  return <div className="flex items-start gap-2 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><span>{children}</span></div>;
}

export const PRICE_PRIVACY = 'Prices stay private between each vendor and the manager';
/** Shown on every invoice, quote and compare screen. */
export function PricePrivacyBanner() { return <PrivacyBanner>{PRICE_PRIVACY}</PrivacyBanner>; }

export function CopyHash({ hash, label }: { hash: string; label?: string }) {
  const [done, setDone] = useState(false);
  return <button type="button" onClick={() => { void navigator.clipboard?.writeText(`0x${hash}`).then(() => { setDone(true); toast.success('Copied'); setTimeout(() => setDone(false), 1500); }).catch(() => toast.error('Copy is not available here.')); }}
    className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-xs hover:border-primary/50" aria-label={`Copy ${label ?? 'hash'}`} title={`0x${hash}`}>
    {shortHash(hash)}{done ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3 text-muted-foreground" />}
  </button>;
}

/** Simple segmented score bar. */
export function ScoreBar({ value, tone }: { value: number; tone?: Tone }) {
  const t = tone ?? (value >= 75 ? 'good' : value >= 50 ? 'warn' : 'bad');
  return <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}><div className={`h-full rounded-full ${toneDot[t]} transition-[width] duration-500 motion-reduce:transition-none`} style={{ width: `${Math.max(2, Math.min(100, value))}%` }} /></div>;
}

/** Error state for display (Group A) panels. */
export function LoadError({ onRetry, what = 'this' }: { onRetry: () => void; what?: string }) {
  return <div role="alert" className={`flex items-center gap-3 rounded-lg border p-3 text-sm ${TONES.bad}`}><AlertTriangle className="h-4 w-4" /><span className="flex-1">Could not load {what}.</span><Button size="sm" variant="outline" onClick={onRetry}><RotateCcw />Retry</Button></div>;
}
