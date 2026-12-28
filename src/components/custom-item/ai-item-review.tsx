import { useMemo, useState, type ReactNode } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { AiApprovalGate } from '@/components/ai/approval-gate';
import { ToneChip } from '@/components/trust/kit';
import { Button } from '@/components/ui/button';
import type { CatalogCategory } from '@/lib/catalog';
import { emptyCustomForm, OTHER_CATEGORY, OTHER_UNIT, unitPresetsFor, validateCustomItem, type CustomItemForm } from '@/lib/custom-item';
import { confidenceLevel, type ItemImageAnalysis } from '@/services/llm-service';

type Row = { key: string; value: string; confidence: number };
const LOW = 0.5;

export function ConfidenceChip({ value }: { value: number }) {
  const level = confidenceLevel(value);
  const tone = level === 'High' ? 'border-success/40 bg-success/10' : level === 'Medium' ? 'border-border bg-muted' : 'border-warning/60 bg-warning/15';
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold text-foreground ${tone}`} title={`${Math.round(value * 100)}% sure`}>{level}<span className="sr-only"> confidence</span></span>;
}

/** The AI result as an editable form inside the approval gate. Nothing is applied until "Apply". */
export function AiItemReview({ result, photos, photoNames, catalog, businessType, onApply, onManual, onUseCatalog }: {
  result: ItemImageAnalysis; photos: string[]; photoNames: string[]; catalog: CatalogCategory[]; businessType: string | null;
  onApply: (form: CustomItemForm) => void; onManual: () => void; onUseCatalog?: (categorySlug: string, itemSlug: string) => void;
}) {
  const units = unitPresetsFor(businessType);
  const initial = useMemo(() => ({
    name: result.name.value, categorySlug: result.category.value.slug ?? OTHER_CATEGORY,
    newCategory: '', unit: result.unit.value, quantity: result.quantity.value,
    specs: result.specs.map(s => ({ key: s.key, value: s.value, confidence: s.confidence })) as Row[],
  }), [result]);
  const [v, setV] = useState(initial);
  const conf: Record<string, number> = { name: result.name.confidence, category: result.category.confidence, unit: result.unit.confidence, quantity: result.quantity.confidence,
    ...Object.fromEntries(initial.specs.map((s, i) => [`spec-${i}`, s.confidence])) };
  const [reviewed, setReviewed] = useState<Set<string>>(new Set());
  const touch = (k: string) => setReviewed(r => new Set(r).add(k));
  const pending = Object.entries(conf).filter(([k, c]) => c < LOW && !reviewed.has(k)).map(([k]) => k);
  const changed = JSON.stringify(v) !== JSON.stringify(initial);

  const brand = v.specs.find(s => s.key.toLowerCase() === 'brand')?.value.trim() ?? '';
  const form = emptyCustomForm({
    categorySlug: v.categorySlug, newCategory: v.newCategory, name: v.name, quantity: v.quantity,
    unit: units.includes(v.unit) ? v.unit : OTHER_UNIT, unitOther: units.includes(v.unit) ? '' : v.unit,
    brand, anyBrand: !brand, specs: v.specs.filter(s => s.key.toLowerCase() !== 'brand').map(({ key, value }) => ({ key, value })),
    photos, photoNames,
  });
  const errors = validateCustomItem(form);
  const blocked = pending.length > 0 || Object.keys(errors).length > 0;

  const field = (k: string, label: string, control: ReactNode, err?: string) => {
    const low = conf[k] !== undefined && conf[k]! < LOW && !reviewed.has(k);
    return <div className={`rounded-lg border p-3 ${low ? 'border-warning bg-warning/10' : 'border-border bg-card'}`}>
      <div className="mb-1.5 flex flex-wrap items-center gap-2"><label htmlFor={`ai-${k}`} className="text-sm font-medium">{label}</label>{conf[k] !== undefined && <ConfidenceChip value={conf[k]!} />}
        {low && <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={() => touch(k)}><CheckCircle2 />Looks right</Button>}
        {conf[k] !== undefined && conf[k]! < LOW && reviewed.has(k) && <span className="ml-auto text-xs text-success">Checked</span>}</div>
      {control}
      {low && <p className="mt-1 text-xs text-muted-foreground">Low confidence — check this before applying.</p>}
      {err && <p role="alert" className="mt-1 text-sm text-destructive">{err}</p>}
    </div>;
  };

  return <AiApprovalGate feature="item_photo" summary={`Photo suggestion: ${v.name}`} detail={`Category: ${catalog.find(c => c.slug === v.categorySlug)?.name ?? (v.newCategory || 'Other')}; ${changed ? 'edited before applying' : 'applied as suggested'}`}
    label="AI suggestion, you review" badge={<ToneChip tone="muted">{result.source}</ToneChip>} approveLabel="Apply" rejectLabel="Fill manually instead"
    approveDecision={changed ? 'edited' : 'approved'} approveDisabled={blocked} quiet onApprove={() => onApply(form)} onReject={onManual}>
    {result.catalog_match && onUseCatalog && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-success/40 bg-success/10 p-3 text-sm">
      <span>This looks like <b>{result.catalog_match.item_name}</b> from your catalog.</span>
      <Button type="button" size="sm" variant="outline" onClick={() => onUseCatalog(result.catalog_match!.category_slug, result.catalog_match!.item_slug)}>Use catalog item</Button>
    </div>}
    {field('name', 'Item name', <>
      <input id="ai-name" className="input-premium" value={v.name} maxLength={80} onChange={e => { setV({ ...v, name: e.target.value }); touch('name'); }} />
      {result.alternatives.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs"><span className="text-muted-foreground">Or maybe:</span>
        {result.alternatives.map(a => <button type="button" key={a} aria-pressed={v.name === a} onClick={() => { setV({ ...v, name: a }); touch('name'); }} className={`rounded-full border px-2.5 py-1 ${v.name === a ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:border-primary'}`}>{a}</button>)}</div>}
    </>, errors.name)}
    {field('category', 'Category', <>
      <select id="ai-category" className="input-premium" value={v.categorySlug} onChange={e => { setV({ ...v, categorySlug: e.target.value }); touch('category'); }}>
        {catalog.map(c => <option key={c.slug} value={c.slug}>{c.name}</option>)}<option value={OTHER_CATEGORY}>Other category…</option></select>
      {v.categorySlug === OTHER_CATEGORY && <input aria-label="New category name" className="input-premium mt-2" placeholder="New category name" value={v.newCategory} onChange={e => { setV({ ...v, newCategory: e.target.value }); touch('category'); }} />}
    </>, errors.category ?? errors.newCategory)}
    <div className="grid grid-cols-2 gap-3">
      {field('quantity', 'Quantity', <input id="ai-quantity" type="number" inputMode="numeric" min={1} className="input-premium" value={v.quantity} onChange={e => { setV({ ...v, quantity: Number(e.target.value) }); touch('quantity'); }} />, errors.quantity)}
      {field('unit', 'Unit', <input id="ai-unit" list="ai-unit-presets" className="input-premium" value={v.unit} onChange={e => { setV({ ...v, unit: e.target.value }); touch('unit'); }} />, errors.unit)}
      <datalist id="ai-unit-presets">{units.map(u => <option key={u} value={u} />)}</datalist>
    </div>
    {v.specs.length > 0 && <div className="space-y-2"><p className="text-sm font-medium">Details seen in the photo</p>
      {v.specs.map((s, i) => <div key={i}>{field(`spec-${i}`, s.key, <input id={`ai-spec-${i}`} className="input-premium" value={s.value} onChange={e => { const specs = v.specs.map((x, k) => k === i ? { ...x, value: e.target.value } : x); setV({ ...v, specs }); touch(`spec-${i}`); }} />)}</div>)}</div>}
    <p className="text-xs text-muted-foreground" aria-live="polite">{pending.length ? `Check ${pending.length} highlighted field${pending.length === 1 ? '' : 's'} before applying.` : Object.keys(errors).length ? 'Fix the fields marked in red before applying.' : 'Ready. Press Apply to add it to your request.'}</p>
  </AiApprovalGate>;
}
