import type { BusinessInvoice } from "./types";
import { invoicePaise } from "./money";
import { invoiceTotalPaise } from "./response-rules";
export function invoiceDraft(i: BusinessInvoice) {
  const lines = (
    i.lines?.length
      ? i.lines
      : [{ name: i.item, quantity: i.quantity, unit: "piece", unit_price: i.unit_price }]
  ).map(({ name, unit, quantity, unit_price }) => ({ name, unit, quantity, unit_price }));
  const rate = i.lines?.length ? (i.gst_percent ?? 0) : 0;
  const amounts = invoicePaise(lines, i.delivery_charge, rate);
  if (
    amounts.total !== invoiceTotalPaise(i) ||
    Object.values(amounts).some((n) => !Number.isSafeInteger(n) || n < 0)
  )
    throw Error("Check invoice totals");
  return {
    kind: "Storeverse GST draft",
    registered: false,
    invoiceId: i.id,
    created: i.created_at,
    currency: "INR",
    linesInRupees: lines,
    gstPercent: rate,
    amountsInPaise: amounts,
  };
}
