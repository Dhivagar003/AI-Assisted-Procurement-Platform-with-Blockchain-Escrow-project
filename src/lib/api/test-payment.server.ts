import type { JobChange, Shipment, RiderJob } from "@/lib/delivery/test-shipment";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export type TestAction = "view" | "lock" | "release" | "dispute";
type Input = { invoice: string; action: TestAction; code: string; expected: number };
type Snapshot = {
  state: "ready" | "locked" | "delivered" | "disputed" | "released" | "refunded";
  practice: string;
  amount: number;
  available: number;
  held: number;
  earned: number;
  receipts: { action: string; hash: string; block: number; gasUsed: string; feeWei: string }[];
  contract: string;
  actor: string;
  vendor: string;
};

export function canDemo(req: Request) {
  const host = new URL(req.url).hostname;
  const origin = req.headers.get("origin");
  return (
    import.meta.env.DEV &&
    ["localhost", "127.0.0.1", "[::1]"].includes(host) &&
    (!origin || origin === new URL(req.url).origin) &&
    (process.env["STOREVERSE_TEST_PAYMENTS"] ?? "1") === "1"
  );
}

// Keep Hardhat, Solidity and test signers in the local Node process only.
export async function execute(input: Input, db: SupabaseClient<Database>, uid: string) {
  const permission = ["release"].includes(input.action) ? "release" : "pay";
  const [tenant, allowed, invoice] = await Promise.all([
    db.rpc("tenant_of", { _uid: uid }),
    db.rpc("team_can", { _uid: uid, _action: permission }),
    db.from("invoices").select("*").eq("id", input.invoice).single(),
  ]);
  const row = invoice.data;
  if (!row || tenant.data !== row.manager_id || !allowed.data) throw Error("access");
  if (row.status !== "pending" || row.payment_status !== "unpaid" || row.currency !== "INR")
    throw Error("changed");
  const { data: amount, error } = await db.rpc("invoice_total_paise", { i: row });
  if (error || amount !== input.expected || !Number.isSafeInteger(amount) || amount <= 0)
    throw Error("changed");
  if (input.action !== "view" && (await db.rpc("require_aal2")).error) throw Error("access");
  if (input.action === "lock") {
    const { data: point } = await db
      .from("requests")
      .select("latitude,longitude")
      .eq("id", row.request_id)
      .single();
    if (
      point?.latitude == null ||
      point.longitude == null ||
      Math.abs(point.latitude) > 90 ||
      Math.abs(point.longitude) > 180
    )
      throw Error("Drop pin required");
  }
  const path = resolve(process.cwd(), "chain", "checkout.mjs");
  const local = createRequire(path)(path) as {
    checkout: (
      p: Omit<Input, "expected"> & { managerId: string; vendorId: string; amount: number; operator: string },
    ) => Promise<Snapshot>;
  };
  return local.checkout({
    operator: uid,
    invoice: row.id,
    managerId: row.manager_id,
    vendorId: row.vendor_id,
    amount,
    action: input.action,
    code: input.code,
  });
}

type DB = SupabaseClient<Database>;
type Receipt = Snapshot["receipts"][number];
type Bill = {
  id: string;
  vendor_id: string;
  manager_id: string;
  item: string;
  status: string;
  payment_status: string;
};
type VendorOrder = {
  invoice: string;
  item: string;
  amount: number;
  credited?: number | null;
  state: Snapshot["state"] | "dispatched";
  receipts: Receipt[];
  ticket: string;
  active: boolean;
  rider: string;
  pickupCode: string;
  transit: boolean;
  position: { latitude: number; longitude: number; at: number } | null;
};
type Wallet = { address: string; earned: number; orders: VendorOrder[] };
function engine() {
  const path = resolve(process.cwd(), "chain", "checkout.mjs");
  return createRequire(path)(path) as {
    riderJobs: (
      uid: string,
      name: string,
      online: boolean,
      change?: JobChange,
      fix?: PositionFix | null,
    ) => Promise<RiderJob[]>;
    vendorWallet: (id: string, invoices: Bill[]) => Promise<Wallet>;
    checkout: (input: {
      invoice: string;
      vendorId: string;
      managerId: string;
      amount: number;
      action: "dispatch";
      operator: string;
      shipment: Shipment;
      origin: { latitude: number | null; longitude: number | null };
      drop: { latitude: number; longitude: number };
    }) => Promise<{ ticket: string }>;
    delivery: (
      ticket: string,
      code: string,
      uid: string,
      location?: PositionFix,
      preview?: boolean,
    ) => Promise<{ hash: string; distance?: number }>;
  };
}

async function requireRole(db: DB, uid: string, role: "vendor" | "delivery") {
  const result = await db.from("user_roles").select("role").eq("user_id", uid).maybeSingle();
  if (result.error || result.data?.role !== role) throw Error("access");
}

export async function wallet(db: DB, uid: string) {
  await requireRole(db, uid, "vendor");
  const rows: Bill[] = [];
  for (;;) {
    const { data, error } = await db
      .from("invoices")
      .select("id,manager_id,vendor_id,item,status,payment_status")
      .eq("vendor_id", uid)
      .order("id")
      .range(rows.length, rows.length + 499);
    if (error || !data) throw Error("access");
    rows.push(...data);
    if (data.length < 500) break;
  }
  return engine().vendorWallet(uid, rows);
}

export async function riderQueue(
  db: DB,
  uid: string,
  change?: JobChange,
  fix?: PositionFix | null,
) {
  await requireRole(db, uid, "delivery");
  const { data: p, error } = await db
    .from("profiles")
    .select("display_name,online")
    .eq("id", uid)
    .single();
  if (error || !p) throw Error("access");
  return engine().riderJobs(uid, p.display_name || "Partner", p.online === true, change, fix);
}
export async function dispatch(db: DB, uid: string, invoice: string) {
  await requireRole(db, uid, "vendor");
  const { data: row } = await db.from("invoices").select("*").eq("id", invoice).single();
  if (
    !row ||
    row.vendor_id !== uid ||
    row.status !== "pending" ||
    row.payment_status !== "unpaid" ||
    row.currency !== "INR"
  )
    throw Error("access");
  const { data: amount, error } = await db.rpc("invoice_total_paise", { i: row });
  if (error || !amount || !Number.isSafeInteger(amount) || amount <= 0) throw Error("changed");
  const { data: point } = await db
    .from("requests")
    .select("latitude,longitude,delivery_address,company_name,contact_name")
    .eq("id", row.request_id)
    .single();
  if (
    point?.latitude == null ||
    point.longitude == null ||
    Math.abs(point.latitude) > 90 ||
    Math.abs(point.longitude) > 180
  )
    throw Error("Drop pin required");
  const { data: vendor } = await db
    .from("profiles")
    .select("display_name,business_name,address,latitude,longitude")
    .eq("id", uid)
    .single();
  if (!vendor) throw Error("access");
  if (!vendor.address || vendor.address.trim().length < 5) throw Error("pickup-address");
  const items = Array.isArray(row.lines)
    ? row.lines
        .flatMap((l) => {
          if (!l || typeof l !== "object" || Array.isArray(l) || typeof l["name"] !== "string")
            return [];
          return [
            l["name"] +
              " × " +
              Number(l["quantity"] ?? 1) +
              " " +
              (typeof l["unit"] === "string" ? l["unit"] : ""),
          ];
        })
        .join(", ")
    : "";
  return engine().checkout({
    operator: uid,
    origin: { latitude: vendor.latitude, longitude: vendor.longitude },
    shipment: {
      items: items || row.item + " × " + row.quantity,
      vendor: vendor.business_name || vendor.display_name,
      pickup: vendor.address || "",
      destination: point.delivery_address || "",
      recipient: point.company_name || point.contact_name || "",
      fee: row.delivery_charge || 0,
    },
    drop: { latitude: point.latitude, longitude: point.longitude },
    invoice,
    managerId: row.manager_id,
    vendorId: uid,
    amount,
    action: "dispatch",
  });
}

export async function deliver(
  db: DB,
  uid: string,
  ticket: string,
  code: string,
  location?: PositionFix,
  preview = false,
) {
  await requireRole(db, uid, "delivery");
  const result = await engine().delivery(ticket, code, uid, location, preview);
  if (preview && result.distance === undefined) throw Error("Invalid transition");
  return { hash: result.hash, distance: result.distance ?? 0 };
}

type PositionFix = { latitude: number; longitude: number; accuracy: number; at: number };
type Decision = { key: string; toVendor: boolean };
type ReviewCase = {
  key: string;
  receipts: Receipt[];
  delivered: boolean;
  disputed: boolean;
  refund: number;
  release: number;
  voted: number;
};
export async function reviewCases(db: DB, uid: string, aal: unknown, decision?: Decision) {
  const { data, error } = await db
    .from("user_roles")
    .select("role")
    .eq("user_id", uid)
    .maybeSingle();
  if (error || !data || !["admin", "auditor"].includes(data.role)) throw Error("access");
  const members = (process.env["TEST_REVIEWERS"] || "")
    .split(",")
    .map((x) => x.trim().toLowerCase());
  const slot = members.indexOf(uid.toLowerCase());
  const allowed =
    data.role === "admin" &&
    aal === "aal2" &&
    members.length === 3 &&
    new Set(members).size === 3 &&
    members.every((x) => /^[a-f0-9-]{36}$/.test(x)) &&
    slot >= 0;
  if (decision && !allowed) throw Error("access");
  const path = resolve(process.cwd(), "chain", "checkout.mjs");
  const api = createRequire(path)(path) as {
    review: (slot: number | null, decision?: Decision, reviewer?: string) => Promise<ReviewCase[]>;
  };
  const rows = await api.review(allowed ? slot : null, decision, uid);
  return { allowed, rows: data.role === "admin" ? rows.filter((x) => x.disputed) : rows };
}

import type { Trip, TripCommand } from "../delivery/test-shipment";
export async function trips(db: DB, uid: string, cmd: TripCommand) {
  const { data, error } = await db
    .from("user_roles")
    .select("role")
    .eq("user_id", uid)
    .maybeSingle();
  if (error || !data || !["manager", "vendor", "delivery", "admin", "auditor"].includes(data.role))
    throw Error("access");
  if (cmd.action && !cmd.ticket) throw Error("missing ticket");
  const path = resolve(process.cwd(), "chain", "checkout.mjs");
  const engine = createRequire(path)(path) as {
    tripBoard: (uid: string, role: string, cmd: TripCommand) => Promise<Trip[]>;
  };
  return engine.tripBoard(uid, data.role, cmd);
}

type AccountSnapshot = {
  address:string; role:string; balance:number; held:number; paid:number; refunded:number;
  entries:{invoice:string;key:string;state:string;amount:number;receipts:{action:string;hash:string;block:number}[]}[];
};
export async function myWallet(db:DB,uid:string){
  const {data,error}=await db.from("user_roles").select("role").eq("user_id",uid).maybeSingle();
  const role=data?.role;
  if(error||!role||!["manager","vendor","delivery"].includes(role))throw Error("access");
  let owner=uid;
  if(role==="manager"){
    const tenant=await db.rpc("tenant_of",{_uid:uid});
    if(tenant.error||!tenant.data||tenant.data!==uid)throw Error("owner");
    owner=tenant.data;
  }
  const ids:string[]=[];
  if(role!=="delivery"){
    for(;;){
      const rows=await db.from("invoices").select("id").eq(role==="vendor"?"vendor_id":"manager_id",owner).order("id").range(ids.length,ids.length+499);
      if(rows.error)throw Error("access");
      ids.push(...rows.data.map(x=>x.id));
      if(rows.data.length<500)break;
    }
  }
  const path=resolve(process.cwd(),"chain","checkout.mjs");
  const local=createRequire(path)(path) as { walletAccount:(id:string,role:string,ids:string[])=>Promise<AccountSnapshot> };
  return local.walletAccount(owner,role,ids);
}
