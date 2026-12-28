import { useEffect, useState, useCallback } from 'react';
import { read, refresh, subscribe } from './local/store';

export type BusinessOption = { slug: string; name: string };
export const businessCategories: { slug: string; title: string; options: BusinessOption[] }[] = [
  { slug: 'smithy', title: 'Smithy', options: [{ slug: 'gold-smith', name: 'Gold Smith' }, { slug: 'black-smith', name: 'Black Smith' }] },
  { slug: 'health-fitness', title: 'Health and Fitness', options: [{ slug: 'eye-wear-store', name: 'Eye Wear Store' }, { slug: 'pharmacy', name: 'Pharmacy' }, { slug: 'hair-salon', name: 'Hair Salons' }] },
  { slug: 'retail', title: 'Retail Selection', options: [{ slug: 'super-market', name: 'Supermarket' }, { slug: 'hyper-market', name: 'Hypermarket' }, { slug: 'apparels-fashion', name: 'Apparel' }] },
  { slug: 'food', title: 'Food and Hospitality', options: [{ slug: 'restaurant', name: 'Restaurant' }] },
  { slug: 'trades', title: 'Trades', options: [{ slug: 'startup', name: 'Startup' }, { slug: 'organization', name: 'Organization' }] },
];
const allOptions = businessCategories.flatMap(c => c.options);

export const categoryChips: Record<string, string[]> = {
  'gold-smith': ['Gold', 'Silver', 'Hallmarking', 'Tools'],
  'black-smith': ['Iron', 'Steel', 'Coal', 'Tools'],
  'eye-wear-store': ['Frames', 'Lenses', 'Sunglasses', 'Testing'],
  pharmacy: ['Medicines', 'Surgical', 'Wellness', 'Baby care'],
  'hair-salon': ['Hair care', 'Skin care', 'Tools', 'Disposables'],
  'super-market': ['Rice', 'Oil', 'Vegetables', 'Dairy', 'Packaged goods'],
  'hyper-market': ['Groceries', 'Electronics', 'Home', 'Dairy', 'Packaged goods'],
  'apparels-fashion': ['Fabric', 'Readymade', 'Accessories', 'Footwear'],
  restaurant: ['Vegetables', 'Meat', 'Spices', 'Dairy', 'Packaging'],
  startup: ['IT equipment', 'Software', 'Furniture', 'Stationery'],
  organization: ['IT infrastructure', 'Equipment', 'Furniture', 'Facilities'],
};

export const findApp = (slug: string | null) => allOptions.find(a => a.slug === slug) ?? null;

/** The business type saved on the account (profiles.business_type, synced from Cloud). */
export function getBusinessType(userId: string): string | null {
  return read().profiles.find(p => p.id === userId)?.business_type ?? null;
}

/** Saves the business type once on the server. Only managers may set it here, and it can never change afterwards. */
export async function lockBusinessType(userId: string, slug: string) {
  const account = read().accounts.find(a => a.id === userId);
  if (!account || account.role !== 'manager') throw new Error('Only manager accounts choose a business.');
  if (!findApp(slug)) throw new Error('Choose a valid business.');
  if (getBusinessType(userId)) throw new Error('Your business is already set and cannot be changed.');
  const { supabase } = await import('@/integrations/supabase/client');
  const { error } = await supabase.rpc('choose_business', { p_slug: slug });
  if (error) throw new Error(error.message);
  await refresh(['profiles']);
}

export function useBusinessType(userId: string) {
  const [value, setValue] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const sync = () => setValue(getBusinessType(userId));
    sync(); setReady(true);
    return subscribe(sync);
  }, [userId]);
  const set = useCallback(async (slug: string) => { await lockBusinessType(userId, slug); setValue(slug); }, [userId]);
  return { value, app: findApp(value), chips: categoryChips[value ?? ''] ?? ['General'], ready, set };
}

const PENDING = 'storeverse.pendingApp';
/** Remembers the trade picked on the Apps page so the business picker opens on it after sign-in. */
export function rememberPendingApp(slug: string) {
  if (typeof sessionStorage !== 'undefined' && findApp(slug)) sessionStorage.setItem(PENDING, slug);
}
/** Reads (and clears) the trade picked on the Apps page, if any. */
export function takePendingApp(): string | null {
  if (typeof sessionStorage === 'undefined') return null;
  const slug = sessionStorage.getItem(PENDING);
  sessionStorage.removeItem(PENDING);
  return findApp(slug) ? slug : null;
}
