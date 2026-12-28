import {initJournal,append,readJournal} from "./journal.mjs";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { distanceMetres } from "./pickup-priority.mjs";
import { account } from "./network.mjs";
export const active = new Map(),
  records = new Map();
let db, session;
const privateDir = join(homedir(), ".storeverse-practice");
export function audit(...args) { append(db,session,...args); }
export function auditRows() { openDb(); return readJournal(db); }
function openDb() {
  if (!db) {
    mkdirSync(privateDir, { recursive: true, mode: 0o700 });
    db = new DatabaseSync(
      process.env.STOREVERSE_VERIFY === "1"
        ? ":memory:"
        : join(
            privateDir,
            process.env.VITE_SUPABASE_URL
              ? "trips-" +
                  createHash("sha256")
                    .update(process.env.VITE_SUPABASE_URL)
                    .digest("hex")
                    .slice(0, 16) +
                  ".sqlite"
              : "trips.sqlite",
          ),
    );
    db.exec(
      "CREATE TABLE IF NOT EXISTS trips (session TEXT, deposit TEXT, data TEXT, PRIMARY KEY(session,deposit))",
    );
  }
  initJournal(db);
}
export function load(id) {
  if (session === id) return;
  openDb();
  records.clear();
  active.clear();
  session = id;
  for (const row of db.prepare("SELECT * FROM trips").all()) {
    const t = JSON.parse(row.data);
    t.declined = new Set(t.declined);
    t.archived = row.session !== session;
    records.set(row.session + row.deposit, t);
    if (!t.archived && ["search", "assigned", "transit"].includes(t.stage))
      active.set(t.deposit, t);
  }
}
export function save(t) {
  if (!db || t.archived || !t.deposit) return;
  records.set(session + t.deposit, t);
  const data = JSON.stringify({
    ...t,
    declined: [...t.declined],
    position: undefined,
    candidates: undefined,
  });
  if (data === t.cached) return;
  db.prepare("INSERT OR REPLACE INTO trips VALUES(?,?,?)").run(session, t.deposit, data);
  Object.defineProperty(t, "cached", { value: data, writable: true, enumerable: false });
}
export function mark(t, stage, hash) {
  t.stage = stage;
  t.events.push({ stage, at: Date.now(), hash: hash || "" });
  if (!["search", "assigned", "transit"].includes(stage)) {
    active.delete(t.deposit);
    t.position = null;
    t.pickup = "";
    t.pin = "";
  }
  save(t);
}
export const walletFor = (id) => account("checkout/rider/" + id).address;
export const minutes = (km) => Math.ceil(((Number.isFinite(km) ? km : 40) * 60) / 30);
export function deadline(a, b) {
  const km = distanceMetres(a, b) / 1000;
  return Date.now() + 60000 * (Number.isFinite(km) ? Math.max(60, 30 + 2 * minutes(km)) : 1440);
}
export function requeue(t) {
  if (t.collected || !t.partner) throw Error("Pickup already recorded");
  t.trackingId ||= t.ticket;
  t.declined.add(t.partner);
  Object.assign(t, {
    ticket: randomBytes(8).toString("hex"),
    partner: "",
    rider: "",
    pickup: "",
    pin: "",
    priorityPartner: null,
    turnEnd: 0,
    tries: 0,
    until: 0,
    position: null,
    expires: 0,
    photo: null,
    pickupPhoto: null,
    qr: null,
    approved: false,
    deliveryVerified: false,
  });
  t.events.push({ stage: "reassigned", at: Date.now(), hash: "" });
  mark(t, "search");
}
export function issueQR(t) {
  t.qr = "SV1-" + t.ticket + "-" + randomBytes(20).toString("hex");
}
export function board(uid, role, cmd = {}) {
  const rows = [];
  let changed = !cmd.action;
  for (const t of records.values()) {
    if (
      !t.archived &&
      !t.qr &&
      ((t.stage === "assigned" && !t.pickupPhoto) || (t.stage === "transit" && !t.deliveryVerified))
    ) {
      issueQR(t);
      save(t);
    }
    const mine = role === "manager" && uid === t.managerId,
      vendor = role === "vendor" && uid === t.vendorId,
      rider = role === "delivery" && uid === t.partner;
    const admin = role === "admin",
      isAuditor = role === "auditor";
    if (!mine && !vendor && !rider && !admin && !isAuditor) continue;
    if (cmd.action && cmd.ticket === t.ticket && !t.archived) {
      if (
        cmd.action === "rate" &&
        mine &&
        ["delivered", "released"].includes(t.stage) &&
        !t.rating &&
        Number.isInteger(cmd.rating) &&
        cmd.rating >= 1 &&
        cmd.rating <= 5
      ) {
        t.rating = cmd.rating;
        t.feedback = cmd.note || "";
      } else if (
        cmd.action === "proof" &&
        rider &&
        ["assigned", "transit"].includes(t.stage) &&
        t.qr &&
        cmd.scan === t.qr &&
        cmd.photo?.length <= 350000 &&
        /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(cmd.photo)
      ) {
        const digest = createHash("sha256").update(cmd.photo).digest("hex");
        if (t.stage === "assigned") {
          t.pickupPhoto = cmd.photo;
          t.pickupDigest = digest;
        } else {
          if (digest === t.pickupDigest) throw Error("Take a new delivery photo");
          t.photo = cmd.photo;
          t.digest = digest;
          t.deliveryVerified = true;
        }
        t.qr = null;
        t.events.push({
          stage: t.collected ? "proof" : "pickupProof",
          at: Date.now(),
          hash: digest,
        });
      } else if (
        cmd.action === "approve" &&
        mine &&
        t.stage === "transit" &&
        t.deliveryVerified &&
        !t.approved &&
        cmd.quantityOK === true &&
        cmd.conditionOK === true
      ) {
        t.approved = true;
        t.events.push({ stage: "approved", at: Date.now(), hash: "" });
      } else if (cmd.action === "reassign" && (vendor || rider) && t.stage === "assigned") {
        audit(t,uid,role,"Partner reassignment requested");
        requeue(t);
        audit(t,uid,role,"Delivery rebroadcast");
        changed = true;
        continue;
      } else if (cmd.action === "cancel" && vendor && ["assigned", "search"].includes(t.stage)) {
        mark(t, "cancelled");
      } else {
        if (cmd.action === "proof" && rider) audit(t,uid,role,"QR or proof rejected");
        throw Error("Action unavailable");
      }
      if (cmd.action === "rate")
        t.events.push({ stage: cmd.action, at: Date.now(), hash: t.digest || "" });
      save(t);
      if(cmd.action==="proof") audit(t,uid,role,t.collected?"Delivery QR verified and proof saved":"Pickup QR verified and proof saved",t.collected?t.digest:t.pickupDigest);
      else audit(t,uid,role,({approve:"Quantity and condition approved",cancel:"Dispatch cancelled",rate:"Delivery rated"})[cmd.action]); 
      changed = true;
    }
    const live = !isAuditor && !t.archived && ["transit", "assigned"].includes(t.stage);
    const point = live && t.position?.at > Date.now() - 60000 ? t.position : null;
    const target = t.collected ? t.drop : t.origin;
    const km = point ? distanceMetres(point, target) / 1000 : NaN;
    const paid =
      t.stage === "released" && t.collected && t.events.some((e) => e.stage === "delivered");
    rows.push({
      ticket: t.ticket,
      invoice: t.invoice,
      trackingId: t.trackingId || t.ticket,
      otp:
        live && vendor && t.stage === "assigned" && t.pickupPhoto
          ? t.pickup
          : live && mine && t.stage === "transit" && t.approved
            ? t.pin
            : "",
      qr:
        live && ((vendor && t.stage === "assigned") || (mine && t.stage === "transit"))
          ? t.qr || ""
          : "",
      approved: !!t.approved,
      deliveryVerified: !!t.deliveryVerified,
      pickupPhoto: mine || vendor || rider ? t.pickupPhoto || "" : "",
      stage: t.stage,
      archived: t.archived,
      events: t.events,
      items: isAuditor ? "" : t.shipment.items,
      vendor: isAuditor ? "" : t.shipment.vendor,
      rider: isAuditor ? "" : t.rider,
      total: rider ? null : t.amount,
      fee: t.fee,
      paid,
      recipient: t.partner ? walletFor(t.partner) : "",
      vendorNet: rider ? null : t.amount - (paid ? t.fee : 0),
      rating: t.rating || 0,
      feedback: isAuditor ? "" : t.feedback || "",
      photo: mine || vendor || rider ? t.photo || "" : "",
      digest: t.digest || "",
      position: point,
      origin: live ? t.origin : null,
      drop: live ? t.drop : null,
      km: Number.isFinite(km) ? km : null,
      eta: Number.isFinite(km) ? minutes(km) : null,
      expires: live ? t.expires : 0,
    });
  }
  if (!changed) throw Error("Trip not found");
  return rows.sort((a, b) => b.events.at(-1).at - a.events.at(-1).at);
}
