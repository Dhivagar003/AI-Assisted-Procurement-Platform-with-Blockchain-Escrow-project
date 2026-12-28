// Vendor extras: business hours, holiday mode, price lists, quote templates, low-stock threshold.
// UI-only data saved in the local store kv. Pure helpers are exported so they can be tested.
import type { InventoryItem } from './types';
import { acceptReasons } from './response-rules';

export const vendorKeys = {
  hours: (id: string) => `vendor.hours.${id}`,
  holiday: (id: string) => `vendor.holiday.${id}`,
  templates: (id: string) => `vendor.templates.${id}`,
  priceLists: (id: string) => `vendor.priceLists.${id}`,
  stock: (id: string) => `vendor.stock.${id}`,
};

export const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export type BusinessDay = { day: typeof weekdays[number]; open: string; close: string; closed: boolean };
export type BusinessHours = { configured: boolean; days: BusinessDay[] };
export const initialHours: BusinessHours = { configured: false, days: weekdays.map(day => ({ day, open: '09:00', close: '19:00', closed: day === 'Sunday' })) };
export type HolidaySettings = { enabled: boolean; from: string; to: string; message: string };
export const initialHoliday: HolidaySettings = { enabled: false, from: '', to: '', message: '' };
export const initialStockSettings = { threshold: 5 };
export type QuoteTemplate = { id: string; name: string; reasons: string[]; message: string; delivery_eta: string };
export type PriceList = { id: string; name: string; items: { inventoryId: string; price: number }[] };

/** In-stock rows at or below the threshold. */
export function lowStock(rows: InventoryItem[], threshold = 5): InventoryItem[] {
  const limit = Number.isFinite(threshold) ? Math.max(0, threshold) : 5;
  return rows.filter(r => r.in_stock && r.quantity <= limit);
}

/** Keep only reason tags that still exist. */
export function applyQuoteTemplate(t: QuoteTemplate) {
  const allowed = new Set<string>(acceptReasons.map(r => r.key));
  return { reasons: t.reasons.filter(r => allowed.has(r)), message: t.message, delivery_eta: t.delivery_eta };
}

/** Rows (owned by the vendor) with the price list's special prices applied. */
export function applyPriceList(rows: InventoryItem[], list: PriceList, vendorId: string): InventoryItem[] {
  const prices = new Map(list.items.filter(i => Number.isFinite(i.price) && i.price >= 0).map(i => [i.inventoryId, i.price]));
  return rows.flatMap(r => { const p = prices.get(r.id); return r.vendor_id === vendorId && p !== undefined ? [{ ...r, unit_price: p }] : []; });
}

/** Is the shop open now according to business hours (and not on holiday)? */
export function openNow(hours: BusinessHours, holiday: HolidaySettings, now = new Date()) {
  if (holiday.enabled) return false;
  const day = hours.days[(now.getDay() + 6) % 7];
  if (!day || day.closed) return false;
  const t = now.toTimeString().slice(0, 5);
  return t >= day.open && t < day.close;
}
