import { createFileRoute, Outlet, redirect, useRouterState } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Wallet, LayoutDashboard, PlusCircle, ClipboardList, FileText, Store, MessageSquare, Settings, Check, ArrowLeft, BarChart3, Bookmark, ShieldCheck, Radar, Blocks, Sparkles, Users } from 'lucide-react';
import { sourcingQuery } from '@/lib/sourcing-query';
import { portalQuery } from '@/lib/portal-query';
import { useBusinessType, businessCategories, takePendingApp } from '@/lib/business-type';
import { Button } from '@/components/ui/button';
import { PortalShell, type NavItem, type SearchItem } from '@/components/portal/portal-shell';
import { invoiceSum } from '@/lib/response-rules';
import { inr } from '@/components/portal/format';
import { useT } from '@/lib/i18n';

export const Route = createFileRoute('/_authenticated/manager')({
  ssr: false,
  beforeLoad: ({ context }) => { if (context.user.role !== 'manager') throw redirect({ to: '/not-allowed', search: { area: 'manager' } }); },
  loader: async ({ context }) => {
    await Promise.all([context.queryClient.ensureQueryData(sourcingQuery), context.queryClient.ensureQueryData(portalQuery)]);
  },
  component: ManagerShell,
});

const NAV: Omit<NavItem, 'badge'>[] = [
  { key: 'overview', label: 'Overview', short: 'Home', Icon: LayoutDashboard, link: { to: '/manager' } },
  { key: 'new-request', label: 'New request', short: 'New', Icon: PlusCircle, link: { to: '/manager/new-request' } },
  { key: 'requests', label: 'Requests & quotes', short: 'Requests', Icon: ClipboardList, link: { to: '/manager/requests' } },
  { key: 'invoices', label: 'Invoices', Icon: FileText, link: { to: '/manager/invoices' } },
  { key:'wallet',label:'My Wallet',Icon:Wallet,link:{to:'/manager/wallet'} },
  { key:'tracking',label:'Tracking',Icon:Radar,link:{to:'/manager/invoices',search:{tracking:'trips'}} },
  { key: 'reports', label: 'Spend reports', Icon: BarChart3, link: { to: '/manager/reports' } },
  { key: 'vendors', label: 'Vendors', Icon: Store, link: { to: '/manager/vendors' } },
  { key: 'saved', label: 'Saved & templates', Icon: Bookmark, link: { to: '/manager/saved' } },
  { key: 'team', label: 'Team', Icon: Users, link: { to: '/manager/team' } },
  { key: 'messages', label: 'Messages', Icon: MessageSquare, link: { to: '/manager/messages' } },
  { key: 'insights', label: 'Insights & alerts', Icon: Radar, link: { to: '/manager/insights' } },
  { key: 'ledger', label: 'Ledger', Icon: Blocks, link: { to: '/manager/ledger' } },
  { key: 'ai', label: 'AI activity', Icon: Sparkles, link: { to: '/manager/ai' } },
  { key: 'security', label: 'Security centre', Icon: ShieldCheck, link: { to: '/manager/security' } },
  { key: 'settings', label: 'Settings', Icon: Settings, link: { to: '/manager/settings' } },
];
const EXTRA: Record<string, string> = { profile: 'My profile', help: 'Help centre', activity: 'Activity log', notifications: 'Notifications' };

function ManagerShell() {
  const { data } = useSuspenseQuery(sourcingQuery);
  const { data: portal } = useSuspenseQuery(portalQuery);
  const bt = useBusinessType(data.profile.id);
  const tracking=useRouterState({select:s=>s.location.search.tracking});
  const path = useRouterState({ select: s => s.location.pathname });
  const { t } = useT();
  if (!bt.ready) return null;
  if (!bt.value) return <BusinessTypePicker onPick={bt.set} />;
  const seg = tracking && path==='/manager/invoices'?'tracking':path.replace(/^\/manager\/?/, '').split('/')[0] || 'overview';
  const mine = data.requests.filter(r => r.manager_id === data.tenant_id);
  const nav: NavItem[] = NAV.filter(n=>n.key!=='tracking'||import.meta.env.DEV).map(n => ({ ...n, label: n.key==="wallet"?t("wa.title"):n.key==="tracking"?"Tracking":t(`nav.${n.key}`) })).map(n => n.key === 'messages' ? { ...n, badge: portal.unreadMessages } : n.key === 'invoices' ? { ...n, badge: data.invoices.filter(i => i.manager_id === data.tenant_id && i.status === 'pending').length } : n);
  const searchItems: SearchItem[] = [
    ...mine.map(r => ({ group: 'Requests', label: r.title, sub: r.status === 'vendor_selected' ? 'Vendor selected' : 'Open', link: { to: '/manager/requests', search: { id: r.id } } })),
    ...data.invoices.filter(i => i.manager_id === data.tenant_id).map(i => ({ group: 'Invoices', label: i.item, sub: `${inr(invoiceSum(i))} · ${i.status}`, link: { to: '/manager/requests', search: { id: i.request_id } } })),
    ...data.vendors.map(v => ({ group: 'Vendors', label: v.business_name || v.display_name, link: { to: '/manager/messages', search: { with: v.id } } })),
  ];
  return <PortalShell role="manager" nav={nav} current={seg} crumbs={EXTRA[seg] ? [EXTRA[seg]!] : []} businessLabel={bt.app?.name} searchItems={searchItems}
    primary={['overview', 'requests', 'new-request', 'invoices']} shortcuts={{ requests: 'requests', invoices: 'invoices', newRequest: 'new-request' }}>
    <Outlet />
  </PortalShell>;
}

export function BusinessTypePicker({ onPick }: { onPick: (slug: string) => Promise<void> }) {
  const [cat, setCat] = useState(''), [sel, setSel] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => {
    const pending = takePendingApp();
    const group = pending ? businessCategories.find(c => c.options.some(o => o.slug === pending)) : undefined;
    if (pending && group) { setCat(group.slug); setSel(pending); }
  }, []);
  const category = businessCategories.find(c => c.slug === cat);
  const card = (active: boolean) => `relative rounded-xl border p-5 text-left transition ${active ? 'border-primary bg-primary/5 ring-2 ring-primary' : 'border-border bg-card hover:border-primary/50'}`;
  return <div className="min-h-dvh bg-role-wash px-[var(--page-pad)] pt-[calc(3rem+var(--safe-top))] pb-[var(--safe-bottom)]"><div className="mx-auto max-w-4xl">
    <span className="role-badge">Manager</span>
    <h1 className="mt-3 text-[clamp(1.75rem,1.3rem+2vw,2.25rem)] font-extrabold tracking-tight">Choose your business</h1>
    <p className="mt-2 text-muted-foreground">You choose this once. It is saved to your account and cannot be changed later.</p>
    {!category ? <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{businessCategories.map(c => <button key={c.slug} type="button" onClick={() => setCat(c.slug)} className={card(false)}><p className="font-bold">{c.title}</p><p className="mt-1 text-sm text-muted-foreground">{c.options.map(o => o.name).join(' · ')}</p></button>)}</div>
    : <><Button variant="ghost" className="mt-6" onClick={() => { setCat(''); setSel(''); }}><ArrowLeft />{category.title}</Button><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{category.options.map(o => <button key={o.slug} type="button" onClick={() => setSel(o.slug)} aria-pressed={sel === o.slug} className={card(sel === o.slug)}>{sel === o.slug && <Check className="absolute right-4 top-4 h-5 w-5 text-primary" />}<p className="font-bold">{o.name}</p></button>)}</div></>}
    {err && <p role="alert" className="mt-4 text-sm text-destructive">{err}</p>}
    <div className="sticky bottom-0 mt-10 flex justify-end border-t border-border bg-background/90 py-4 pb-[calc(1rem+var(--safe-bottom))] backdrop-blur"><Button size="lg" disabled={!sel || busy} onClick={async () => { setBusy(true); setErr(''); try { await onPick(sel); } catch (e) { setErr(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(false); } }}>{busy ? 'Saving…' : 'Confirm'}</Button></div>
  </div></div>;
}
