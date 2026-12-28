import { test } from "node:test";
import assert from "node:assert/strict";
import { preferredPartner, distanceMetres, offerWindowMs, withdrawPriority } from "./pickup-priority.mjs";

const origin = { latitude: 13, longitude: 80 };
const create = () => ({
  origin, vendorId: "vendor", managerId: "manager", declined: new Set(),
  priorityPartner: null, turnEnd: 0, expires: 900000,
});
const point = (km, until = 1e9) => ({ ...origin, latitude: origin.latitude + km / 111.195, until });
const choose = (t, fixes, now = 0, busy = () => false) => preferredPartner(t, fixes, now, busy, 30000);
test("50, 60, 70, 100 and 500 km all get exclusive sequential priority", () => {
  const fixes = new Map([["100", point(100)], ["500", point(500)], ["70", point(70)], ["50", point(50)], ["60", point(60)]]);
  const t = create();
  for (const [i, expected] of ["50", "60", "70", "100", "500"].entries()) {
    assert.equal(choose(t, fixes, i * 30000), expected);
    assert.ok(Math.abs(distanceMetres(origin, fixes.get(expected)) / 1000 - Number(expected)) < 0.1);
  }
  assert.equal(choose(t, fixes, 150000), null);
  assert.equal(t.declined.size, 5);
});
test("single far-away partner is eligible", () => {
  const t = create();
  assert.equal(choose(t, new Map([["only", point(1000)]])), "only");
});
test("decline immediately advances; a nearer new arrival waits until current turn ends", () => {
  const t = create(), fixes = new Map([["first", point(50)], ["second", point(100)]]);
  assert.equal(choose(t, fixes), "first");
  fixes.set("new", point(10));
  assert.equal(choose(t, fixes, 1000), "first");
  t.declined.add("first");
  assert.equal(choose(t, fixes, 1000), "new");
  assert.equal(choose(t, fixes, 31000), "second");
  assert.equal(t.turnEnd, 61000);
});
test("busy, stale, vendor, manager and invalid positions do not outrank available partners", () => {
  const t = create(), fixes = new Map([["vendor", point(0)], ["manager", point(0)], ["stale", point(1, 0)], ["busy", point(1)], ["invalid", {latitude: 100, longitude: 80, until: 1e9}], ["valid", point(100)]]);
  assert.equal(choose(t, fixes, 1, uid => uid === "busy"), "valid");
});
test("no usable location permits existing unranked fallback", () => {
  const t = create();
  t.origin = null;
  assert.equal(choose(t, new Map([["only", point(100)]])), null);
});
test("large eligible queue preserves priority without a global pending deadline", () => {
  const t = create(), fixes = new Map(Array.from({length: 60}, (_, i) => [String(i), point(i + 1)]));
  assert.equal(choose(t, fixes), "0");
  assert.equal(t.turnEnd, 30000);
  for(let i=1;i<60;i++) assert.equal(choose(t, fixes, i*30000), String(i));
});

test("production demo default and old config provide at least 30 minutes", () => {
  assert.equal(offerWindowMs(undefined), 1800000);
  assert.equal(offerWindowMs("30"), 1800000);
  assert.equal(offerWindowMs("1800"), 1800000);
  assert.equal(offerWindowMs("3600"), 3600000);
});
test("three-minute GPS expiry does not shorten 30-minute response or destroy queue", () => {
  const task = create();
  const fixes = new Map([["near", point(50, 180000)], ["far", point(100, 180000)]]);
  const choose30 = now => preferredPartner(task, fixes, now, () => false, 1800000);
  assert.equal(choose30(0), "near");
  assert.equal(task.turnEnd, 1800000);
  fixes.clear();
  assert.equal(choose30(1799999), "near");
  assert.equal(choose30(1800000), "far");
  assert.equal(task.turnEnd, 3600000);
  assert.equal(choose30(3600000), null);
  assert.equal(task.turnEnd, 0);
  assert.equal(task.declined.size, 2);
});
test("explicit offline withdrawal advances immediately, even without a new GPS reading", () => {
  const task = create();
  const fixes = new Map([["near", point(50, 180000)], ["far", point(100, 180000)]]);
  assert.equal(preferredPartner(task, fixes, 0, () => false, 1800000), "near");
  fixes.clear();
  withdrawPriority(task, "near", 600000);
  assert.equal(preferredPartner(task, fixes, 600000, () => false, 1800000), "far");
  assert.equal(task.turnEnd, 2400000);
});
test("pending order finds newly online distant partner after all prior offers expire", () => {
  const t = create(), fixes = new Map([["first", point(50)]]);
  assert.equal(choose(t, fixes), "first");
  assert.equal(choose(t, fixes, 30000), null);
  fixes.set("late", point(500, 1e10));
  assert.equal(choose(t, fixes, 86400000), "late");
});

test("no GPS candidates receive sequential 30-minute turns; pending search resumes", () => {
  const t = create(), fixes = new Map(), availability = new Map();
  const window = 1800000;
  const pick = now => preferredPartner(t, fixes, now, () => false, window, availability);
  assert.equal(pick(0), null);
  availability.set("first", 180000);
  availability.set("second", 180000);
  assert.equal(pick(0), "first");
  assert.equal(pick(window - 1), "first");
  availability.set("second", window + 180000);
  assert.equal(pick(window), "second");
  assert.equal(t.turnEnd, window * 2);
  assert.equal(pick(window * 2), null);
  availability.set("late", 24 * 3600000 + 180000);
  assert.equal(pick(24 * 3600000), "late");
});
test("known distance ranks before unknown; a stale online heartbeat cannot start a new turn", () => {
  const t = create(), fixes = new Map([["far", point(500)], ["stale", point(1)]]);
  const availability = new Map([["far", 180000], ["stale", 1], ["unknown", 180000]]);
  const pick = now => preferredPartner(t, fixes, now, () => false, 1800000, availability);
  assert.equal(pick(2), "far");
  t.declined.add("far");
  assert.equal(pick(3), "unknown");
});
