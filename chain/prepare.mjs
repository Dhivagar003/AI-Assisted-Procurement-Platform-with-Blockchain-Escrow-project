// Offline transaction preparation. A hardware wallet or managed signer keeps custody.
import { getAddress, ZeroAddress, Interface, keccak256 } from "ethers";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { compile } from "./network.mjs";
export function prepare({ chainId, from, kind, members = [], to, invoice, toVendor }) {
  if (!Number.isSafeInteger(chainId) || chainId < 1) throw Error("Chain ID required");
  const addr = (x) => {
    const a = getAddress(x);
    if (a === ZeroAddress) throw Error("Zero address");
    return a;
  };
  const sender = addr(from);
  if (kind === "vote") {
    if (typeof toVendor !== "boolean" || !/^0x[0-9a-fA-F]{64}$/.test(invoice))
      throw Error("Invalid vote");
    return {
      from: sender,
      to: addr(to),
      chainId,
      data: new Interface(["function vote(bytes32,bool)"]).encodeFunctionData("vote", [
        invoice,
        toVendor,
      ]),
      value: "0x0",
    };
  }
  if (!["ReviewedCheckout", "LedgerAnchor"].includes(kind)) throw Error("Unknown contract");
  const artifact = compile(
    readFileSync(new URL("./LedgerAnchor.sol", import.meta.url), "utf8").replace(
      /^\/\/ SPDX.*$/m,
      "",
    ),
  )[kind];
  const args = [];
  if (kind === "ReviewedCheckout") {
    const voters = members.map(addr);
    if (voters.length !== 3 || new Set([sender, ...voters]).size !== 4)
      throw Error("Use three independent reviewers");
    args.push(voters);
  }
  const data =
    "0x" + artifact.evm.bytecode.object + new Interface(artifact.abi).encodeDeploy(args).slice(2);
  return { from: sender, chainId, data, value: "0x0" };
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tx = prepare(JSON.parse(readFileSync(process.argv[2], "utf8")));
  console.log(JSON.stringify({ transaction: tx, dataDigest: keccak256(tx.data) }, null, 2));
}
