import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import type { StockState } from '@/lib/response-rules';
import { stockLabels } from '@/lib/response-rules';
import type { sourcingWorkspace } from '@/lib/sourcing-actions';

export type WorkspaceData = Awaited<ReturnType<typeof sourcingWorkspace>>;

export const money = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(n);
export const shortDate = (v?: string | null) => v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
export const km = (n: number | null) => n == null ? 'Distance unknown' : `${n < 10 ? n.toFixed(1) : Math.round(n)} km`;

const stockTone: Record<StockState, string> = {
  in: 'bg-success/10 text-success',
  out: 'bg-destructive/10 text-destructive',
  none: 'bg-muted text-muted-foreground',
};
export function StockBadge({ state }: { state: StockState }) {
  return <span className={`inline-flex shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold ${stockTone[state]}`}>{stockLabels[state]}</span>;
}

export function Tag({ children, tone = 'default' }: { children: React.ReactNode; tone?: 'default' | 'success' | 'warning' | 'danger' }) {
  const t = { default: 'bg-secondary text-primary', success: 'bg-success/10 text-success', warning: 'bg-warning/15 text-warning', danger: 'bg-destructive/10 text-destructive' }[tone];
  return <span className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ${t}`}>{children}</span>;
}

/** Runs an action, refreshes the screens and shows a confirmation. */
export function useRun() {
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  async function run(task: () => Promise<unknown>, success: string) {
    setBusy(true);
    try { await task(); await queries.invalidateQueries({ queryKey: ['sourcing'] }); toast.success(success); return true; }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save. Try again.'); return false; }
    finally { setBusy(false); }
  }
  return { run, busy };
}
