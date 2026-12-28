import type { LoginRole } from './business-rules';

export type PortalPage = 'overview' | 'profile' | 'settings' | 'help' | 'activity' | 'notifications' | 'messages';
export type PortalLink = { to: string; search?: Record<string, string> };

/** Where each shared page lives for a role. Manager pages are routes; vendor and delivery use sections. */
export function portalLink(role: LoginRole, page: PortalPage, extra?: Record<string, string>): PortalLink {
  if (role === 'manager') return { to: page === 'overview' ? '/manager' : `/manager/${page}`, ...(extra ? { search: extra } : {}) };
  const to = role === 'vendor' ? '/sourcing' : role === 'auditor' ? '/auditor' : '/delivery';
  return { to, search: { section: page, ...extra } };
}

export const roleTitle: Record<LoginRole, string> = { manager: 'Manager', vendor: 'Vendor', delivery: 'Delivery Partner', auditor: 'Ledger auditor', admin: 'Support admin' };
