import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { prepare } from "../chain/prepare.mjs";
import { plan, simulate, reconcile, gstDraft } from "./settlements.mjs";
const r = {
  id: "t",
  currency: "INR",
  total: 937000,
  expected: 937000,
  status: "captured",
  state: "released",
  payout_status: "due",
  vendor_id: "v",
  partner_id: "p",
  jobs: 1,
  fee: 10000,
  listed: 10000,
};
test("settlement plan rejects mismatches and requires verified recipients", async () => {
  assert.deepEqual(
    plan(r).map((x) => x.paise),
    [927000, 10000],
  );
  for (const diff of [
    { jobs: 2 },
    { expected: 1 },
    { fee: 1 },
    { refund_status: "pending" },
    { partner_id: null },
    { status: "failed" },
  ])
    assert.throws(() => plan({ ...r, ...diff }));
  await assert.rejects(
    simulate([r], async () => ({ verified: false })),
    /Unverified/,
  );
  assert.equal(
    plan({ ...r, state: "refunded", payout_status: null, refund_status: "pending" })[0].paise,
    r.total,
  );
});
test("concurrent sandbox retries reconcile distinct transfers once per key", async () => {
  const sent = new Map();
  async function api(action, d) {
    if (action === "verify") return { ...d, verified: true };
    if (action === "inquiry") return sent.get(d.key);
    if (!sent.has(d.key))
      sent.set(d.key, { ...d, reference: "test-" + d.key, status: "succeeded" });
  }
  const runs = await Promise.all(Array.from({ length: 20 }, () => simulate([r], api)));
  assert.equal(sent.size, 2);
  assert.ok(runs.every((x) => x.matched));
  assert.equal(reconcile(plan(r), [runs[0].receipts[0], runs[0].receipts[0]]), false);
});
test("GST sandbox rejects mismatched totals and cannot register a live invoice", async () => {
  const d = {
    id: "a",
    buyer: "11AAAAAAAAAAAAA",
    seller: "22BBBBBBBBBBBBB",
    lines: [{ totalPaise: 120 }],
    totalPaise: 120,
  };
  await assert.rejects(gstDraft({ ...d, totalPaise: 121 }, async () => ({})));
  assert.equal((await gstDraft(d, async () => ({ valid: true }))).registered, false);
});
test("offline checkout deployment and reviewer transaction preparation", () => {
  const [from, ...members] = [1, 2, 3, 4].map((n) => "0x" + String(n).padStart(40, "0"));
  const opts = { chainId: 31337, kind: "ReviewedCheckout", from, members };
  assert.ok(prepare(opts).data.length > 200);
  assert.ok(prepare({ ...opts, kind: "LedgerAnchor" }).data.length > 200);
  assert.throws(() => prepare({ ...opts, members: [from, ...members.slice(1)] }));
  assert.equal(
    prepare({
      ...opts,
      kind: "vote",
      invoice: "0x" + "a".repeat(64),
      to: members[0],
      toVendor: false,
    }).data.length,
    138,
  );
});
test("mobile source parses and platform manifests are present", () => {
  const read = (f) => readFileSync(new URL("../mobile/" + f, import.meta.url), "utf8");
  const config = JSON.parse(read("app.json")).expo;
  assert.ok(config.android.package && config.ios.bundleIdentifier);
  assert.deepEqual(
    ts.transpileModule(read("App.js"), {
      reportDiagnostics: true,
      fileName: "App.jsx",
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, allowJs: true, target: ts.ScriptTarget.ESNext },
    }).diagnostics,
    [],
  );
});
test("test payout adapter rejects live keys and verifies external receipt amounts", async () => {
  const { razorpayTest } = await import("./razorpay-test.mjs");
  assert.throws(() => razorpayTest({ RZP_KEY: "rzp_live_mock" }, {}));
  const saved = new Map();
  const provider = razorpayTest(
    { RZP_KEY: "rzp_test_mock", RZP_SECRET: "demo", RZP_ACCOUNT: "demo" },
    {
      v: { fund: "fa_1", approved: true, contact: "c" },
      p: { fund: "fa_2", approved: true, contact: "d" },
    },
    async (url, options) => {
      const id = url.split("/").at(-1);
      let result;
      if (id.startsWith("fa_"))
        result = {
          id,
          active: true,
          account_type: "bank_account",
          contact_id: id === "fa_1" ? "c" : "d",
        };
      else if (options.method === "POST") {
        const body = JSON.parse(options.body);
        assert.equal(options.headers["X-Payout-Idempotency"], body.reference_id);
        result = { id: "pout_" + body.reference_id, ...body, status: "processed" };
        saved.set(result.id, result);
      } else result = saved.get(id);
      return { ok: true, json: async () => result };
    },
  );
  assert.equal((await simulate([r], provider)).matched, true);
  assert.equal(saved.size, 2);
});
