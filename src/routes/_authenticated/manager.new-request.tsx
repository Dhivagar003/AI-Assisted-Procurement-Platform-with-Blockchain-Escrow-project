import { useT } from '@/lib/i18n';
import { randomHex } from '@/lib/crypto';
import { deliveryAddress, indianPhone, sanitizeText } from '@/lib/validation';
import { SEALED_REVEAL_WINDOW_MIN } from '@/services/blockchain-service';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useSuspenseQuery, useQueryClient } from '@tanstack/react-query';
import { useAction } from '@/lib/local/use-action';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Trash2, CheckCircle2, MapPin, Pencil, PencilRuler, Plus, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { CustomItemPanel, newPanelState, type PanelState } from '@/components/custom-item/custom-item-panel';
import { RequestItemDetails } from '@/components/custom-item/item-details';
import { customLineText, customRequestItem, emptyCustomForm, formFromLine, lineFromForm, OTHER_CATEGORY, type CustomItemForm, type CustomLine } from '@/lib/custom-item';
import { recordActivity } from '@/lib/portal-actions';
import { useSvc } from '@/components/trust/kit';
import { getAiSettings } from '@/services/llm-service';
import { useStepUp } from '@/components/security/step-up';
import { PricePrivacyBanner } from '@/components/trust/kit';
import { sourcingQuery } from '@/lib/sourcing-query';
import { broadcastRequest } from '@/lib/sourcing-actions';
import { useBusinessType } from '@/lib/business-type';
import { catalogFor, searchCatalog, itemMatches, type CatalogCategory, type CatalogItem } from '@/lib/catalog';
import { CatalogSearch, useDebounced } from '@/components/catalog-search';
import { vendorScore, phoneValid, inRadius, kmBetween } from '@/lib/vendor-score';
import { PageHeader } from '@/components/app/manager-ui';
import { Button } from '@/components/ui/button';
import { pageHead } from '@/lib/page-head';
import { notAllowed, teamCan } from '@/lib/team-rules';
import { useStepMotion } from '@/lib/motion';

export const Route = createFileRoute('/_authenticated/manager/new-request')({
  head: () => pageHead('New purchase request', 'Build a purchase request, pick nearby vendors and send it.'),
  component: NewRequest,
});

const localInput = (ms: number) => { const t = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000); return t.toISOString().slice(0, 16); };

const steps = ['Items', 'Delivery details', 'Recipients', 'Review'];
const CATALOG_UNITS = ['piece', 'set', 'pack', 'box'] as const;
/** A cart line. Catalog lines use `cat`/`item` slugs; custom lines carry `custom` (and `cat` is '' for a new category). */
type Line = { id: string; cat: string; item: string; specs: Record<string, string>; quantity: number; unit: string; custom?: CustomLine | undefined };
type Coords = { latitude: number; longitude: number };
type Draft = {
  cart: Line[]; requiredBy: string; urgency: 'normal' | 'urgent'; budgetMin: string; budgetMax: string; notes: string;
  address: string; phone: string; locMode: 'none' | 'current' | 'map' | 'saved'; coords: Coords | null;
  radius: number | 'all'; mode: 'all' | 'selected'; selected: string[];
  /** Sealed quotes: vendors commit a hidden price before the deadline and reveal after it. */
  sealed?: boolean; sealedDeadline?: string;
  /** Open "Add a custom item" panel, kept so a refresh doesn't lose it. */
  panel?: PanelState | null | undefined;
};
const empty = (phone: string): Draft => ({ cart: [], requiredBy: '', urgency: 'normal', budgetMin: '', budgetMax: '', notes: '', address: '', phone, locMode: 'none', coords: null, radius: 'all', mode: 'all', selected: [] });

function parseCoords(text: string): Coords | null {
  const m = text.match(/@?(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
  if (!m) return null;
  const latitude = Number(m[1]), longitude = Number(m[2]);
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
}

function NewRequest() {
  const {t:translate} = useT();
  const { data } = useSuspenseQuery(sourcingQuery);
  const bt = useBusinessType(data.profile.id);
  const catalog = catalogFor(bt.value);
  const aiSettings = useSvc(['ai-settings'], getAiSettings);
  const aiEnabled = aiSettings.data ? aiSettings.data.features.item_photo : aiSettings.isError ? false : undefined;
  const categoryButton = useRef<HTMLButtonElement>(null);
  const send = useAction(broadcastRequest);
  const stepUp = useStepUp();
  const sending = useRef(false);
  const queries = useQueryClient();
  const draftKey = `storeverse.draft.v2.${data.profile.id}`;
  const [step, setStep] = useState(0), [busy, setBusy] = useState(false), [done, setDone] = useState(false);
  const [d, setD] = useState<Draft>(() => empty(data.profile.phone));
  const [loaded, setLoaded] = useState(false), [savedAt, setSavedAt] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const formRef = useRef<HTMLDivElement>(null);
  useStepMotion(formRef, step);
  // After a failed step check, move focus to the first field with an error.
  useEffect(() => {
    if (!Object.keys(errors).length) return;
    const first = formRef.current?.querySelector('[data-field-error]');
    const target = first?.parentElement?.querySelector<HTMLElement>('input, select, textarea, button');
    target?.focus();
  }, [errors]);
  // picker
  const [open, setOpen] = useState(false), [cat, setCat] = useState<CatalogCategory | null>(null), [item, setItem] = useState<CatalogItem | null>(null);
  const [specs, setSpecs] = useState<Record<string, string>>({}), [qty, setQty] = useState(1), [unit, setUnit] = useState('piece');
  const [mapText, setMapText] = useState('');
  const [pq, setPq] = useState('');
  const dq = useDebounced(pq);
  const hits = useMemo(() => (!cat && dq.trim() ? searchCatalog(catalog, dq) : []), [catalog, cat, dq]);
  const catItems = cat ? (dq.trim() ? cat.items.filter(i => itemMatches(cat, i, dq)) : cat.items) : [];
  const pickItem = (c: CatalogCategory, i: CatalogItem) => { setCat(c); setItem(i); setSpecs({}); setPq(''); if (!i.specs.length) setOpen(false); };
  const pickerRef = useRef<HTMLDivElement>(null);
  // Bring the options (and their Done button) into view once an item is picked.
  useEffect(() => { if (open && item) requestAnimationFrame(() => pickerRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })); }, [open, item]);
  // Close the picker by itself once every option has a choice; tapping the field reopens it.
  const pickSpec = (name: string, value: string) => {
    const next = { ...specs, [name]: value };
    setSpecs(next);
    if (item && item.specs.every(x => next[x.name]) && !item.specs.every(x => specs[x.name])) setTimeout(() => setOpen(false), 180);
  };

  useEffect(() => { try { const s = localStorage.getItem(draftKey); if (s) setD({ ...empty(data.profile.phone), ...JSON.parse(s) }); } catch { /* ignore bad draft */ } setLoaded(true); }, [draftKey, data.profile.phone]);
  const quotaWarned = useRef(false);
  useEffect(() => {
    if (!loaded || done) return;
    try { localStorage.setItem(draftKey, JSON.stringify(d)); setSavedAt(Date.now()); }
    catch {
      // Browser storage is full (usually photos): keep the draft without photos so nothing else is lost.
      try { localStorage.setItem(draftKey, JSON.stringify({ ...d, panel: d.panel ? { ...d.panel, form: { ...d.panel.form, photos: [], photoNames: [] } } : null })); } catch { /* ignore */ }
      if (!quotaWarned.current) { quotaWarned.current = true; toast.warning('Browser storage is full, so photos in this draft may not survive a refresh.'); }
    }
  }, [d, draftKey, loaded, done]);
  const up = (p: Partial<Draft>) => setD(x => ({ ...x, ...p }));

  // ---- Custom ("Other / not in the list") items ----
  const openCustom = (p: Partial<CustomItemForm> = {}) => up({ panel: newPanelState(emptyCustomForm(p)) });
  const editCustom = (l: Line) => { if (l.custom) up({ panel: newPanelState(formFromLine({ cat: l.cat, quantity: l.quantity, unit: l.unit, custom: l.custom }, bt.value), 'manual', l.id) }); };
  function addCustom(form: CustomItemForm, meta: { fromAi: boolean }) {
    const parts = lineFromForm(form, catalog);
    const editingId = d.panel?.editingId;
    const line: Line = { id: editingId ?? randomHex(16), cat: parts.cat, item: '', specs: {}, quantity: parts.quantity, unit: parts.unit, custom: parts.custom };
    up({ cart: editingId ? d.cart.map(x => x.id === editingId ? line : x) : [...d.cart, line], panel: null });
    setErrors({}); setOpen(false); setCat(null); setItem(null); setPq('');
    try { recordActivity(editingId ? 'Edited a custom item' : 'Added a custom item', `${parts.custom.name}${meta.fromAi ? ' (from photo, AI suggestion approved)' : ''}`); } catch { /* signed out */ }
    toast.success(editingId ? 'Custom item updated' : 'Custom item added');
    requestAnimationFrame(() => categoryButton.current?.focus());
  }
  function pickFromPanel(c: CatalogCategory, i: CatalogItem) {
    up({ panel: null });
    setOpen(true); setCat(c); setItem(i); setSpecs({}); setPq('');
    if (!i.specs.length) setOpen(false);
    toast(`Switched to ${i.name} from your catalog.`);
  }

  const findCat = (slug: string) => catalog.find(c => c.slug === slug);
  const findItem = (l: Line) => (l.custom ? undefined : findCat(l.cat)?.items.find(i => i.slug === l.item));
  const nameOf = (l: Line) => l.custom?.name ?? findItem(l)?.name ?? l.item;
  const cartCats = [...new Set(d.cart.map(l => l.cat).filter(Boolean))];
  // A custom item in a brand-new category could come from any vendor in this trade.
  const openCategory = d.cart.some(l => l.custom && !l.cat);
  const saved = data.profile.latitude != null && data.profile.longitude != null ? { latitude: data.profile.latitude, longitude: data.profile.longitude } : null;

  const vendors = useMemo(() => data.vendors.flatMap(v => {
    if (v.business_type && bt.value && v.business_type !== bt.value) return [];
    const supplies = v.supply_categories ?? [];
    const matched = cartCats.filter(c => supplies.includes(c));
    if (!d.cart.length || (!matched.length && !openCategory)) return [];
    const km = kmBetween(d.coords, v);
    const times = data.responses.filter(r => r.vendor_id === v.id).flatMap(r => { const q = data.requests.find(x => x.id === r.request_id); return q ? [(Date.parse(r.created_at) - Date.parse(q.created_at)) / 36e5] : []; });
    const avg = times.length ? Math.max(0, times.reduce((a, b) => a + b, 0) / times.length) : null;
    return [{ ...v, km, avg, score: vendorScore({ distanceKm: km, rating: null, avgResponseHours: avg, matchShare: (matched.length + (openCategory ? 1 : 0)) / Math.max(1, cartCats.length + (openCategory ? 1 : 0)) }) }];
  }).sort((a, b) => b.score - a.score), [data, d.coords, cartCats.join(), openCategory]);
  const shown = vendors.filter(v => inRadius(v.km, d.radius));
  const nearestId = shown.filter(v => v.km != null).sort((a, b) => a.km! - b.km!)[0]?.id;
  const recipients = d.mode === 'all' ? shown : shown.filter(v => d.selected.includes(v.id));

  function addLine() {
    const e: Record<string, string> = {};
    if (!cat) e["cat"] = 'Choose a category.';
    if (!item) e["item"] = 'Choose an item.';
    if (!(qty > 0)) e["qty"] = 'Quantity must be more than 0.';
    item?.specs.forEach(s => { if (!specs[s.name]) e[`spec-${s.name}`] = `Choose ${s.name.toLowerCase()}.`; });
    setErrors(e);
    if (Object.keys(e).length || !cat || !item) return;
    up({ cart: [...d.cart, { id: randomHex(16), cat: cat.slug, item: item.slug, specs, quantity: qty, unit }] });
    setCat(null); setItem(null); setSpecs({}); setQty(1); setUnit('piece');
  }

  function validate(s: number) {
    const e: Record<string, string> = {};
    if (s === 0) {
      if (!d.cart.length) e["cart"] = 'Add at least one item (category and item are required).';
      if (d.budgetMin && d.budgetMax && Number(d.budgetMin) > Number(d.budgetMax)) e["budget"] = 'Minimum budget is higher than maximum.';
    }
    if (s === 1) {
      if (!d.coords) e["loc"] = translate('flow.pinNeeded');
      const a = deliveryAddress.safeParse(d.address);
      if (!a.success || sanitizeText(d.address, 300, true).length < 10) e["address"] = a.success ? 'Enter an address of at least 10 characters.' : a.error.issues[0]!.message;
      const ph = indianPhone.safeParse(d.phone);
      if (!ph.success || !phoneValid(d.phone)) e["phone"] = ph.success ? 'Enter a valid 10-digit Indian mobile number.' : ph.error.issues[0]!.message;
    }
    if (s === 2 && !recipients.length) e["recipients"] = d.mode === 'selected' ? 'Select at least one vendor.' : 'No vendors match. Widen the radius or change items.';
    if (s === 2 && d.sealed) {
      const t = d.sealedDeadline ? Date.parse(d.sealedDeadline) : NaN;
      if (!Number.isFinite(t)) e["sealed"] = 'Pick a deadline for sealed quotes.';
      else if (t < Date.now() + 2 * 60_000) e["sealed"] = 'The deadline must be at least 2 minutes from now.';
      else if (t > Date.now() + 30 * 864e5) e["sealed"] = 'Pick a deadline within 30 days.';
    }
    setErrors(e);
    return !Object.keys(e).length;
  }
  const next = () => { if (validate(step)) setStep(step + 1); };

  function pickLocation(mode: Draft['locMode']) {
    setErrors({});
    if (mode === 'current') {
      if (!navigator.geolocation) return setErrors({ loc: 'This browser cannot share location.' });
      navigator.geolocation.getCurrentPosition(p => up({ locMode: 'current', coords: { latitude: p.coords.latitude, longitude: p.coords.longitude } }), () => setErrors({ loc: 'Location permission was denied. Choose another option.' }));
    } else if (mode === 'saved') {
      if (!saved) return setErrors({ loc: 'No saved business location yet. Add it in Settings or choose another option.' });
      up({ locMode: 'saved', coords: saved });
    } else if (mode === 'map') {
      const c = parseCoords(mapText);
      if (!c) return setErrors({ loc: 'Paste a Google Maps link or coordinates like 11.0168, 76.9558.' });
      up({ locMode: 'map', coords: c });
    } else up({ locMode: 'none', coords: null });
  }

  const lineText = (l: Line) => { if (l.custom) return customLineText({ quantity: l.quantity, unit: l.unit, custom: l.custom }); const i = findItem(l); const sp = Object.entries(l.specs).map(([k, v]) => `${k}: ${v}`).join(', '); return `${i?.name ?? l.item}${sp ? ` (${sp})` : ''} × ${l.quantity} ${l.unit}`; };

  async function submit() {
    if (busy || sending.current) return; // no double submit
    sending.current = true;
    setBusy(true); setErrors({});
    try {
      // Step-up check: the request is only sent after a correct code.
      if (!(await stepUp('Send request'))) return;
      const total = d.cart.reduce((a, l) => a + l.quantity, 0);
      const extra = [
        'Items:', ...d.cart.map(l => `- ${lineText(l)}`),
        d.requiredBy && `Required by: ${d.requiredBy}`, `Urgency: ${d.urgency}`,
        (d.budgetMin || d.budgetMax) && `Budget: ₹${d.budgetMin || '0'} – ₹${d.budgetMax || 'open'}`,
        `Recipients: ${d.mode === 'all' ? 'All matching vendors' : recipients.map(v => v.business_name).join(', ')}`,
        d.notes.trim() && `Notes: ${d.notes.trim()}`,
      ].filter(Boolean).join('\n');
      const title = d.cart.map(l => l.custom ? `${l.custom.name} (custom item)` : findItem(l)?.name ?? l.item).join(', ');
      await send({ data: { title: title.length > 200 ? `${title.slice(0, 197)}…` : title, category: [...new Set(d.cart.map(l => l.custom ? l.custom.category_name : findCat(l.cat)?.name ?? l.cat))].join(', ').slice(0, 100) || 'Other', quantity: total, notes: extra.slice(0, 4000), delivery_address: d.address, phone: d.phone, contact_name: data.profile.display_name || data.profile.username, company_name: data.profile.business_name || data.profile.username, country: 'India', language: 'English', latitude: d.coords?.latitude ?? null, longitude: d.coords?.longitude ?? null, items: d.cart.map(l => l.custom ? customRequestItem({ quantity: l.quantity, unit: l.unit, custom: l.custom }) : ({ name: findItem(l)?.name ?? l.item, category: findCat(l.cat)?.name ?? l.cat, quantity: l.quantity, unit: l.unit, specs: Object.entries(l.specs).map(([k, v]) => `${k}: ${v}`).join(', ') || undefined })), business_type: bt.value, required_by: d.requiredBy || null, urgency: d.urgency, ...(d.sealed && d.sealedDeadline ? { sealed: { deadline: new Date(d.sealedDeadline).toISOString(), reveal_window_min: SEALED_REVEAL_WINDOW_MIN } } : {}) } });
      localStorage.removeItem(draftKey);
      await queries.invalidateQueries({ queryKey: ['sourcing'] });
      setDone(true);
    } catch (e) { setErrors({ send: e instanceof Error ? e.message : 'Could not send. Try again.' }); } finally { sending.current = false; setBusy(false); }
  }
  function restart() { setD(empty(data.profile.phone)); setStep(0); setDone(false); setErrors({}); }

  const label = (t: string) => <span className="mb-2 block text-sm font-medium">{t}</span>;
  const err = (k: string) => errors[k] ? <p data-field-error role="alert" className="mt-1 text-sm text-destructive">{errors[k]}</p> : null;
  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm ${on ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:border-primary'}`;

  if (!teamCan(data.team_role, 'request')) return <><PageHeader title="New request" /><p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">{notAllowed(data.team_role)}</p></>;

  if (done) return <div className="mx-auto max-w-lg rounded-xl border border-border bg-card p-8 text-center">
    <CheckCircle2 className="mx-auto mb-4 h-12 w-12 text-success" />
    <h2 className="text-2xl font-semibold">Request sent</h2>
    <p className="mt-2 text-muted-foreground">Vendors can now reply with quotes.</p>
    <div className="mt-6 flex justify-center gap-3"><Button asChild><Link to="/manager/requests">Track quotes</Link></Button><Button variant="outline" onClick={restart}>New request</Button></div>
  </div>;

  return <>
    <PageHeader title="New request" subtitle={savedAt ? 'Saved just now' : 'Draft saves automatically.'} />
    <ol aria-label="Steps" className="mb-8 grid grid-cols-4 gap-2">{steps.map((s, i) => <li key={s} aria-current={i === step ? 'step' : undefined} className={`border-t-4 pt-2 text-xs font-semibold transition-colors duration-300 sm:text-sm ${i <= step ? 'border-primary text-foreground' : 'border-border text-muted-foreground'}`}>{i + 1}. {s}</li>)}</ol>
    <div ref={formRef} className="max-w-2xl space-y-5 rounded-xl border border-border bg-card p-[clamp(1rem,4cqi,1.5rem)]">
      {step === 0 && <>
        <div>
          {label('Category')}
          <button ref={categoryButton} type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="input-premium flex w-full items-center justify-between text-left">
            <span className={cat ? '' : 'text-muted-foreground'}>{cat ? `${cat.name}${item ? ` › ${item.name}` : ''}` : 'Tap to choose a category'}</span><ChevronRight className="h-4 w-4" />
          </button>
          {err('cat')}{err('item')}
          {!open && <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => openCustom(catalog.length ? {} : { categorySlug: OTHER_CATEGORY })}><Plus />Add a custom item</Button>}
          {!catalog.length && <p className="mt-2 rounded-lg border border-warning bg-warning/10 p-3 text-sm">No catalog for your business type yet. Add what you need as a custom item.</p>}
          {open && !item && <div className="mt-2"><CatalogSearch autoFocus value={pq} onChange={setPq} placeholder={cat ? `Search in ${cat.name}` : 'Search all items, specs or categories'} onEnter={() => { const first = cat ? catItems[0] : hits[0]?.item; const c = cat ?? hits[0]?.category; if (first && c) pickItem(c, first); }} /></div>}
          {open && <div ref={pickerRef} className={`mt-2 scroll-mt-[calc(var(--shell-header-h)+var(--safe-top)+1rem)] rounded-lg border border-border ${item ? '' : 'max-h-96 overflow-y-auto overscroll-contain'}`}>
            {(cat || item) && <button type="button" className="flex w-full items-center gap-1 border-b border-border px-4 py-2 text-sm text-primary" onClick={() => item ? setItem(null) : setCat(null)}><ChevronLeft className="h-4 w-4" />Back</button>}
            {!cat && !dq.trim() && catalog.map(c => <button type="button" key={c.slug} onClick={() => { setCat(c); setPq(''); }} className="flex w-full items-center justify-between border-b border-border px-4 py-3 text-left last:border-0 hover:bg-muted"><span className="font-medium">{c.name}</span><span className="text-xs text-muted-foreground">{c.items.length} items</span></button>)}
            {!cat && !dq.trim() && <div className="p-2"><button type="button" onClick={() => openCustom()} className="flex w-full items-center gap-3 rounded-lg border border-dashed border-primary/50 bg-primary/5 px-4 py-3 text-left hover:bg-primary/10"><PencilRuler className="h-5 w-5 shrink-0 text-primary" /><span><span className="block font-medium">Other / Not in the list</span><span className="block text-xs text-muted-foreground">Add any item by hand or from a photo</span></span></button></div>}
            {!cat && dq.trim() && hits.map(h => <button type="button" key={`${h.category.slug}/${h.item.slug}`} onClick={() => pickItem(h.category, h.item)} className="block w-full border-b border-border px-4 py-3 text-left last:border-0 hover:bg-muted"><span className="flex flex-wrap items-center gap-2"><span className="font-medium">{h.item.name}</span><span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-semibold text-primary">{h.category.name}</span></span><span className="block truncate text-sm text-muted-foreground">{h.item.description}</span></button>)}
            {dq.trim() && !item && (cat ? catItems : hits).length === 0 && <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-4 text-sm text-muted-foreground"><span>No items match “{dq.trim()}”</span><Button type="button" size="sm" variant="outline" onClick={() => setPq('')}>Clear</Button></div>}
            {dq.trim() && !item && (cat ? catItems : hits).length < 3 && <div className="border-t border-border p-2"><button type="button" onClick={() => openCustom({ name: dq.trim().slice(0, 80), ...(cat ? { categorySlug: cat.slug } : {}) })} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-primary/5"><Plus className="h-4 w-4 shrink-0 text-primary" /><span><span className="font-medium text-primary">Can't find it? Add it as a custom item</span><span className="block text-xs text-muted-foreground">“{dq.trim()}” will be filled in as the item name</span></span></button></div>}
            {cat && !item && catItems.map(i => <button type="button" key={i.slug} onClick={() => pickItem(cat, i)} className="block w-full border-b border-border px-4 py-3 text-left hover:bg-muted"><span className="font-medium">{i.name}</span><span className="block text-sm text-muted-foreground">{i.description}</span></button>)}
            {cat && !item && !dq.trim() && <button type="button" onClick={() => openCustom({ categorySlug: cat.slug })} className="flex w-full items-center gap-2 px-4 py-3 text-left text-primary hover:bg-primary/5"><PencilRuler className="h-4 w-4 shrink-0" /><span className="font-medium">Other / Not in the list</span><span className="text-xs text-muted-foreground">in {cat.name}</span></button>}
            {item && <div className="space-y-4 p-4"><div><p className="font-medium">{item.name}</p><p className="text-sm text-muted-foreground">{item.description}</p></div>
              {item.specs.map(s => <div key={s.name}>{label(s.name)}<div className="flex flex-wrap gap-2">{s.options.map(o => <button type="button" key={o} aria-pressed={specs[s.name] === o} className={chip(specs[s.name] === o)} onClick={() => pickSpec(s.name, o)}>{o}</button>)}</div>{err(`spec-${s.name}`)}</div>)}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <span className="text-sm text-muted-foreground" aria-live="polite">{item.specs.filter(x => specs[x.name]).length} of {item.specs.length} chosen</span>
                <Button type="button" onClick={() => setOpen(false)}>Done</Button>
              </div></div>}
          </div>}
        </div>
        {item && !open && item.specs.length > 0 && <div className="space-y-3">{item.specs.map(s => <div key={s.name}>{label(s.name)}<div className="flex flex-wrap gap-2">{s.options.map(o => <button type="button" key={o} className={chip(specs[s.name] === o)} onClick={() => setSpecs({ ...specs, [s.name]: o })}>{o}</button>)}</div>{err(`spec-${s.name}`)}</div>)}</div>}
        <div className="grid grid-cols-2 gap-3">
          <label className="block">{label('Quantity')}<input type="number" inputMode="decimal" min={1} className="input-premium" value={qty} onChange={e => setQty(Number(e.target.value))} />{err('qty')}</label>
          <label className="block">{label('Unit')}<select className="input-premium" value={unit} onChange={e => setUnit(e.target.value)}>{CATALOG_UNITS.map(u => <option key={u}>{u}</option>)}</select></label>
        </div>
        <Button type="button" variant="outline" onClick={addLine}>Add to request</Button>
        {d.cart.length > 0 && <ul aria-label="Items in this request" className="divide-y divide-border rounded-lg border border-border">{d.cart.map(l => <li key={l.id} className="flex items-start justify-between gap-3 px-4 py-2 text-sm">
          {l.custom ? <div className="min-w-0 flex-1"><RequestItemDetails item={customRequestItem({ quantity: l.quantity, unit: l.unit, custom: l.custom })} /></div> : <span className="min-w-0 break-words py-1.5">{lineText(l)}</span>}
          <span className="flex shrink-0 gap-1">
            {l.custom && <button type="button" aria-label={`Edit ${nameOf(l)}`} className="flex h-9 w-9 items-center justify-center rounded-md text-primary hover:bg-primary/10" onClick={() => editCustom(l)}><Pencil className="h-4 w-4" /></button>}
            <button type="button" aria-label={`Remove ${nameOf(l)}`} className="flex h-9 w-9 items-center justify-center rounded-md text-destructive hover:bg-destructive/10" onClick={() => up({ cart: d.cart.filter(x => x.id !== l.id) })}><Trash2 className="h-4 w-4" /></button>
          </span></li>)}</ul>}
        {err('cart')}
        <div className="grid grid-cols-2 gap-3">
          <label className="block">{label('Required by')}<input type="date" className="input-premium" value={d.requiredBy} onChange={e => up({ requiredBy: e.target.value })} /></label>
          <div>{label('Urgency')}<div className="flex gap-2">{(['normal', 'urgent'] as const).map(u => <button type="button" key={u} className={chip(d.urgency === u) + ' capitalize'} onClick={() => up({ urgency: u })}>{u}</button>)}</div></div>
        </div>
        <div>{label('Budget range (optional, ₹)')}<div className="grid grid-cols-2 gap-3"><input type="number" inputMode="decimal" min={0} placeholder="Min" className="input-premium" value={d.budgetMin} onChange={e => up({ budgetMin: e.target.value })} /><input type="number" inputMode="decimal" min={0} placeholder="Max" className="input-premium" value={d.budgetMax} onChange={e => up({ budgetMax: e.target.value })} /></div>{err('budget')}</div>
        <label className="block">{label('Notes (optional)')}<textarea className="input-premium min-h-24" value={d.notes} onChange={e => up({ notes: e.target.value })} /></label>
      </>}

      {step === 1 && <>
        <label className="block">{label('Delivery address')}<textarea className="input-premium min-h-24" autoComplete="street-address" value={d.address} onChange={e => up({ address: e.target.value })} />{err('address')}</label>
        <label className="block">{label('Contact phone')}<input className="input-premium" type="tel" inputMode="tel" autoComplete="tel" value={d.phone} onChange={e => up({ phone: e.target.value })} placeholder="98765 43210" />{err('phone')}</label>
        <div className="space-y-2">{label(translate('flow.pinLabel'))}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={chip(d.locMode === 'current')} onClick={() => pickLocation('current')}>Use my current location</button>
            <button type="button" className={chip(d.locMode === 'saved')} onClick={() => pickLocation('saved')}>Use saved business location</button>
            {d.coords && <button type="button" className={chip(false)} onClick={() => pickLocation('none')}>Clear</button>}
          </div>
          <div className="rounded-lg border border-border p-3 text-sm">
            <p className="mb-2 font-medium">Pick on Google Maps</p>
            <p className="mb-2 text-muted-foreground">Open <a className="text-primary underline" href="https://www.google.com/maps" target="_blank" rel="noreferrer">Google Maps</a>, long-press your spot, copy the coordinates or link, and paste here.</p>
            <div className="flex gap-2"><input className="input-premium" aria-label="Google Maps link or coordinates" inputMode="url" autoComplete="off" enterKeyHint="done" value={mapText} onChange={e => setMapText(e.target.value)} placeholder="11.0168, 76.9558" /><Button type="button" variant="outline" onClick={() => pickLocation('map')}>Use</Button></div>
          </div>
          {err('loc')}
          {d.coords ? <><p className="flex items-center gap-1 text-sm text-success"><MapPin className="h-4 w-4" />Location set ({d.coords.latitude.toFixed(4)}, {d.coords.longitude.toFixed(4)})</p>
            <iframe title="Chosen location" className="h-56 w-full rounded-lg border-0" loading="lazy" src={`https://maps.google.com/maps?q=${d.coords.latitude},${d.coords.longitude}&z=14&output=embed`} /></>
            : <p className="rounded-lg border border-warning bg-warning/10 p-3 text-sm">{translate('flow.pinNeeded')}</p>}
        </div>
      </>}

      {step === 2 && <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm"><span className="font-medium">Radius:</span>{([5, 10, 25, 'all'] as const).map(r => <button type="button" key={r} className={chip(d.radius === r)} onClick={() => up({ radius: r })}>{r === 'all' ? 'All' : `${r} km`}</button>)}</div>
        <div className="grid gap-2 sm:grid-cols-2">
          {(['all', 'selected'] as const).map(m => <label key={m} className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 ${d.mode === m ? 'border-primary bg-primary/5' : 'border-border'}`}><input type="radio" checked={d.mode === m} onChange={() => up({ mode: m })} /><b>{m === 'all' ? 'All matching vendors' : 'Selected vendors'}</b></label>)}
        </div>
        <p className="text-sm text-muted-foreground">{shown.length} matching vendor{shown.length === 1 ? '' : 's'}{d.mode === 'selected' ? ` · ${recipients.length} selected` : ''}</p>
        <ul className="space-y-2">{shown.map(v => <li key={v.id}><label className="flex items-center gap-3 rounded-lg border border-border p-3">
          {d.mode === 'selected' && <input type="checkbox" checked={d.selected.includes(v.id)} onChange={e => up({ selected: e.target.checked ? [...d.selected, v.id] : d.selected.filter(x => x !== v.id) })} />}
          <span className="flex-1"><span className="flex flex-wrap items-center gap-2 font-medium">{v.business_name}{v.id === nearestId && <span className="rounded-md bg-success/10 px-2 py-0.5 text-xs font-semibold text-success">Nearest</span>}<span className="rounded-md bg-muted px-2 py-0.5 text-xs">New</span></span>
            <span className="block text-sm text-muted-foreground">{v.km != null ? `${v.km.toFixed(1)} km away` : 'Distance unknown'} · {v.avg != null ? `replies in ~${Math.round(v.avg)}h` : 'no reply history'}</span></span>
          <span className="text-right"><span className="block text-lg font-semibold">{v.score}</span><span className="text-xs text-muted-foreground">score</span></span>
        </label></li>)}</ul>
        {!shown.length && <p className="text-sm text-muted-foreground">No vendors supply these items within this radius.</p>}
        {err('recipients')}
        <div className="rounded-lg border border-border p-3">
          <label className="flex cursor-pointer items-start gap-3"><input type="checkbox" className="mt-1" checked={!!d.sealed} onChange={e => up({ sealed: e.target.checked })} />
            <span><b className="flex items-center gap-1.5"><Lock className="h-4 w-4 text-primary" />Sealed quotes</b><span className="block text-sm text-muted-foreground">Vendors lock in a hidden price before the deadline. Nobody, including you, sees prices until it passes; then each price is checked against what was locked in.</span></span></label>
          {d.sealed && <label className="mt-3 block">{label('Quotes close at')}<input type="datetime-local" className="input-premium" value={d.sealedDeadline ?? ''} min={localInput(Date.now() + 2 * 60_000)} onChange={e => up({ sealedDeadline: e.target.value })} aria-label="Sealed quote deadline" />
            <span className="mt-1 block text-xs text-muted-foreground">Vendors then have {SEALED_REVEAL_WINDOW_MIN} minutes to reveal.</span></label>}
          {err('sealed')}
        </div>
      </div>}

      {step === 3 && <div className="space-y-5 text-sm">
        <PricePrivacyBanner />
        {([
          { t: 'Items', s: 0, rows: [...d.cart.map((l, i): [string, ReactNode] => [`Item ${i + 1}`, l.custom ? <RequestItemDetails item={customRequestItem({ quantity: l.quantity, unit: l.unit, custom: l.custom })} /> : lineText(l)]), ['Required by', d.requiredBy || 'Not set'], ['Urgency', d.urgency], ['Budget', d.budgetMin || d.budgetMax ? `₹${d.budgetMin || '0'} – ₹${d.budgetMax || 'open'}` : 'Not set'], ['Notes', d.notes.trim() || 'None']] },
          { t: 'Delivery details', s: 1, rows: [['Address', d.address], ['Phone', d.phone], ['Location', d.coords ? `${d.coords.latitude.toFixed(4)}, ${d.coords.longitude.toFixed(4)} (${d.locMode})` : 'Not set']] },
          { t: 'Recipients', s: 2, rows: [['Mode', d.mode === 'all' ? 'All matching vendors' : 'Selected vendors'], ['Radius', d.radius === 'all' ? 'All' : `${d.radius} km`], ['Vendors', recipients.map(v => v.business_name).join(', ') || 'None'], ['Sealed quotes', d.sealed && d.sealedDeadline ? `Close ${new Date(d.sealedDeadline).toLocaleString('en-IN')}` : 'Off']] },
        ] satisfies { t: string; s: number; rows: [string, ReactNode][] }[]).map(sec => <section key={sec.t}><div className="mb-2 flex items-center justify-between"><h3 className="font-semibold">{sec.t}</h3><button type="button" className="text-primary underline" onClick={() => setStep(sec.s)}>Edit</button></div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">{sec.rows.map(([k, v], i) => <Fragment key={i}><dt className="text-muted-foreground">{k}</dt><dd className="whitespace-pre-wrap font-medium capitalize-first">{v}</dd></Fragment>)}</dl></section>)}
        {err('send')}
      </div>}

      <CustomItemPanel state={d.panel ?? null} onChange={panel => up({ panel })} onClose={() => up({ panel: null })} onSubmit={addCustom} onPickCatalog={pickFromPanel}
        catalog={catalog} businessType={bt.value} aiEnabled={aiEnabled} />
      <div data-motion-static className="form-actionbar flex justify-between gap-2 pt-2"><Button variant="outline" disabled={step === 0 || busy} onClick={() => { setErrors({}); setStep(step - 1); }}>Back</Button>{step < 3 ? <Button onClick={next}>Next</Button> : <Button disabled={busy} onClick={submit}>{busy ? 'Sending…' : 'Send request'}</Button>}</div>
    </div>
  </>;
}
