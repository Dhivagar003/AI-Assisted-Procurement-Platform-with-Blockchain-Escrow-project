import { Interface } from "ethers";
import { check, database } from "./bridge.mjs";
import { pathToFileURL } from "node:url";

export function unsignedCheckpoint(rows) {
  check(rows);
  const top = rows.at(-1);
  if (!top) throw Error("Empty ledger");
  const height = Number(top.number);
  const root = "0x" + top.hash;
  const abi = new Interface(["function publish(uint256 number, bytes32 digest)"]);
  return { height, root, data: abi.encodeFunctionData("publish", [height, root]) };
}
if (import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(unsignedCheckpoint(await database().ledger()), null, 2));
