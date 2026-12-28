import { useMemo, useState } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { Heart, MapPin, MessageSquare, Search, Star, Store } from 'lucide-react';
import { sourcingQuery } from '@/lib/sourcing-query';
import { vendorRating, invoiceSum } from '@/lib/response-rules';
import { kmBetween } from '@/lib/delivery-actions';
import { catalogFor } from '@/lib/catalog';
import { favouritesKey, toggleFavourite } from '@/lib/manager-extras';
import { useLocalList } from '@/lib/delivery/ui-state';
import { recordActivity } from '@/lib/portal-actions';
import { Empty, PageTitle, inr } from '@/components/portal/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { pageHead } from '@/lib/page-head';
import { findApp } from '@/lib/business-type';

export const Route = createFileRoute('/_authenticated/manager/vendors')({
  head: () => pageHead('Vendors', 'Vendors in your trade with rating, distance and categories.'),
  component: Vendors,
});

function Vendors() {
  const { data } = useSuspenseQuery(sourcingQuery);
  const navigate = useNavigate();
  const [favs, setFavs] = useLocalList<string>(favouritesKey(data.profile.id));
  const [q, setQ] = useState('');
  const [onlyFav, setOnlyFav] = useState(false);
  const me = data.profile.latitude != null && data.profile.longitude != null ? { latitude: data.profile.latitude, longitude: data.profile.longitude } : null;
  const catNames = (bt: string | null | undefined, slugs: string[] = []) => { const cats = catalogFor(bt ?? null); return slugs.map(s => cats.find(c => c.slug === s)?.name ?? s); };
  const vendors = useMemo(() => data.partners.filter(p => p.role === 'vendor').map(v => {
    const spot = v.latitude != null && v.longitude != null ? { latitude: v.latitude, longitude: v.longitude } : null;
    const orders = data.invoices.filter(i => i.vendor_id === v.id && i.manager_id === data.tenant_id && ['approved', 'dispatched', 'delivered'].includes(i.status));
    return { v, km: kmBetween(me, spot), rating: vendorRating(data.invoices, v.id), cats: catNames(v.business_type, v.supply_categories), orders: orders.length, spend: orders.reduce((s, i) => s + invoiceSum(i), 0) };
  }).sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity)), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = vendors.filter(x => (!onlyFav || favs.includes(x.v.id)) && `${x.v.business_name} ${x.v.display_name} ${x.cats.join(' ')}`.toLowerCase().includes(q.toLowerCase()));

  return <>
    <PageTitle title="Vendors" subtitle={me ? 'Nearest first, from your saved location.' : 'Add your location in My profile to see distances.'} action={<Button asChild variant="outline"><Link to="/manager/new-request">New request</Link></Button>} />
    {vendors.length === 0 ? <Empty icon={Store} title="No vendors yet" action={<Button asChild><Link to="/manager/new-request">Send a request</Link></Button>}>Vendors appear here once they sign up. Sign in as a vendor in another window to test.</Empty> : <>
      <div className="mb-4 flex flex-wrap items-center gap-2"><div className="relative min-w-56 flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" placeholder="Search vendors or categories" value={q} onChange={e => setQ(e.target.value)} /></div>
        <Button variant={onlyFav ? 'secondary' : 'ghost'} onClick={() => setOnlyFav(!onlyFav)}><Heart className={onlyFav ? 'fill-current' : ''} />Favourites ({favs.length})</Button></div>
      {shown.length === 0 ? <Empty title="No vendors match">Try a different search.</Empty> :
        <div className="grid-tiles [--tile-min:16rem]">{shown.map(({ v, km, rating, cats, orders, spend }) => <article key={v.id} className="flex flex-col rounded-xl border border-border bg-card p-5 transition hover:border-primary/40 hover:shadow-glow">
          <div className="flex items-start gap-3">
            {v.photo ? <img src={v.photo} alt="" loading="lazy" decoding="async" width={44} height={44} className="h-11 w-11 shrink-0 rounded-full object-cover" /> : <span className="flex h-11 w-11 items-center justify-center rounded-full bg-secondary font-bold text-primary">{(v.business_name || v.display_name).slice(0, 1).toUpperCase()}</span>}
            <div className="min-w-0 flex-1"><p className="truncate font-bold">{v.business_name || v.display_name}</p><p className="truncate text-xs text-muted-foreground">{findApp(v.business_type ?? null)?.name ?? 'Business type not set'}</p></div>
            <button type="button" aria-label={favs.includes(v.id) ? 'Remove from favourites' : 'Add to favourites'} onClick={() => { setFavs(toggleFavourite(favs, v.id)); if (!favs.includes(v.id)) recordActivity('Added a favourite vendor', v.business_name || v.display_name); }} className="rounded-md p-1.5 text-primary hover:bg-secondary"><Heart className={`h-5 w-5 ${favs.includes(v.id) ? 'fill-current' : ''}`} /></button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <span className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5"><MapPin className="h-3 w-3" />{km != null ? `${km} km` : 'Distance unknown'}</span>
            {rating != null ? <span className="inline-flex items-center gap-1 rounded-md bg-warning/15 px-2 py-0.5 font-semibold text-warning"><Star className="h-3 w-3 fill-current" />{rating.toFixed(1)}</span> : <span className="rounded-md bg-primary/10 px-2 py-0.5 font-semibold text-primary">New</span>}
            {orders > 0 && <span className="rounded-md bg-secondary px-2 py-0.5">{orders} order{orders > 1 ? 's' : ''} · {inr(spend)}</span>}
          </div>
          <div className="mt-3 flex flex-1 flex-wrap content-start gap-1.5">{cats.length ? cats.slice(0, 5).map(c => <span key={c} className="rounded-full border border-border px-2 py-0.5 text-xs">{c}</span>) : <span className="text-xs text-muted-foreground">Categories not set</span>}{cats.length > 5 && <span className="text-xs text-muted-foreground">+{cats.length - 5} more</span>}</div>
          <Button className="mt-4" variant="outline" onClick={() => navigate({ to: '/manager/messages', search: { with: v.id } })}><MessageSquare />Message</Button>
        </article>)}</div>}
    </>}
  </>;
}
