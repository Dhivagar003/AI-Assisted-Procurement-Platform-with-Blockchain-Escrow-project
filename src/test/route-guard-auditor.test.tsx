import { describe, expect, it } from 'vitest';
import { guardRoute } from '@/lib/route-guard';

describe('route guards', () => {
  const paths = { manager: '/manager/invoices', vendor: '/sourcing', delivery: '/delivery', auditor: '/auditor' } as const;
  it('sends a signed-out visitor to that role\'s login page', () => {
    for (const [role, p] of Object.entries(paths)) expect(guardRoute(p, null)).toEqual({ kind: 'login', role });
    expect(guardRoute('/admin/audit', null)).toEqual({ kind: 'login', role: 'manager' });
  });
  it('lets each role into only its own workspace', () => {
    const roles = ['manager', 'vendor', 'delivery', 'auditor'] as const;
    for (const role of roles) for (const [area, p] of Object.entries(paths))
      expect(guardRoute(p, { role }).kind).toBe(role === area ? 'ok' : 'not_allowed');
  });
  it('/admin is for business accounts; the hash-only auditor is not allowed', () => {
    for (const role of ['manager', 'vendor', 'delivery'] as const) expect(guardRoute('/admin', { role }).kind).toBe('ok');
    expect(guardRoute('/admin/trust', { role: 'auditor' })).toMatchObject({ kind: 'not_allowed', area: 'admin' });
  });
  it('public pages stay open', () => { expect(guardRoute('/', null).kind).toBe('ok'); expect(guardRoute('/login', null).kind).toBe('ok'); });
});
