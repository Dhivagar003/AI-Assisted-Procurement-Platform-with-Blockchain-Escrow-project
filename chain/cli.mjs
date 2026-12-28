import { network, deploy, connect } from "./network.mjs";
import { database, sync } from "./bridge.mjs";
import { setTimeout as delay } from "node:timers/promises";

const owner = await network();
if (process.argv[2] === "deploy") {
  const contract = await deploy(owner);
  console.log("Add this line to the app .env and restart the app:");
  console.log("HYBRID_CONTRACT=" + contract.target);
} else {
  if (!process.env.HYBRID_CONTRACT) throw Error("Set HYBRID_CONTRACT first");
  const c = await connect(owner, process.env.HYBRID_CONTRACT);
  const db = database();
  do {
    const count = await sync(c, await db.ledger(), db.one);
    console.log("New anchors:", count, "Height:", String(await c.height()));
    if (process.argv[2] !== "watch") break;
    await delay(15000);
  } while (true);
}
owner.provider.destroy();
