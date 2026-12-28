import { describe, expect, it } from 'vitest';
import { invoiceTotal, invoiceActions, requestSchema } from '@/lib/sourcing-rules';
describe('Manager and vendor workflow rules', () => {
  it('includes the delivery partner extra charge in the invoice total', () => expect(invoiceTotal(3, 100, 50)).toBe(350));
  it('permits manager approval only on own pending invoices', () => { expect(invoiceActions('pending','manager',true)).toEqual(['approve','reject']); expect(invoiceActions('pending','manager',false)).toEqual([]); });
  it('does not let a manager perform vendor dispatch', () => expect(invoiceActions('approved','manager',true)).toEqual([]));
  it('does not let a vendor perform manager approval', () => expect(invoiceActions('pending','vendor',true)).toEqual([]));
  it('allows vendor dispatch only after manager approval', () => { expect(invoiceActions('pending','vendor',true)).toEqual([]); expect(invoiceActions('approved','vendor',true)).toEqual(['dispatch']); });
  it('keeps transparent invoices read-only for users', () => expect(invoiceActions('pending','user',true)).toEqual([]));
  it('requires a positive whole quantity for requests', () => { const r = {title:'Paper',contact_name:'Manager',company_name:'Shop',phone:'123',country:'India',language:'English',category:'Retail',quantity:0,notes:'',delivery_address:'Chennai',latitude:null,longitude:null}; expect(requestSchema.safeParse(r).success).toBe(false); expect(requestSchema.safeParse({...r,quantity:2}).success).toBe(true); });
});