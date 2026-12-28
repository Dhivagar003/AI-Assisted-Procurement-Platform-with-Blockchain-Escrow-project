import { createHash } from "node:crypto";
import { account, authorized, manager } from "./network.mjs";
export const sha = (s) => createHash("sha256").update(s).digest("hex");
export const invoiceKey = (s) => "0x" + sha(s);
export const first = 4120388;

export function check(rows) {
  let prev = "0".repeat(64);
  for (const [i, r] of rows.entries()) {
    const tx = sha(["tx", r.kind, r.ref_id, r.at_iso, r.commitment, r.detail_hash].join("|"));
    if (
      Number(r.number) !== first + i ||
      r.prev_hash !== prev ||
      tx !== r.tx_hash ||
      sha([r.number, prev, tx].join("|")) !== r.hash
    )
      throw Error("Invalid ledger at " + (first + i));
    prev = r.hash;
  }
}

async function submit(c, r, one) {
  const owner = c.runner;
  const link = [r.number, "0x" + r.prev_hash, "0x" + r.hash];
  const anchor = () => c.anchor(link);
  if (["price_commitment", "invoice_approved"].includes(r.kind)) return anchor();
  let invoice = r.ref_id;
  if (r.kind === "delivery_completed") {
    const job = await one("delivery_jobs", "id", r.ref_id, "invoice_id,delivery_ok");
    if (!job.delivery_ok) throw Error("Delivery unverified");
    invoice = job.invoice_id;
  }
  const e = await one(
    "escrow",
    "invoice_id",
    invoice,
    "manager_id,vendor_id,funding,payment_id,amount_paise,state",
  );
  if (e.funding === "cod" && r.kind !== "escrow_locked") return anchor();
  if (e.funding !== "online" || !e.payment_id) throw Error("Missing online payment");
  const key = invoiceKey(invoice);
  const signer = await manager(owner, e.manager_id);
  const vendor = account(e.vendor_id).address;
  if (r.kind === "escrow_locked") {
    const p = await one(
      "payments",
      "id",
      e.payment_id,
      "status,invoice_id,manager_id,vendor_id,amount_paise",
    );
    if (
      p.status !== "captured" ||
      p.invoice_id !== invoice ||
      p.manager_id !== e.manager_id ||
      p.vendor_id !== e.vendor_id ||
      !Number.isSafeInteger(e.amount_paise) ||
      e.amount_paise <= 0 ||
      p.amount_paise !== e.amount_paise
    )
      throw Error("Unverified payment or amount mismatch");
    return authorized(c, signer, "deposit", [key, vendor, link], BigInt(e.amount_paise));
  }
  const record = await c.records(key);
  if (
    record.manager !== signer.address ||
    record.vendor !== vendor ||
    record.amount !== BigInt(e.amount_paise)
  )
    throw Error("Escrow mismatch");
  switch (r.kind) {
    case "delivery_completed":
      if (record.status === 4n || record.status === 3n) return anchor();
      return c.confirmDelivery(key, link);
    case "escrow_disputed":
      return authorized(c, signer, "dispute", [key, link]);
    case "escrow_released":
      if (e.state !== "released") throw Error("Release unverified");
      if (record.status === 2n) return c.resolve(key, true, link);
      if (!record.delivered) {
        const job = await one("delivery_jobs", "invoice_id", invoice, "delivery_ok");
        if (!job.delivery_ok) throw Error("Delivery code unverified");
        await (await c.attestCode(key)).wait();
      }
      return authorized(c, signer, "release", [key, link]);
    case "escrow_refunded":
      if (e.state !== "refunded") throw Error("Refund unverified");
      return c.resolve(key, false, link);
    default:
      throw Error("Unsupported event");
  }
}

export async function sync(c, rows, one, log = console.log) {
  check(rows);
  const offset = Number(await c.height()) - first + 1;
  if (
    offset < 0 ||
    offset > rows.length ||
    (await c.tip()) !== "0x" + (rows[offset - 1]?.hash ?? "0".repeat(64))
  )
    throw Error("Checkpoint diverged from database");
  for (const r of rows.slice(offset)) {
    const receipt = await (await submit(c, r, one)).wait();
    const event = receipt.logs.find(
      (l) => l.address === c.target && l.fragment?.name === "Anchored",
    );
    if (event?.args[1] !== "0x" + r.hash) throw Error("Missing checkpoint receipt");
    log(r.number, r.kind, receipt.hash);
  }
  return rows.length - offset;
}

export function database() {
  const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
  if (!url || !key) throw Error("Configure Supabase in .env");
  async function get(table, params) {
    const res = await fetch(new URL("/rest/v1/" + table + "?" + new URLSearchParams(params), url), {
      headers: {
        apikey: key,
        ...(key.startsWith("sb_secret_") ? {} : { Authorization: "Bearer " + key }),
      },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw Error(table + " read failed: " + res.status);
    return res.json();
  }
  return {
    async one(table, col, value, select) {
      const rows = await get(table, { select, [col]: "eq." + value });
      if (rows.length !== 1) throw Error("Missing or ambiguous " + table);
      return rows[0];
    },
    async ledger() {
      const rows = [];
      for (;;) {
        const page = await get("ledger_blocks", {
          select: "number,kind,ref_id,at_iso,commitment,detail_hash,tx_hash,prev_hash,hash",
          order: "number.asc",
          limit: 500,
          offset: rows.length,
        });
        if (!page.length) return rows;
        rows.push(...page);
      }
    },
  };
}
