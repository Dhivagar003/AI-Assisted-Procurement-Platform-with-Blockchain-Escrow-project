import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { check, sha, sync, invoiceKey } from "../chain/bridge.mjs";
import { network, deploy } from "../chain/network.mjs";
const secondRider = randomUUID();
const db = new PGlite();
after(() => db.close());
const sql = async (s, ...a) => (await db.query(s, a)).rows;
const val = async (s, ...a) => Object.values((await sql(s, ...a))[0])[0];
const rpc = (expr, ...a) => val("select public." + expr, ...a);
const [m, v, d, admin, other, auditor] = Array.from({ length: 6 }, () => randomUUID());
async function as(id, level = "aal2") {
  await db.exec("reset role");
  if (id) await db.exec(`set role authenticated;set app.uid='${id}';set app.level='${level}'`);
}
try {
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
create schema auth; create schema storage;
create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb,email_confirmed_at timestamptz,invited_at timestamptz,last_sign_in_at timestamptz);
create table auth.mfa_factors(user_id uuid,status text);
create function auth.uid() returns uuid language sql as $$select current_setting('app.uid',true)::uuid$$;
create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('aal',current_setting('app.level',true))$$;
grant usage on schema auth to authenticated,anon,service_role;
create publication supabase_realtime;
create table storage.objects(bucket_id text,name text);
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint);
create function storage.foldername(text) returns text[] language sql as $$select string_to_array($1,'/')$$;`);
  await db.exec(
    readFileSync(new URL("../database/storeverse_schema.sql", import.meta.url), "utf8"),
  );
  await db.exec(readFileSync(new URL("../database/delivery-update.sql", import.meta.url), "utf8"));
  await db.exec(
    readFileSync(new URL("../database/continuous-dispatch.sql", import.meta.url), "utf8"),
  );
  await db.exec(readFileSync(new URL("../database/operations.sql", import.meta.url), "utf8"));
  await db.exec(readFileSync(new URL("../database/audit-upgrade.sql", import.meta.url), "utf8"));
  for (const [id, role] of [
    [m, "manager"],
    [v, "vendor"],
    [d, "delivery"],
    [secondRider, "delivery"],
    [admin, "admin"],
    [other, "manager"],
    [auditor, "auditor"],
  ]) {
    await sql(
      "insert into auth.users(id,email,raw_user_meta_data) values ($1,$2,$3)",
      id,
      id + "@example.invalid",
      { role },
    );
    if (["admin", "auditor"].includes(role))
      await sql("update user_roles set role=$1 where user_id=$2", role, id);
  }
  await sql("insert into auth.mfa_factors values ($1,'verified')", m);
} catch (e) {
  console.error(e.message, e.where, e.position, e.query?.slice(+e.position - 60, +e.position + 80));
  process.exit(1);
}
test("Sealed bid window, duplicate prevention and verified reveal", async () => {
  await as(m);
  const r = await rpc("broadcast_request($1)", {
    title: "Sealed",
    sealed: { deadline: new Date(Date.now() + 3600000).toISOString() },
  });
  await as(v);
  const h = sha([r, v, "salt", "range", 12000].join("|"));
  await rpc("commit_sealed_quote($1,$2)", r, h);
  await assert.rejects(rpc("commit_sealed_quote($1,$2)", r, h), /already/);
  const reveal = () => rpc("reveal_sealed_quote($1,$2,$3,$4)", r, "range", 120, "salt");
  assert.equal(await reveal(), "not_open");
  await as();
  await sql(
    "update requests set sealed=jsonb_build_object('deadline',now()-interval '1 minute') where id=$1",
    r,
  );
  await as(v);
  assert.equal(await reveal(), "verified");
  assert.equal(await reveal(), "duplicate");
});
async function buy() {
  await as(m);
  const r = await rpc("broadcast_request($1)", { title: "Mandrel", latitude: 13, longitude: 80 });
  await as(v);
  await rpc("respond_to_request($1)", { request_id: r, status: "accepted" });
  await as(m);
  await rpc("select_vendor($1,$2)", r, v);
  await as(v);
  const salt = r.replaceAll("-", "");
  const issue = (commitment) =>
    rpc("issue_invoice($1)", {
      p_request_id: r,
      lines: [{ name: "Mandrel", quantity: 2, unit_price: 9000 }],
      gst_percent: 15,
      delivery_charge: 100,
      price_commitment: commitment,
      price_salt: salt,
    });
  await assert.rejects(issue(sha(r)), /commitment/);
  const i = await issue(sha([r, v, salt, 2080000].join("|")));
  await as(other);
  assert.equal(await val("select count(*)::int from invoices where id=$1", i), 0);
  await as(m, "aal1");
  const pay = () => rpc("start_invoice_payment($1,'upi_manual')", i);
  await assert.rejects(pay(), /verification|factor|verify|sign|authenticator/i);
  await as(m);
  await rpc("require_aal2()");
  const p = await pay();
  assert.equal(p.amount_paise, 2080000);
  await rpc("submit_upi_reference($1,$2)", p.payment_id, "TEST" + r.slice(0, 8));
  const approve = () => rpc("admin_verify_upi_payment($1,true)", p.payment_id);
  await assert.rejects(approve(), /support/);
  await as(admin);
  await approve();
  await assert.rejects(approve(), /waiting/);
  await as(m);
  assert.equal(await val("select status from invoices where id=$1", i), "approved");
  await assert.rejects(rpc("release_escrow($1)", i), /delivery code/);
  return i;
}
test("Demo rider can go online without documents or a location and stays unverified", async () => {
  await as(d);
  await rpc("update_partner_status($1)", { vehicle: "Bike", online: true });
  await as(v);
  const [rider] = await sql(
    "select vehicle,online,latitude,longitude,partner_approved from directory() where id=$1",
    d,
  );
  assert.deepEqual(rider, {
    vehicle: "Bike",
    online: true,
    latitude: null,
    longitude: null,
    partner_approved: false,
  });
});
const outcomes = [];
test("Request to simulated UPI approval, role checks, location and release", async () => {
  const i = await buy();
  await as(v);
  const j = await rpc("create_delivery_job($1)", {
    invoice_id: i,
    pickup_address: "Store A",
    drop_address: "Store B",
    fee: 100,
  });
  await as(other);
  await assert.rejects(rpc("dispatch_tick($1)", j));
  await as(v);
  await rpc("dispatch_tick($1)", j);
  await as();
  assert.equal(await val("select count(*)::int from job_offers where job_id=$1", j), 0);
  await sql(
    "update profiles set partner_approved=true,online=true where id in ($1,$2)",
    d,
    secondRider,
  );
  await as(d);
  await assert.rejects(rpc("dispatch_worker()"));
  await rpc("push_register($1,true)", { token: "mock" });
  await as();
  await rpc("dispatch_worker()");
  assert.equal(await val("select count(*)::int from push_tasks"), 1);
  await as(d);
  await rpc("dispatch_tick()");
  await as();
  assert.equal(await val("select count(*)::int from job_offers where job_id=$1", j), 2);
  await as();
  await sql("update job_offers set sent_at=now()-interval '2 days' where job_id=$1", j);
  await as(d);
  await db.exec("begin");
  await rpc("respond_to_job($1,'accept')", j);
  await as();
  assert.equal(
    await val("select status from job_offers where job_id=$1 and partner_id=$2", j, secondRider),
    "closed",
  );
  await as(d);
  await rpc("return_trip($1)", j);
  await as();
  assert.equal(
    await val("select status from job_offers where job_id=$1 and partner_id=$2", j, secondRider),
    "pending",
  );
  await as();
  assert.equal(await val("select count(*)::int from job_codes where job_id=$1", j), 0);
  assert.equal(await val("select status from delivery_jobs where id=$1", j), "open");
  await db.exec("rollback");
  await as(d);
  await rpc("respond_to_job($1,'accept')", j);
  await as(v);
  assert.equal(await val("select partner_id from delivery_jobs where id=$1", j), d);
  await as();
  const code = await val("select code from job_codes where job_id=$1 and kind='delivery'", j);
  const pickup = await val("select code from job_codes where job_id=$1 and kind='pickup'", j);
  await as(d);
  assert.equal(await rpc("track_assigned($1,13,80,now()-interval '3 minutes')", j), true);
  const advance = () => rpc("advance_job($1)", j);
  await advance();
  await assert.rejects(rpc("confirm_job_code($1,'delivery',$2)", j, code), /not due/);
  assert.equal(await rpc("confirm_job_code($1,'pickup',$2)", j, pickup), "ok");
  await assert.rejects(rpc("return_trip($1)", j));
  await rpc("set_job_photo($1,'pickup',$2)", j, j + "/pickup.jpg");
  await advance();
  await advance();
  await advance();
  const confirm = (pin = code) => rpc("confirm_job_code($1,'delivery',$2)", j, pin);
  assert.equal(await confirm(), "no_location");
  for (const latitude of [14, 13]) {
    await rpc("update_partner_status($1)", { latitude, longitude: 80 });
    if (latitude === 14) assert.equal(await confirm(), "too_far");
  }
  assert.equal(await confirm("bad"), "wrong_code");
  assert.equal(await confirm(), "ok");
  await assert.rejects(confirm(), /already/);
  await rpc("set_job_photo($1,'drop',$2)", j, j + "/drop.jpg");
  await advance();
  assert.equal(await rpc("track_assigned($1,13,80,now())", j), false);
  await as(m);
  await rpc("release_escrow($1)", i);
  assert.equal(await val("select state from escrow where invoice_id=$1", i), "released");
  await assert.rejects(rpc("release_escrow($1)", i));
  await as();
  const plans = await sql(
    readFileSync(new URL("../ops/settlement-plan.sql", import.meta.url), "utf8"),
  );
  assert.equal(Number(plans[0].total), 2080000);
  assert.equal(Number(plans[0].fee), 10000);
  assert.equal(plans[0].partner_id, d);
  const { plan } = await import("../ops/settlements.mjs");
  assert.deepEqual(
    plan(plans[0]).map((x) => x.paise),
    [2070000, 10000],
  );
  outcomes.push([i, 3n]);
});
test("Undelivered dispute waits 24 hours and schedules refund once", async () => {
  const i = await buy();
  await rpc("dispute_escrow($1,$2)", i, "Order never delivered");
  assert.equal(await rpc("settle_due_disputes()"), 0);
  await as();
  await sql("update escrow set disputed_at=now()-interval '25 hours' where invoice_id=$1", i);
  await as(m);
  assert.equal(await rpc("settle_due_disputes()"), 1);
  assert.equal(await rpc("settle_due_disputes()"), 0);
  assert.equal(await val("select refund_status from payments where invoice_id=$1", i), "pending");
  outcomes.push([i, 4n]);
});
test("SQL ledger integrity, Hardhat reconciliation and restart replay", async () => {
  await as();
  assert.equal(outcomes.length, 2);
  const rows = await sql("select * from ledger_blocks order by number");
  check(rows);
  const one = async (t, col, id, fields) => {
    const [row] = await sql("select " + fields + " from " + t + " where " + col + "=$1", id);
    if (row.amount_paise) row.amount_paise = Number(row.amount_paise);
    return row;
  };
  const owner = await network();
  try {
    const c = await deploy(owner);
    assert.equal(await sync(c, rows, one), rows.length);
    for (const [invoice, state] of outcomes)
      assert.equal((await c.records(invoiceKey(invoice))).status, state);
    assert.equal(await sync(c, rows, one), 0);
  } finally {
    owner.provider.destroy();
  }
});

test("Audit upgrade keeps linked payment and handover events and intact hashes",async()=>{
 await as();
 const entries=await sql("select action,detail from audit_log where detail like 'SV-AUDIT %'");
 for(const name of ["Invoice pending","Escrow released","Escrow disputed","Offer accepted","Pickup OTP verified","Delivery OTP verified"])
   assert.ok(entries.some(e=>e.action===name),name);
 for(const e of entries)assert.ok(JSON.parse(e.detail.slice(9)).invoice);
 assert.equal(await rpc('verify_audit_chain()'),null);
});
