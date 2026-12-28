import type { CatalogItem, Spec } from '../catalog';
export const it = (name: string, description: string, specs: Spec[] = []): CatalogItem =>
  ({ slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), name, description, specs });
export const s = (name: string, ...options: string[]): Spec => ({ name, options });
