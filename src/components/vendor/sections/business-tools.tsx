import { useState } from 'react';
import { Plus, Tag as TagIcon, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { VendorData, VendorGo } from '@/components/vendor-workspace';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Empty, PageTitle, Panel, inr } from '@/components/portal/format';
import { useConfirm } from '@/components/portal/confirm';
import { useLocal, useLocalList } from '@/lib/delivery/ui-state';
import { recordActivity } from '@/lib/portal-actions';
import { acceptReasons } from '@/lib/response-rules';
import { saveInventoryItem } from '@/lib/sourcing-actions';
import { applyPriceList, initialHoliday, initialHours, initialStockSettings, vendorKeys, type PriceList, type QuoteTemplate } from '@/lib/vendor-extras';

export function VendorBusinessTools({ data, go }: { data: VendorData; go: VendorGo }) {
  void go;
  const id = data.profile.id;
  return <div>
    <PageTitle title="Hours and price lists" subtitle="Business hours, holiday mode, price lists, quote templates and stock alerts." />
    <Tabs defaultValue="hours">
      <TabsList className="mb-5 flex h-auto flex-wrap justify-start"><TabsTrigger value="hours">Business hours</TabsTrigger><TabsTrigger value="holiday">Holiday mode</TabsTrigger><TabsTrigger value="prices">Price lists</TabsTrigger><TabsTrigger value="templates">Quote templates</TabsTrigger><TabsTrigger value="stock">Low-stock alerts</TabsTrigger></TabsList>
      <TabsContent value="hours"><Hours id={id} /></TabsContent>
      <TabsContent value="holiday"><Holiday id={id} /></TabsContent>
      <TabsContent value="prices"><PriceLists data={data} /></TabsContent>
      <TabsContent value="templates"><Templates id={id} /></TabsContent>
      <TabsContent value="stock"><Stock id={id} /></TabsContent>
    </Tabs>
  </div>;
}

function Hours({ id }: { id: string }) {
  const [hours, setHours] = useLocal(vendorKeys.hours(id), initialHours);
  const [draft, setDraft] = useState(hours.days);
  const set = (k: number, p: Partial<typeof draft[number]>) => setDraft(d => d.map((x, i) => i === k ? { ...x, ...p } : x));
  return <Panel title="Weekly hours" action={<Button size="sm" onClick={() => { setHours({ configured: true, days: draft }); recordActivity('Updated business hours', ''); toast.success('Business hours saved.'); }}>Save hours</Button>}>
    <ul className="divide-y divide-border">{draft.map((d, k) => <li key={d.day} className="flex flex-wrap items-center gap-3 py-2.5 text-sm"><span className="w-28 font-medium">{d.day}</span>
      <label className="flex items-center gap-2"><Switch checked={!d.closed} onCheckedChange={v => set(k, { closed: !v })} aria-label={`${d.day} open`} />{d.closed ? 'Closed' : 'Open'}</label>
      {!d.closed && <><Input type="time" className="w-32" value={d.open} onChange={e => set(k, { open: e.target.value })} /><span>to</span><Input type="time" className="w-32" value={d.close} onChange={e => set(k, { close: e.target.value })} /></>}
    </li>)}</ul>
  </Panel>;
}

function Holiday({ id }: { id: string }) {
  const [h, setH] = useLocal(vendorKeys.holiday(id), initialHoliday);
  return <Panel title="Holiday mode" action={<Switch checked={h.enabled} onCheckedChange={enabled => { setH({ enabled }); recordActivity(enabled ? 'Turned on holiday mode' : 'Turned off holiday mode', ''); toast(enabled ? 'Holiday mode on. Managers still see your quotes.' : 'Holiday mode off.'); }} aria-label="Holiday mode" />}>
    <p className="mb-4 text-sm text-muted-foreground">Shows a banner on your workspace and marks your shop as closed. Nothing is answered automatically.</p>
    <div className="grid max-w-xl gap-3 sm:grid-cols-2">
      <div className="space-y-1.5"><Label>From</Label><Input type="date" value={h.from} onChange={e => setH({ from: e.target.value })} /></div>
      <div className="space-y-1.5"><Label>To</Label><Input type="date" value={h.to} onChange={e => setH({ to: e.target.value })} /></div>
      <div className="space-y-1.5 sm:col-span-2"><Label>Message</Label><Textarea rows={2} value={h.message} onChange={e => setH({ message: e.target.value })} placeholder="Back on Monday. Orders ship after we return." maxLength={300} /></div>
    </div>
  </Panel>;
}

function PriceLists({ data }: { data: VendorData }) {
  const id = data.profile.id;
  const confirm = useConfirm();
  const [lists, setLists] = useLocalList<PriceList>(vendorKeys.priceLists(id));
  const [name, setName] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const rows = data.inventory.filter(r => r.vendor_id === id);
  const current = lists.find(l => l.id === openId);
  async function apply(l: PriceList) {
    const changes = applyPriceList(rows, l, id);
    if (!changes.length) { toast.error('Add special prices first.'); return; }
    if (!await confirm({ title: `Apply “${l.name}”?`, description: `${changes.length} catalog price${changes.length > 1 ? 's' : ''} will change.`, confirmLabel: 'Apply prices' })) return;
    for (const r of changes) await saveInventoryItem({ data: { id: r.id, category: r.category, item: r.item, in_stock: r.in_stock, quantity: r.quantity, unit_price: r.unit_price, brands: r.brands } });
    toast.success('Catalog prices updated.');
  }
  return <div className="grid gap-4 @2xl:grid-cols-[280px_1fr]">
    <Panel title="Your price lists">
      <form className="mb-3 flex gap-2" onSubmit={e => { e.preventDefault(); if (!name.trim()) return; const l = { id: crypto.randomUUID(), name: name.trim(), items: [] }; setLists(x => [...x, l]); setOpenId(l.id); setName(''); recordActivity('Created a price list', l.name); }}><Input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Bulk 50+" /><Button size="icon" aria-label="Add price list"><Plus /></Button></form>
      {lists.length === 0 ? <p className="text-sm text-muted-foreground">No price lists yet.</p> : <ul className="space-y-1">{lists.map(l => <li key={l.id}><button type="button" onClick={() => setOpenId(l.id)} className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm ${openId === l.id ? 'bg-secondary font-semibold' : 'hover:bg-muted'}`}><span className="flex items-center gap-2"><TagIcon className="h-3.5 w-3.5 text-primary" />{l.name}</span><span className="text-xs text-muted-foreground">{l.items.length}</span></button></li>)}</ul>}
    </Panel>
    {!current ? <Empty icon={TagIcon} title="Pick or create a price list">Set special prices per item, then apply the list to your catalog in one step.</Empty> :
      <Panel title={current.name} action={<div className="flex gap-2"><Button size="sm" onClick={() => apply(current)}>Apply to catalog</Button><Button size="sm" variant="ghost" aria-label="Delete list" onClick={async () => { if (await confirm({ title: `Delete “${current.name}”?`, destructive: true, confirmLabel: 'Delete' })) { setLists(x => x.filter(y => y.id !== current.id)); setOpenId(null); } }}><Trash2 /></Button></div>}>
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">Your catalog is empty.</p> : <div className="max-h-[480px] overflow-y-auto"><table className="w-full text-sm"><thead className="text-left text-muted-foreground"><tr><th className="py-2">Item</th><th>Catalog price</th><th>Special price (₹)</th></tr></thead>
          <tbody>{rows.map(r => { const v = current.items.find(i => i.inventoryId === r.id)?.price; return <tr key={r.id} className="border-t border-border"><td className="py-2 pr-2">{r.item}</td><td className="text-muted-foreground">{r.unit_price ? inr(r.unit_price) : '—'}</td>
            <td><Input type="number" inputMode="decimal" min={0} className="h-8 w-28" defaultValue={v ?? ''} onBlur={e => { const n = e.target.value === '' ? null : Number(e.target.value); setLists(x => x.map(l => l.id !== current.id ? l : { ...l, items: [...l.items.filter(i => i.inventoryId !== r.id), ...(n != null && n >= 0 ? [{ inventoryId: r.id, price: n }] : [])] })); }} /></td></tr>; })}</tbody></table></div>}
      </Panel>}
  </div>;
}

function Templates({ id }: { id: string }) {
  const [list, setList] = useLocalList<QuoteTemplate>(vendorKeys.templates(id));
  const [t, setT] = useState<Omit<QuoteTemplate, 'id'>>({ name: '', reasons: [], message: '', delivery_eta: '' });
  return <div className="grid gap-4 @xl:grid-cols-2">
    <Panel title="New quote template">
      <div className="space-y-3">
        <div className="space-y-1.5"><Label>Name</Label><Input value={t.name} onChange={e => setT({ ...t, name: e.target.value })} placeholder="e.g. Ready stock, same day" /></div>
        <div className="space-y-1.5"><Label>Reason tags</Label><div className="flex flex-wrap gap-2">{acceptReasons.map(r => { const on = t.reasons.includes(r.key); return <button key={r.key} type="button" onClick={() => setT({ ...t, reasons: on ? t.reasons.filter(x => x !== r.key) : [...t.reasons, r.key] })} className={`rounded-full border px-3 py-1 text-xs ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:border-primary'}`}>{r.label}</button>; })}</div></div>
        <div className="space-y-1.5"><Label>Message</Label><Textarea rows={2} value={t.message} onChange={e => setT({ ...t, message: e.target.value })} maxLength={500} /></div>
        <div className="space-y-1.5"><Label>Delivery estimate</Label><Input value={t.delivery_eta} onChange={e => setT({ ...t, delivery_eta: e.target.value })} placeholder="e.g. Same day" /></div>
        <Button disabled={!t.name.trim() || !t.reasons.length} onClick={() => { setList(x => [...x, { ...t, id: crypto.randomUUID() }]); recordActivity('Saved a quote template', t.name); setT({ name: '', reasons: [], message: '', delivery_eta: '' }); toast.success('Template saved. Use it from the Accept dialog.'); }}><Plus />Save template</Button>
      </div>
    </Panel>
    <Panel title="Saved templates">{list.length === 0 ? <p className="text-sm text-muted-foreground">No templates yet.</p> : <ul className="space-y-2">{list.map(x => <li key={x.id} className="flex items-start justify-between gap-3 rounded-lg border border-border p-3 text-sm"><div><p className="font-semibold">{x.name}</p><p className="text-xs text-muted-foreground">{x.reasons.map(r => acceptReasons.find(a => a.key === r)?.label).join(' · ')}{x.delivery_eta ? ` · ${x.delivery_eta}` : ''}</p>{x.message && <p className="mt-1 text-muted-foreground">“{x.message}”</p>}</div><Button size="icon" variant="ghost" aria-label="Delete template" onClick={() => setList(l => l.filter(y => y.id !== x.id))}><Trash2 /></Button></li>)}</ul>}</Panel>
  </div>;
}

function Stock({ id }: { id: string }) {
  const [s, setS] = useLocal(vendorKeys.stock(id), initialStockSettings);
  return <Panel title="Low-stock alerts"><p className="mb-3 text-sm text-muted-foreground">Items in stock at or below this quantity are flagged on Overview and in My catalog.</p>
    <div className="flex max-w-xs items-end gap-2"><div className="flex-1 space-y-1.5"><Label>Threshold (units)</Label><Input type="number" inputMode="decimal" min={0} value={s.threshold} onChange={e => setS({ threshold: Math.max(0, Number(e.target.value)) })} /></div></div></Panel>;
}
