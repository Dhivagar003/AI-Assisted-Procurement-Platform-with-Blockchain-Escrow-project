import { test, after } from "node:test";
import assert from "node:assert/strict";
import { ZeroAddress, ZeroHash, id } from "ethers";
import { network, compile, deploy, authorized, account } from "./network.mjs";
import { fixture } from "./fixture.mjs";
import { sync, first, invoiceKey } from "./bridge.mjs";

const owner = await network();
after(() => owner.provider.destroy());
const a = await owner.provider.getSigner(1);
const b = await owner.provider.getSigner(2);
const artifacts = compile(`
contract Callback {
  bool public blocked;
  receive() external payable {
    Storeverse c=Storeverse(msg.sender);
    try c.release(keccak256("invoice"),Storeverse.Link(1,0,0)) { revert(); }
    catch (bytes memory err) { blocked=bytes4(err)==bytes4(keccak256("ReentrancyGuardReentrantCall()")); }
  }
}`);
const fresh = () => deploy(owner, artifacts.Storeverse);
const key = id("invoice");
const link = [first, ZeroHash, id("one")];
const next = [first + 1, id("one"), id("two")];
const fund = (c, v = b.address) => authorized(c, a, "deposit", [key, v, link], 123n);
const rejected = async (p) => assert.rejects(p, /revert|CALL_EXCEPTION|execution error/i);

test("positive deposit with manager, vendor and timestamp", async () => {
  const c = await fresh();
  await (await fund(c)).wait();
  const r = await c.records(key);
  assert.equal(r.manager, a.address);
  assert.equal(r.vendor, b.address);
  assert.equal(r.amount, 123n);
  assert.ok(r.fundedAt > 0n);
});
test("invalid deposits", async () => {
  const c = await fresh();
  await rejected(c.deposit(key, b.address, link));
  for (const v of [ZeroAddress, owner.address, c.target])
    await rejected(c.deposit(key, v, link, { value: 1 }));
  await rejected(c.deposit(ZeroHash, b.address, link, { value: 1 }));
});
test("duplicate deposit", async () => {
  const c = await fresh();
  await fund(c);
  await rejected(c.deposit(key, b.address, next, { value: 1 }));
});
test("unapproved checkpoints and broken links", async () => {
  const c = await fresh();
  await rejected(c.connect(a).anchor(link));
  await rejected(c.connect(a).deposit(key, b.address, link, { value: 1 }));
  await rejected(c.anchor(next));
});
test("cannot renounce arbitration", async () => {
  await rejected((await fresh()).renounceOwnership());
});
test("manager cannot release before code", async () => {
  const c = await fresh();
  await fund(c);
  await rejected(authorized(c, a, "release", [key, next]));
});
test("vendor, stranger and arbiter cannot release", async () => {
  const c = await fresh();
  await fund(c);
  await c.attestCode(key);
  for (const who of [b, owner, await owner.provider.getSigner(3)])
    await rejected(c.connect(who).release(key, next));
});
test("manager cannot resolve a dispute", async () => {
  const c = await fresh();
  await fund(c);
  await c.dispute(key, next);
  await rejected(c.connect(a).resolve(key, false, next));
  await rejected(c.connect(a).release(key, next));
});
test("vendor callback cannot pay twice", async () => {
  const c = await fresh();
  const v = await deploy(owner, artifacts.Callback);
  await fund(c, v.target);
  await c.attestCode(key);
  await (await authorized(c, a, "release", [key, next])).wait();
  assert.ok(await v.blocked());
  assert.equal(await owner.provider.getBalance(v.target), 123n);
  await rejected(c.connect(a).release(key, next));
});

for (const [name, path, status] of [
  ["verified delivery", ["delivery_completed", "escrow_released"], 3n],
  ["early code", ["escrow_released", "delivery_completed"], 3n],
  ["arbiter refund", ["escrow_disputed", "escrow_refunded"], 4n],
  ["arbiter release", ["escrow_disputed", "delivery_completed", "escrow_released"], 3n],
]) {
  test(name + " and replay", async () => {
    const c = await fresh();
    const f = fixture(
      ["price_commitment", "invoice_approved", "escrow_locked", ...path],
      status === 4n ? "refunded" : "released",
    );
    const vendor = account("v").address;
    const before = await owner.provider.getBalance(vendor);
    assert.equal(await f.run(c), f.rows.length);
    assert.equal(await f.run(c), 0);
    assert.equal((await c.records(invoiceKey("inv"))).status, status);
    assert.equal(await owner.provider.getBalance(c.target), 0n);
    assert.equal((await owner.provider.getBalance(vendor)) - before, status === 3n ? 18400n : 0n);
    assert.equal((await c.checkpoint())[1], "0x" + f.rows.at(-1).hash);
    await assert.rejects(sync(c, [], null), /diverged/);
  });
}
test("payment mismatch and ledger tampering", async () => {
  const c = await fresh();
  const f = fixture(["escrow_locked"]);
  f.db.payments.amount_paise++;
  await assert.rejects(f.run(c), /mismatch/);
  f.rows[0].ref_id = "modified";
  await assert.rejects(f.run(c), /Invalid ledger/);
  assert.equal(await c.tip(), ZeroHash);
});
test("cash on delivery is only anchored", async () => {
  const c = await fresh();
  const f = fixture(["invoice_approved", "delivery_completed", "escrow_released"]);
  f.db.escrow.funding = "cod";
  await f.run(c);
  assert.equal((await c.records(invoiceKey("inv"))).status, 0n);
});

test("standalone checkpoint accepts verified digest, rejects invalid source, replay and other publishers", async () => {
  const { readFileSync } = await import("node:fs");
  const { unsignedCheckpoint } = await import("./anchor.mjs");
  const src = readFileSync(new URL("LedgerAnchor.sol", import.meta.url), "utf8");
  const c = await deploy(
    owner,
    compile("\n" + src.slice(src.indexOf("contract LedgerAnchor"))).LedgerAnchor,
  );
  const { rows } = fixture(["price_commitment"]);
  const { height, root, data } = unsignedCheckpoint(rows);
  await rejected(c.connect(a).publish(height, root));
  await (await owner.sendTransaction({ to: c.target, data })).wait();
  assert.equal(await c.root(), root);
  await rejected(c.publish(height, root));
  rows[0].hash = "0".repeat(64);
  assert.throws(() => unsignedCheckpoint(rows), /Invalid ledger/);
});
