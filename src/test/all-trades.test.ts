import { describe, it, expect } from 'vitest';
import { catalogs, catalogFor } from '@/lib/catalog';
import { businessCategories, findApp } from '@/lib/business-type';
import { categories } from '@/lib/apps-data';

const TRADES = ['gold-smith', 'black-smith', 'eye-wear-store', 'pharmacy', 'hair-salon', 'super-market', 'hyper-market', 'apparels-fashion', 'restaurant', 'startup', 'organization'];

describe('every trade is available', () => {
  it('loads all 11 trade catalogs', () => {
    expect(Object.keys(catalogs).sort()).toEqual([...TRADES].sort());
  });
  it('returns the catalog of the chosen trade', () => {
    expect(catalogFor('pharmacy')).toBe(catalogs['pharmacy']);
    expect(catalogFor('gold-smith')).toBe(catalogs['gold-smith']);
    expect(catalogFor(null)).toEqual([]);
  });
  it('offers all 11 trades as business choices', () => {
    expect(businessCategories.flatMap(c => c.options.map(o => o.slug)).sort()).toEqual([...TRADES].sort());
    expect(findApp('pharmacy')?.name).toBe('Pharmacy');
  });
  it('lists all 11 apps on the apps page', () => {
    expect(categories.flatMap(c => c.apps)).toHaveLength(11);
  });
});
