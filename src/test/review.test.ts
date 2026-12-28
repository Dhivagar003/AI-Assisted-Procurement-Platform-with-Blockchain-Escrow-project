import { it, expect } from "vitest";
import { matchesCapture, revealProof } from "@/lib/reconciliation";
import { invoiceDraft } from "@/lib/invoice-export";
import type { BusinessInvoice } from "@/lib/types";
import { learnDemand, fitPrice } from "@/services/compute/learning";
import { reviewCases } from "@/lib/api/test-payment.server";
import { upiUri } from "@/lib/upi";
it("compares payment references, amount and inquiry state", () => {
  const r = {
    merchantTxnId: "SV1",
    gatewayTxnId: "123",
    amountPaise: 2070000,
    outcome: "captured",
  };
  expect(matchesCapture(r, r, 2070000)).toBe(true);
  for (const change of [
    { amountPaise: null },
    { amountPaise: 1 },
    { gatewayTxnId: "456" },
    { merchantTxnId: "SV2" },
    { outcome: "pending" },
  ])
    expect(matchesCapture(r, { ...r, ...change }, 2070000)).toBe(false);
});
it("omits commercial values from reveal evidence", () => {
  expect(
    revealProof({ amount: 100, salt: "private", price_range: "sensitive", verified: true }),
  ).toEqual({ verified: true });
});
it("refuses manager or read-only audit decisions before calling Hardhat", async () => {
  for (const role of ["auditor", "manager", "vendor", "admin"]) {
    const db = {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => ({ data: { role } }) }) }) }),
    } as unknown as Parameters<typeof reviewCases>[0];
    await expect(reviewCases(db, "user", "aal1", { key: "x", toVendor: true })).rejects.toThrow(
      "access",
    );
  }
});
it("trains on weekly counts only when validation beats persistence", () => {
  const m = learnDemand([10, 12, 14, 16, 18, 20, 22, 24])!;
  expect(m.mae).toBeLessThan(m.baseline);
  expect(m.forecast).toHaveLength(4);
  expect(learnDemand(Array(8).fill(0))).toBeNull();
  expect(learnDemand(Array(8).fill(10))).toBeNull();
});
it("fits a price band with outliers and rejects sparse data", () => {
  expect(fitPrice([1], 50)).toBeNull();
  expect(fitPrice([...Array(10).fill(100), 1000], 200)?.unusual).toBe(true);
});
it("exports integer paise with no private salt or registration claim", () => {
  const draft = invoiceDraft({
    id: "test",
    price_salt: "secret",
    lines: [{ quantity: 2, unit_price: 9000 }],
    gst_percent: 15,
    delivery_charge: 0,
  } as unknown as BusinessInvoice);
  expect(draft.amountsInPaise.total).toBe(2070000);
  expect(JSON.stringify(draft)).not.toContain("secret");
  expect(draft.registered).toBe(false);
  expect(
    new URL(
      upiUri("test@example", "A & B", draft.amountsInPaise.total, "test", "id"),
    ).searchParams.get("am"),
  ).toBe("20700.00");
});
