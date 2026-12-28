import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
export function plan(r) {
  const amount = Number(r.total),
    fee = Number(r.fee);
  if (
    !r.id ||
    r.currency !== "INR" ||
    r.status !== "captured" ||
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    amount !== Number(r.expected)
  )
    throw Error("Review capture");
  if (r.state === "refunded" && r.refund_status === "pending" && !r.payout_status)
    return [{ key: r.id + "-refund", kind: "refund", paise: amount }];
  if (
    r.state !== "released" ||
    r.payout_status !== "due" ||
    r.refund_status ||
    !r.vendor_id ||
    !Number.isSafeInteger(fee) ||
    fee < 0 ||
    fee > amount ||
    Number(r.jobs) > 1 ||
    (fee && (!r.partner_id || r.partner_id === r.vendor_id || fee !== Number(r.listed)))
  )
    throw Error("Review allocation");
  return [
    ["vendor", r.vendor_id, amount - fee],
    ["partner", r.partner_id, fee],
  ]
    .filter((a) => a[2] > 0)
    .map(([kind, recipient, paise]) => ({ key: r.id + "-" + kind, kind, recipient, paise }));
}
export function reconcile(expected, actual) {
  const map = new Map(expected.map((x) => [x.key, x]));
  if (map.size !== expected.length || actual.length !== expected.length) return false;
  const refs = new Set();
  for (const x of actual) {
    const y = map.get(x.key);
    if (
      !y ||
      x.status !== "succeeded" ||
      !x.reference ||
      refs.has(x.reference) ||
      x.currency !== "INR" ||
      x.paise !== y.paise ||
      x.recipient !== y.recipient
    )
      return false;
    refs.add(x.reference);
    map.delete(x.key);
  }
  return !map.size;
}
// Adapter contract for an operator-provided test gateway. No production payment writes.
export async function simulate(rows, call) {
  const expected = rows.flatMap(plan);
  if (new Set(expected.map((x) => x.key)).size !== expected.length)
    throw Error("Duplicate instruction");
  for (const item of expected)
    if (item.recipient) {
      const result = await call("verify", { recipient: item.recipient });
      if (result.verified !== true || result.recipient !== item.recipient)
        throw Error("Unverified beneficiary");
    }
  for (const item of expected)
    await call(item.kind === "refund" ? "refund" : "transfer", { ...item, currency: "INR" });
  const receipts = await Promise.all(expected.map((x) => call("inquiry", { key: x.key })));
  return { expected, receipts, matched: reconcile(expected, receipts) };
}
export async function sandbox(action, payload) {
  const base = new URL(process.env.SANDBOX_BRIDGE);
  if (base.protocol !== "https:" || !process.env.SANDBOX_TOKEN)
    throw Error("Sandbox configuration required");
  const response = await fetch(new URL("/sandbox/" + action, base), {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: "Bearer " + process.env.SANDBOX_TOKEN,
      "Content-Type": "application/json",
      ...(payload.key ? { "Idempotency-Key": payload.key } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw Error("Review sandbox response " + response.status);
  return response.json();
}
export async function gstDraft(d, call) {
  if (
    !/^[A-Za-z0-9_-]{1,64}$/.test(d.id) ||
    !d.id ||
    ![d.seller, d.buyer].every((x) => /^[0-9]{2}[A-Z0-9]{13}$/.test(x)) ||
    !Number.isSafeInteger(d.totalPaise) ||
    d.totalPaise <= 0 ||
    !Array.isArray(d.lines) ||
    !d.lines.length ||
    d.lines.some((x) => !Number.isSafeInteger(x.totalPaise) || x.totalPaise < 0) ||
    d.lines.reduce((s, x) => s + x.totalPaise, 0) !== d.totalPaise
  )
    throw Error("Invalid draft");
  const response = await call("einvoice", { ...d, key: "gst-" + d.id });
  return {
    registered: false,
    validation: response.valid === true,
    sandboxReference: response.reference,
  };
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === "gst")
    console.log(await gstDraft(JSON.parse(readFileSync(process.argv[3], "utf8")), sandbox));
  else {
    const { default: postgres } = await import("postgres");
    if (!process.env.DATABASE_URL) throw Error("Missing DATABASE_URL");
    const sql = postgres(process.env.DATABASE_URL, { ssl: "verify-full", prepare: false });
    try {
      const rows = await sql.unsafe(
        readFileSync(new URL("./settlement-plan.sql", import.meta.url), "utf8"),
      );
      if (process.argv[2] === "razorpay-test") {
        const { razorpayTest } = await import("./razorpay-test.mjs");
        const provider = razorpayTest(
          process.env,
          JSON.parse(readFileSync(process.argv[3], "utf8")),
        );
        console.log(
          JSON.stringify(
            await simulate(
              rows.filter((r) => r.state === "released"),
              provider,
            ),
          ),
        );
      } else
        console.log(
          JSON.stringify(
            process.argv[2] === "sandbox" ? await simulate(rows, sandbox) : rows.flatMap(plan),
          ),
        );
    } finally {
      await sql.end();
    }
  }
}
