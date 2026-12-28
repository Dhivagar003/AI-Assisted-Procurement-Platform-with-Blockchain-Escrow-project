import { sha, first, sync } from "./bridge.mjs";
export function fixture(kinds, state = "released") {
  const rows = [];
  for (const kind of kinds) {
    const number = first + rows.length,
      prev_hash = rows.at(-1)?.hash ?? "0".repeat(64);
    const ref_id = kind === "delivery_completed" ? "job" : "inv",
      at_iso = new Date().toISOString();
    const tx_hash = sha(["tx", kind, ref_id, at_iso, "", ""].join("|"));
    rows.push({
      number,
      kind,
      ref_id,
      at_iso,
      prev_hash,
      tx_hash,
      hash: sha([number, prev_hash, tx_hash].join("|")),
    });
  }
  const fields = { manager_id: "m", vendor_id: "v", amount_paise: 18400 };
  const db = {
    delivery_jobs: { invoice_id: "inv", delivery_ok: true },
    escrow: { ...fields, state, payment_id: "pay", funding: "online" },
    payments: { ...fields, invoice_id: "inv", status: "captured" },
  };
  return { rows, db, run: (c, log = () => {}) => sync(c, rows, async (table) => db[table], log) };
}
