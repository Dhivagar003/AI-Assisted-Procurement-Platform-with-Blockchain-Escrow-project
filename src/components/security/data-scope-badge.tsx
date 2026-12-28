import { Check, Eye, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { getDataScope } from '@/services/security-service';
import { useSvc } from '@/components/trust/kit';
import type { LoginRole } from '@/lib/business-rules';

/** Header badge: what this account can and cannot see. Read-only. */
export function DataScopeBadge({ role, businessType }: { role: LoginRole; businessType?: string | null | undefined }) {
  const q = useSvc(['scope', role, businessType], () => getDataScope(role, businessType));
  if (q.isPending) return <Skeleton className="hidden h-7 w-28 rounded-full md:block" />;
  if (q.isError || !q.data) return null;
  const s = q.data;
  return <Popover>
    <PopoverTrigger asChild>
      <button type="button" aria-label={`Data scope: ${s.label}. Show what you can see`}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-primary/30 bg-primary/5 px-2.5 text-xs font-semibold text-foreground hover:border-primary">
        <Eye className="h-3.5 w-3.5 text-primary" /><span className="max-md:sr-only">Scope: {s.label}</span>
      </button>
    </PopoverTrigger>
    <PopoverContent align="end" className="w-[min(22rem,calc(100vw-1rem))] space-y-3 text-sm">
      <div className="flex items-center justify-between gap-2"><p className="font-semibold">Data scope: {s.label}</p></div>
      <div><p className="mb-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">You can see</p><ul className="space-y-1">{s.can_see.map(x => <li key={x} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />{x}</li>)}</ul></div>
      <div><p className="mb-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">You cannot see</p><ul className="space-y-1">{s.cannot_see.map(x => <li key={x} className="flex gap-2"><X className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />{x}</li>)}</ul></div>
    </PopoverContent>
  </Popover>;
}
