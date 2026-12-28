// Custom ("Other / not in the list") request items. Pure helpers so they can be tested.
import { searchCatalog, type CatalogCategory, type CatalogItem } from './catalog';
import type { RequestItem } from './types';

export const OTHER_CATEGORY = '__other';
export const OTHER_UNIT = '__other';
export const MAX_SPECS = 10;
export const MAX_PHOTOS = 3;
export const NOTE_MAX = 300;
export const NAME_MIN = 2;
export const NAME_MAX = 80;

export type SpecRow = { key: string; value: string };

/** Form state for the "Add a custom item" panel. */
export type CustomItemForm = {
  /** Catalog category slug, OTHER_CATEGORY, or '' when not chosen yet. */
  categorySlug: string;
  newCategory: string;
  name: string;
  quantity: number;
  /** A preset unit or OTHER_UNIT. */
  unit: string;
  unitOther: string;
  brand: string;
  anyBrand: boolean;
  specs: SpecRow[];
  note: string;
  photos: string[];
  /** File names of the photos (same order), used as hints by the photo analyser. */
  photoNames: string[];
  openToSuggestions: boolean;
};

export const emptyCustomForm = (p: Partial<CustomItemForm> = {}): CustomItemForm => ({
  categorySlug: '', newCategory: '', name: '', quantity: 1, unit: 'piece', unitOther: '', brand: '', anyBrand: true,
  specs: [], note: '', photos: [], photoNames: [], openToSuggestions: false, ...p,
});

/** What a cart line keeps for a custom item. */
export type CustomLine = {
  name: string;
  category_name: string;
  /** Set when the manager typed a new category name. */
  custom_category?: string | undefined;
  brand?: string | undefined;
  specs: SpecRow[];
  note?: string | undefined;
  photos: string[];
  open_to_suggestions: boolean;
};

const BASE_UNITS = ['piece', 'set', 'pack', 'box'];
const EXTRA_UNITS: Record<string, string[]> = {
  'gold-smith': ['gram', 'kg'], 'black-smith': ['kg', 'metre'], 'super-market': ['kg', 'litre', 'dozen'], 'hyper-market': ['kg', 'litre', 'dozen'],
  pharmacy: ['strip', 'bottle', 'tube'], restaurant: ['kg', 'litre', 'tray'], 'apparels-fashion': ['dozen', 'metre'], 'hair-salon': ['bottle', 'tube'],
  'eye-wear-store': ['pair'], organization: ['ream'], startup: ['licence'],
};
/** The existing unit presets plus a few that suit the trade. */
export const unitPresetsFor = (businessType?: string | null) => [...new Set([...BASE_UNITS, ...(EXTRA_UNITS[businessType ?? ''] ?? [])])];

/** Spec names worth offering for a category. */
export function specSuggestions(categoryName: string): string[] {
  const c = categoryName.toLowerCase();
  if (/gold|silver|jewel|ornament|bangle|ring|solder/.test(c)) return ['Purity', 'Weight', 'Size', 'Finish', 'Material'];
  if (/machin|equipment|electronic|tool|bench|furnace|press/.test(c)) return ['Model number', 'Power', 'Capacity', 'Size', 'Material'];
  if (/consumable|polish|abrasive|blade|bur/.test(c)) return ['Grit', 'Size', 'Pack size', 'Material'];
  if (/wear|apparel|cloth|fabric|shirt|textile/.test(c)) return ['Size', 'Colour', 'Material', 'Fit'];
  if (/medic|pharma|drug|health/.test(c)) return ['Strength', 'Pack size', 'Form', 'Brand'];
  if (/food|grocery|produce|dairy|beverage|spice/.test(c)) return ['Weight', 'Grade', 'Pack size', 'Variety'];
  return ['Size', 'Colour', 'Material', 'Grade', 'Weight', 'Model number'];
}

export type CustomErrors = Partial<Record<'category' | 'newCategory' | 'name' | 'quantity' | 'unit' | 'specs' | 'note' | 'photos', string>>;

/** Inline validation for the manual form. Empty object = valid. */
export function validateCustomItem(f: CustomItemForm): CustomErrors {
  const e: CustomErrors = {};
  if (!f.categorySlug) e.category = 'Choose a category, or pick "Other category".';
  if (f.categorySlug === OTHER_CATEGORY) {
    const n = f.newCategory.trim();
    if (n.length < 2 || n.length > 60) e.newCategory = 'Enter the new category name (2–60 characters).';
  }
  const name = f.name.trim();
  if (name.length < NAME_MIN) e.name = 'Enter the item name (at least 2 characters).';
  else if (name.length > NAME_MAX) e.name = `Keep the item name under ${NAME_MAX} characters.`;
  if (!Number.isFinite(f.quantity) || f.quantity <= 0) e.quantity = 'Quantity must be more than 0.';
  else if (f.quantity > 100000) e.quantity = 'Quantity is too large.';
  if (f.unit === OTHER_UNIT && !f.unitOther.trim()) e.unit = 'Enter the unit, for example "roll".';
  else if (f.unit === OTHER_UNIT && f.unitOther.trim().length > 20) e.unit = 'Keep the unit under 20 characters.';
  if (f.specs.length > MAX_SPECS) e.specs = `Up to ${MAX_SPECS} specs.`;
  else if (f.specs.some(s => s.value.trim() && !s.key.trim())) e.specs = 'Give each spec a name, for example "Size".';
  if (f.note.length > NOTE_MAX) e.note = `Notes can be up to ${NOTE_MAX} characters.`;
  if (f.photos.length > MAX_PHOTOS) e.photos = `Up to ${MAX_PHOTOS} photos.`;
  return e;
}

/** "Did you mean …?" — catalog items whose name is close to what was typed (up to `limit`). */
export function suggestCatalogItems(name: string, catalog: CatalogCategory[], limit = 3): { category: CatalogCategory; item: CatalogItem }[] {
  const q = name.trim();
  if (q.length < 3) return [];
  const exact = catalog.flatMap(c => c.items.filter(i => i.name.toLowerCase() === q.toLowerCase()).map(item => ({ category: c, item })));
  const byName = searchCatalog(catalog, q).filter(h => h.matchedOn === 'name').map(h => ({ category: h.category, item: h.item }));
  // Looser: any typed word of 4+ letters that starts a word of the item name.
  const words = q.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4);
  const loose = words.length ? catalog.flatMap(c => c.items.filter(i => i.name.toLowerCase().split(/[^a-z0-9]+/).some(t => words.some(w => t.startsWith(w) || (w.startsWith(t) && t.length >= 4)))).map(item => ({ category: c, item }))) : [];
  const seen = new Set<string>();
  return [...exact, ...byName, ...loose].filter(h => { const k = `${h.category.slug}/${h.item.slug}`; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, limit);
}

const unitOf = (f: CustomItemForm) => (f.unit === OTHER_UNIT ? f.unitOther.trim() : f.unit) || 'piece';
const cleanSpecs = (rows: SpecRow[]) => rows.map(s => ({ key: s.key.trim(), value: s.value.trim() })).filter(s => s.key && s.value).slice(0, MAX_SPECS);

/** Form → cart line parts. `cat` is the catalog category slug, or '' for a new category. */
export function lineFromForm(f: CustomItemForm, catalog: CatalogCategory[]): { cat: string; quantity: number; unit: string; custom: CustomLine } {
  const other = f.categorySlug === OTHER_CATEGORY;
  const c = other ? undefined : catalog.find(x => x.slug === f.categorySlug);
  const brand = f.anyBrand || !f.brand.trim() ? undefined : f.brand.trim().slice(0, 60);
  return {
    cat: c?.slug ?? '',
    quantity: f.quantity,
    unit: unitOf(f),
    custom: {
      name: f.name.trim().slice(0, NAME_MAX),
      category_name: other ? f.newCategory.trim() : c?.name ?? 'Other',
      ...(other ? { custom_category: f.newCategory.trim().slice(0, 60) } : {}),
      ...(brand ? { brand } : {}),
      specs: cleanSpecs(f.specs),
      ...(f.note.trim() ? { note: f.note.trim().slice(0, NOTE_MAX) } : {}),
      photos: f.photos.slice(0, MAX_PHOTOS),
      open_to_suggestions: f.openToSuggestions,
    },
  };
}

/** Cart line → form, for editing. */
export function formFromLine(l: { cat: string; quantity: number; unit: string; custom: CustomLine }, businessType: string | null): CustomItemForm {
  const preset = unitPresetsFor(businessType).includes(l.unit);
  return emptyCustomForm({
    categorySlug: l.cat || OTHER_CATEGORY, newCategory: l.cat ? '' : l.custom.custom_category ?? l.custom.category_name,
    name: l.custom.name, quantity: l.quantity, unit: preset ? l.unit : OTHER_UNIT, unitOther: preset ? '' : l.unit,
    brand: l.custom.brand ?? '', anyBrand: !l.custom.brand, specs: l.custom.specs.map(s => ({ ...s })), note: l.custom.note ?? '',
    photos: [...l.custom.photos], photoNames: l.custom.photos.map((_, i) => `photo-${i + 1}`), openToSuggestions: l.custom.open_to_suggestions,
  });
}

/** "Size: 10 mm, Brand: Taparia" — the same text format catalog lines use. */
export function customSpecsText(c: CustomLine): string {
  return [...c.specs.map(s => `${s.key}: ${s.value}`), c.brand ? `Brand: ${c.brand}` : 'Brand: Any brand'].join(', ').slice(0, 300);
}

/** Cart line → stored request item (with the optional custom fields). */
export function customRequestItem(l: { quantity: number; unit: string; custom: CustomLine }): RequestItem {
  const c = l.custom;
  return {
    name: c.name, category: c.category_name, quantity: l.quantity, unit: l.unit, specs: customSpecsText(c), is_custom: true,
    ...(c.photos.length ? { photos: c.photos } : {}),
    ...(c.custom_category ? { custom_category: c.custom_category } : {}),
    ...(c.open_to_suggestions ? { open_to_suggestions: true } : {}),
    ...(c.note ? { note: c.note } : {}),
  };
}

/** Stored request item → cart line parts (reorder, templates). */
export function customFromRequestItem(i: RequestItem, catalog: CatalogCategory[]): { cat: string; quantity: number; unit: string; custom: CustomLine } {
  const rows = (i.specs ?? '').split(',').map(p => p.split(':').map(x => x.trim())).filter((p): p is [string, string] => p.length === 2 && !!p[0] && !!p[1]);
  const brand = rows.find(([k]) => k.toLowerCase() === 'brand')?.[1];
  const cat = i.custom_category ? '' : catalog.find(c => c.name === i.category)?.slug ?? '';
  return {
    cat, quantity: i.quantity, unit: i.unit || 'piece',
    custom: {
      name: i.name, category_name: i.custom_category ?? i.category, ...(i.custom_category || !cat ? { custom_category: i.custom_category ?? i.category } : {}),
      ...(brand && brand !== 'Any brand' ? { brand } : {}),
      specs: rows.filter(([k]) => k.toLowerCase() !== 'brand').map(([key, value]) => ({ key, value })),
      ...(i.note ? { note: i.note } : {}), photos: i.photos ?? [], open_to_suggestions: !!i.open_to_suggestions,
    },
  };
}

/** One-line text for a custom line: "Brass hook (Size: 10 mm) × 3 piece · Custom". */
export function customLineText(l: { quantity: number; unit: string; custom: CustomLine }): string {
  const sp = l.custom.specs.map(s => `${s.key}: ${s.value}`).concat(l.custom.brand ? [`Brand: ${l.custom.brand}`] : []).join(', ');
  return `${l.custom.name}${sp ? ` (${sp})` : ''} × ${l.quantity} ${l.unit} · Custom${l.custom.open_to_suggestions ? ' · Open to suggestions' : ''}`;
}

export const isCustomItem = (i: Pick<RequestItem, 'is_custom'>) => i.is_custom === true;
