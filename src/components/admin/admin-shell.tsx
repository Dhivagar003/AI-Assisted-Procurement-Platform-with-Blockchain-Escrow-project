import { useRef, type ReactNode } from 'react';
import { useEnterOnChange } from '@/lib/motion';
import { Link, useRouterState } from '@tanstack/react-router';
import { ArrowLeft, BadgeCheck, Bot, Gavel, LayoutDashboard, ScrollText, ShieldAlert, Sliders, TrendingUp } from 'lucide-react';
import { getUser, homeFor } from '@/lib/local/auth';

const NAV = [
  { to: '/admin', label: 'Overview', Icon: LayoutDashboard },
  { to: '/admin/verification', label: 'Verification feed', Icon: BadgeCheck },
  { to: '/admin/trust', label: 'Trust score changes', Icon: TrendingUp },
  { to: '/admin/alerts', label: 'Automatic alerts', Icon: ShieldAlert },
  { to: '/admin/disputes', label: 'Dispute handling', Icon: Gavel },
  { to: '/admin/audit', label: 'Audit log and ledger', Icon: ScrollText },
  { to: '/admin/rules', label: 'Rules', Icon: Sliders },
] as const;

/** Read-only shell for the automated admin area. No human admin, so there are no decision buttons anywhere. */
export function AdminShell({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: s => s.location.pathname.replace(/\/$/, '') || '/' });
  const user = typeof window === 'undefined' ? null : getUser();
  const back = user ? homeFor(user.role) : '/';
  const mainRef = useRef<HTMLElement>(null);
  useEnterOnChange(mainRef, path);
  const link = (n: (typeof NAV)[number], compact: boolean) => {
    const on = path === n.to;
    return <Link key={n.to} to={n.to} aria-current={on ? 'page' : undefined}
      className={`flex shrink-0 items-center gap-2.5 rounded-lg text-sm transition ${compact ? 'px-3 py-1.5' : 'px-3 py-2'} ${on ? 'bg-secondary font-semibold text-secondary-foreground shadow-[inset_3px_0_0_var(--primary)]' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}>
      <n.Icon className={`h-4 w-4 shrink-0 ${on ? 'text-primary' : ''}`} />{n.label}</Link>;
  };
  return <div className="flex min-h-dvh bg-background">
    <aside aria-label="Automated admin sections" className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-border bg-sidebar p-4 lg:flex">
      <Link to="/" className="mb-2 px-2 font-display text-xl tracking-tight">Store<span className="text-primary">verse</span></Link>
      <p className="mb-5 flex items-center gap-2 px-2 text-xs font-semibold text-muted-foreground"><Bot className="h-4 w-4 text-primary" />Automated admin · read-only</p>
      <nav className="flex flex-col gap-0.5">{NAV.map(n => link(n, false))}</nav>
      <Link to={back} className="mt-auto flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted"><ArrowLeft className="h-4 w-4" />{user ? 'Back to my workspace' : 'Back to home'}</Link>
    </aside>
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="sticky top-0 z-30 border-b border-border bg-background/85 pt-[var(--safe-top)] backdrop-blur lg:hidden">
        <div className="flex h-14 items-center gap-2 px-3"><Link to={back} aria-label={user ? 'Back to my workspace' : 'Back to home'} className="flex h-10 w-10 items-center justify-center rounded-md hover:bg-muted"><ArrowLeft className="h-5 w-5" /></Link>
          <span className="font-semibold">Automated admin</span><span className="ml-auto text-xs text-muted-foreground">Read-only</span></div>
        <nav aria-label="Automated admin sections" className="snap-row flex gap-1 px-3 pb-2">{NAV.map(n => link(n, true))}</nav>
      </header>
      <main ref={mainRef} id="main-content" tabIndex={-1} className="@container mx-auto w-full max-w-6xl flex-1 page-pad focus:outline-none">{children}</main>
    </div>
  </div>;
}
