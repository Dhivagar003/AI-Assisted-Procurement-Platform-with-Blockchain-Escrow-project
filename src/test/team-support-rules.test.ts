import { describe, expect, it } from 'vitest';
import { teamCan, INVITE_ROLES } from '@/lib/team-rules';
import { guardRoute } from '@/lib/route-guard';
import { filterTickets, sortTickets } from '@/lib/support-rules';

describe('team roles', () => {
  it('lets a Viewer approve, pay or create nothing', () => {
    for (const a of ['request', 'select', 'approve', 'pay', 'deliver', 'rate', 'dispute', 'release', 'team'] as const) expect(teamCan('viewer', a)).toBe(false);
  });
  it('lets a Buyer create requests, pick vendors, approve and pay invoices, but not manage the team or release escrow', () => {
    for (const a of ['request', 'select', 'approve', 'pay', 'deliver', 'rate', 'dispute'] as const) expect(teamCan('buyer', a)).toBe(true);
    expect(teamCan('buyer', 'team')).toBe(false);
    expect(teamCan('buyer', 'release')).toBe(false);
  });
  it('gives Admin and the owner full access', () => {
    for (const r of ['admin', 'owner', null] as const) for (const a of ['approve', 'pay', 'release', 'team'] as const) expect(teamCan(r, a)).toBe(true);
  });
  it('offers exactly Admin, Buyer and Viewer when inviting', () => expect([...INVITE_ROLES]).toEqual(['admin', 'buyer', 'viewer']));
});

describe('support desk', () => {
  it('is open only to Storeverse support admins', () => {
    expect(guardRoute('/admin/support', { role: 'admin' }).kind).toBe('ok');
    for (const role of ['manager', 'vendor', 'delivery', 'auditor'] as const) expect(guardRoute('/admin/support', { role })).toMatchObject({ kind: 'not_allowed', area: 'support' });
    expect(guardRoute('/admin/support', null)).toEqual({ kind: 'login', role: 'admin' });
  });
  it('keeps support admins out of business workspaces', () => {
    for (const p of ['/manager', '/sourcing', '/delivery', '/admin/trust']) expect(guardRoute(p, { role: 'admin' }).kind).toBe('not_allowed');
  });
  const t = (id: string, status: 'open' | 'in_progress' | 'resolved', updated_at: string, subject = 'Help') => ({ id, status, updated_at, subject, body: 'Body text here', requester: { name: 'Ravi Stores', email: 'ravi@example.in' } });
  it('lists open tickets first, then in progress, then resolved, newest first', () => {
    const rows = [t('a', 'resolved', '2026-01-05'), t('b', 'open', '2026-01-01'), t('c', 'in_progress', '2026-01-04'), t('d', 'open', '2026-01-03')];
    expect(sortTickets(rows).map(r => r.id)).toEqual(['d', 'b', 'c', 'a']);
  });
  it('filters by status and by name, email, subject or SV- reference', () => {
    const rows = [t('aaaaaaaa-1', 'open', '1', 'Refund missing'), t('bbbbbbbb-2', 'resolved', '2', 'Login')];
    expect(filterTickets(rows, 'open', '').map(r => r.id)).toEqual(['aaaaaaaa-1']);
    expect(filterTickets(rows, 'all', 'refund').map(r => r.id)).toEqual(['aaaaaaaa-1']);
    expect(filterTickets(rows, 'all', 'SV-BBBBBBBB').map(r => r.id)).toEqual(['bbbbbbbb-2']);
    expect(filterTickets(rows, 'all', 'ravi@').length).toBe(2);
  });
});
