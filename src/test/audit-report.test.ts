// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { csvReport, filterAudit, flagRows, type AuditRow } from "@/lib/audit-report";
import { makePdf } from "@/lib/audit-pdf";
const base: AuditRow = {
  actor: "rider",
  role: "delivery",
  tracking: "SV-99",
  invoice: "abc123456",
  action: "Pickup OTP failed",
  at: "2026-01-01T01:02:00Z",
  source: "Hardhat",
  seq: 1,
  hash: "a".repeat(64),
  prev: "0".repeat(64),
  evidence: "",
  alert: "",
};
const f = { alerts: false, role: "", action: "", from: "", to: "", q: "" };
it("paginates beyond 1000 entries and searches invoice aliases, tracking, role and UTC day", () => {
  const rows = Array.from({ length: 1002 }, (_, seq) => ({ ...base, seq }));
  expect(filterAudit(rows, f, 20).rows.map((r) => r.seq)).toEqual([1000, 1001]);
  for (const q of ["sv-99", "INV-ABC123", "abc123456"])
    expect(
      filterAudit(
        rows,
        { ...f, q, role: "delivery", from: "2026-01-01", to: "2026-01-01" },
        0,
        true,
      ).rows.length,
    ).toBe(1002);
  for (const patch of [{ role: "vendor" }, { to: "2025-12-31" }, { action: "Offer accepted" }])
    expect(filterAudit(rows, { ...f, ...patch }, 0).total).toBe(0);
});
it("separates attempts by actor and time and flags failed payments", () => {
  const rows = [
    { ...base },
    { ...base },
    { ...base, actor: "other" },
    { ...base },
    { ...base, at: "2026-01-02T00:00:00Z" },
    { ...base, action: "Payment failed" },
  ];
  flagRows(rows);
  expect(rows.map((r) => !!r.alert)).toEqual([false, false, false, true, false, true]);
});
it("escapes CSV formulas and generates multi-page PDF", () => {
  expect(csvReport([{ ...base, actor: "=1+1" }])).toContain("'=1+1");
  const doc = makePdf(Array(100).fill(base));
  expect(doc.getNumberOfPages()).toBeGreaterThan(1);
  expect(doc.output().startsWith("%PDF")).toBe(true);
});
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => ({
      select: () => ({
        in: (_: string, ids: string[]) => ({
          data: ids.map((id) => ({ id, user_id: id, username: "VendorName", role: "vendor" })),
        }),
      }),
    }),
  },
}));
it("attributes cloud actions to the actual actor and redacts private details for auditors", async () => {
  const { report } = await import("@/lib/api/report.server");
  const id = "badbfbf5-002c-40ba-990f-cba09fdada01";
  const cloud = [
    {
      seq: 1,
      who_id: id,
      at_iso: base.at,
      action: "Sent an invoice",
      detail: "private info",
      hash: base.hash,
      prev_hash: base.prev,
    },
  ];
  const admin = await report(cloud, true, false);
  expect(admin.rows[0]?.actor).toContain("VendorName");
  expect(admin.rows[0]?.role).toBe("vendor");
  const audit = await report(cloud, false, false);
  expect(audit.rows[0]?.actor).toMatch(/^acct-/);
  expect(JSON.stringify(audit)).not.toMatch(/VendorName|private info|badbfbf5/);
});
