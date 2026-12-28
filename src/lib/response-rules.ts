// Vendor response, stock and invoice rules. Pure functions so they can be tested.
import type { BusinessInvoice, InventoryItem, RequestItem, VendorResponse } from './types';
import { fromPaise, invoicePaise, toPaise } from './money';

export const acceptReasons = [
  { key: 'in_stock', label: 'In stock now' },
  { key: 'nearby', label: 'Nearby' },
  { key: 'multiple_brands', label: 'Multiple brands' },
  { key: 'fast_delivery', label: 'Fast delivery' },
  { key: 'best_price', label: 'Best price or bulk discount' },
  { key: 'certified', label: 'Certified or genuine brand dealer' },
  { key: 'free_delivery', label: 'Free delivery above an amount' },
] as const;

export const rejectReasons = [
  { key: 'out_of_stock', label: 'Out of stock' },
  { key: 'not_in_catalog', label: 'Item not in catalog' },
  { key: 'too_far', label: 'Too far' },
  { key: 'date', label: 'Cannot meet the date' },
  { key: 'quantity_unsuitable', label: 'Quantity unsuitable' },
  { key: 'budget', label: 'Budget mismatch' },
  { key: 'not_taking_orders', label: 'Not taking new orders' },
  { key: 'other', label: 'Other' },
] as const;

const shortReject: Record<string, string> = {
  out_of_stock: 'out of stock', not_in_catalog: 'not in catalog', too_far: 'too far', date: 'date issue',
  quantity_unsuitable: 'quantity', budget: 'budget', not_taking_orders: 'not taking orders', other: 'other',
};

export const acceptLabel = (k: string) => acceptReasons.find(r => r.key === k)?.label ?? k;
export const rejectLabel = (k: string) => rejectReasons.find(r => r.key === k)?.label ?? k;

export type StockState = 'in' | 'out' | 'none';
export const stockLabels: Record<StockState, string> = { in: 'In stock', out: 'Out of stock', none: 'Not in your catalog' };

/** Stock for one requested item, read from the vendor's catalog rows. */
export function stockFor(inventory: InventoryItem[], vendorId: string, itemName: string): StockState {
  const row = inventory.find(r => r.vendor_id === vendorId && r.item.toLowerCase() === itemName.toLowerCase());
  if (!row) return 'none';
  return row.in_stock && row.quantity > 0 ? 'in' : 'out';
}

/** Visual hint only: highlight Accept when every item is in stock, otherwise Reject. */
export function responseHint(states: StockState[]): { highlight: 'accept' | 'reject'; preset: string } {
  const allIn = states.length > 0 && states.every(s => s === 'in');
  if (allIn) return { highlight: 'accept', preset: 'in_stock' };
  return { highlight: 'reject', preset: states.some(s => s === 'none') && !states.some(s => s === 'out') ? 'not_in_catalog' : 'out_of_stock' };
}

/** "6 rejected: 3 out of stock, 2 too far, 1 date issue" */
export function rejectSummary(rows: VendorResponse[]): string {
  const rejected = rows.filter(r => r.status === 'rejected');
  if (!rejected.length) return 'No rejections';
  const counts = new Map<string, number>();
  rejected.forEach(r => counts.set(r.reject_reason ?? 'other', (counts.get(r.reject_reason ?? 'other') ?? 0) + 1));
  const parts = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${shortReject[k] ?? k}`);
  return `${rejected.length} rejected: ${parts.join(', ')}`;
}

export type InvoiceBreakdown = { subtotal: number; gst: number; delivery: number; total: number };

/** Rupee breakdown computed in whole paise (see src/lib/money.ts), so totals match the database exactly. */
export function invoiceBreakdown(lines: { quantity: number; unit_price: number }[], deliveryCharge: number, gstPercent: number): InvoiceBreakdown {
  const p = invoicePaise(lines, deliveryCharge, gstPercent);
  return { subtotal: fromPaise(p.subtotal), gst: fromPaise(p.gst), delivery: fromPaise(p.delivery), total: fromPaise(p.total) };
}

/** Invoice total in paise; older invoices without item lines use quantity × unit price + delivery. */
export function invoiceTotalPaise(i: BusinessInvoice): number {
  if (i.lines?.length) return invoicePaise(i.lines, Number(i.delivery_charge), i.gst_percent ?? 0).total;
  return Math.round(i.quantity * toPaise(Number(i.unit_price))) + toPaise(Number(i.delivery_charge));
}

/** Total for any invoice, in rupees. */
export function invoiceSum(i: BusinessInvoice): number {
  return fromPaise(invoiceTotalPaise(i));
}

export function vendorRating(invoices: BusinessInvoice[], vendorId: string): number | null {
  const rated = invoices.filter(i => i.vendor_id === vendorId && typeof i.rating === 'number');
  return rated.length ? Math.round(rated.reduce((a, i) => a + (i.rating as number), 0) / rated.length * 10) / 10 : null;
}

export const itemsOf = (r: { items?: RequestItem[] | undefined; title: string; category: string; quantity: number }): RequestItem[] =>
  r.items?.length ? r.items : [{ name: r.title, category: r.category, quantity: r.quantity, unit: 'piece' }];
