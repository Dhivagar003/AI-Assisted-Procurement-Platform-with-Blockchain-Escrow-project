import { describe, expect, it } from 'vitest';
import { vendorScore, phoneValid, inRadius } from '@/lib/vendor-score';
import { catalogFor } from '@/lib/catalog';

describe('vendor score', () => {
  it('weights distance 40, rating 25, response 20, match 15', () => {
    expect(vendorScore({ distanceKm: 0, rating: 5, avgResponseHours: 0, matchShare: 1 })).toBe(100);
    expect(vendorScore({ distanceKm: 0, rating: 0, avgResponseHours: 100, matchShare: 0 })).toBe(40);
  });
  it('uses neutral 50 when no ratings exist', () => {
    expect(vendorScore({ distanceKm: 100, rating: null, avgResponseHours: 100, matchShare: 0 })).toBe(13);
  });
  it('accepts only 10-digit Indian mobile numbers', () => {
    expect(phoneValid('9876543210')).toBe(true);
    expect(phoneValid('+91 98765 43210')).toBe(true);
    expect(phoneValid('12345')).toBe(false);
    expect(phoneValid('1234567890')).toBe(false);
  });
  it('radius filter', () => { expect(inRadius(8, 5)).toBe(false); expect(inRadius(null, 'all')).toBe(true); });
  it('gold smith has six categories', () => { expect(catalogFor('gold-smith')).toHaveLength(6); });
});

import { businessCategories } from '@/lib/business-type';
import { catalogs, searchCatalog, filterCategories } from '@/lib/catalog';

describe('business catalogs', () => {
  for (const o of businessCategories.flatMap(c => c.options)) {
    it(`${o.slug} has at least 5 categories and unique item slugs`, () => {
      const cat = catalogFor(o.slug);
      expect(cat.length).toBeGreaterThanOrEqual(5);
      const slugs = cat.flatMap(c => c.items.map(i => i.slug));
      expect(new Set(slugs).size).toBe(slugs.length);
    });
  }
});

describe('searchCatalog', () => {
  const gold = catalogs['gold-smith'] ?? [];
  it('empty query returns nothing', () => { expect(searchCatalog(gold, '   ')).toEqual([]); });
  it('matches a spec option with multi-word AND', () => {
    const r = searchCatalog(gold, 'pliers nylon');
    expect(r.map(h => h.item.name)).toEqual(['Plier Set']);
    expect(searchCatalog(gold, 'nylon-jaw').map(h => h.item.name)).toContain('Plier Set');
  });
  it('requires all words', () => { expect(searchCatalog(gold, 'plier furnace')).toEqual([]); });
  it('ranks name-starts before name-contains before other matches', () => {
    const names = searchCatalog(gold, 'casting').map(h => h.item.name);
    expect(names.slice(0, 1)).toEqual(['Casting Flasks & Crucibles']);
    expect(names.indexOf('Vacuum Casting Machine')).toBeLessThan(names.indexOf('Investment Powder'));
  });
  it('filterCategories counts matches', () => {
    const r = filterCategories(gold, 'plier');
    expect(r).toHaveLength(1); expect(r[0]?.matchCount).toBe(1);
  });
});
