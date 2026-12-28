import { MyWallet } from '@/components/payment/my-wallet';
import { Wallet } from 'lucide-react';
import { useT } from '@/lib/i18n';
import {TripBoard} from "@/components/payment/trip-board";
import { VendorTestOrders } from '@/components/payment/test-orders';
import { BusinessDocuments } from '@/components/vendor/business-documents';
import { useQuery } from '@tanstack/react-query';
import { LayoutDashboard, Inbox, FileText, Truck, BookOpen, MapPin, MessageSquare, Settings, BarChart3, Star, Clock3, Radar, Blocks, Sparkles, ShieldCheck } from 'lucide-react';
import { findApp } from '@/lib/business-type';
import { SecurityCentre } from '@/components/security/security-centre';
import { VendorAi, VendorInsights, VendorLedger } from '@/components/vendor/sections/insights';
import { portalQuery } from '@/lib/portal-query';
import { invoiceSum } from '@/lib/response-rules';
import type { sourcingWorkspace } from '@/lib/sourcing-actions';
import { PortalShell, type NavItem, type SearchItem } from '@/components/portal/portal-shell';
import { inr } from '@/components/portal/format';
import { ProfilePage } from '@/components/portal/pages/profile-page';
import { SettingsPage } from '@/components/portal/pages/settings-page';
import { NotificationsPage } from '@/components/portal/pages/notifications-page';
import { ActivityPage } from '@/components/portal/pages/activity-page';
import { HelpPage } from '@/components/portal/pages/help-page';
import { MessagesPage } from '@/components/portal/pages/messages-page';
import { IncomingRequests } from '@/components/vendor/incoming-requests';
import { VendorCatalog } from '@/components/vendor/vendor-catalog';
import { VendorOverview } from '@/components/vendor/sections/overview';
import { VendorQuotes } from '@/components/vendor/sections/quotes';
import { VendorOrders } from '@/components/vendor/sections/orders';
import { VendorAnalytics } from '@/components/vendor/sections/analytics';
import { VendorReviews } from '@/components/vendor/sections/reviews';
import { VendorBusinessTools } from '@/components/vendor/sections/business-tools';

export type VendorData = Awaited<ReturnType<typeof sourcingWorkspace>>;
export type VendorGo = (section: string, extra?: Record<string, string>) => void;

const SECTIONS = [
  ['overview', 'Overview', LayoutDashboard], ['requests', 'Incoming requests', Inbox], ['quotes', 'Quotes and invoices', FileText],
  ['orders', 'Orders and delivery', Truck], ['wallet','My Wallet',Wallet], ['tracking','Tracking',MapPin], ['catalog', 'My catalog', BookOpen], ['analytics', 'Sales analytics', BarChart3],
  ['insights', 'Insights', Radar], ['reviews', 'Reviews', Star], ['business', 'Hours and price lists', Clock3], ['profile', 'Profile and location', MapPin],
  ['messages', 'Messages', MessageSquare], ['ledger', 'Ledger explorer', Blocks], ['ai', 'AI activity', Sparkles], ['security', 'Security centre', ShieldCheck], ['settings', 'Settings', Settings],
] as const;
const SHORT: Record<string, string> = { overview: 'Home', requests: 'Requests', quotes: 'Quotes', orders: 'Orders' };
const EXTRA: Record<string, string> = { notifications: 'Notifications', activity: 'Activity log', help: 'Help centre' };

export function VendorWorkspace({ data, section, withId, go }: { data: VendorData; section: string; withId?: string | undefined; go: VendorGo }) {
  const { data: portal } = useQuery(portalQuery);
  const {t}=useT();
  const me = data.profile.id;
  const businessType = data.profile.business_type ?? null;
  const responded = new Set(data.responses.filter(r => r.vendor_id === me).map(r => r.request_id));
  const fresh = data.requests.filter(r => !responded.has(r.id) && r.business_type === businessType && r.status !== 'vendor_selected');
  const mine = data.invoices.filter(i => i.vendor_id === me);
  const lowStock = data.inventory.filter(r => r.vendor_id === me && r.in_stock && r.quantity > 0 && r.quantity <= 5).length;

  const nav: NavItem[] = SECTIONS.filter(([key])=>key!=='tracking'||import.meta.env.DEV).map(([key, label, Icon]) => ({
    key, label:key==="wallet"?t("wa.title"):label, Icon, short: SHORT[key], link: { to: '/sourcing', search: { section: key } },
    badge: key === 'requests' ? fresh.length : key === 'messages' ? portal?.unreadMessages : key === 'orders' ? mine.filter(i => i.status === 'approved').length : key === 'catalog' ? lowStock : undefined,
  }));
  const searchItems: SearchItem[] = [
    ...data.requests.filter(r => r.business_type === businessType).map(r => ({ group: 'Requests', label: r.title, sub: r.company_name, link: { to: '/sourcing', search: { section: 'requests' } } })),
    ...mine.map(i => ({ group: 'Invoices', label: i.item, sub: `${inr(invoiceSum(i))} · ${i.status}`, link: { to: '/sourcing', search: { section: 'quotes' } } })),
    ...data.inventory.filter(r => r.vendor_id === me).map(r => ({ group: 'Catalog', label: r.item, sub: r.in_stock ? `In stock · ${r.quantity}` : 'Out of stock', link: { to: '/sourcing', search: { section: 'catalog' } } })),
  ];
  const known = SECTIONS.some(s => s[0] === section) || EXTRA[section];
  const current = known ? section : 'overview';

  return <PortalShell role="vendor" nav={nav} current={current} crumbs={EXTRA[current] ? [EXTRA[current]!] : []} businessLabel={findApp(businessType)?.name} searchItems={searchItems}
    primary={['overview', 'requests', 'quotes', 'orders']} shortcuts={{ requests: 'requests', invoices: 'quotes' }}>
    {["overview","orders","notifications"].includes(current)&&<TripBoard/>}
    {current==="tracking" && <TripBoard section="tracking"/>}
    {current==="wallet" && <MyWallet/>}
    {current!=="wallet" && current!=="tracking" && <VendorTestOrders key={me} uid={me} expanded={['requests','orders','quotes','notifications','ledger'].includes(current)} />}
    {current === 'overview' && <VendorOverview data={data} go={go} />}
    {current === 'requests' && <IncomingRequests data={data} businessType={businessType} />}
    {current === 'quotes' && <VendorQuotes data={data} go={go} />}
    {current === 'orders' && <VendorOrders data={data} go={go} />}
    {current === 'catalog' && <VendorCatalog data={data} businessType={businessType} />}
    {current === 'analytics' && <VendorAnalytics data={data} go={go} />}
    {current === 'insights' && <VendorInsights data={data} />}
    {current === 'ledger' && <VendorLedger />}
    {current === 'ai' && <VendorAi />}
    {current === 'security' && <SecurityCentre role="vendor" businessType={businessType} />}
    {current === 'reviews' && <VendorReviews data={data} go={go} />}
    {current === 'business' && <VendorBusinessTools data={data} go={go} />}
    {current === 'profile' && <><ProfilePage role="vendor" businessTypeName={findApp(businessType)?.name} /><div className="mt-6"><BusinessDocuments /></div></>}
    {current === 'messages' && <MessagesPage withId={withId} onOpen={id => go('messages', id ? { with: id } : {})} />}
    {current === 'settings' && <SettingsPage role="vendor" defaultViews={SECTIONS.slice(0, 6).map(([value, label]) => ({ value, label }))} />}
    {current === 'notifications' && <NotificationsPage />}
    {current === 'activity' && <ActivityPage />}
    {current === 'help' && <HelpPage role="vendor" />}
  </PortalShell>;
}
