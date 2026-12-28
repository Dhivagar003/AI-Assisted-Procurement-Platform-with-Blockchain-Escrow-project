import { readFileSync } from "node:fs";
import {
  ContractFactory,
  JsonRpcProvider,
  Contract,
  id,
  Wallet,
  parseEther,
  toQuantity,
} from "ethers";
import solc from "solc";

export function compile(extra = "") {
  const input = {
    language: "Solidity",
    sources: {
      "Storeverse.sol": {
        content: readFileSync(new URL("Storeverse.sol", import.meta.url), "utf8") + extra,
      },
    },
    settings: {
      evmVersion: "paris",
      outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
    },
  };
  const result = JSON.parse(
    solc.compile(JSON.stringify(input), {
      import: (path) => ({
        contents: readFileSync(new URL("node_modules/" + path, import.meta.url), "utf8"),
      }),
    }),
  );
  if (!result.contracts) throw Error(JSON.stringify(result.errors));
  return result.contracts["Storeverse.sol"];
}

export async function network() {
  const rpc = new JsonRpcProvider(
    process.env.STOREVERSE_VERIFY === "1" ? "http://127.0.0.1:18545" : "http://127.0.0.1:8545",
    undefined,
    { cacheTimeout: -1 },
  );
  rpc.pollingInterval = 60;
  if (
    (await rpc.getNetwork()).chainId !== 31337n ||
    !(await rpc.send("web3_clientVersion", [])).includes("Hardhat")
  )
    throw Error("Local Hardhat required");
  return rpc.getSigner(0);
}

export async function deploy(owner, artifact = compile().Storeverse, args = []) {
  const contract = await new ContractFactory(
    artifact.abi,
    artifact.evm.bytecode.object,
    owner,
  ).deploy(...args);
  await contract.waitForDeployment();
  return contract;
}

// Synthetic accounts only. These keys are predictable and must never hold real money.
export const account = (user) => new Wallet(id("Storeverse test only/" + user));
export async function manager(owner, user) {
  const wallet = account(user).connect(owner.provider);
  if ((await owner.provider.getBalance(wallet.address)) < parseEther("1"))
    await owner.provider.send("hardhat_setBalance", [
      wallet.address,
      toQuantity(parseEther("100")),
    ]);
  return wallet;
}

export async function authorized(contract, signer, method, args, value = 0n) {
  const data = contract.interface.encodeFunctionData(method, args);
  await (await contract.authorize(signer.address, value, data)).wait();
  return contract.connect(signer)[method](...args, { value });
}

export async function connect(owner, address) {
  const artifact = compile().Storeverse;
  const contract = new Contract(address, artifact.abi, owner);
  if ((await contract.owner()) !== owner.address) throw Error("Unexpected arbiter");
  return contract;
}
