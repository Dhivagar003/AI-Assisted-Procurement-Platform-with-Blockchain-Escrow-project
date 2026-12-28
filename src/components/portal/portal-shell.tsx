import { useVendorNotices } from '@/components/payment/test-orders';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Bell, HelpCircle, LogOut, Menu, MoreVertical, Search, Settings, User, CheckCheck, History, Keyboard, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator, BreadcrumbLink } from '@/components/ui/breadcrumb';
import { signOut } from '@/lib/local/auth';
import { pickRole } from '@/lib/theme';
import { portalQuery } from '@/lib/portal-query';
import { markNotificationRead } from '@/lib/portal-actions';
import { portalLink, roleTitle, type PortalLink } from '@/lib/portal-links';
import type { LoginRole } from '@/lib/business-rules';
import { resolveShortcut, type ShortcutAction } from '@/lib/shortcuts';
import { useViewport } from '@/hooks/use-media';
import { BottomNav, Kbd, OfflineBanner, ShortcutsDialog, SkipLink } from './shell-parts';
import { Bot } from 'lucide-react';
import { useBusinessType } from '@/lib/business-type';
import { DataScopeBadge } from '@/components/security/data-scope-badge';
import { AssistantDrawer } from '@/components/ai/assistant-drawer';
import { SessionTimeout } from '@/components/security/session-timeout';
import { timeAgo } from './format';
import { useEnterOnChange } from '@/lib/motion';

export type NavItem = { key: string; label: string; short?: string | undefined; Icon: ComponentType<{ className?: string }>; link: PortalLink; badge?: number | undefined; exact?: boolean | undefined };
export type SearchItem = { group: string; label: string; sub?: string | undefined; link: PortalLink };
/** Nav keys the g-shortcuts open for this role. */
export type ShortcutTargets = { dashboard?: string; requests?: string; invoices?: string; newRequest?: string };

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('') || '?';

const RAIL_KEY = 'storeverse.ui.rail-expanded';

/**
 * Shared shell for all three portals.
 * Phone: top bar (menu or back) + bottom navigation with the main sections and a "More" sheet.
 * Tablet: icon-only sidebar rail that expands on tap. Desktop: full sidebar.
 */
export function PortalShell({ role, nav, current, crumbs = [], businessLabel, headerExtra, searchItems = [], primary, shortcuts, children }: {
  role: LoginRole; nav: NavItem[]; current: string; crumbs?: string[] | undefined; businessLabel?: string | null | undefined;
  headerExtra?: ReactNode; searchItems?: SearchItem[] | undefined; primary?: string[] | undefined; shortcuts?: ShortcutTargets | undefined; children: ReactNode;
}) {
  const { data } = useQuery(portalQuery);
  const navigate = useNavigate();
  const router = useRouter();
  const viewport = useViewport();
  const [menuOpen, setMenuOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [railExpanded, setRailExpanded] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  useEnterOnChange(mainRef, current);
  useEffect(() => { try { setRailExpanded(localStorage.getItem(RAIL_KEY) === '1'); } catch { /* storage blocked */ } }, []);
  const toggleRail = () => setRailExpanded(v => { const n = !v; try { localStorage.setItem(RAIL_KEY, n ? '1' : '0'); } catch { /* ignore */ } return n; });

  const go = useCallback((l: PortalLink) => { setMenuOpen(false); setMoreOpen(false); setSearchOpen(false); void navigate({ to: l.to as '/', search: (l.search ?? {}) as never }); }, [navigate]);
  const goKey = useCallback((key: string) => { const n = nav.find(x => x.key === key); if (n) go(n.link); }, [nav, go]);
  const active = nav.find(n => n.key === current);
  const name = data?.profile.display_name || data?.profile.username || roleTitle[role];
  const business = data?.profile.business_name;
  const managerTrade = useBusinessType(data?.profile.id ?? '');
  const trade = role === 'manager' ? managerTrade.value : role === 'vendor' ? data?.profile.business_type ?? null : null;

  const primaryKeys = useMemo(() => (primary ?? nav.slice(0, 4).map(n => n.key)).filter(k => nav.some(n => n.key === k)).slice(0, 4), [primary, nav]);
  const bottomItems = primaryKeys.map(k => nav.find(n => n.key === k)!);
  const isPrimary = primaryKeys.includes(current);
  const targets: Required<Pick<ShortcutTargets, 'dashboard'>> & ShortcutTargets = { dashboard: 'overview', ...shortcuts };

  // Ctrl/⌘K, "/", "?", g-sequences and n. Never while typing in a field.
  const pending = useRef<{ key: string; at: number } | null>(null);
  useEffect(() => {
    const run = (a: ShortcutAction) => {
      if (a === 'search') setSearchOpen(true);
      else if (a === 'help') setHelpOpen(true);
      else if (a === 'go-dashboard') goKey(targets.dashboard);
      else if (a === 'go-requests' && targets.requests) goKey(targets.requests);
      else if (a === 'go-invoices' && targets.invoices) goKey(targets.invoices);
      else if (a === 'new-request' && targets.newRequest) goKey(targets.newRequest);
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearchOpen(o => !o); return; }
      if (e.defaultPrevented || document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"]')) return;
      const r = resolveShortcut(e, pending.current, Date.now(), { manager: !!targets.newRequest });
      pending.current = r.pending;
      if (r.action) { e.preventDefault(); run(r.action); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goKey, targets.dashboard, targets.requests, targets.invoices, targets.newRequest]);

  async function logout() { signOut(); pickRole(null); await navigate({ to: '/', replace: true }); }
  function back() { if (typeof window !== 'undefined' && window.history.length > 1) router.history.back(); else goKey('overview'); }

  const phone = viewport === 'phone';
  const rail = viewport === 'tablet' && !railExpanded;

  const navList = (compact: boolean) => <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain" aria-label={`${roleTitle[role]} sections`}>
    {nav.map(n => { const on = n.key === current; return <button type="button" key={n.key} onClick={() => go(n.link)} aria-current={on ? 'page' : undefined}
      aria-label={compact ? `${n.label}${n.badge ? `, ${n.badge} new` : ''}` : undefined} title={compact ? n.label : undefined}
      className={`relative flex items-center gap-3 rounded-lg text-left text-sm transition ${compact ? 'h-11 justify-center px-0' : 'px-3 py-2'} ${on ? 'bg-secondary font-semibold text-secondary-foreground shadow-[inset_3px_0_0_var(--primary)]' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}>
      <n.Icon className={`h-4 w-4 shrink-0 ${on ? 'text-primary' : ''}`} />
      {!compact && <span className="flex-1 truncate">{n.label}</span>}
      {!!n.badge && (compact ? <span aria-hidden className="absolute right-2 top-2 h-2 w-2 rounded-full bg-primary" /> : <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground">{n.badge}</span>)}
    </button>; })}
  </nav>;

  const profileButton = (compact: boolean) => <button type="button" onClick={() => go(portalLink(role, 'profile'))} aria-label={compact ? `My profile, ${name}` : undefined} title={compact ? name : undefined}
    className={`mt-4 flex items-center gap-3 rounded-lg border border-border text-left hover:bg-muted ${compact ? 'justify-center p-1.5' : 'p-2.5'}`}>
    <Avatar className="h-9 w-9 shrink-0"><AvatarImage src={data?.profile.photo} alt="" /><AvatarFallback className="bg-secondary text-xs font-bold text-secondary-foreground">{initials(name)}</AvatarFallback></Avatar>
    {!compact && <span className="min-w-0"><span className="block truncate text-sm font-semibold">{name}</span><span className="block truncate text-xs text-muted-foreground">{data?.user.email}</span></span>}
  </button>;

  const brand = (compact: boolean) => <div className={compact ? 'mb-4 flex flex-col items-center gap-2' : 'mb-6 px-2'}>
    {compact ? <Link to="/" aria-label="Storeverse home" className="font-display text-xl tracking-tight">S<span className="text-primary">v</span></Link> : <>
      <Link to="/" className="font-display text-xl tracking-tight">Store<span className="text-primary">verse</span></Link>
      <div className="mt-4 flex flex-wrap items-center gap-2"><span className="role-badge">{roleTitle[role]}</span>{businessLabel && <span className="text-xs font-semibold text-muted-foreground">{businessLabel}</span>}</div>
      {business && <p className="mt-1 truncate text-sm text-muted-foreground">{business}</p>}
    </>}
  </div>;

  const sidebar = (compact: boolean) => <div className="flex h-full flex-col">{brand(compact)}{navList(compact)}{profileButton(compact)}</div>;
  const moreItems = nav.filter(n => !primaryKeys.includes(n.key));

  return <div className={`flex min-h-dvh bg-background ${phone ? 'has-bottom-nav' : ''}`}>
    <SkipLink />
    {!phone && <aside aria-label="Sidebar" className={`no-print sticky top-0 flex h-dvh shrink-0 flex-col border-r border-border bg-sidebar pt-[calc(1rem+var(--safe-top))] pb-4 pl-[calc(0.75rem+var(--safe-left))] pr-3 transition-[width] duration-200 ${rail ? 'w-[4.5rem]' : 'w-64'}`}>
      {viewport === 'tablet' && <Button variant="ghost" size="icon" onClick={toggleRail} aria-expanded={!rail} aria-label={rail ? 'Expand menu' : 'Collapse menu'} className={`mb-2 ${rail ? 'self-center' : 'self-end'}`}>{rail ? <PanelLeftOpen /> : <PanelLeftClose />}</Button>}
      {sidebar(rail)}
    </aside>}
    <Sheet open={menuOpen} onOpenChange={setMenuOpen}><SheetContent side="left" className="w-[min(18rem,85vw)] bg-sidebar p-4 pt-[calc(1rem+var(--safe-top))]"><SheetTitle className="sr-only">Menu</SheetTitle><SheetDescription className="sr-only">All {roleTitle[role]} sections</SheetDescription>{sidebar(false)}</SheetContent></Sheet>
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="no-print sticky top-0 z-30 border-b border-border bg-background/85 pt-[var(--safe-top)] backdrop-blur">
        <div className="flex h-14 items-center gap-1.5 px-3 sm:gap-2 sm:px-5">
          {phone && (isPrimary || current === 'overview'
            ? <Button variant="ghost" size="icon" aria-label="Open menu" aria-haspopup="dialog" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}><Menu /></Button>
            : <Button variant="ghost" size="icon" aria-label="Back" onClick={back}><ArrowLeft /></Button>)}
          <Breadcrumb className="hidden min-w-0 sm:block"><BreadcrumbList>
            <BreadcrumbItem><BreadcrumbLink asChild><button type="button" onClick={() => goKey('overview')}>{roleTitle[role]}</button></BreadcrumbLink></BreadcrumbItem>
            {active && active.key !== 'overview' && <><BreadcrumbSeparator /><BreadcrumbItem>{crumbs.length ? <BreadcrumbLink asChild><button type="button" onClick={() => go(active.link)}>{active.label}</button></BreadcrumbLink> : <BreadcrumbPage>{active.label}</BreadcrumbPage>}</BreadcrumbItem></>}
            {crumbs.map((c, i) => <span key={c} className="contents"><BreadcrumbSeparator /><BreadcrumbItem><BreadcrumbPage className={i < crumbs.length - 1 ? 'text-muted-foreground' : ''}>{c}</BreadcrumbPage></BreadcrumbItem></span>)}
          </BreadcrumbList></Breadcrumb>
          <span className="min-w-0 truncate font-semibold sm:hidden">{crumbs[crumbs.length - 1] ?? active?.label ?? roleTitle[role]}</span>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <button type="button" onClick={() => setSearchOpen(true)} className="hidden items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm text-muted-foreground hover:border-primary/50 lg:flex" aria-label="Search" aria-keyshortcuts="Control+K /">
              <Search className="h-4 w-4" />Search<span className="kbd-hint ml-4"><Kbd>Ctrl K</Kbd></span>
            </button>
            <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Search" onClick={() => setSearchOpen(true)}><Search /></Button>
            <DataScopeBadge role={role} businessType={trade} />
            {headerExtra}
            <NotificationBell role={role} go={go} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild><button type="button" className="ml-1 flex items-center justify-center rounded-full ring-offset-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Profile menu">
                <Avatar className="h-8 w-8"><AvatarImage src={data?.profile.photo} alt="" /><AvatarFallback className="bg-secondary text-xs font-bold text-secondary-foreground">{initials(name)}</AvatarFallback></Avatar>
              </button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel className="flex items-center gap-3 font-normal">
                  <Avatar className="h-10 w-10"><AvatarImage src={data?.profile.photo} alt="" /><AvatarFallback className="bg-secondary text-sm font-bold text-secondary-foreground">{initials(name)}</AvatarFallback></Avatar>
                  <span className="min-w-0"><span className="block truncate font-semibold">{name}</span><span className="block truncate text-xs text-muted-foreground">{roleTitle[role]}{business ? ` · ${business}` : ''}</span>{businessLabel && <span className="block truncate text-xs text-primary">{businessLabel}</span>}</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => go(portalLink(role, 'profile'))}><User />My profile</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => go(portalLink(role, 'settings'))}><Settings />Settings</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => go(portalLink(role, 'activity'))}><History />Activity log</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => go(portalLink(role, 'help'))}><HelpCircle />Help</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setHelpOpen(true)}><Keyboard />Keyboard shortcuts<span className="kbd-hint ml-auto"><Kbd>?</Kbd></span></DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void navigate({ to: '/admin' })}><Bot />Automated admin (read-only)</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={logout} className="text-destructive focus:text-destructive"><LogOut />Log out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="More options" className="max-sm:hidden"><MoreVertical /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => go(portalLink(role, 'settings'))}><Settings />Settings</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => go(portalLink(role, 'help'))}><HelpCircle />Help</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setHelpOpen(true)}><Keyboard />Keyboard shortcuts</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={logout} className="text-destructive focus:text-destructive"><LogOut />Log out to switch account</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <OfflineBanner />
      </header>
      <main ref={mainRef} id="main-content" tabIndex={-1} className="@container mx-auto w-full max-w-6xl flex-1 page-pad pb-[calc(var(--page-pad)+var(--bottom-nav-h))] focus:outline-none">{children}</main>
    </div>
    {phone && <BottomNav items={bottomItems} current={current} moreActive={!isPrimary} moreOpen={moreOpen} onGo={goKey} onMore={() => setMoreOpen(true)} />}
    <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
      <SheetContent side="bottom" className="px-4 pt-6">
        <SheetTitle>More</SheetTitle><SheetDescription className="sr-only">Other {roleTitle[role]} sections and account options</SheetDescription>
        <ul className="mt-4 grid grid-cols-3 gap-2">
          {moreItems.map(n => { const on = n.key === current; return <li key={n.key}><button type="button" onClick={() => go(n.link)} aria-current={on ? 'page' : undefined}
            className={`relative flex h-full min-h-20 w-full flex-col items-center justify-center gap-1.5 rounded-xl border p-2 text-center text-xs font-semibold ${on ? 'border-primary bg-secondary text-secondary-foreground' : 'border-border bg-card text-foreground'}`}>
            <n.Icon className="h-5 w-5 text-primary" /><span className="line-clamp-2">{n.label}</span>
            {!!n.badge && <span className="absolute right-1.5 top-1.5 rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">{n.badge}</span>}
          </button></li>; })}
        </ul>
        <div className="mt-4 grid grid-cols-2 gap-2 border-t border-border pt-4">
          {!nav.some(n => n.key === 'profile') && <Button variant="outline" onClick={() => go(portalLink(role, 'profile'))}><User />My profile</Button>}
          <Button variant="outline" onClick={() => go(portalLink(role, 'activity'))}><History />Activity log</Button>
          <Button variant="outline" onClick={() => go(portalLink(role, 'help'))}><HelpCircle />Help</Button>
          <Button variant="outline" onClick={() => go(portalLink(role, 'notifications'))}><Bell />Notifications</Button>
          <Button variant="outline" className="text-destructive" onClick={() => void logout()}><LogOut />Log out</Button>
        </div>
      </SheetContent>
    </Sheet>
    <AssistantDrawer role={role} />
    <SessionTimeout role={role} />
    <GlobalSearch open={searchOpen} onOpenChange={setSearchOpen} role={role} nav={nav} items={searchItems} go={go} />
    <ShortcutsDialog open={helpOpen} onOpenChange={setHelpOpen} manager={!!targets.newRequest} />
  </div>;
}

function NotificationBell({ role, go }: { role: LoginRole; go: (l: PortalLink) => void }) {
  const { data } = useQuery(portalQuery);
  const list = data?.notifications ?? [];
  const notices = useVendorNotices(role==='vendor' ? data?.profile.id ?? '' : '');
  const unread = (data?.unread ?? 0) + notices.unread;
  return <Popover>
    <PopoverTrigger asChild><Button variant="ghost" size="icon" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} className="relative">
      <Bell />{unread > 0 && <span aria-hidden className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">{unread > 9 ? '9+' : unread}</span>}
    </Button></PopoverTrigger>
    <PopoverContent align="end" className="w-[min(20rem,calc(100vw-1rem))] p-0">
      <div className="flex items-center justify-between border-b border-border px-4 py-3"><p className="font-semibold">Notifications</p>
        {unread > 0 && <button type="button" className="inline-flex items-center gap-1 rounded-md px-2 text-xs font-semibold text-primary" onClick={() => {notices.mark(); if(data?.unread) void markNotificationRead({ data: { all: true } });}}><CheckCheck className="h-3.5 w-3.5" />Mark all read</button>}</div>
      <div className="max-h-[min(20rem,60dvh)] overflow-y-auto overscroll-contain">
        {notices.rows.map(n=><button type="button" key={n.key} onClick={()=>{notices.mark(n.key);go({to:'/sourcing',search:{section:'orders'}});}}
          className={`block w-full border-b px-4 py-3 text-left ${n.read?'':'bg-primary/10'}`}>
          <span className="block text-sm font-semibold">{n.title}</span><span className="text-xs">{n.body}</span>
        </button>)}
        {list.length === 0 && notices.rows.length===0 ? <p className="px-4 py-8 text-center text-sm text-muted-foreground">No notifications yet. They appear when something happens on your requests, quotes, invoices, deliveries or messages.</p> :
          list.slice(0, 8).map(n => <button type="button" key={n.id} onClick={() => { void markNotificationRead({ data: { id: n.id } }); if (n.link) go(n.link); }} className={`flex w-full gap-3 border-b border-border px-4 py-3 text-left last:border-0 hover:bg-muted ${n.read ? '' : 'bg-secondary/40'}`}>
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read ? 'bg-transparent' : 'bg-primary'}`} />
            <span className="min-w-0"><span className="block text-sm font-semibold">{n.title}</span><span className="block truncate text-xs text-muted-foreground">{n.body}</span><span className="text-[11px] text-muted-foreground">{timeAgo(n.created_at)}</span></span>
          </button>)}
      </div>
      <button type="button" className="w-full border-t border-border py-2.5 text-sm font-semibold text-primary hover:bg-muted" onClick={() => go(portalLink(role, 'notifications'))}>View all</button>
    </PopoverContent>
  </Popover>;
}

function GlobalSearch({ open, onOpenChange, role, nav, items, go }: { open: boolean; onOpenChange: (o: boolean) => void; role: LoginRole; nav: NavItem[]; items: SearchItem[]; go: (l: PortalLink) => void }) {
  const groups = useMemo(() => {
    const all: SearchItem[] = [
      ...nav.map(n => ({ group: 'Go to', label: n.label, link: n.link })),
      ...(['profile', 'settings', 'activity', 'notifications', 'help'] as const).filter(p => !nav.some(n => n.key === p)).map(p => ({ group: 'Go to', label: p === 'activity' ? 'Activity log' : p[0]!.toUpperCase() + p.slice(1), link: portalLink(role, p) })),
      ...items,
    ];
    const map = new Map<string, SearchItem[]>();
    all.forEach(i => map.set(i.group, [...(map.get(i.group) ?? []), i]));
    return [...map.entries()];
  }, [nav, items, role]);
  return <CommandDialog open={open} onOpenChange={onOpenChange}>
    <CommandInput placeholder="Search pages, requests, invoices, people…" aria-label="Search" enterKeyHint="search" />
    <CommandList className="max-sm:max-h-[60dvh]">
      <CommandEmpty>Nothing found.</CommandEmpty>
      {groups.map(([g, list]) => <CommandGroup key={g} heading={g}>{list.map((i, k) => <CommandItem key={`${g}-${k}`} value={`${g} ${i.label} ${i.sub ?? ''}`} onSelect={() => go(i.link)}>
        <span className="truncate">{i.label}</span>{i.sub && <span className="ml-auto truncate text-xs text-muted-foreground">{i.sub}</span>}
      </CommandItem>)}</CommandGroup>)}
    </CommandList>
  </CommandDialog>;
}
