import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  tripBoard as trips,
  checkout,
  delivery,
  vendorWallet,
  review,
  riderJobs,
} from "./checkout.mjs";
const party = { managerId: randomUUID(), vendorId: randomUUID(), amount: 2460000 };
async function proof(ticket, uid, p, drop = false) {
  const read = async (id, role) => (await trips(id, role)).find((r) => r.ticket === ticket);
  const v = await read(p.vendorId, "vendor"),
    m = await read(p.managerId, "manager");
  assert.equal(v.trackingId, m.trackingId);
  assert.equal((drop ? v : m).qr, "");
  assert.equal((await read(uid, "delivery")).qr, "");
  const scan = (drop ? m : v).qr;
  assert.ok(scan);
  const cmd = {
    action: "proof",
    ticket,
    scan,
    photo: "data:image/jpeg;base64,/9j/" + (drop ? "AA==" : "AQ=="),
  };
  await assert.rejects(trips(uid, "delivery", { ...cmd, scan: "wrong" }));
  await trips(uid, "delivery", cmd);
  await assert.rejects(trips(uid, "delivery", cmd));
  if (drop) {
    const approve = { action: "approve", ticket, quantityOK: true, conditionOK: true };
    await assert.rejects(delivery(ticket, "000000", uid));
    await assert.rejects(trips(p.vendorId, "vendor", approve));
    await assert.rejects(trips(p.managerId, "manager", { ...approve, quantityOK: false }));
    await trips(p.managerId, "manager", approve);
    await assert.rejects(trips(p.managerId, "manager", approve));
  }
}
const run = (invoice, action, code) => checkout({ ...party, invoice, action, code });
test("checkout, confirmation, vendor transfer and replay protection", async () => {
  const id = randomUUID();
  assert.equal((await run(id, "view")).available, 10000000);
  const lock = await run(id, "lock");
  assert.equal(lock.available, 7540000);
  assert.equal(lock.held, 2460000);
  await assert.rejects(run(id, "lock"), /Invalid transition/);
  await assert.rejects(run(id, "release"), /Invalid transition/);
  assert.equal(lock.practice, "");
  await assert.rejects(run(id, "confirm", ""), /Invalid transition/);
  const rows = [
    {
      id,
      vendor_id: party.vendorId,
      manager_id: party.managerId,
      item: "Welder",
      status: "pending",
      payment_status: "unpaid",
    },
  ];
  const wallet = () => vendorWallet(party.vendorId, rows);
  assert.equal((await wallet()).orders[0].state, "locked");
  assert.deepEqual((await vendorWallet("other", rows)).orders, []);
  await assert.rejects(run(id, "dispatch"), /Drop pin/);
  const drop = { latitude: 13, longitude: 80 };
  const { ticket } = await checkout({ ...party, invoice: id, action: "dispatch", drop });
  const here = { ...drop, at: Date.now(), accuracy: 10 };
  const order = (await wallet()).orders[0];
  assert.equal(order.ticket, ticket);
  assert.equal(order.state, "dispatched");
  assert.ok(!("practice" in order));
  assert.equal((await run(id, "view")).practice, "");
  const offers = await riderJobs("driver", "Rider", true);
  assert.equal(offers[0].stage, "offered");
  assert.ok(!("amount" in offers[0]) && !("pin" in offers[0]));
  assert.deepEqual(await riderJobs("offline", "Offline", false), []);
  await riderJobs("other", "Other", true, { ticket, action: "reject" });
  assert.deepEqual(await riderJobs("other", "Other", true), []);
  const claim = { ticket, action: "accept" };
  const race = await Promise.allSettled([
    riderJobs("driver", "Rider", true, claim),
    riderJobs("rival", "Other", true, claim),
  ]);
  assert.deepEqual(
    race.map((x) => x.status),
    ["fulfilled", "rejected"],
  );
  await assert.rejects(delivery(ticket, "000000", "driver", here));
  const pickup = (await wallet()).orders[0].pickupCode;
  await assert.rejects(
    riderJobs("driver", "Rider", true, { ticket, action: "pickup", code: pickup }),
  );
  await proof(ticket, "driver", party);
  await assert.rejects(
    riderJobs("driver", "Rider", true, { ticket, action: "pickup", code: "bad" }),
  );
  await riderJobs("driver", "Rider", true, { ticket, action: "pickup", code: pickup });
  await riderJobs("driver", "Rider", true, { ticket, action: "position", ...drop });
  assert.equal((await wallet()).orders[0].position.latitude, 13);
  await assert.rejects(riderJobs("rival", "Rival", true, { ticket, action: "position", ...drop }));
  const secondPoint = { latitude: 13.5, longitude: 80.2 };
  await riderJobs("driver", "Rider", true, { ticket, action: "position", ...secondPoint });
  assert.equal((await wallet()).orders[0].position.latitude, secondPoint.latitude);
  assert.equal((await wallet()).orders[0].position.longitude, secondPoint.longitude);
  await proof(ticket, "driver", party, true);
  const pin = (await run(id, "view")).practice;
  await assert.rejects(delivery(ticket, pin, "rival", here));
  assert.match(pin, /^\d{6}$/);
  const preview = (fix) => delivery(ticket, "", "driver", fix, true);
  for (let i = 0; i < 6; i++) assert.equal((await preview(here)).distance, 0);
  assert.equal((await preview({ ...here, accuracy: 50000 })).distance, 0);
  assert.ok((await preview({ ...here, latitude: 13.5, accuracy: 50000 })).distance > 50000);
  await assert.rejects(preview({ ...here, at: 0 }), { issue: "stale" });
  assert.ok((await preview({ ...here, latitude: 13.003 })).distance > 200);
  await assert.rejects(delivery(ticket, "bad", "driver", here), { issue: "wrong", value: 4 });
  await assert.rejects(delivery(ticket, pin, party.vendorId), /Invalid practice/);
  await delivery(ticket, pin, "driver", { ...here, latitude: 13.5, accuracy: 50000 });
  await assert.rejects(delivery(ticket, pin, "driver", here), /Invalid practice/);
  assert.equal((await wallet()).orders[0].state, "delivered");
  const paid = await run(id, "release");
  assert.equal(paid.earned, 2460000);
  const w = await wallet();
  assert.equal(w.earned, paid.earned);
  assert.equal(w.orders[0].state, "released");
  assert.deepEqual(w.orders[0].receipts, paid.receipts);
  assert.equal(paid.held, 0);
  assert.equal(paid.receipts.length, 3);
  assert.deepEqual(await run(id, "view"), paid);
  await assert.rejects(run(id, "release"), /Invalid transition/);
  for (const uid of ["driver", "other", "rival"]) await riderJobs(uid, uid, false);
});
test("dispute, refund, balance limit and identity check", async () => {
  const id = randomUUID();
  await assert.rejects(
    checkout({ ...party, invoice: id, action: "lock", amount: 10000001 }),
    /Insufficient/,
  );
  const a = await run(id, "lock");
  await assert.rejects(
    checkout({ ...party, invoice: id, action: "view", vendorId: "other" }),
    /Invoice changed/,
  );
  await run(id, "dispute");
  await assert.rejects(run(id, "refund"), /Invalid transition/);
  const { key } = (await review(0)).find((x) => x.receipts[0].hash === a.receipts[0].hash);
  const vote = { key, toVendor: false };
  await assert.rejects(review(null, vote));
  await review(0, vote);
  await assert.rejects(review(0, vote));
  await review(1, { key, toVendor: true });
  assert.equal((await run(id, "view")).state, "disputed");
  await review(2, vote);
  const r = await run(id, "view");
  assert.ok(r.receipts.every((tx) => BigInt(tx.gasUsed) > 0n));
  assert.equal(r.state, "refunded");
  assert.equal(r.held, 0);
  assert.equal(r.available, a.available + party.amount);
  assert.equal(r.earned, a.earned);
  assert.equal(r.receipts.length, 3);
});

test("OTP confirmation without GPS and two approvals for vendor", async () => {
  const i = randomUUID(),
    drop = { latitude: 13, longitude: 80 };
  const a = await run(i, "lock");
  const { ticket } = await checkout({ ...party, invoice: i, action: "dispatch", drop });
  await riderJobs("driver", "Driver", true, { ticket, action: "accept" });
  const wallet = await vendorWallet(party.vendorId, [
    { id: i, manager_id: party.managerId, vendor_id: party.vendorId },
  ]);
  await proof(ticket, "driver", party);
  await riderJobs("driver", "Driver", true, {
    ticket,
    action: "pickup",
    code: wallet.orders[0].pickupCode,
  });
  await proof(ticket, "driver", party, true);
  const pin = (await run(i, "view")).practice;
  await assert.rejects(delivery(ticket, "bad", "driver"), { issue: "wrong", value: 4 });
  await delivery(ticket, pin, "driver");
  await run(i, "dispute");
  const { key } = (await review(0)).find((x) => x.receipts[0].hash === a.receipts[0].hash);
  for (const slot of [0, 1]) await review(slot, { key, toVendor: true });
  const end = await run(i, "view");
  assert.equal(end.state, "released");
  assert.equal(end.earned, a.earned + party.amount);
  await assert.rejects(review(2, { key, toVendor: false }));
  await riderJobs("driver", "Driver", false);
});

test("broadcast across distances, individual rejection and new arrivals", async () => {
  const invoice = randomUUID(),
    origin = { latitude: 13, longitude: 80 };
  const job = (id, change, fix) => riderJobs(id, id, true, change, fix);
  const send = (id, n) =>
    job(id, undefined, { ...origin, latitude: 13 + n, at: Date.now(), accuracy: 15 });
  await send("far", 0.9); // roughly 100 km
  await send("third", 1.2);
  await send("fourth", 1.5);
  await send("near", 0.45); // roughly 50 km
  await run(invoice, "lock");
  const { ticket } = await checkout({
    ...party,
    invoice,
    action: "dispatch",
    drop: { ...origin, latitude: 13.06 },
    origin,
  });
  assert.equal((await job("near"))[0].ticket, ticket);
  assert.equal((await job("far"))[0].ticket, ticket);
  await job("near", { ticket, action: "reject" });
  assert.equal((await job("far"))[0].ticket, ticket);
  await job("far", { ticket, action: "reject" });
  assert.equal((await job("third"))[0].ticket, ticket);
  await job("third", { ticket, action: "reject" });
  assert.equal((await job("fallback"))[0].ticket, ticket);
  assert.equal((await job("fourth"))[0].ticket, ticket);
  await job("fourth", { ticket, action: "reject" });
  assert.equal((await job("fallback"))[0].ticket, ticket);
  await run(invoice, "dispute");
  for (const uid of ["near", "far", "third", "fourth", "fallback"])
    await riderJobs(uid, uid, false);
});

test("open request survives days without a response", async () => {
  const invoice = randomUUID(),
    clock = Date.now;
  await run(invoice, "lock");
  const { ticket } = await checkout({
    ...party,
    invoice,
    action: "dispatch",
    drop: { latitude: 13, longitude: 80 },
  });
  try {
    Date.now = () => clock() + 3 * 86400000;
    assert.equal((await riderJobs("late", "Late", true))[0].ticket, ticket);
  } finally {
    Date.now = clock;
  }
  await run(invoice, "dispute");
});
test("split payout, tracking views, proof, reassign, audit, feedback and no duplicate release", async () => {
  const { tripBoard } = await import("./checkout.mjs");
  const id = randomUUID(),
    drop = { latitude: 13, longitude: 80 },
    origin = { latitude: 14, longitude: 80 };
  const party = { managerId: randomUUID(), vendorId: randomUUID() };
  const {walletAccount}=await import("./checkout.mjs");
  const opts = { ...party, invoice: id, amount: 937000 };
  const doIt = (action) => checkout({ ...opts, action });
  await doIt("lock");
  const send = () =>
    checkout({
      ...opts,
      action: "dispatch",
      drop,
      origin,
      shipment: {
        fee: 100,
        items: "Mill",
        vendor: "Shop",
        pickup: "Workshop",
        destination: "Store",
      },
    });
  const { ticket } = await send();
  await riderJobs("a", "A", true, { ticket, action: "accept" });
  await assert.rejects(tripBoard("bad", "vendor", { ticket, action: "cancel" }));
  await tripBoard("a", "delivery", { ticket, action: "reassign" });
  const next = (await riderJobs("b", "B", true))[0].ticket;
  assert.notEqual(ticket, next);
  await riderJobs("b", "B", true, { ticket: next, action: "accept" });
  await riderJobs("b", "B", true, { ticket: next, action: "position", ...drop });
  const get = async (uid, role) => (await tripBoard(uid, role)).find((t) => t.ticket === next);
  assert.ok((await get(party.managerId, "manager")).km > 100);
  assert.equal((await get("audit", "auditor")).position, null);
  assert.equal(await get("bad", "delivery"), undefined);
  const wallet = () =>
    vendorWallet(party.vendorId, [{ id, manager_id: party.managerId, vendor_id: party.vendorId }]);
  const before = await wallet();
  await proof(next, "b", party);
  await riderJobs("b", "B", true, {
    ticket: next,
    action: "pickup",
    code: before.orders[0].pickupCode,
  });
  await proof(next, "b", party, true);
  await assert.rejects(tripBoard("b", "delivery", { ticket: next, action: "reassign" }));
  await delivery(next, (await doIt("view")).practice, "b");
  assert.equal((await get("b", "delivery")).paid, false);
  assert.equal((await walletAccount(party.managerId,"manager")).held,937000);
  assert.equal((await walletAccount("b","delivery")).held,10000);
  await doIt("release");
  await assert.rejects(doIt("release"));
  assert.equal((await wallet()).earned - before.earned, 927000);
  const r = await get("b", "delivery");
  assert.equal(r.paid, true);
  assert.equal(r.fee, 10000);
  const m=await walletAccount(party.managerId,"manager");
  const v=await walletAccount(party.vendorId,"vendor");
  const d=await walletAccount("b","delivery");
  assert.equal(new Set([m.address,v.address,d.address]).size,3);
  assert.equal(m.balance,10000000-937000);
  assert.equal(m.held,0);
  assert.equal(v.balance,927000);
  assert.equal(d.balance,10000);
  assert.equal(d.entries[0].invoice,id);
  assert.equal(d.address,r.recipient);
  assert.equal(r.position, null);
  const { network } = await import("./network.mjs");
  const rpc = (await network()).provider;
  try {
    assert.equal(await rpc.getBalance(r.recipient), 10000n);
  } finally {
    rpc.destroy();
  }
  await tripBoard(party.managerId, "manager", {
    ticket: next,
    action: "rate",
    rating: 5,
    note: "Good",
  });
  assert.equal((await get("b", "delivery")).rating, 5);
  assert.equal((await get("audit", "auditor")).photo, "");
  for (const uid of ["a", "b"]) await riderJobs(uid, uid, false);
});

test("two matching refund votes after delivery restore full allowance with no partner credit", async () => {
  const { tripBoard } = await import("./checkout.mjs");
  const managerId = randomUUID(),
    vendorId = randomUUID(),
    invoice = randomUUID(),
    partner = randomUUID();
  const run = (action) =>
    checkout({
      managerId,
      vendorId,
      invoice,
      amount: 937000,
      action,
      drop: { latitude: 13, longitude: 80 },
      shipment: { items: "Mill", fee: 100 },
    });
  const lock = await run("lock");
  const { ticket } = await run("dispatch");
  await riderJobs(partner, "Rider", true, { ticket, action: "accept" });
  const order = (
    await vendorWallet(vendorId, [{ id: invoice, manager_id: managerId, vendor_id: vendorId }])
  ).orders[0];
  await proof(ticket, partner, { managerId, vendorId });
  await riderJobs(partner, "Rider", true, { ticket, action: "pickup", code: order.pickupCode });
  await proof(ticket, partner, { managerId, vendorId }, true);
  await delivery(ticket, (await run("view")).practice, partner);
  await run("dispute");
  const { key } = (await review(0)).find((x) => x.receipts[0].hash === lock.receipts[0].hash);
  for (const slot of [0, 1]) await review(slot, { key, toVendor: false });
  const view = await run("view");
  assert.equal(view.available, 10000000);
  assert.equal(view.earned, 0);
  const [row] = await tripBoard(partner, "delivery");
  assert.equal(row.stage, "refunded");
  assert.equal(row.paid, false);
  const { network } = await import("./network.mjs");
  const rpc = (await network()).provider;
  try {
    assert.equal(await rpc.getBalance(row.recipient), 0n);
  } finally {
    rpc.destroy();
    await riderJobs(partner, "Rider", false);
  }
});

test("parallel partner inbox load with one exclusive winner", async () => {
  const invoice = randomUUID(),
    party = { invoice, managerId: randomUUID(), vendorId: randomUUID(), amount: 20000 };
  await checkout({ ...party, action: "lock" });
  const { ticket } = await checkout({
    ...party,
    action: "dispatch",
    drop: { latitude: 13, longitude: 80 },
  });
  const ids = Array.from({ length: 25 }, () => randomUUID());
  const start = performance.now();
  const results = await Promise.all(
    ids.map(async (uid) => ({
      uid,
      rows: await riderJobs(uid, "Demo", true),
      ms: performance.now() - start,
    })),
  );
  const winners = results.filter((r) => r.rows.some((x) => x.ticket === ticket));
  assert.equal(winners.length, 25);
  const claims = await Promise.allSettled(
    ids.map((id) => riderJobs(id, "Demo", true, { ticket, action: "accept" })),
  );
  assert.equal(claims.filter((c) => c.status === "fulfilled").length, 1);
  const times = results.map((r) => r.ms).sort((a, b) => a - b);
  console.log(
    "25 simultaneous local inbox reads, milliseconds p50",
    Math.ceil(times[12]),
    "p95",
    Math.ceil(times[23]),
  );
  await checkout({ ...party, action: "dispute" });
  await Promise.all(ids.map((id) => riderJobs(id, "Demo", false)));
});

test("Local journal links escrow to dispatch, handovers and disputes without secrets",async()=>{
 const {auditRows}=await import("./trips.mjs");
 const rows=auditRows();
 const first=rows.filter(r=>r.invoice===rows[0].invoice);
 assert.ok(first[0].tracking);
 assert.ok(first.every(e=>e.tracking===first[0].tracking));
 for(const action of ["Offer accepted","Offer rejected","Delivery broadcast","Delivery OTP failed","Pickup OTP failed","Escrow released","Partner reassignment requested","Dispute resolved · refunded"])
  assert.ok(rows.some(e=>e.action===action),action);
 assert.ok(rows.some(e=>e.action.includes("QR verified")&&e.evidence.length===64));
 assert.doesNotMatch(JSON.stringify(rows),/data:image|SV1-|"pin"|"position"/);
});

test("wallet accounts are isolated even with injected invoice labels",async()=>{
 const {walletAccount}=await import("./checkout.mjs");
 const other=randomUUID();
 const vendor=await walletAccount(other,"vendor",[randomUUID()]);
 assert.equal(vendor.balance,0);
 assert.equal(vendor.entries.length,0);
 assert.notEqual(vendor.address,(await walletAccount(other,"delivery")).address);
 await assert.rejects(walletAccount(other,"auditor"),/Invalid wallet/);
});
