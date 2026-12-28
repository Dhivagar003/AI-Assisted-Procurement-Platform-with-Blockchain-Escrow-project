import { lazy, Suspense, type ComponentProps } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
export { CHART_COLORS } from './chart-colors';

const BarsLazy = lazy(() => import('./charts-impl'));
const DonutLazy = lazy(() => import('./charts-impl').then(m => ({ default: m.DonutImpl })));

function ChartSkeleton({ height }: { height: number }) {
  return <Skeleton aria-label="Loading chart" role="img" className="w-full rounded-lg" style={{ height }} />;
}

/** Themed bar chart (lazy-loaded). `bars` maps data keys to labels. */
export function Bars(props: ComponentProps<typeof BarsLazy>) {
  return <Suspense fallback={<ChartSkeleton height={props.height ?? 220} />}><BarsLazy {...props} /></Suspense>;
}

/** Themed donut chart (lazy-loaded). */
export function Donut(props: ComponentProps<typeof DonutLazy>) {
  return <Suspense fallback={<ChartSkeleton height={props.height ?? 220} />}><DonutLazy {...props} /></Suspense>;
}

/** Last n weeks/months as labelled buckets. */
export function lastMonths(n: number) {
  const out: { key: string; name: string }[] = [];
  const d = new Date(); d.setDate(1);
  for (let i = n - 1; i >= 0; i--) { const x = new Date(d.getFullYear(), d.getMonth() - i, 1); out.push({ key: x.toISOString().slice(0, 7), name: x.toLocaleDateString('en-IN', { month: 'short' }) }); }
  return out;
}
export function lastWeeks(n: number) {
  const out: { start: number; end: number; name: string }[] = [];
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const monday = new Date(now); monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  for (let i = n - 1; i >= 0; i--) { const s = new Date(monday); s.setDate(monday.getDate() - i * 7); const e = new Date(s); e.setDate(s.getDate() + 7); out.push({ start: s.getTime(), end: e.getTime(), name: s.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) }); }
  return out;
}
