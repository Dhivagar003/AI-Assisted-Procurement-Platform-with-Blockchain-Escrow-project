import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("restart restores active trip, excludes location and archives after a node reset", () => {
  const home = mkdtempSync(join(tmpdir(), "trip-"));
  const run = (code) =>
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
 import {load,active,records,board,mark} from './trips.mjs';
 import assert from 'node:assert/strict';
 ${code}`,
      ],
      {
        cwd: new URL(".", import.meta.url),
        env: { ...process.env, HOME: home, USERPROFILE: home, STOREVERSE_VERIFY: "0" },
      },
    );
  try {
    run(
      `load('one');mark({deposit:'dep',ticket:'test',shipment:{items:'Mill'},declined:new Set(['x']),events:[],managerId:'m',vendorId:'v',partner:'p',position:{latitude:13},expires:Date.now()+600000},'assigned');`,
    );
    run(`load('one');const t=active.get('dep');assert.ok(t.declined.has('x'));assert.equal(t.position,undefined);
 assert.equal(board('p','delivery')[0].ticket,'test');t.expires=1;board('v','vendor');assert.equal(t.stage,'assigned');board('p','delivery',{action:'reassign',ticket:'test'});assert.equal(t.stage,'search');
 assert.ok(t.declined.has('p'));board('v','vendor',{action:'cancel',ticket:t.ticket});assert.equal(active.size,0);`);
    run(
      `load('two');assert.equal(active.size,0);const row=board('m','manager')[0];assert.equal(row.archived,true);assert.equal(row.stage,'cancelled');`,
    );
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("Journal rejects updates and detects modified event data",async()=>{
 const {DatabaseSync}=await import("node:sqlite");
 const {initJournal,append,readJournal}=await import("./journal.mjs");
 const db=new DatabaseSync(":memory:");
 initJournal(db);
 append(db,"s",{invoice:"i"},"m","manager","Escrow locked");
 assert.equal(readJournal(db).length,1);
 assert.throws(()=>db.exec("delete from audit_events"),/Append only/);
 db.exec("drop trigger immutable_update; update audit_events set body='{}'");
 assert.throws(()=>readJournal(db),/integrity failed/);
 db.close();
});
