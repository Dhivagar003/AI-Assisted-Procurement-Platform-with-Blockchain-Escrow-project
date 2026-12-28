import type { CatalogCategory } from '../catalog';
import { blackSmith } from './black-smith';
import { eyeWearStore } from './eye-wear-store';
import { pharmacy } from './pharmacy';
import { hairSalon } from './hair-salon';
import { superMarket } from './super-market';
import { hyperMarket } from './hyper-market';
import { apparelsFashion } from './apparels-fashion';
import { restaurant } from './restaurant';
import { startup } from './startup';
import { organization } from './organization';

export const extraCatalogs: Record<string, CatalogCategory[]> = {
  'black-smith': blackSmith,
  'eye-wear-store': eyeWearStore,
  'pharmacy': pharmacy,
  'hair-salon': hairSalon,
  'super-market': superMarket,
  'hyper-market': hyperMarket,
  'apparels-fashion': apparelsFashion,
  'restaurant': restaurant,
  'startup': startup,
  'organization': organization,
};
