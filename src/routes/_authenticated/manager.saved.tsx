import { useState } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { Bookmark, Heart, MapPin, MessageSquare, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { sourcingQuery } from '@/lib/sourcing-query';
import { CustomChip } from '@/components/custom-item/item-details';
import { addressesKey, draftLines, favouritesKey, templatesKey, toggleFavourite, writeDraft, type RequestTemplate, type SavedAddress } from '@/lib/manager-extras';
import { useLocalList } from '@/lib/delivery/ui-state';
import { findApp, useBusinessType } from '@/lib/business-type';
import { catalogFor } from '@/lib/catalog';
import { recordActivity } from '@/lib/portal-actions';
import { useConfirm } from '@/components/portal/confirm';
import { Empty, PageTitle, Panel, shortDate } from '@/components/portal/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/_authenticated/manager/saved')({
  head: () => pageHead('Saved', 'Saved addresses, favourite vendors and request templates.'),
  component: Saved,
});

function Saved() {
  const { data } = useSuspenseQuery(sourcingQuery);
  const id = data.profile.id;
  const navigate = useNavigate();
  const confirm = useConfirm();
  const { value: businessType } = useBusinessType(id);
  const [addresses, setAddresses] = useLocalList<SavedAddress>(addressesKey(id));
  const [favs, setFavs] = useLocalList<string>(favouritesKey(id));
  const [templates, setTemplates] = useLocalList<RequestTemplate>(templatesKey(id));
  const [f, setF] = useState({ label: '', address: '' });
  const favVendors = data.partners.filter(p => favs.includes(p.id));
  const useTemplate = (t: RequestTemplate, address = '') => {
    const { lines, skipped } = draftLines(t.items, catalogFor(businessType));
    if (!lines.length) { toast.error('None of these items are in your catalog.'); return; }
    writeDraft(id, lines, { address, phone: data.profile.phone });
    if (skipped.length) toast(`Skipped: ${skipped.join(', ')}`);
    recordActivity('Started a request from a template', t.name);
    void navigate({ to: '/manager/new-request' });
  };
  return <>
    <PageTitle title="Saved" subtitle="Reuse what you order often." />
    <Tabs defaultValue="templates">
      <TabsList><TabsTrigger value="templates">Templates ({templates.length})</TabsTrigger><TabsTrigger value="vendors">Favourite vendors ({favVendors.length})</TabsTrigger><TabsTrigger value="addresses">Addresses ({addresses.length})</TabsTrigger></TabsList>
      <TabsContent value="templates" className="mt-4">{templates.length === 0 ? <Empty icon={Bookmark} title="No templates yet" action={<Button asChild variant="outline"><Link to="/manager/requests">Open my requests</Link></Button>}>Open any request and choose “Save as template” to reuse its items.</Empty> :
        <div className="grid gap-4 @xl:grid-cols-2">{templates.map(t => <Panel key={t.id} title={t.name} action={<Button size="icon" variant="ghost" aria-label="Delete template" onClick={async () => { if (await confirm({ title: 'Delete template?', description: t.name, confirmLabel: 'Delete', destructive: true })) setTemplates(x => x.filter(y => y.id !== t.id)); }}><Trash2 /></Button>}>
          <p className="text-xs text-muted-foreground">Saved {shortDate(t.created_at)} · {t.items.length} item{t.items.length > 1 ? 's' : ''}</p>
          <ul className="mt-2 space-y-1 text-sm">{t.items.slice(0, 5).map((i, k) => <li key={k} className="flex items-center justify-between gap-2"><span className="flex min-w-0 items-center gap-2">{i.photos?.[0] && <img src={i.photos[0]} alt={i.name} width={28} height={28} loading="lazy" className="h-7 w-7 shrink-0 rounded object-cover" />}<span className="truncate">{i.name}</span>{i.is_custom && <CustomChip label="Custom" />}</span><span className="shrink-0 text-muted-foreground">{i.quantity} {i.unit}</span></li>)}</ul>
          <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" onClick={() => useTemplate(t)}><RotateCcw />Use template</Button>{addresses.length > 0 && <select aria-label="Use with address" className="h-8 rounded-md border border-input bg-background px-2 text-sm" defaultValue="" onChange={e => { const a = addresses.find(x => x.id === e.target.value); if (a) useTemplate(t, a.address); }}><option value="">…with address</option>{addresses.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}</select>}</div>
        </Panel>)}</div>}</TabsContent>
      <TabsContent value="vendors" className="mt-4">{favVendors.length === 0 ? <Empty icon={Heart} title="No favourite vendors" action={<Button asChild variant="outline"><Link to="/manager/vendors">Browse vendors</Link></Button>}>Tap the heart on a vendor to keep them here.</Empty> :
        <div className="grid gap-3 sm:grid-cols-2 @xl:grid-cols-2 @4xl:grid-cols-3">{favVendors.map(v => <div key={v.id} className="flex items-center gap-3 rounded-xl border border-border bg-card p-4"><div className="min-w-0 flex-1"><p className="truncate font-semibold">{v.business_name || v.display_name}</p><p className="truncate text-xs text-muted-foreground">{findApp(v.business_type ?? null)?.name ?? 'Vendor'}</p></div><Button size="icon" variant="outline" aria-label="Message" onClick={() => navigate({ to: '/manager/messages', search: { with: v.id } })}><MessageSquare /></Button><Button size="icon" variant="ghost" aria-label="Remove favourite" onClick={() => setFavs(toggleFavourite(favs, v.id))}><Heart className="fill-current text-primary" /></Button></div>)}</div>}</TabsContent>
      <TabsContent value="addresses" className="mt-4 space-y-4">
        <Panel title="Add address"><div className="grid gap-3 sm:grid-cols-[180px_1fr_auto]"><Input placeholder="Label (e.g. Main store)" value={f.label} onChange={e => setF({ ...f, label: e.target.value })} /><Input placeholder="Full delivery address" value={f.address} onChange={e => setF({ ...f, address: e.target.value })} /><Button disabled={!f.label.trim() || f.address.trim().length < 8} onClick={() => { setAddresses(x => [...x, { id: crypto.randomUUID(), label: f.label.trim(), address: f.address.trim(), latitude: null, longitude: null }]); recordActivity('Saved an address', f.label.trim()); setF({ label: '', address: '' }); toast.success('Address saved.'); }}><Plus />Save</Button></div></Panel>
        {addresses.length === 0 ? <Empty icon={MapPin} title="No saved addresses">Save the places you deliver to and pick them when creating a request.</Empty> :
          <ul className="grid gap-3 sm:grid-cols-2">{addresses.map(a => <li key={a.id} className="flex items-start gap-3 rounded-xl border border-border bg-card p-4"><MapPin className="mt-0.5 h-4 w-4 text-primary" /><div className="min-w-0 flex-1"><p className="font-semibold">{a.label}</p><p className="text-sm text-muted-foreground">{a.address}</p></div><Button size="icon" variant="ghost" aria-label="Delete address" onClick={() => setAddresses(x => x.filter(y => y.id !== a.id))}><Trash2 /></Button></li>)}</ul>}
      </TabsContent>
    </Tabs>
  </>;
}
