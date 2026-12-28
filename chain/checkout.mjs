// Local development only. Use a dedicated deployment so test transactions
// never advance the production ledger checkpoint or change payment records.
import { Contract, getCreateAddress, id, ZeroHash } from "ethers";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { distanceMetres as dropDistance } from "./pickup-priority.mjs";
import { network, compile, deploy, account, manager, authorized } from "./network.mjs";

const sha = (value) => "0x" + createHash("sha256").update(value).digest("hex");
const budget = 10_000_000n;
let artifact;
// Short-lived handover credentials never go to the ledger or to both parties.
// Local trip records survive a website restart on the same Hardhat instance.
import {
  audit,
  active as dispatches,
  records,
  load,
  save,
  mark,
  issueQR,
  deadline,
  walletFor,
  board,
} from "./trips.mjs";
async function restore(rpc) {
  const id = (await rpc.send("hardhat_metadata", [])).instanceId;
  if (!id) throw Error("Unknown Hardhat session");
  load(id);
}
async function resume() {
  const rpc = (await network()).provider;
  try {
    await restore(rpc);
  } finally {
    rpc.destroy();
  }
}
export function tripBoard(uid, role, cmd) {
  const result = queue.then(async () => {
    await resume();
    return board(uid, role, cmd);
  });
  queue = result.catch(() => {});
  return result;
}
const otp = () => String(randomInt(1000000)).padStart(6, "0");
// The queue serialises claims, pickup, delivery, and disputes for the same local server.
function busyRider(id) {
  return [...dispatches.values()].some((task) => task.partner === id);
}
export function riderJobs(uid, name, online, change, fix) {
  const job = queue.then(async () => {
    await resume();
    const rows = [];
    let found = !change;
    for (const [deposit, task] of dispatches) {
      if (!uid || [task.managerId, task.vendorId].includes(uid) || task.declined.has(uid)) continue;
      if (task.partner ? task.partner !== uid : !online) continue;
      if (!task.partner && busyRider(uid)) continue;
      if (change?.ticket === task.ticket) {
        found = true;
        if (change.action === "reject" && !task.partner) {
          task.declined.add(uid);
          audit(task,uid,"delivery","Offer rejected");
          save(task);
          continue;
        } else if (change.action === "accept" && !task.partner) {
          task.partner = uid;
          task.rider = name;
          task.pickup = otp();
          task.expires = 0;
          issueQR(task);
          mark(task, "assigned");
          audit(task,uid,"delivery","Offer accepted");
        } else if (change.action === "pickup" && task.partner === uid && !task.collected) {
          if (!task.pickupPhoto) throw Error("Pickup proof required");
          if (task.until > Date.now()) throw Error("Locked");
          if (task.pickup !== change.code) {
            audit(task,uid,"delivery","Pickup OTP failed");
            if (++task.tries >= 5) {
              task.until = Date.now() + 60000;
              task.tries = 0;
            }
            save(task);
            throw Error("Wrong pickup code");
          }
          task.tries = 0;
          task.collected = true;
          task.pickup = "";
          task.pin = otp();
          while (task.pin === change.code) task.pin = otp();
          task.expires = deadline(task.origin, task.drop);
          task.events.push({ stage: "collected", at: Date.now(), hash: "" });
          issueQR(task);
          mark(task, "transit");
          audit(task,uid,"delivery","Pickup OTP verified and item collected");
        } else if (change.action === "position" && task.partner === uid) {
          const { latitude, longitude } = change;
          if (
            !Number.isFinite(latitude) ||
            !Number.isFinite(longitude) ||
            Math.abs(latitude) > 90 ||
            Math.abs(longitude) > 180
          )
            throw Error("Invalid position");
          task.position = { latitude, longitude, at: Date.now() };
        } else throw Error("Job unavailable");
      }
      // Explicit projection. No invoice price, IDs of users, or OTPs in partner responses.
      const info = task.shipment;
      rows.push({
        ticket: task.ticket,
        proofReady: Boolean(
          task.collected ? task.photo && task.deliveryVerified : task.pickupPhoto,
        ),
        approved: Boolean(task.approved),
        trackingId: task.trackingId || task.ticket,
        reference: task.invoice.slice(0, 6).toUpperCase(),
        items: info.items,
        vendor: info.vendor,
        fee: info.fee,
        expires: task.expires,
        stage: task.collected ? "transit" : task.partner ? "accepted" : "offered",
        pickup: task.partner ? info.pickup : "",
        destination: task.partner ? info.destination : "",
        recipient: task.partner ? info.recipient : "",
      });
    }
    if (!found) throw Error("Job unavailable");
    return rows;
  });
  queue = job.catch(() => {});
  return job;
}
const invoiceKey = (invoice) => id("checkout/" + invoice);

let queue = Promise.resolve();

// Serialize writes because every checkout shares the same test ledger tip.
export function checkout(input) {
  const job = queue.then(() => run(input));
  queue = job.catch(() => {});
  return job;
}

async function instance(rpc, create) {
  await restore(rpc);
  const arbiter = await rpc.getSigner(16);
  const address = getCreateAddress({ from: arbiter.address, nonce: 0 });
  const code = await rpc.getCode(address);
  if (code === "0x" && !create) return null;
  artifact ??= compile().ReviewedCheckout;
  if (code === "0x") {
    if ((await rpc.getTransactionCount(arbiter.address)) !== 0)
      throw Error("Account 16 already used");
    return deploy(arbiter, artifact, [
      await Promise.all([12, 13, 14].map(async (i) => (await rpc.getSigner(i)).address)),
    ]);
  }
  const c = new Contract(address, artifact.abi, arbiter);
  if (
    (await c.owner()) !== arbiter.address ||
    !(await c.reviewers((await rpc.getSigner(12)).address))
  )
    throw Error("Unexpected test contract");
  return c;
}

// Read receipts back from Hardhat so a page reload does not lose the history.
async function history(c, key, actor) {
  const receipts = [];
  const events = new Map();
  let available = budget;
  if (!c) return { receipts, available, events };
  let previous = ZeroHash,
    height = 4120387n;
  const logs = await c.queryFilter(c.filters.Anchored(), 0);
  const transactions = await Promise.all(logs.map((log) => log.getTransaction()));
  for (const [i, log] of logs.entries()) {
    const tx = transactions[i];
    const parsed = c.interface.parseTransaction({ data: tx.data, value: tx.value });
    const action = parsed.name;
    const invoice = parsed.args[0];
    const [number, prev, hash] = parsed.args.at(-1);
    if (
      number !== ++height ||
      prev !== previous ||
      log.args[0] !== number ||
      log.args[1] !== hash ||
      sha([number, prev, invoice, action, tx.value].join("|")) !== hash
    )
      throw Error("Test ledger mismatch");
    previous = hash;
    if (action === "deposit" && tx.from === actor) {
      const record = await c.records(invoice);
      if (record.status !== 4n) available -= record.amount;
    }
    const mined = await log.getTransactionReceipt();
    if (mined.status !== 1) throw Error("Unconfirmed");
    const receipt = {
      action: action === "resolve" && parsed.args[1] ? "award" : action,
      hash: tx.hash,
      block: log.blockNumber,
      gasUsed: mined.gasUsed.toString(),
      feeWei: mined.fee.toString(),
    };
    if (!events.has(invoice)) events.set(invoice, []);
    events.get(invoice).push(receipt);
    if (invoice === key) receipts.push(receipt);
  }
  const [n, tip] = await c.checkpoint();
  if (n !== height || tip !== previous) throw Error("Test checkpoint mismatch");
  return { receipts, available, events };
}

// Scan each block once, then intersect deposits with invoices visible to this vendor.
export function vendorWallet(uid, invoices) {
  const job = queue.then(async () => {
    const owner = await network();
    const rpc = owner.provider;
    try {
      const c = await instance(rpc, false);
      const address = account("checkout/vendor/" + uid).address;
      const { events } = await history(c, null, null);
      const orders = [];
      for (const row of invoices) {
        if (row.vendor_id !== uid) continue;
        const key = invoiceKey(row.id);
        const receipts = events.get(key);
        if (!receipts?.length) continue;
        const record = await c.records(key);
        if (
          record.vendor !== address ||
          record.manager !== account("checkout/manager/" + row.manager_id).address
        )
          continue;
        const task = dispatches.get(receipts[0].hash);

        const dispatch = task;
        const state =
          record.status === 1n
            ? record.delivered
              ? "delivered"
              : dispatch
                ? "dispatched"
                : "locked"
            : ["ready", "locked", "disputed", "released", "refunded"][Number(record.status)];
        orders.push({
          invoice: row.id,
          item: row.item,
          amount: Number(record.amount),
          credited: state === "released" ? Number(record.amount - (await c.charge(key))) : null,
          state,
          receipts,
          ticket: state === "dispatched" ? dispatch.ticket : "",
          pickupCode: state === "dispatched" ? dispatch.pickup : "",
          rider: state === "dispatched" ? dispatch.rider : "",
          transit: state === "dispatched" && dispatch.collected,
          position:
            state === "dispatched" &&
            dispatch.collected &&
            dispatch.position?.at > Date.now() - 60000
              ? dispatch.position
              : null,
          active: row.status === "pending" && row.payment_status === "unpaid",
        });
      }
      orders.sort((a, b) => b.receipts.at(-1).block - a.receipts.at(-1).block);
      return { address, earned: Number(await rpc.getBalance(address)), orders };
    } finally {
      rpc.destroy();
    }
  });
  queue = job.catch(() => {});
  return job;
}

function rejected(issue, message, value = 0) {
  throw Object.assign(new Error(message), { issue, value });
}

// Preview never checks a code, increments attempts or sends a transaction.
export function delivery(ticket, code, partner, location, preview = false) {
  const job = queue.then(async () => {
    await resume();
    const task = [...dispatches.values()].find((x) => x.ticket === ticket);
    const now = Date.now();
    if (!task) rejected("expired", "Invalid practice assignment");
    if (!partner || task.partner !== partner || [task.managerId, task.vendorId].includes(partner))
      rejected("assigned", "Invalid practice partner");
    if (!task.collected) rejected("collect", "Invalid practice stage");
    if (task.until > now) rejected("locked", "Locked", Math.ceil((task.until - now) / 1000));
    // GPS is optional tracking/preview information in the local practice flow.
    // The assigned partner and manager's one-time handover code authorize delivery.
    if (preview) {
      const distance = dropDistance(task.drop, location);
      if (
        !Number.isFinite(distance) ||
        !Number.isFinite(location?.accuracy) ||
        location.accuracy < 0
      )
        rejected("gps", "No usable location");
      if (!Number.isFinite(location.at) || Math.abs(now - location.at) > 60000)
        rejected("stale", "Location reading is stale");
      return { hash: "", distance: Math.ceil(distance) };
    }
    if (!task.deliveryVerified || !task.approved) rejected("collect", "Manager approval required");
    if (task.pin !== code) {
      audit(task,partner,"delivery","Delivery OTP failed");
      if (++task.tries >= 5) {
        task.until = now + 60000;
        task.tries = 0;
        save(task);
        rejected("locked", "Invalid practice code: locked", 60);
      }
      save(task);
      rejected("wrong", "Invalid practice code", 5 - task.tries);
    }
    const result = await run({ ...task, action: "confirm", code, partner });
    return result.receipts.at(-1);
  });
  queue = job.catch(() => {});
  return job;
}

async function run({
  invoice,
  operator,
  managerId,
  vendorId,
  amount,
  action,
  code,
  partner,
  ticket,
  drop,
  shipment,
  origin,
}) {
  if (!Number.isSafeInteger(amount) || amount < 1) throw Error("Invalid amount");
  const owner = await network();
  const rpc = owner.provider;
  try {
    const c = await instance(rpc, action === "lock");
    const key = invoiceKey(invoice);
    const user = "checkout/manager/" + managerId;
    const actor = account(user).address;
    const vendor = account("checkout/vendor/" + vendorId).address;
    const value = BigInt(amount);
    const snapshot = async () => {
      const { receipts, available } = await history(c, key, actor);
      const record = c && (await c.records(key));
      const status = Number(record?.status ?? 0);
      if (
        status &&
        (record.manager !== actor || record.vendor !== vendor || record.amount !== value)
      )
        throw Error("Invoice changed");
      const state =
        status === 1 && record.delivered
          ? "delivered"
          : ["ready", "locked", "disputed", "released", "refunded"][status];
      const assignment = dispatches.get(receipts[0]?.hash);
      const practice =
        state === "locked" && assignment?.collected && assignment.approved ? assignment.pin : "";
      return {
        state,
        practice,
        amount,
        available: Number(available),
        held: [1, 2].includes(status) ? amount : 0,
        earned: Number(await rpc.getBalance(vendor)),
        receipts,
        contract: c?.target ?? "",
        actor,
        vendor,
      };
    };
    const before = await snapshot();
    if (action === "view") return before;
    if (!c) throw Error("No test deposit");
    const { state } = before;
    const deposit = before.receipts[0]?.hash;
    if (action === "dispatch") {
      if (
        !drop ||
        !Number.isFinite(drop.latitude) ||
        Math.abs(drop.latitude) > 90 ||
        !Number.isFinite(drop.longitude) ||
        Math.abs(drop.longitude) > 180
      )
        throw Error("Drop pin required");
      if (state !== "locked") throw Error("Invalid transition");
      if (!dispatches.has(deposit)) {
        const fee = Math.round(Number(((shipment?.fee ?? 0) * 100).toFixed(6)));
        if (!Number.isSafeInteger(fee) || fee < 0 || fee > amount)
          throw Error("Invalid delivery fee");
        dispatches.set(deposit, {
          fee,
          deposit,
          stage: "search",
          events: [
            ...([...records.values()].find((t) => !t.archived && t.deposit === deposit)?.events ?? [
              {
                stage: "locked",
                at: Number((await c.records(key)).fundedAt) * 1000,
                hash: deposit,
              },
            ]),
            { stage: "search", at: Date.now(), hash: "" },
          ],
          invoice,
          managerId,
          vendorId,
          amount,
          drop,
          expires: 0,
          trackingId: randomBytes(8).toString("hex"),
          shipment: shipment ?? {
            items: "",
            vendor: "",
            fee: 0,
            pickup: "",
            destination: "",
            recipient: "",
          },
          origin,
          priorityPartner: null,
          turnEnd: 0,
          declined: new Set(),
          collected: false,
          partner: "",
          rider: "",
          pickup: "",
          ticket: randomBytes(8).toString("hex"),
          pin: "",
          tries: 0,
          until: 0,
        });
        save(dispatches.get(deposit));
          audit(dispatches.get(deposit),operator || vendorId,"vendor","Delivery broadcast");
      }
      return { ticket: dispatches.get(deposit).ticket };
    }
    if (
      action === "confirm" &&
      (!partner ||
        !ticket ||
        !before.practice ||
        dispatches.get(deposit)?.ticket !== ticket ||
        dispatches.get(deposit)?.partner !== partner ||
        !dispatches.get(deposit)?.collected ||
        !dispatches.get(deposit)?.approved)
    )
      throw Error("Invalid transition");
    const method = {
      lock: "deposit",
      confirm: "confirmWithFee",
      release: "release",
      dispute: "dispute",
    }[action];
    if (
      !{
        ready: ["lock"],
        locked: ["confirm", "dispute"],
        delivered: ["release", "dispute"],
        disputed: [],
      }[state]?.includes(action)
    )
      throw Error("Invalid transition");
    if (action === "lock" && amount > before.available) throw Error("Insufficient test balance");
    if (action === "confirm" && code !== before.practice) throw Error("Invalid practice code");
    const [height, prev] = await c.checkpoint();
    const number = height + 1n;
    const hash = sha([number, prev, key, method, action === "lock" ? value : 0n].join("|"));
    const link = [number, prev, hash];
    let tx;
    if (action === "confirm")
      tx = await c.confirmWithFee(key, walletFor(partner), dispatches.get(deposit).fee, link);
    else {
      const signer = await manager(c.runner, user);
      tx =
        action === "lock"
          ? await authorized(c, signer, "deposit", [key, vendor, link], value)
          : await authorized(c, signer, method, [key, link]);
    }
    const receipt = await tx.wait();
    const after = await snapshot();
    if (receipt.status !== 1 || after.receipts.at(-1)?.hash !== tx.hash)
      throw Error("Receipt not confirmed");
    const task = [...records.values()].find((t) => !t.archived && t.deposit === deposit);
    if (task) mark(task, after.state, tx.hash);
    audit(task || {invoice},action==="confirm"?partner:(operator || managerId),action==="confirm"?"delivery":"manager",
      {lock:"Escrow locked",confirm:"Delivery OTP verified and delivery confirmed",release:"Escrow released",dispute:"Payment disputed"}[action],tx.hash,key);
    return after;
  } finally {
    rpc.destroy();
  }
}

// Serial access also protects the shared ledger tip during a vote and final payout.
export function review(slot, decision, reviewer) {
  const job = queue.then(async () => {
    if (slot !== null && ![0, 1, 2].includes(slot)) throw Error("Unknown reviewer");
    const rpc = (await network()).provider;
    try {
      const c = await instance(rpc, false);
      if (!c) return [];
      const signer = slot === null ? null : await rpc.getSigner(12 + slot);
      if (decision) {
        if (!signer || typeof decision.toVendor !== "boolean") throw Error("Review denied");
        const { key, toVendor } = decision;
        if ((await c.records(key)).status !== 2n) throw Error("No dispute");
        if ((await c.votes(key, toVendor)) < 2n)
          {
            const vote = await (await c.connect(signer).vote(key, toVendor)).wait();
            audit(null,reviewer || "slot-"+slot,"admin",toVendor?"Release vote":"Refund vote",vote.hash,key);
          }
        if ((await c.votes(key, toVendor)) >= 2n) {
          const [height, prev] = await c.checkpoint();
          const link = [height + 1n, prev, sha([height + 1n, prev, key, "resolve", 0n].join("|"))];
          const paid = await (await c.resolve(key, toVendor, link)).wait();
          const task = [...records.values()].find(
            (t) => !t.archived && invoiceKey(t.invoice) === key,
          );
          if (task) mark(task, toVendor ? "released" : "refunded", paid.hash);
          audit(task,reviewer || "slot-"+slot,"admin",toVendor?"Dispute resolved · released":"Dispute resolved · refunded",paid.hash,key);
        }
      }
      const { events } = await history(c, null, null);
      const cases = [];
      for (const [key, receipts] of events) {
        const r = await c.records(key);
        cases.push({
          key,
          receipts,
          delivered: r.delivered,
          disputed: r.status === 2n,
          refund: Number(await c.votes(key, false)),
          release: Number(await c.votes(key, true)),
          voted: signer ? Number(await c.ballot(key, signer.address)) : 0,
        });
      }
      return cases;
    } finally {
      rpc.destroy();
    }
  });
  queue = job.catch(() => {});
  return job;
}

// Wallet reads share the checkout queue so a release cannot split a snapshot.
export function walletAccount(uid, role, invoices = []) {
  const job = queue.then(async () => {
    if (!uid || !["manager","vendor","delivery"].includes(role)) throw Error("Invalid wallet");
    const address = role === "delivery" ? walletFor(uid) : account("checkout/"+role+"/"+uid).address;
    const rpc = (await network()).provider;
    try {
      const c = await instance(rpc,false);
      const {events,available} = await history(c,null,role==="manager"?address:null);
      const labels = new Map(invoices.map(id=>[invoiceKey(id),id]));
      for(const t of records.values())if(!t.archived)labels.set(invoiceKey(t.invoice),t.invoice);
      const entries=[];
      let held=0,paid=0,refunded=0;
      for(const [key,receipts] of events){
        const rec=await c.records(key);
        if(role==="delivery" ? await c.rider(key)!==address : rec[role]!==address)continue;
        const fee=Number(await c.charge(key));
        const amount=role==="delivery"?fee:Number(rec.amount)-(role==="vendor"?fee:0);
        const status=Number(rec.status);
        const state=status===1&&rec.delivered?"delivered":["ready","locked","disputed","released","refunded"][status];
        if(status===3)paid+=amount;
        else if(status===4)refunded+=amount;
        else held+=amount;
        entries.push({invoice:labels.get(key)||"",key,state,amount,receipts:role==="delivery"?receipts.filter(x=>x.action!=="deposit"):receipts});
      }
      const balance=role==="manager"?Number(available):Number(await rpc.getBalance(address));
      return {address,role,balance,held,paid,refunded,entries:entries.reverse()};
    } finally {rpc.destroy()}
  });
  queue=job.catch(()=>{});
  return job;
}
