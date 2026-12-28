import { createRequire } from "node:module";
import { resolve } from "node:path";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { flagRows, type AuditRow } from "../audit-report";
import { sha256Hex } from "../crypto";
type Cloud = {
  seq: number;
  who_id: string;
  action: string;
  detail: string;
  hash: string;
  prev_hash: string;
  at_iso: string;
};
type Local = Omit<AuditRow, "source" | "alert">;
export async function report(cloud: Cloud[], admin: boolean, local: boolean) {
  const people = new Map<string, { role: string; name: string }>();
  const rows: AuditRow[] = cloud.map((r) => {
    let ref: Record<string, unknown> = {};
    if (r.detail.startsWith("SV-AUDIT ")) {
      try {
        const obj = JSON.parse(r.detail.slice(9));
        if (obj && typeof obj === "object") ref = obj;
      } catch {}
    }
    const field = (k: string, re: RegExp) =>
      typeof ref[k] === "string" && re.test(ref[k]) ? ref[k] : "";
    return {
      source: "Cloud",
      seq: r.seq,
      actor: r.who_id,
      at: new Date(r.at_iso).toISOString(),
      role: field("role", /^(admin|delivery|manager|vendor|auditor|system)$/),
      invoice: field("invoice", /^[a-f0-9-]{36}$/),
      tracking: field("tracking", /^[a-z0-9_-]{1,64}$/i),
      action: r.action,
      hash: r.hash,
      prev: r.prev_hash,
      evidence: field("proof", /^[a-f0-9]{64}$/),
      alert: "",
    };
  });
  let localError = false;
  if (local) {
    try {
      const path = resolve(process.cwd(), "chain", "trips.mjs");
      const journal = createRequire(path)(path) as { auditRows: () => Local[] };
      for (const {
        seq,
        at,
        actor,
        role,
        invoice,
        tracking,
        action,
        hash,
        prev,
        evidence,
      } of journal.auditRows())
        rows.push({
          source: "Hardhat",
          seq,
          at,
          actor,
          role,
          invoice,
          tracking,
          action,
          hash,
          prev,
          evidence,
          alert: "",
        });
    } catch {
      localError = true;
    }
  }
  const ids = [...new Set(rows.map((r) => r.actor))].filter((id) =>
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id),
  );
  for (let i = 0; i < ids.length; i += 80) {
    const part = ids.slice(i, i + 80);
    const roles = await supabaseAdmin.from("user_roles").select("user_id,role").in("user_id", part);
    if (roles.error) throw Error("Role lookup failed");
    for (const x of roles.data) people.set(x.user_id, { role: x.role, name: x.user_id });
    if (admin) {
      const profiles = await supabaseAdmin.from("profiles").select("id,username").in("id", part);
      if (profiles.error) throw Error("Actor lookup failed");
      for (const x of profiles.data)
        people.set(x.id, {
          role: people.get(x.id)?.role || "unknown",
          name: x.username + " · " + x.id,
        });
    }
  }
  const refs = new Map<string, string>();
  for (const r of rows) if (r.tracking && r.invoice) refs.set(r.source + r.invoice, r.tracking);
  const aliases = new Map<string, string>();
  for (const r of rows) {
    r.tracking ||= refs.get(r.source + r.invoice) || "";
    const person = people.get(r.actor);
    r.role ||= person?.role || (r.actor === "system" ? "system" : "unknown");
    if (!aliases.has(r.actor)) {
      const name = admin ? person?.name || (ids.includes(r.actor) ? r.actor : "") : "";
      aliases.set(
        r.actor,
        name || "acct-" + (await sha256Hex("pseudonym|" + r.actor)).slice(0, 10),
      );
    }
    r.actor = aliases.get(r.actor)!;
  }
  rows.sort((a, b) => a.at.localeCompare(b.at) || a.seq - b.seq);
  flagRows(rows);
  return { rows: rows.reverse(), localError };
}
