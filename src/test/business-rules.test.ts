import { describe, it, expect } from 'vitest';
import { loginRoles, signupRoles, validUsername, normalizeUsername, availableStatuses } from '@/lib/business-rules';
describe('Business workflow', () => {
  it('offers manager, vendor, delivery, the ledger auditor and support admins at sign-in', () => expect([...loginRoles]).toEqual(['manager','vendor','delivery','auditor','admin']));
  it('lets only manager, vendor and delivery self-register', () => expect([...signupRoles]).toEqual(['manager','vendor','delivery']));
  it('normalizes usernames so case cannot evade uniqueness', () => expect(normalizeUsername(' Vendor_One ')).toBe('vendor_one'));
  it('rejects malformed usernames', () => { expect(validUsername('vendor_one')).toBe(true); expect(validUsername('vendor one')).toBe(false); });
  it('lets vendors accept or decline requested orders', () => expect(availableStatuses('requested', true)).toEqual(['accepted','declined']));
  it('lets vendors dispatch accepted orders', () => expect(availableStatuses('accepted', true)).toEqual(['dispatched']));
  it('lets buyers confirm delivered orders only after dispatch', () => { expect(availableStatuses('dispatched', false)).toEqual(['completed']); expect(availableStatuses('requested', false)).toEqual([]); });
});