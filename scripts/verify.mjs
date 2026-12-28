import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const port = 18545;
const host = "127.0.0.1";
const env = {
  ...process.env,
  STOREVERSE_VERIFY: "1",
  TEST_HARDHAT: "1",
  STOREVERSE_TEST_PAYMENTS: "1",
};
const probe = createServer();
await new Promise((resolve, reject) =>
  probe
    .once("error", () =>
      reject(Error("Port 18545 in use. Close the earlier verification window and try again.")),
    )
    .listen(port, host, () => probe.close(resolve)),
);
const node = spawn(
  process.execPath,
  ["node_modules/hardhat/internal/cli/cli.js", "node", "--hostname", host, "--port", String(port)],
  { cwd: "chain", stdio: "ignore", env },
);
process.on("exit", () => {
  if (node.exitCode === null) node.kill();
});
process.on("SIGINT", () => process.exit(130));
function run(...args) {
  console.log("\nRunning", args.join(" "));
  const result = spawnSync(process.execPath, args, { stdio: "inherit", env });
  if (result.status !== 0) throw result.error || Error("Failed: " + args.join(" "));
}
try {
  let ready = false;
  for (let i = 0; i < 80; i++) {
    if (node.exitCode !== null)
      throw Error("Local Hardhat exited. Check Node and chain dependencies.");
    await sleep(250);
    try {
      const res = await fetch("http://" + host + ":" + port, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "web3_clientVersion", params: [] }),
        signal: AbortSignal.timeout(1000),
      });
      if ((await res.json()).result?.includes("Hardhat")) {
        ready = true;
        break;
      }
    } catch {}
  }
  if (!ready) throw Error("Local test node unavailable");
  run(
    "--test",
    "--test-concurrency=1",
    "chain/test.mjs",
    "chain/trips.test.mjs",
    "ops/operations.test.mjs",
    "chain/checkout.test.mjs",
    "chain/pickup-priority.test.mjs",
    "verification/workflow.mjs",
  );
  run("chain/gas.mjs");
  run("node_modules/vitest/vitest.mjs", "run", "--maxWorkers=4");
} finally {
  node.kill();
}
run("node_modules/typescript/bin/tsc", "--noEmit");
run("node_modules/vite/bin/vite.js", "build");
console.log("\nPASS - all local checks completed.");
