import { useMemo, useState } from 'react';
import { SlidingIndicator } from '@/components/motion/sliding-indicator';
import { StackTable } from '@/components/portal/stack-table';
import { OptimisticSwitch } from '@/components/portal/optimistic-switch';
import { Plus, Search, BookOpen, AlertTriangle } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { useLocal } from '@/lib/delivery/ui-state';
import { initialStockSettings, vendorKeys } from '@/lib/vendor-extras';
import { Empty, PageTitle } from '@/components/portal/format';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { catalogFor } from '@/lib/catalog';
import { Highlight, useDebounced } from '@/components/catalog-search';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { X } from 'lucide-react';
import { bulkUpdateInventory, saveInventoryItem } from '@/lib/sourcing-actions';
import type { InventoryItem } from '@/lib/types';
import { shortDate, useRun, type WorkspaceData } from './shared';

type Filter = 'all' | 'in' | 'out' | 'low';

/** Inventory table. Stock badges on incoming requests read from these rows. */
export function VendorCatalog({ data, businessType }: { data: WorkspaceData; businessType: string | null }) {
  const { run, busy } = useRun();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [sel, setSel] = useState<string[]>([]);
  const [bulkQty, setBulkQty] = useState(''), [bulkPct, setBulkPct] = useState('');
  const [stockCfg] = useLocal(vendorKeys.stock(data.profile.id), initialStockSettings);
  const isLow = (r: InventoryItem) => r.in_stock && r.quantity <= stockCfg.threshold;
  const rows = data.inventory.filter(r => r.vendor_id === data.profile.id);
  const catalog = catalogFor(businessType);
  const order = catalog.map(c => c.name);
  const dq = useDebounced(q);
  const specText = useMemo(() => new Map(catalog.flatMap(c => c.items.map(i => [i.name, i.specs.flatMap(sp => [sp.name, ...sp.options]).join(' ')] as const))), [catalog]);

  const groups = useMemo(() => {
    const terms = dq.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const shown = rows.filter(r => { if (!(filter === 'all' || (filter === 'low' ? isLow(r) : filter === 'in' ? r.in_stock : !r.in_stock))) return false; const h = `${r.item} ${r.category} ${r.brands.join(' ')} ${specText.get(r.item) ?? ''}`.toLowerCase(); return terms.every(t => h.includes(t)); });
    const map = new Map<string, InventoryItem[]>();
    shown.forEach(r => map.set(r.category, [...(map.get(r.category) ?? []), r]));
    return [...map.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, filter, dq, stockCfg.threshold, specText]);

  const save = (r: InventoryItem, patch: Partial<InventoryItem>) => {
    const next = { ...r, ...patch };
    return run(() => saveInventoryItem({ data: { id: next.id, category: next.category, item: next.item, in_stock: next.in_stock, quantity: next.quantity, unit_price: next.unit_price, brands: next.brands } }), 'Catalog updated.');
  };
  const counts = { all: rows.length, in: rows.filter(r => r.in_stock).length, out: rows.filter(r => !r.in_stock).length, low: rows.filter(isLow).length };
  const visibleIds = groups.flatMap(([, items]) => items.map(i => i.id));
  const bulk = async (patch: { in_stock?: boolean; quantity?: number; price_change_percent?: number }, msg: string) => { if (await run(() => bulkUpdateInventory({ data: { ids: sel, ...patch } }), msg)) { setSel([]); setBulkQty(''); setBulkPct(''); } };
  if (!rows.length) return <><PageTitle title="My catalog" /><Empty icon={BookOpen} title="Your catalog is empty" action={<Button onClick={() => setAdding(true)}><Plus />Add item</Button>}>Add the items you sell. Stock badges on incoming requests read from this table.</Empty><AddItemDialog open={adding} onClose={() => setAdding(false)} catalog={catalog} existing={[]} /></>;

  return <div className="space-y-4">
    <PageTitle title="My catalog" subtitle="Switch on what you have. Incoming request badges read from this table." />
    <div className="has-indicator flex flex-wrap items-center gap-2">
      <SlidingIndicator selector='[aria-pressed="true"]' className="segment-pill" />
      {(['all', 'in', 'out', 'low'] as const).map(f => <Button key={f} size="sm" aria-pressed={filter === f} variant={filter === f ? 'secondary' : 'ghost'} onClick={() => setFilter(f)}>{f === 'low' && <AlertTriangle className="text-warning" />}{{ all: 'All', in: 'In stock', out: 'Out of stock', low: 'Low stock' }[f]} ({counts[f]})</Button>)}
      <div className="relative ml-auto w-full sm:w-64"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><input type="search" aria-label="Search my catalog" className="input-premium py-2 pl-9 pr-9" placeholder="Search items, brands, specs" value={q} onKeyDown={e => { if (e.key === 'Escape') setQ(''); }} onChange={e => setQ(e.target.value)} />{q && <button type="button" aria-label="Clear search" onClick={() => setQ('')} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>}</div>
      <span className="w-full text-xs text-muted-foreground sm:w-auto" aria-live="polite">{visibleIds.length} of {rows.length} items</span>
      <Button onClick={() => setAdding(true)}><Plus />Add item</Button>
    </div>
    {sel.length > 0 && <div className="sticky top-16 z-10 flex flex-wrap items-center gap-2 rounded-xl border border-primary/40 bg-secondary p-3 text-sm shadow-glow">
      <b>{sel.length} selected</b>
      <Button size="sm" disabled={busy} onClick={() => bulk({ in_stock: true }, 'Marked in stock.')}>In stock</Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => bulk({ in_stock: false }, 'Marked out of stock.')}>Out of stock</Button>
      <span className="flex items-center gap-1"><Input type="number" inputMode="decimal" min={0} className="h-8 w-20" placeholder="Qty" value={bulkQty} onChange={e => setBulkQty(e.target.value)} /><Button size="sm" variant="outline" disabled={busy || bulkQty === ''} onClick={() => bulk({ quantity: Number(bulkQty) }, 'Quantity updated.')}>Set qty</Button></span>
      <span className="flex items-center gap-1"><Input type="number" inputMode="decimal" className="h-8 w-20" placeholder="± %" value={bulkPct} onChange={e => setBulkPct(e.target.value)} /><Button size="sm" variant="outline" disabled={busy || bulkPct === ''} onClick={() => bulk({ price_change_percent: Number(bulkPct) }, 'Prices updated.')}>Change price</Button></span>
      <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSel([])}>Clear</Button>
    </div>}
    <StackTable className="rounded-lg border border-border bg-card">
      <table className="w-full min-w-[820px] text-left text-sm">
        <thead className="bg-muted text-muted-foreground"><tr><th className="w-10 px-3"><Checkbox aria-label="Select all shown" checked={visibleIds.length > 0 && visibleIds.every(i => sel.includes(i))} onCheckedChange={v => setSel(v ? visibleIds : [])} /></th>{['Category', 'Item', 'In stock', 'Qty available', 'Unit price', 'Brands', 'Last updated'].map(h => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}</tr></thead>
        <tbody>{groups.length === 0 ? <tr><td colSpan={8} className="px-3 py-10 text-center text-muted-foreground">No items match.</td></tr> :
          groups.flatMap(([cat, items]) => items.map((r, k) => <tr key={r.id} className={`border-t border-border align-middle ${sel.includes(r.id) ? 'bg-secondary/40' : ''}`}>
            <td className="px-3"><Checkbox aria-label={`Select ${r.item}`} checked={sel.includes(r.id)} onCheckedChange={v => setSel(x => v ? [...x, r.id] : x.filter(y => y !== r.id))} /></td>
            {k === 0 && <td rowSpan={items.length} className="max-w-48 border-r border-border bg-secondary/30 px-3 py-2 align-top text-xs font-semibold text-primary">{cat}</td>}
            <td className="px-3 py-2 font-medium"><Highlight text={r.item} query={dq} />{isLow(r) && <span className="ml-2 whitespace-nowrap rounded-md bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold text-warning">Low stock</span>}</td>
            <td className="px-3 py-2"><OptimisticSwitch checked={r.in_stock} aria-label={`${r.item} in stock`} onCheckedChange={v => save(r, { in_stock: v, quantity: v && r.quantity === 0 ? 1 : v ? r.quantity : 0 })} /></td>
            <td className="px-3 py-2"><input type="number" inputMode="decimal" min={0} aria-label={`${r.item} quantity`} defaultValue={r.quantity} key={`q${r.updated_at}`} className="input-premium w-20 py-1" onBlur={e => { const v = Number(e.target.value); if (v !== r.quantity) save(r, { quantity: v, in_stock: v > 0 }); }} /></td>
            <td className="px-3 py-2"><input type="number" inputMode="decimal" min={0} aria-label={`${r.item} unit price`} defaultValue={r.unit_price} key={`p${r.updated_at}`} className="input-premium w-28 py-1" onBlur={e => { const v = Number(e.target.value); if (v !== r.unit_price) save(r, { unit_price: v }); }} /></td>
            <td className="px-3 py-2 text-xs">{r.brands.join(', ') || '—'}</td>
            <td className="px-3 py-2 text-xs text-muted-foreground">{shortDate(r.updated_at)}</td>
          </tr>))}</tbody>
      </table>
    </StackTable>
    <AddItemDialog open={adding} onClose={() => setAdding(false)} catalog={catalog} existing={rows.map(r => r.item)} />
  </div>;
}

function AddItemDialog({ open, onClose, catalog, existing }: { open: boolean; onClose: () => void; catalog: ReturnType<typeof catalogFor>; existing: string[] }) {
  const { run, busy } = useRun();
  const [filterCat, setFilterCat] = useState(''), [cat, setCat] = useState(''), [item, setItem] = useState(''), [qty, setQty] = useState(1), [price, setPrice] = useState(0), [brands, setBrands] = useState('');
  const category = catalog.find(c => c.slug === cat);
  const groups = catalog.filter(c => !filterCat || c.slug === filterCat).map(c => ({ c, items: c.items.filter(i => !existing.includes(i.name)) })).filter(g => g.items.length);
  const reset = () => { setFilterCat(''); setCat(''); setItem(''); setQty(1); setPrice(0); setBrands(''); };
  async function submit() {
    if (!category || !item) return;
    const ok = await run(() => saveInventoryItem({ data: { category: category.name, item, in_stock: qty > 0, quantity: qty, unit_price: price, brands: brands.split(',').map(b => b.trim()).filter(Boolean) } }), 'Item added to your catalog.');
    if (ok) { onClose(); reset(); }
  }
  return <Dialog open={open} onOpenChange={o => { if (!o) onClose(); }}>
    <DialogContent className="sm:max-w-md">
      <DialogTitle>Add item</DialogTitle><DialogDescription>Search your trade's catalog. Picking an item sets its category.</DialogDescription>
      <label className="text-sm"><span className="mb-1 block font-medium">Category filter (optional)</span><select className="input-premium py-2" value={filterCat} onChange={e => setFilterCat(e.target.value)}><option value="">All categories</option>{catalog.map(c => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select></label>
      {item && category ? <div className="flex items-center justify-between gap-2 rounded-lg border border-primary bg-secondary px-3 py-2 text-sm"><span><b>{item}</b><span className="block text-xs text-muted-foreground">{category.name}</span></span><Button size="sm" variant="ghost" onClick={() => { setItem(''); setCat(''); }}>Change</Button></div> :
        <Command className="rounded-lg border border-border" filter={(value, search) => search.toLowerCase().split(/\s+/).filter(Boolean).every(w => value.toLowerCase().includes(w)) ? 1 : 0}>
          <CommandInput autoFocus placeholder="Search items or specs…" />
          <CommandList className="max-h-60">
            <CommandEmpty>{groups.length ? 'No items match.' : 'All items already added.'}</CommandEmpty>
            {groups.map(g => <CommandGroup key={g.c.slug} heading={g.c.name}>{g.items.map(i => <CommandItem key={i.slug} value={`${i.name} ${g.c.name} ${i.description} ${i.specs.flatMap(sp => sp.options).join(' ')} ${g.c.slug}/${i.slug}`} onSelect={() => { setCat(g.c.slug); setItem(i.name); }}>{i.name}</CommandItem>)}</CommandGroup>)}
          </CommandList>
        </Command>}
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm"><span className="mb-1 block font-medium">Quantity</span><input type="number" inputMode="decimal" min={0} className="input-premium py-2" value={qty} onChange={e => setQty(Number(e.target.value))} /></label>
        <label className="text-sm"><span className="mb-1 block font-medium">Unit price (₹)</span><input type="number" inputMode="decimal" min={0} className="input-premium py-2" value={price || ''} onChange={e => setPrice(Number(e.target.value))} /></label>
      </div>
      <label className="text-sm"><span className="mb-1 block font-medium">Brands (comma separated)</span><input className="input-premium py-2" value={brands} onChange={e => setBrands(e.target.value)} /></label>
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={submit} disabled={busy || !item}>Add item</Button></div>
    </DialogContent>
  </Dialog>;
}
