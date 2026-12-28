/**
 * Which role may open which part of the app. Pure, so every rule is tested.
 * This only decides which screens to show; the database's row-level rules decide what data each role can read.
 */
import type { BusinessRole, LoginRole } from './business-rules';

export type Area = Exclude<LoginRole, 'admin'> | 'admin' | 'support';
/** Area a path belongs to, or null for public pages. */
export function areaOf(path: string): Area | null {
  const p = path.split('?')[0]!.replace(/\/+$/, '') || '/';
  if (p === '/manager' || p.startsWith('/manager/')) return 'manager';
  if (p === '/sourcing' || p.startsWith('/sourcing/')) return 'vendor';
  if (p === '/delivery' || p.startsWith('/delivery/')) return 'delivery';
  if (p === '/auditor' || p.startsWith('/auditor/')) return 'auditor';
  if (p === '/admin/support' || p.startsWith('/admin/support/')) return 'support';
  if (p === '/admin' || p.startsWith('/admin/')) return 'admin';
  return null;
}

/** Roles allowed in each area. The read-only automated admin shows business names, so the hash-only auditor is kept out. */
export const AREA_ROLES: Record<Area, readonly BusinessRole[]> = {
  manager: ['manager'], vendor: ['vendor'], delivery: ['delivery'], auditor: ['auditor'], admin: ['manager', 'vendor', 'delivery'], support: ['admin'],
};

export type Guard = { kind: 'ok' } | { kind: 'login'; role: LoginRole } | { kind: 'not_allowed'; area: Area; role: BusinessRole };
export function guardRoute(path: string, user: { role: BusinessRole } | null): Guard {
  const area = areaOf(path);
  if (!area) return { kind: 'ok' };
  if (!user) return { kind: 'login', role: area === 'admin' ? 'manager' : area === 'support' ? 'admin' : area };
  return AREA_ROLES[area].includes(user.role) ? { kind: 'ok' } : { kind: 'not_allowed', area, role: user.role };
}

export const areaLabel: Record<Area, string> = { manager: 'Manager', vendor: 'Vendor', delivery: 'Delivery Partner', auditor: 'Ledger auditor', admin: 'Automated admin', support: 'Support desk' };
