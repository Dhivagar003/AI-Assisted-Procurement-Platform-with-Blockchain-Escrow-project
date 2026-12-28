import { createHash } from "node:crypto";
// Staging adapter. Only accepts Razorpay test credentials and pre-provisioned test beneficiaries.
export function razorpayTest(env, accounts, request = fetch) {
  if (!/^rzp_test_[A-Za-z0-9]+$/.test(env.RZP_KEY || "") || !env.RZP_SECRET || !env.RZP_ACCOUNT)
    throw Error("Test credentials required");
  const auth = "Basic " + Buffer.from(env.RZP_KEY + ":" + env.RZP_SECRET).toString("base64");
  const verified = new Map(),
    ids = new Map();
  async function api(path, body, key) {
    const res = await request("https://api.razorpay.com/v1/" + path, {
      headers: {
        Authorization: auth,
        "Content-Type": "application/json",
        ...(key ? { "X-Payout-Idempotency": key } : {}),
      },
      method: body ? "POST" : "GET",
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) throw Error("Check payout status in test dashboard " + res.status);
    return res.json();
  }
  return async (action, d) => {
    if (action === "verify") {
      const a = accounts[d.recipient];
      if (!a || !/^fa_[A-Za-z0-9]+$/.test(a.fund) || !a.contact || a.approved !== true)
        throw Error("Preapprove a test beneficiary");
      const x = await api("fund_accounts/" + a.fund);
      if (
        x.id !== a.fund ||
        x.contact_id !== a.contact ||
        x.active !== true ||
        x.account_type !== "bank_account"
      )
        throw Error("Check account mapping");
      verified.set(d.recipient, a.fund);
      return { recipient: d.recipient, verified: true };
    }
    if (action === "transfer") {
      const fund = verified.get(d.recipient);
      if (!fund || !Number.isSafeInteger(d.paise) || d.paise <= 0 || d.currency !== "INR")
        throw Error("Invalid transfer");
      const ref = createHash("sha256")
        .update("storeverse:" + d.key)
        .digest("hex")
        .slice(0, 32);
      const x = await api(
        "payouts",
        {
          account_number: env.RZP_ACCOUNT,
          fund_account_id: fund,
          amount: d.paise,
          currency: "INR",
          mode: "IMPS",
          purpose: "vendor bill",
          reference_id: ref,
        },
        ref,
      );
      if (!/^pout_[A-Za-z0-9]+$/.test(x.id)) throw Error("Missing payout ID");
      ids.set(d.key, { id: x.id, fund, ref, recipient: d.recipient });
      return;
    }
    if (action !== "inquiry" || !ids.has(d.key)) throw Error("Unsupported request");
    const row = ids.get(d.key),
      x = await api("payouts/" + row.id);
    if (x.id !== row.id || x.fund_account_id !== row.fund || x.reference_id !== row.ref)
      throw Error("Reference mismatch");
    return {
      key: d.key,
      reference: x.id,
      recipient: row.recipient,
      paise: x.amount,
      currency: x.currency,
      status:
        x.status === "processed" ? "succeeded" : x.status === "succeeded" ? "unknown" : x.status,
    };
  };
}
