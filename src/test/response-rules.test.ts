import { describe, expect, it } from 'vitest';
import { invoiceBreakdown, rejectSummary, responseHint, stockFor } from '@/lib/response-rules';
import type { InventoryItem, VendorResponse } from '@/lib/types';

const row = (item: string, in_stock: boolean, quantity: number): InventoryItem =>
  ({ id: item, vendor_id: 'v', category: 'c', item, in_stock, quantity, unit_price: 100, brands: [], updated_at: '' });
const inv = [row('Needle File Set', true, 5), row('Ultrasonic Cleaner', false, 0)];

describe('stock badges', () => {
  it('reads In stock, Out of stock and Not in your catalog from the vendor catalog', () => {
    expect(stockFor(inv, 'v', 'Needle File Set')).toBe('in');
    expect(stockFor(inv, 'v', 'Ultrasonic Cleaner')).toBe('out');
    expect(stockFor(inv, 'v', 'Laser Jewellery Welder')).toBe('none');
  });
});

describe('accept / reject hint', () => {
  it('highlights Accept with "In stock now" when every item is in stock', () => expect(responseHint(['in', 'in'])).toEqual({ highlight: 'accept', preset: 'in_stock' }));
  it('highlights Reject with "Out of stock" otherwise', () => expect(responseHint(['in', 'out'])).toEqual({ highlight: 'reject', preset: 'out_of_stock' }));
});

describe('rejection summary', () => {
  it('counts reasons like "6 rejected: 3 out of stock, 2 too far, 1 date issue"', () => {
    const r = (reject_reason: string) => ({ status: 'rejected', reject_reason }) as VendorResponse;
    expect(rejectSummary([r('out_of_stock'), r('out_of_stock'), r('out_of_stock'), r('too_far'), r('too_far'), r('date')])).toBe('6 rejected: 3 out of stock, 2 too far, 1 date issue');
  });
});

describe('invoice total', () => {
  it('adds item prices, GST on items and the delivery charge', () => {
    expect(invoiceBreakdown([{ quantity: 2, unit_price: 500 }], 100, 18)).toEqual({ subtotal: 1000, gst: 180, delivery: 100, total: 1280 });
  });
});
