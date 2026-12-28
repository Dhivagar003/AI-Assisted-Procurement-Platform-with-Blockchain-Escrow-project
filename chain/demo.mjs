import assert from "node:assert/strict";
import { network, deploy, account } from "./network.mjs";
import { invoiceKey } from "./bridge.mjs";
import { fixture } from "./fixture.mjs";

const owner = await network();
try {
  const c = await deploy(owner);
  console.log("Demo contract", c.target, "(synthetic data only)");
  const sample = fixture([
    "price_commitment",
    "invoice_approved",
    "escrow_locked",
    "delivery_completed",
    "escrow_released",
  ]);
  const vendor = account("v").address;
  const balance = () => owner.provider.getBalance(vendor);
  const before = await balance();
  await sample.run(c, console.log);
  const paid = (await balance()) - before;
  assert.equal(paid, 18400n);
  assert.equal((await c.records(invoiceKey("inv"))).status, 3n);
  assert.equal(await sample.run(c), 0);
  console.log("Released", String(paid), "test wei to vendor. Replay made no additional payments.");
  console.log("Verified ledger tip", await c.tip());
} finally {
  owner.provider.destroy();
}
