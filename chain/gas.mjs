import { network, deploy } from "./network.mjs";
import { fixture } from "./fixture.mjs";
const owner = await network();
try {
  console.log(
    "Base Storeverse contract, local gas units per receipt. Separate authorization transactions excluded.",
  );
  for (const state of ["released", "refunded"]) {
    const c = await deploy(owner);
    const hashes = [];
    if (state === "released") hashes.push(["deployment", c.deploymentTransaction().hash]);
    const path =
      state === "released"
        ? ["delivery_completed", "escrow_released"]
        : ["escrow_disputed", "escrow_refunded"];
    await fixture(["escrow_locked", ...path], state).run(c, (_n, kind, hash) =>
      hashes.push([kind, hash]),
    );
    for (const [kind, hash] of hashes) {
      const receipt = await owner.provider.getTransactionReceipt(hash);
      if (receipt?.status !== 1) throw Error("Missing receipt for " + kind);
      console.log(state, kind, receipt.gasUsed.toString(), hash);
    }
  }
} finally {
  owner.provider.destroy();
}
