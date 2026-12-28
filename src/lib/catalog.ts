/** Request catalog, keyed by business type slug. Add a trade by adding a key; the UI reads this file only. */
export type Spec = { name: string; options: string[] };
export type CatalogItem = { slug: string; name: string; description: string; specs: Spec[] };
export type CatalogCategory = { slug: string; name: string; items: CatalogItem[] };

const it = (name: string, description: string, specs: Spec[] = []): CatalogItem =>
  ({ slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), name, description, specs });
const s = (name: string, ...options: string[]): Spec => ({ name, options });

import { extraCatalogs } from './catalogs';

export const GOLD_SMITH = 'gold-smith';

export const catalogs: Record<string, CatalogCategory[]> = {
  'gold-smith': [
    { slug: 'machinery', name: 'Large & Heavy Industrial Machinery', items: [
      it('Electric Rolling Mill', 'Motorised mill for sheet and wire.', [s('Type', 'Double-head', 'Single-head')]),
      it('Manual Hand Rolling Mill', 'Hand-cranked mill for small batches.'),
      it('Digital Melting Furnace', 'Temperature-controlled furnace for melting metal.', [s('Capacity', '1kg', '2kg', '3kg')]),
      it('Polishing Lathe with Dust Collector', 'Twin-spindle polisher with extraction.'),
      it('Vacuum Casting Machine', 'Casts fine detail without air bubbles.'),
      it('Centrifugal Casting Machine', 'Spin-casting for dense castings.'),
      it('Pneumatic Wire Drawing Bench', 'Air-powered bench for drawing wire.'),
      it('Heavy Hydraulic Press', 'Press for forming and stamping.', [s('Capacity', '20 ton', '30 ton', '40 ton', '50 ton')]),
    ] },
    { slug: 'benchtop', name: 'Benchtop Electronic Equipment', items: [
      it('Laser Jewellery Welder', 'Precise welding for repairs and joins.'),
      it('Pulse Arc Welder (PUK)', 'Compact arc welder for fine joins.'),
      it('Ultrasonic Cleaner', 'Removes polish and grime with sound waves.', [s('Capacity', '2L', '3L', '6L', '10L')]),
      it('High-Pressure Steam Cleaner', 'Final cleaning before display.'),
      it('Magnetic Tumbler Polisher', 'Polishes with magnetic pins.'),
      it('Rotary / Vibratory Tumbler', 'Bulk polishing and deburring.', [s('Type', 'Rotary', 'Vibratory')]),
      it('High-Speed Micromotor', 'Handpiece motor for drilling and finishing.', [s('Speed', '35,000 RPM', '45,000 RPM', '50,000 RPM')]),
      it('Pneumatic Graver System', 'Air-assisted engraving and setting.'),
      it('Jewellery Laser Engraving Machine', 'Marks names, logos and hallmarks.'),
      it('High-Precision Digital Carat Scale', 'Weighs stones and metal to 0.001g.'),
    ] },
    { slug: 'forming', name: 'Anvils, Mandrels & Forming Tools', items: [
      it('Steel Ring Mandrel', 'Shapes and sizes rings.', [s('Size', 'US', 'UK', 'EU', 'Indian')]),
      it('Bangle & Bracelet Mandrel', 'Forms bangles and cuffs.', [s('Shape', 'Round', 'Oval', 'Square')]),
      it('Bezel Block & Punch Set', 'Forms bezels for stone settings.', [s('Shape', 'Round', 'Oval', 'Square', 'Pear')]),
      it('Dapping Block & Punch Set', 'Domes discs into cups and beads.'),
      it('Drawplates, Tungsten Carbide', 'Reduces and shapes wire.', [s('Shape', 'Round', 'Square', 'Half-round', 'Oval')]),
      it('Bench Vise & Hand Vise', 'Holds work steady while shaping.', [s('Type', 'Bench vise', 'Hand vise')]),
      it('Swage Block & Grooved Anvil', 'Forms wire and strip profiles.'),
    ] },
    { slug: 'hand-tools', name: 'Bench Hand Tools & Measuring Instruments', items: [
      it("Jeweler's Bench Peg", 'Wooden support for sawing and filing.'),
      it('Adjustable Saw Frame', 'Holds piercing saw blades.'),
      it('Needle File Set', '12-piece set for fine shaping.', [s('Shape', 'Flat', 'Round', 'Half-round', 'Triangle', 'Mixed set')]),
      it('Plier Set', 'Pliers for bending, holding and cutting.', [s('Type', 'Chain-nose', 'Round-nose', 'Flat-nose', 'Nylon-jaw', 'Split-ring', 'Wire cutters')]),
      it('Chasing Hammer & Mallet', 'Shaping and texturing hammers.', [s('Type', 'Brass', 'Raw-hide', 'Dead-blow', 'Nylon')]),
      it('Digital Vernier Caliper', 'Measures thickness and diameter.'),
      it('Dividers & Compass', 'Marks lines and equal spacing.'),
      it('Ring Sizer Gauge', 'Measures finger and ring sizes.'),
    ] },
    { slug: 'soldering', name: 'Soldering, Melting & Casting Consumables', items: [
      it('Micro Blowtorch / Little Torch', 'Fine flame for soldering.'),
      it('Soldering Boards', 'Heat-proof surface for soldering.', [s('Type', 'Honeycomb ceramic', 'Charcoal', 'Magnesia')]),
      it('Third Hand Base', 'Holds pieces while soldering.'),
      it('Casting Flasks & Crucibles', 'Holds metal for melting and casting.', [s('Type', 'Clay', 'Ceramic', 'Graphite', 'Steel flask')]),
      it('Investment Powder', 'Mould material for lost-wax casting.'),
      it('Jewelry Solder', 'Joins gold and silver parts.', [s('Metal', 'Gold', 'Silver'), s('Form', 'Wire', 'Sheet', 'Paste'), s('Grade', 'Easy', 'Medium', 'Hard')]),
      it('Flux & Pickle Compound', 'Keeps joints clean while soldering.'),
    ] },
    { slug: 'consumables', name: 'High-Volume Repeat Items (Consumables)', items: [
      it("Jeweler's Saw Blades", 'Piercing blades for fine cutting.', [s('Size', '4/0', '3/0', '2/0', '1/0', '1', '2', '3')]),
      it('Rotary Carbide Burs', 'Cutting bits for the micromotor.', [s('Shape', 'Ball', 'Cylinder', 'Setting', 'Bud', 'Wheel')]),
      it('Polishing Brushes & Buffs', 'Attachments for polishing.', [s('Type', 'Cotton wheel', 'Wool buff', 'Felt cone', 'Wire brush')]),
      it('Polishing Compounds', 'Bars for cutting and finishing shine.', [s('Type', 'Tripoli', 'Dialux', 'Rouge')]),
      it('Emery Paper & Sanding Sticks', 'Smooths surfaces before polishing.', [s('Grit', '220', '400', '600', '800', '1200', '2500')]),
    ] },
  ],
  ...extraCatalogs,
};

/** The catalog for the chosen business type; empty until a business is chosen. */
export const catalogFor = (businessType?: string | null) => catalogs[businessType ?? ''] ?? [];

export type SearchHit = { category: CatalogCategory; item: CatalogItem; matchedOn: 'name' | 'description' | 'spec' | 'category' };

const words = (q: string) => q.toLowerCase().trim().split(/\s+/).filter(Boolean);
/** Word match that also accepts simple plurals ("pliers" finds "Plier"). */
const hasWord = (h: string, w: string) => h.includes(w) || (w.length > 3 && w.endsWith('s') && h.includes(w.slice(0, -1)));
const haystack = (c: CatalogCategory, i: CatalogItem) =>
  [i.name, i.description, c.name, ...i.specs.flatMap(sp => [sp.name, ...sp.options])].join(' ').toLowerCase();

/** Every query word must appear somewhere in the item (name, description, category, spec names/options). */
export function itemMatches(c: CatalogCategory, i: CatalogItem, query: string) {
  const w = words(query); if (!w.length) return false;
  const h = haystack(c, i); return w.every(x => hasWord(h, x));
}

/** Case-insensitive AND search across a catalog, ranked: name starts with > name contains > other fields. */
export function searchCatalog(catalog: CatalogCategory[], query: string): SearchHit[] {
  const q = query.toLowerCase().trim(); const w = words(q);
  if (!w.length) return [];
  const hits: (SearchHit & { rank: number; idx: number })[] = [];
  let idx = 0;
  for (const category of catalog) for (const item of category.items) {
    idx++;
    if (!itemMatches(category, item, q)) continue;
    const name = item.name.toLowerCase();
    const rank = name.startsWith(q) ? 0 : name.includes(q) || w.every(x => hasWord(name, x)) ? 1 : 2;
    const matchedOn: SearchHit['matchedOn'] = rank < 2 ? 'name'
      : w.some(x => item.description.toLowerCase().includes(x)) ? 'description'
      : w.some(x => item.specs.some(sp => [sp.name, ...sp.options].join(' ').toLowerCase().includes(x))) ? 'spec' : 'category';
    hits.push({ category, item, matchedOn, rank, idx });
  }
  return hits.sort((a, b) => a.rank - b.rank || a.idx - b.idx).map(({ category, item, matchedOn }) => ({ category, item, matchedOn }));
}

/** Categories whose name matches the query, or that contain matching items. */
export function filterCategories(catalog: CatalogCategory[], query: string) {
  const w = words(query); if (!w.length) return catalog.map(category => ({ category, matchCount: 0, matches: [] as CatalogItem[] }));
  return catalog.map(category => {
    const matches = category.items.filter(i => itemMatches(category, i, query));
    const nameHit = w.every(x => hasWord(category.name.toLowerCase(), x));
    return { category, matchCount: matches.length, matches, nameHit };
  }).filter(r => r.nameHit || r.matchCount > 0).map(({ category, matchCount, matches }) => ({ category, matchCount, matches }));
}
