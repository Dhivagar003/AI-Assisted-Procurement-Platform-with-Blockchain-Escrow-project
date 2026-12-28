import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { ArrowRight, ShieldX } from 'lucide-react';
import { getUser, homeFor } from '@/lib/local/auth';
import { areaLabel, type Area } from '@/lib/route-guard';
import { roleLabels } from '@/lib/business-rules';
import type { SessionUser } from '@/lib/types';
import { pageHead } from '@/lib/page-head';

const AREAS = ['manager', 'vendor', 'delivery', 'auditor', 'admin', 'support'] as const;

export const Route = createFileRoute('/not-allowed')({
  ssr: false,
  validateSearch: (s: Record<string, unknown>): { area: Area } => ({ area: (AREAS as readonly unknown[]).includes(s['area']) ? s['area'] as Area : 'manager' }),
  head: () => pageHead('Not allowed', 'This part of Storeverse belongs to another role.'),
  component: NotAllowed,
});

function NotAllowed() {
  const { area } = Route.useSearch();
  const [user, setUser] = useState<SessionUser | null>(null);
  useEffect(() => setUser(getUser()), []);
  return <main id="main-content" className="flex min-h-dvh items-center justify-center bg-role-wash px-[var(--page-pad)] py-10">
    <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-glow" role="alert">
      <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-destructive/10 text-destructive"><ShieldX className="h-8 w-8" /></span>
      <h1 className="mt-4 font-display text-3xl text-foreground">Not allowed</h1>
      <p className="mt-2 text-sm text-muted-foreground">The {areaLabel[area]} pages are only for {area === 'admin' ? 'business accounts' : `${areaLabel[area]} accounts`}.{user ? <> You are signed in as a <b className="text-foreground">{roleLabels[user.role]}</b>.</> : null}</p>
      {user ? <Link to={homeFor(user.role)} className="btn-primary mt-6 inline-flex items-center gap-2 px-6 py-2.5">Back to my workspace<ArrowRight className="h-4 w-4" /></Link>
        : <Link to="/" className="btn-primary mt-6 inline-flex items-center gap-2 px-6 py-2.5">Choose a role<ArrowRight className="h-4 w-4" /></Link>}
    </div>
  </main>;
}
