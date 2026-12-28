// Manager extras (saved addresses, favourite vendors, request templates, reorder, team).
// UI-only data saved in the local store kv. Pure helpers are exported so they can be tested.
import type { CatalogCategory } from './catalog';
import type { RequestItem } from './types';
import { customFromRequestItem, type CustomLine } from './custom-item';

export const addressesKey = (userId: string) => `manager.addresses.${userId}`;
export const favouritesKey = (userId: string) => `manager.favourites.${userId}`;
export const templatesKey = (userId: string) => `manager.templates.${userId}`;
export const teamKey = (userId: string) => `manager.team.${userId}`;
export const draftKey = (userId: string) => `storeverse.draft.v2.${userId}`;

export type SavedAddress = { id: string; label: string; address: string; latitude: number | null; longitude: number | null };
export type RequestTemplate = { id: string; name: string; items: RequestItem[]; created_at: string };
export type TeamMember = { id: string; name: string; email: string; role: 'Admin' | 'Buyer' | 'Viewer'; status: 'Invited' | 'Active'; invited_at: string };

/** "Size: 4/0, Shape: Ball" → { Size: '4/0', Shape: 'Ball' } */
export function parseSpecs(text?: string): Record<string, string> {
  if (!text) return {};
  return Object.fromEntries(text.split(',').map(p => p.split(':').map(s => s.trim())).filter(p => p.length === 2 && p[0] && p[1]) as [string, string][]);
}

export type DraftLine = { id: string; cat: string; item: string; specs: Record<string, string>; quantity: number; unit: string; custom?: CustomLine | undefined };

/** Map request items back to catalog slugs for the New request draft. Custom items come back as custom lines; other items no longer in the catalog are skipped. */
export function draftLines(items: RequestItem[], catalog: CatalogCategory[], makeId: () => string = () => Math.random().toString(36).slice(2)): { lines: DraftLine[]; skipped: string[] } {
  const lines: DraftLine[] = [], skipped: string[] = [];
  for (const i of items) {
    if (i.is_custom) { const c = customFromRequestItem(i, catalog); lines.push({ id: makeId(), cat: c.cat, item: '', specs: {}, quantity: c.quantity, unit: c.unit, custom: c.custom }); continue; }
    const cat = catalog.find(c => c.name === i.category && c.items.some(x => x.name === i.name)) ?? catalog.find(c => c.items.some(x => x.name === i.name));
    const item = cat?.items.find(x => x.name === i.name);
    if (!cat || !item) { skipped.push(i.name); continue; }
    lines.push({ id: makeId(), cat: cat.slug, item: item.slug, specs: parseSpecs(i.specs), quantity: i.quantity, unit: i.unit || 'piece' });
  }
  return { lines, skipped };
}

/** Prefill the New request screen with these items (address/phone optional). */
export function writeDraft(userId: string, lines: DraftLine[], extra: { address?: string; phone?: string; notes?: string } = {}) {
  const draft = { cart: lines, requiredBy: '', urgency: 'normal', budgetMin: '', budgetMax: '', notes: extra.notes ?? '', address: extra.address ?? '', phone: extra.phone ?? '', locMode: 'none', coords: null, radius: 'all', mode: 'all', selected: [] };
  localStorage.setItem(draftKey(userId), JSON.stringify(draft));
}

/** Toggle a vendor id in a favourites list. */
export const toggleFavourite = (list: string[], id: string) => list.includes(id) ? list.filter(x => x !== id) : [...list, id];

/** Group amounts by a key, largest first. */
export function totalsBy<T>(rows: T[], key: (r: T) => string, amount: (r: T) => number) {
  const m = new Map<string, number>();
  rows.forEach(r => m.set(key(r), (m.get(key(r)) ?? 0) + amount(r)));
  return [...m.entries()].map(([name, value]) => ({ name, value: Math.round(value * 100) / 100 })).sort((a, b) => b.value - a.value);
}
