import { describe, expect, it } from 'vitest';
import { formatPaise, fromPaise, invoicePaise, toPaise } from '@/lib/money';
import { invoiceSum, invoiceTotalPaise } from '@/lib/response-rules';
import { upiUri } from '@/lib/upi';
import type { BusinessInvoice } from '@/lib/types';

describe('money in whole paise', () => {
  it('converts rupees to paise with amount_in_paise = Math.round(rupees * 100)', () => {
    expect(toPaise(12.34)).toBe(1234);
    expect(toPaise(0.1 + 0.2)).toBe(30);
    expect(toPaise(19.999)).toBe(2000);
  });
  it('rounds half-paise the same way as the database (public.paise(1234.565) = 123457)', () => {
    expect(toPaise(1234.565)).toBe(123457);
  });
  it('rejects amounts that are not numbers', () => {
    expect(() => toPaise(Number.NaN)).toThrow();
    expect(() => toPaise(Number.POSITIVE_INFINITY)).toThrow();
  });
  it('totals an invoice in paise: lines rounded, GST once on the subtotal, delivery added', () => {
    // 3 × ₹33.33 = 9999 paise; GST 18% of 9999 = 1799.82 → 1800; delivery ₹50 = 5000
    expect(invoicePaise([{ quantity: 3, unit_price: 33.33 }], 50, 18)).toEqual({ subtotal: 9999, gst: 1800, delivery: 5000, total: 16799 });
  });
  it('never drifts when many small lines are added', () => {
    const lines = Array.from({ length: 100 }, () => ({ quantity: 1, unit_price: 0.1 }));
    expect(invoicePaise(lines, 0, 0).total).toBe(1000);
  });
  it('turns paise back into rupees and formats two decimals', () => {
    expect(fromPaise(16799)).toBe(167.99);
    expect(formatPaise(123456789)).toBe('₹12,34,567.89');
  });
  it('uses item lines when present, otherwise quantity × unit price + delivery', () => {
    const base = { id: 'x', delivery_charge: 50, gst_percent: 18 } as unknown as BusinessInvoice;
    expect(invoiceTotalPaise({ ...base, lines: [{ name: 'Rice', quantity: 3, unit: 'kg', unit_price: 33.33 }] } as BusinessInvoice)).toBe(16799);
    expect(invoiceTotalPaise({ ...base, lines: [], quantity: 4, unit_price: 12.5, delivery_charge: 10 } as unknown as BusinessInvoice)).toBe(6000);
    expect(invoiceSum({ ...base, lines: [], quantity: 4, unit_price: 12.5, delivery_charge: 10 } as unknown as BusinessInvoice)).toBe(60);
  });
  it('builds a UPI payment link with the exact rupee amount', () => {
    const uri = upiUri('escrow@okaxis', 'Storeverse Escrow', 16799, 'Storeverse Rice', 'SV123');
    expect(uri.startsWith('upi://pay?')).toBe(true);
    const q = new URLSearchParams(uri.slice('upi://pay?'.length));
    expect(q.get('am')).toBe('167.99');
    expect(q.get('pa')).toBe('escrow@okaxis');
    expect(q.get('cu')).toBe('INR');
    expect(q.get('tr')).toBe('SV123');
  });
});
