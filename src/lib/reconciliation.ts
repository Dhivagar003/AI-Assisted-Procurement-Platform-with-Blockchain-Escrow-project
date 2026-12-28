type Result = {
  merchantTxnId: string;
  gatewayTxnId: string;
  amountPaise: number | null;
  outcome: string;
};
export function matchesCapture(order: Result, inquiry: Result, expected: number) {
  return (
    order.outcome === "captured" &&
    inquiry.outcome === "captured" &&
    !!order.merchantTxnId &&
    inquiry.merchantTxnId === order.merchantTxnId &&
    !!inquiry.gatewayTxnId &&
    (!order.gatewayTxnId || order.gatewayTxnId === inquiry.gatewayTxnId) &&
    Number.isSafeInteger(expected) &&
    expected > 0 &&
    inquiry.amountPaise === expected &&
    (order.amountPaise === null || order.amountPaise === expected)
  );
}
// Drop amounts, salts, and any extra attributes before serialising an auditor response.
export function revealProof(value: unknown) {
  if (!value || typeof value !== "object" || !("verified" in value)) return null;
  return { verified: value.verified === true };
}
