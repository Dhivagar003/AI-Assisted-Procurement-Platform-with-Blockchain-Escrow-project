import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';
import { useT } from '@/lib/i18n';

export const money = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(n);

const tone: Record<string, string> = {
  requested: 'bg-info/10 text-info', pending: 'bg-info/10 text-info', accepted: 'bg-primary/10 text-primary',
  invoiced: 'bg-primary/10 text-primary', approved: 'bg-success/10 text-success', dispatched: 'bg-warning/15 text-warning',
  delivered: 'bg-accent/10 text-accent', rejected: 'bg-destructive/10 text-destructive', cancelled: 'bg-muted text-muted-foreground',
};
export function StatusBadge({ value }: { value: string }) {
  const { t } = useT();
  return <span className={`inline-flex rounded-md px-2 py-0.5 text-xs font-semibold capitalize ${tone[value] ?? 'bg-muted text-muted-foreground'}`}>{t(`status.${value}`)}</span>;
}
export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return <div className="mb-[clamp(1.25rem,3vw,2rem)] flex flex-wrap items-end justify-between gap-x-4 gap-y-3"><div className="min-w-0"><h1 className="text-fluid-title break-words font-extrabold tracking-tight">{title}</h1>{subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}</div>{action}</div>;
}
export function KpiCard({ label, value, icon }: { label: string; value: ReactNode; icon: ReactNode }) {
  return <div className="@container min-w-0 rounded-xl border border-border bg-card p-[clamp(0.875rem,2.5vw,1.25rem)]"><div className="flex items-center justify-between gap-2 text-sm text-muted-foreground"><span className="min-w-0 truncate">{label}</span><span className="shrink-0 text-primary">{icon}</span></div><div className="mt-3 text-fluid-stat break-words font-extrabold tabular-nums">{value}</div></div>;
}
export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-6 py-12 text-center"><Inbox className="h-8 w-8 text-muted-foreground" /><p className="font-semibold">{title}</p>{children && <div className="text-sm text-muted-foreground">{children}</div>}</div>;
}
