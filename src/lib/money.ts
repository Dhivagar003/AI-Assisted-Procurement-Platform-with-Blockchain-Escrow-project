/**
 * Money is counted in whole paise (integers) so totals never pick up floating-point drift.
 * Rupee values typed by people are converted once with `toPaise`, all sums happen in paise,
 * and `fromPaise` turns the result back into rupees only for display.
 * The database mirrors these rules in public.paise() and public.invoice_total_paise().
 */

/** ₹ → paise. `amount_in_paise = Math.round(rupees * 100)`. Rejects non-finite input. */
export function toPaise(rupees: number): number {
  if (!Number.isFinite(rupees)) throw new Error('Amount must be a number.');
  // rupees * 100 can land just below .5 (1234.565 * 100 = 123456.49999…); trimming to 6 decimals first
  // rounds the way the database's numeric round() does, so both sides agree to the paisa.
  return Math.round(Number((rupees * 100).toFixed(6)));
}

/** paise → ₹ (for display and for older fields that are stored in rupees). */
export const fromPaise = (paise: number): number => Math.round(paise) / 100;

export type PaiseBreakdown = { subtotal: number; gst: number; delivery: number; total: number };

/**
 * Invoice total in paise: each line is rounded to whole paise (quantity × unit price),
 * GST is rounded once on the subtotal, the delivery charge is added in paise.
 */
export function invoicePaise(lines: { quantity: number; unit_price: number }[], deliveryChargeRupees: number, gstPercent: number): PaiseBreakdown {
  const subtotal = lines.reduce((sum, l) => sum + Math.round((l.quantity || 0) * toPaise(l.unit_price || 0)), 0);
  const gst = Math.round(subtotal * (gstPercent || 0) / 100);
  const delivery = toPaise(deliveryChargeRupees || 0);
  return { subtotal, gst, delivery, total: subtotal + gst + delivery };
}

/** "₹1,234.50" — always two decimals, for payment screens where every paisa matters. */
export function formatPaise(paise: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(fromPaise(paise));
}
