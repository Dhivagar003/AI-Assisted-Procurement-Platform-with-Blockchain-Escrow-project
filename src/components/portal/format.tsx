import type { ReactNode } from 'react';
import { Inbox, type LucideIcon } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';

export const inr = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
export const shortDate = (v?: string | null) => v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
export const dateTime = (v: string) => new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const clock = (v: string) => new Date(v).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
export function timeAgo(v: string) {
  const s = (Date.now() - Date.parse(v)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return shortDate(v);
}

/** Empty state with a clear next step. */
export function Empty({ icon: Icon = Inbox, title, children, action }: { icon?: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-card/50 px-6 py-12 text-center">
    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-secondary"><Icon className="h-6 w-6 text-primary" /></span>
    <p className="font-semibold">{title}</p>
    {children && <div className="max-w-sm text-sm text-muted-foreground">{children}</div>}
    {action}
  </div>;
}

export function PageTitle({ title, subtitle, action }: { title: string; subtitle?: ReactNode; action?: ReactNode }) {
  return <div className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3"><div className="min-w-0"><h1 className="text-fluid-title break-words font-extrabold tracking-tight">{title}</h1>{subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}</div>{action}</div>;
}

/** Loading placeholder for lists and cards. */
export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return <div className="space-y-3" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}</div>;
}

export function Panel({ title, action, children, className = '' }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`min-w-0 rounded-xl border border-border bg-card p-[clamp(1rem,2.5vw,1.25rem)] ${className}`}>{(title || action) && <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{title}</h2>{action}</div>}{children}</section>;
}

export function Stat({ label, value, icon: Icon, hint, onClick }: { label: string; value: ReactNode; icon?: LucideIcon; hint?: string; onClick?: () => void }) {
  const C = onClick ? 'button' : 'div';
  return <C {...(onClick ? { type: 'button' as const } : {})} onClick={onClick} className={`@container min-w-0 rounded-xl border border-border bg-card p-[clamp(0.875rem,2.5vw,1.25rem)] text-left ${onClick ? 'transition hover:-translate-y-0.5 hover:border-primary/60' : ''}`}>
    <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground"><span className="min-w-0 truncate">{label}</span>{Icon && <Icon className="h-4 w-4 shrink-0 text-primary" />}</div>
    <div className="mt-2 text-fluid-stat break-words font-extrabold tabular-nums">{value}</div>{hint && <p className="text-xs text-muted-foreground">{hint}</p>}
  </C>;
}
