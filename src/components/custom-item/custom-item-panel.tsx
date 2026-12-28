import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { Info, Loader2, Minus, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { useConfirm } from '@/components/portal/confirm';
import { ToneChip } from '@/components/trust/kit';
import { useViewport } from '@/hooks/use-media';
import type { CatalogCategory, CatalogItem } from '@/lib/catalog';
import {
  customRequestItem, emptyCustomForm, lineFromForm, MAX_SPECS, NOTE_MAX, OTHER_CATEGORY, OTHER_UNIT, specSuggestions, suggestCatalogItems, unitPresetsFor,
  validateCustomItem, type CustomErrors, type CustomItemForm,
} from '@/lib/custom-item';
import { analyseItemImage, isLowConfidence, type ItemImageAnalysis } from '@/services/llm-service';
import { AiItemReview } from './ai-item-review';
import { PhotoPicker } from './photo-picker';
import { RequestItemDetails } from './item-details';

export type PanelTab = 'manual' | 'photo';
/** Everything the panel needs to survive a refresh (kept in the New request draft). */
export type PanelState = { tab: PanelTab; form: CustomItemForm; hint: string; pristine: string; editingId?: string | undefined; notice?: string | undefined };
export const newPanelState = (form: CustomItemForm, tab: PanelTab = 'manual', editingId?: string): PanelState =>
  ({ tab, form, hint: '', pristine: JSON.stringify(form), ...(editingId ? { editingId } : {}) });

const FIELD_ORDER: (keyof CustomErrors)[] = ['category', 'newCategory', 'name', 'quantity', 'unit', 'specs', 'note', 'photos'];
const FIELD_ID: Record<keyof CustomErrors, string> = { category: 'ci-category', newCategory: 'ci-newcat', name: 'ci-name', quantity: 'ci-qty', unit: 'ci-unit', specs: 'ci-specs-add', note: 'ci-note', photos: 'ci-photos' };

/** "Add a custom item": side panel on tablet/desktop, full-height bottom sheet on phones. */
export function CustomItemPanel({ state, onChange, onClose, onSubmit, onPickCatalog, catalog, businessType, aiEnabled }: {
  state: PanelState | null; onChange: (s: PanelState) => void; onClose: () => void;
  onSubmit: (form: CustomItemForm, meta: { fromAi: boolean }) => void;
  onPickCatalog: (c: CatalogCategory, i: CatalogItem) => void;
  catalog: CatalogCategory[]; businessType: string | null; aiEnabled: boolean | undefined;
}) {
  const confirm = useConfirm();
  const phone = useViewport() === 'phone';
  const [errors, setErrors] = useState<CustomErrors>({});
  const [analysis, setAnalysis] = useState<{ status: 'idle' } | { status: 'running' } | { status: 'done'; result: ItemImageAnalysis }>({ status: 'idle' });
  const run = useRef(0);
  const open = !!state;
  useEffect(() => { if (!open) { setErrors({}); setAnalysis({ status: 'idle' }); run.current++; } }, [open]);
  if (!state) return <Sheet open={false} />;

  const s = state;
  const form = s.form;
  const set = (p: Partial<CustomItemForm>) => onChange({ ...s, form: { ...form, ...p } });
  const dirty = JSON.stringify(form) !== s.pristine || !!s.hint;

  async function requestClose() {
    if (analysis.status === 'running') run.current++;
    if (dirty && !(await confirm({ title: 'Discard this custom item?', description: 'What you typed and any photos for this item will be removed.', confirmLabel: 'Discard', cancelLabel: 'Keep editing', destructive: true }))) return;
    onClose();
  }
  function submitManual(e?: FormEvent) {
    e?.preventDefault();
    const errs = validateCustomItem(form);
    setErrors(errs);
    const first = FIELD_ORDER.find(k => errs[k]);
    if (first) { requestAnimationFrame(() => document.getElementById(FIELD_ID[first])?.focus()); return; }
    onSubmit(form, { fromAi: false });
  }
  async function analyse() {
    const id = ++run.current;
    setAnalysis({ status: 'running' });
    const res = await analyseItemImage(form.photos.map((p, i) => ({ name: form.photoNames[i] ?? `photo-${i + 1}.jpg`, dataUrl: p, hint: s.hint })), { businessType, categories: catalog });
    if (id !== run.current) return; // cancelled or closed
    if (res.status === 'needs_approval' || res.status === 'success') {
      if (!isLowConfidence(res.data)) { setAnalysis({ status: 'done', result: res.data }); return; }
      toManual("We couldn't tell what this is. Your photo is attached — please fill in the details.");
    } else toManual(`${res.message} Your photo is attached — please fill in the details.`);
  }
  function toManual(notice?: string) {
    run.current++;
    setAnalysis({ status: 'idle' });
    onChange({ ...s, tab: 'manual', form: emptyCustomForm({ photos: form.photos, photoNames: form.photoNames, categorySlug: form.categorySlug, newCategory: form.newCategory }), ...(notice ? { notice } : { notice: undefined }) });
  }
  const pickCatalogBySlug = (cs: string, is: string) => { const c = catalog.find(x => x.slug === cs); const i = c?.items.find(x => x.slug === is); if (c && i) onPickCatalog(c, i); };

  const editing = !!s.editingId;
  const running = analysis.status === 'running';
  return <Sheet open onOpenChange={o => { if (!o) void requestClose(); }}>
    <SheetContent side={phone ? 'bottom' : 'right'} aria-describedby="ci-desc"
      className={`flex flex-col gap-0 p-0 ${phone ? 'h-[calc(100dvh-var(--safe-top)-0.5rem)] overflow-hidden pb-0' : 'w-full sm:max-w-xl'}`}>
      <div className="border-b border-border px-5 pb-3 pt-5 pr-12">
        <SheetTitle>{editing ? 'Edit custom item' : 'Add a custom item'}</SheetTitle>
        <SheetDescription id="ci-desc">For anything that isn't in the list. Vendors see it as a custom item.</SheetDescription>
      </div>
      <Tabs value={s.tab} onValueChange={t => onChange({ ...s, tab: t as PanelTab })} className="flex min-h-0 flex-1 flex-col">
        <div className="px-5 pt-3"><TabsList className="grid w-full grid-cols-2"><TabsTrigger value="manual" className="min-h-10">Fill manually</TabsTrigger><TabsTrigger value="photo" className="min-h-10"><Sparkles className="mr-1 h-3.5 w-3.5" />Upload photo (AI)</TabsTrigger></TabsList></div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6">
          <TabsContent value="manual" className="mt-4">
            {s.notice && <p role="status" className="mb-4 flex items-start gap-2 rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm"><Info className="mt-0.5 h-4 w-4 shrink-0 text-warning" /><span className="flex-1">{s.notice}</span><button type="button" aria-label="Dismiss" onClick={() => onChange({ ...s, notice: undefined })}><X className="h-4 w-4" /></button></p>}
            <ManualForm form={form} set={set} errors={errors} catalog={catalog} businessType={businessType} onPickCatalog={onPickCatalog} onSubmit={submitManual} />
          </TabsContent>
          <TabsContent value="photo" className="mt-4 space-y-4">
            <PhotoPicker photos={form.photos} names={form.photoNames} alt={form.name || 'Custom item'} label="Photos of the item" large onChange={(photos, photoNames) => { setAnalysis({ status: 'idle' }); set({ photos, photoNames }); }} />
            <p className="text-xs text-muted-foreground">Photos are saved with your request and shown only to the vendors you send it to.</p>
            {aiEnabled === false ? <div className="rounded-lg border border-border bg-muted/50 p-3 text-sm">AI is off in Settings. <Link to="/manager/ai" className="font-medium text-primary underline">Turn it on</Link> or use <button type="button" className="font-medium text-primary underline" onClick={() => onChange({ ...s, tab: 'manual' })}>Fill manually</button>.</div> : <>
              <label className="block text-sm"><span className="mb-1 block font-medium">What is it? (optional hint)</span>
                <input className="input-premium" value={s.hint} maxLength={120} enterKeyHint="go" placeholder="e.g. brass hook 10mm, box of 50" onChange={e => onChange({ ...s, hint: e.target.value })} onKeyDown={e => { if (e.key === 'Enter' && form.photos.length && !running) { e.preventDefault(); void analyse(); } }} /></label>
              <div aria-live="polite">
                {running && <div className="space-y-3 rounded-lg border border-border p-4" role="status">
                  <p className="flex items-center gap-2 text-sm font-medium"><Loader2 className="h-4 w-4 animate-spin text-primary" />Looking at your photo…</p>
                  <Skeleton className="h-10" /><Skeleton className="h-10" /><Skeleton className="h-16" />
                  <Button type="button" variant="outline" size="sm" onClick={() => { run.current++; setAnalysis({ status: 'idle' }); }}>Cancel</Button>
                </div>}
              </div>
              {analysis.status === 'done' && <AiItemReview key={JSON.stringify(analysis.result.name)} result={analysis.result} photos={form.photos} photoNames={form.photoNames} catalog={catalog} businessType={businessType}
                onApply={f => onSubmit(f, { fromAi: true })} onManual={() => toManual()} onUseCatalog={pickCatalogBySlug} />}
              {analysis.status === 'idle' && !form.photos.length && <p className="text-sm text-muted-foreground">Add a photo, then press “Analyse with AI”. You can still edit everything before it's added.</p>}
            </>}
          </TabsContent>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-border bg-background px-5 py-3 pb-[calc(0.75rem+var(--safe-bottom))]">
          <Button type="button" variant="outline" onClick={() => void requestClose()}>Cancel</Button>
          {s.tab === 'manual' ? <Button type="submit" form="custom-item-form">{editing ? 'Save changes' : 'Add to request'}</Button>
            : aiEnabled !== false && analysis.status !== 'done' && <Button type="button" disabled={!form.photos.length || running} onClick={() => void analyse()}>{running ? <Loader2 className="animate-spin" /> : <Sparkles />}Analyse with AI</Button>}
        </div>
      </Tabs>
    </SheetContent>
  </Sheet>;
}

function ManualForm({ form, set, errors, catalog, businessType, onPickCatalog, onSubmit }: {
  form: CustomItemForm; set: (p: Partial<CustomItemForm>) => void; errors: CustomErrors; catalog: CatalogCategory[]; businessType: string | null;
  onPickCatalog: (c: CatalogCategory, i: CatalogItem) => void; onSubmit: (e: FormEvent) => void;
}) {
  const units = unitPresetsFor(businessType);
  const catName = form.categorySlug === OTHER_CATEGORY ? form.newCategory : catalog.find(c => c.slug === form.categorySlug)?.name ?? '';
  const suggestions = specSuggestions(catName).filter(k => !form.specs.some(s => s.key.toLowerCase() === k.toLowerCase()));
  const didYouMean = suggestCatalogItems(form.name, catalog);
  const err = (k: keyof CustomErrors) => errors[k] ? <p id={`${FIELD_ID[k]}-err`} role="alert" className="mt-1 text-sm text-destructive">{errors[k]}</p> : null;
  const aria = (k: keyof CustomErrors) => errors[k] ? { 'aria-invalid': true, 'aria-describedby': `${FIELD_ID[k]}-err` } : {};
  const lab = (htmlFor: string, t: string, extra?: string) => <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium">{t}{extra && <span className="font-normal text-muted-foreground"> {extra}</span>}</label>;
  const preview = form.name.trim() ? customRequestItem(lineFromForm(form, catalog)) : null;
  const setSpec = (i: number, p: Partial<{ key: string; value: string }>) => set({ specs: form.specs.map((s, k) => k === i ? { ...s, ...p } : s) });

  return <form id="custom-item-form" noValidate onSubmit={onSubmit} className="space-y-5">
    <div>{lab('ci-category', 'Category')}
      <select id="ci-category" className="input-premium" value={form.categorySlug} onChange={e => set({ categorySlug: e.target.value })} {...aria('category')}>
        <option value="">Choose a category</option>{catalog.map(c => <option key={c.slug} value={c.slug}>{c.name}</option>)}<option value={OTHER_CATEGORY}>Other category…</option>
      </select>{err('category')}
      {form.categorySlug === OTHER_CATEGORY && <div className="mt-2">{lab('ci-newcat', 'New category name')}<input id="ci-newcat" className="input-premium" maxLength={60} autoComplete="off" value={form.newCategory} onChange={e => set({ newCategory: e.target.value })} {...aria('newCategory')} />{err('newCategory')}</div>}
    </div>

    <div>{lab('ci-name', 'Item name', '(required)')}
      <input id="ci-name" className="input-premium" maxLength={80} autoComplete="off" enterKeyHint="next" placeholder="e.g. Brass jump ring, 6 mm" value={form.name} onChange={e => set({ name: e.target.value })} {...aria('name')} />
      <div className="mt-1 flex justify-between text-xs text-muted-foreground"><span>2–80 characters</span><span>{form.name.trim().length}/80</span></div>{err('name')}
      {didYouMean.length > 0 && <div className="mt-2 rounded-lg border border-border bg-secondary/50 p-2 text-sm"><p className="mb-1.5 text-muted-foreground">Did you mean…?</p>
        <div className="flex flex-wrap gap-2">{didYouMean.map(h => <Button key={`${h.category.slug}/${h.item.slug}`} type="button" size="sm" variant="outline" onClick={() => onPickCatalog(h.category, h.item)}>{h.item.name}<span className="text-xs text-muted-foreground">· {h.category.name}</span></Button>)}</div></div>}
    </div>

    <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
      <div>{lab('ci-qty', 'Quantity')}
        <div className="flex items-stretch gap-2">
          <Button type="button" variant="outline" size="icon" className="h-12 w-12 shrink-0" data-bounce aria-label="Decrease quantity" onClick={() => set({ quantity: Math.max(1, (form.quantity || 1) - 1) })}><Minus /></Button>
          <input id="ci-qty" type="number" inputMode="numeric" min={1} className="input-premium text-center" value={Number.isFinite(form.quantity) ? form.quantity : ''} onChange={e => set({ quantity: e.target.value === '' ? NaN : Number(e.target.value) })} {...aria('quantity')} />
          <Button type="button" variant="outline" size="icon" className="h-12 w-12 shrink-0" data-bounce aria-label="Increase quantity" onClick={() => set({ quantity: (form.quantity || 0) + 1 })}><Plus /></Button>
        </div>{err('quantity')}</div>
      <div>{lab('ci-unit', 'Unit')}
        <select id="ci-unit" className="input-premium" value={form.unit} onChange={e => set({ unit: e.target.value })} {...aria('unit')}>{units.map(u => <option key={u} value={u}>{u}</option>)}<option value={OTHER_UNIT}>Other unit…</option></select>
        {form.unit === OTHER_UNIT && <input aria-label="Other unit" className="input-premium mt-2" maxLength={20} placeholder="e.g. roll" value={form.unitOther} onChange={e => set({ unitOther: e.target.value })} />}{err('unit')}</div>
    </div>

    <div>{lab('ci-brand', 'Brand or preferred brand', '(optional)')}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-pressed={form.anyBrand} onClick={() => set({ anyBrand: !form.anyBrand, ...(!form.anyBrand ? { brand: '' } : {}) })} className={`rounded-full border px-3 py-1.5 text-sm ${form.anyBrand ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:border-primary'}`}>Any brand</button>
        <input id="ci-brand" className="input-premium min-w-0 flex-1" maxLength={60} autoComplete="off" placeholder="Type a brand" value={form.brand} onChange={e => set({ brand: e.target.value, anyBrand: !e.target.value.trim() })} />
      </div></div>

    <fieldset className="space-y-2"><legend className="mb-1.5 text-sm font-medium">Specs <span className="font-normal text-muted-foreground">(optional, up to {MAX_SPECS})</span></legend>
      {suggestions.length > 0 && form.specs.length < MAX_SPECS && <div className="snap-row flex gap-2 overflow-x-auto pb-1">{suggestions.map(k => <button type="button" key={k} onClick={() => set({ specs: [...form.specs, { key: k, value: '' }] })} className="shrink-0 rounded-full border border-dashed border-border px-3 py-1.5 text-sm hover:border-primary"><Plus className="mr-1 inline h-3 w-3" />{k}</button>)}</div>}
      {form.specs.map((sp, i) => <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] gap-2">
        <input aria-label={`Spec ${i + 1} name`} className="input-premium" placeholder="Name" maxLength={40} value={sp.key} onChange={e => setSpec(i, { key: e.target.value })} />
        <input aria-label={`${sp.key || `Spec ${i + 1}`} value`} className="input-premium" placeholder="Value" maxLength={80} value={sp.value} onChange={e => setSpec(i, { value: e.target.value })} />
        <Button type="button" variant="ghost" size="icon" className="h-12 w-12" aria-label={`Remove ${sp.key || `spec ${i + 1}`}`} onClick={() => set({ specs: form.specs.filter((_, k) => k !== i) })}><Trash2 /></Button>
      </div>)}
      <Button id="ci-specs-add" type="button" variant="outline" size="sm" disabled={form.specs.length >= MAX_SPECS} onClick={() => set({ specs: [...form.specs, { key: '', value: '' }] })}><Plus />Add spec</Button>{err('specs')}
    </fieldset>

    <div>{lab('ci-note', 'Notes', '(optional)')}
      <textarea id="ci-note" className="input-premium min-h-20" maxLength={NOTE_MAX} value={form.note} onChange={e => set({ note: e.target.value })} {...aria('note')} />
      <p className="mt-1 text-right text-xs text-muted-foreground" aria-live="polite">{form.note.length}/{NOTE_MAX}</p>{err('note')}</div>

    <div id="ci-photos" tabIndex={-1}><PhotoPicker photos={form.photos} names={form.photoNames} alt={form.name || 'Custom item'} label="Reference photos (optional)" onChange={(photos, photoNames) => set({ photos, photoNames })} />
      <p className="mt-1 text-xs text-muted-foreground">Photos are saved with your request and shown only to the vendors you send it to.</p>{err('photos')}</div>

    <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 text-sm">
      <Checkbox checked={form.openToSuggestions} onCheckedChange={v => set({ openToSuggestions: v === true })} className="mt-0.5" />
      <span><span className="font-medium">I don't know the exact name, vendors can suggest options</span><span className="block text-xs text-muted-foreground">Vendors see an “Open to suggestions” badge.</span></span>
    </label>

    <div className="rounded-lg border border-dashed border-border p-3"><p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Preview in your request <ToneChip tone="muted">Not sent yet</ToneChip></p>
      {preview ? <RequestItemDetails item={preview} /> : <p className="text-sm text-muted-foreground">Type an item name to see the preview.</p>}</div>
  </form>;
}
