import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { saveInventoryItem } from '@/lib/sourcing-actions';
import type { RequestItem } from '@/lib/types';
import { useRun } from './shared';

/** "Add to my catalog" from a custom request line: category, name and unit come prefilled. */
export function QuickAddToCatalog({ item, onClose }: { item: RequestItem | null; onClose: () => void }) {
  const { run, busy } = useRun();
  const [category, setCategory] = useState(''), [name, setName] = useState(''), [qty, setQty] = useState(1), [price, setPrice] = useState(0), [brands, setBrands] = useState('');
  useEffect(() => {
    if (!item) return;
    setCategory(item.custom_category ?? item.category ?? 'Other'); setName(item.name); setQty(1); setPrice(0);
    setBrands((item.specs ?? '').split(',').map(p => p.split(':').map(x => x.trim())).find(([k]) => k?.toLowerCase() === 'brand')?.[1]?.replace(/^Any brand$/, '') ?? '');
  }, [item]);
  async function submit() {
    if (!category.trim() || !name.trim()) return;
    const ok = await run(() => saveInventoryItem({ data: { category: category.trim(), item: name.trim(), in_stock: qty > 0, quantity: qty, unit_price: price, brands: brands.split(',').map(b => b.trim()).filter(Boolean) } }), 'Added to your catalog.');
    if (ok) onClose();
  }
  return <Dialog open={!!item} onOpenChange={o => { if (!o) onClose(); }}>
    <DialogContent className="sm:max-w-md">
      <DialogTitle>Add to my catalog</DialogTitle>
      <DialogDescription>This was a custom item in a request. Add it so future requests show your stock.</DialogDescription>
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); void submit(); }}>
        <label className="block text-sm"><span className="mb-1 block font-medium">Category</span><input className="input-premium py-2" maxLength={150} value={category} onChange={e => setCategory(e.target.value)} required /></label>
        <label className="block text-sm"><span className="mb-1 block font-medium">Item name</span><input className="input-premium py-2" maxLength={200} value={name} onChange={e => setName(e.target.value)} required /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm"><span className="mb-1 block font-medium">Quantity{item?.unit ? ` (${item.unit})` : ''}</span><input type="number" inputMode="numeric" min={0} className="input-premium py-2" value={qty} onChange={e => setQty(Number(e.target.value))} /></label>
          <label className="block text-sm"><span className="mb-1 block font-medium">Unit price (₹)</span><input type="number" inputMode="decimal" min={0} className="input-premium py-2" value={price || ''} onChange={e => setPrice(Number(e.target.value))} /></label>
        </div>
        <label className="block text-sm"><span className="mb-1 block font-medium">Brands (comma separated)</span><input className="input-premium py-2" value={brands} onChange={e => setBrands(e.target.value)} /></label>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !name.trim() || !category.trim()}>Add to catalog</Button></div>
      </form>
    </DialogContent>
  </Dialog>;
}
