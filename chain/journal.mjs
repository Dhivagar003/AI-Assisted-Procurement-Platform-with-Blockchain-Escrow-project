import { createHash } from "node:crypto";
const digest = (text) => createHash("sha256").update(text).digest("hex");
const zero = "0".repeat(64);
export function initJournal(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS audit_events(seq INTEGER PRIMARY KEY, body TEXT NOT NULL, prev TEXT NOT NULL, hash TEXT NOT NULL);
  CREATE TRIGGER IF NOT EXISTS immutable_update BEFORE UPDATE ON audit_events BEGIN SELECT RAISE(ABORT,'Append only'); END;
  CREATE TRIGGER IF NOT EXISTS immutable_delete BEFORE DELETE ON audit_events BEGIN SELECT RAISE(ABORT,'Append only'); END;`);
}
export function append(db, session, task, actor, role, action, evidence = "", key = "") {
  if (!db) return;
  db.exec("BEGIN IMMEDIATE");
  try {
    const last = db.prepare("SELECT seq,hash FROM audit_events ORDER BY seq DESC LIMIT 1").get();
    const seq = (last?.seq || 0) + 1,
      prev = last?.hash || zero;
    // Never serialize the whole task. It contains one-time secrets, GPS and photos.
    const body = JSON.stringify({
      at: new Date().toISOString(),
      session,
      invoice: task?.invoice || "",
      tracking: task?.trackingId || task?.ticket || "",
      actor,
      role,
      action,
      evidence,
      key,
    });
    db.prepare("INSERT INTO audit_events VALUES(?,?,?,?)").run(
      seq,
      body,
      prev,
      digest(JSON.stringify([seq, prev, body])),
    );
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function readJournal(db) {
  const rows = [],
    refs = new Map(),
    keys = new Map();
  let prev = zero;
  for (const r of db.prepare("SELECT * FROM audit_events ORDER BY seq").iterate()) {
    if (
      r.seq !== rows.length + 1 ||
      r.prev !== prev ||
      digest(JSON.stringify([r.seq, prev, r.body])) !== r.hash
    )
      throw Error("Local audit integrity failed at " + r.seq);
    const e = JSON.parse(r.body);
    if (e.key && e.invoice) keys.set(e.session + e.key, e.invoice);
    if (e.tracking) refs.set(e.session + e.invoice, e.tracking);
    rows.push({ ...e, seq: r.seq, hash: r.hash, prev });
    prev = r.hash;
  }
  for (const e of rows) {
    e.invoice ||= keys.get(e.session + e.key) || "";
    e.tracking ||= refs.get(e.session + e.invoice) || "";
  }
  return rows;
}
