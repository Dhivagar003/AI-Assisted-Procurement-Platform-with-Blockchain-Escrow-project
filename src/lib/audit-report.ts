export type AuditRow = {
  source: string;
  seq: number;
  at: string;
  actor: string;
  role: string;
  action: string;
  invoice: string;
  tracking: string;
  evidence: string;
  hash: string;
  prev: string;
  alert: string;
};
export type Filters = {
  q: string;
  role: string;
  action: string;
  from: string;
  to: string;
  alerts: boolean;
};
export const pageSize = 50;
export function flagRows(rows: AuditRow[]) {
  const recent = new Map<string, number[]>();
  for (const r of rows) {
    if (
      /payment failed|refund failed|payment disputed|escrow disputed|raised a payment dispute|QR or proof rejected/i.test(
        r.action,
      )
    )
      r.alert = "Review required";
    if (!/OTP failed|Partner reassignment requested/i.test(r.action)) continue;
    const key = [r.source, r.invoice, r.tracking, r.action, r.actor].join("|");
    const time = Date.parse(r.at);
    const attempts = (recent.get(key) || []).filter((t) => time - t <= 600000);
    attempts.push(time);
    recent.set(key, attempts);
    if (attempts.length >= 3) r.alert = "3 or more attempts in 10 minutes";
  }
}
export function filterAudit(rows: AuditRow[], f: Filters, page: number, all = false) {
  const q = f.q.trim().toLowerCase();
  const matches = rows.filter((r) => {
    const day = r.at.slice(0, 10);
    return (
      (!f.alerts || r.alert) &&
      (!f.from || day >= f.from) &&
      (!f.to || day <= f.to) &&
      (!f.role || r.role === f.role) &&
      (!f.action || r.action === f.action) &&
      (!q ||
        [
          r.action,
          r.source,
          r.actor,
          r.hash,
          r.evidence,
          r.invoice,
          "INV-" + r.invoice.slice(0, 6),
          r.tracking,
        ]
          .join(" ")
          .toLowerCase()
          .includes(q))
    );
  });
  return {
    total: matches.length,
    rows: all ? matches : matches.slice(page * pageSize, (page + 1) * pageSize),
  };
}
export function csvReport(rows: AuditRow[]) {
  const keys: (keyof AuditRow)[] = [
    "source",
    "seq",
    "at",
    "actor",
    "role",
    "action",
    "invoice",
    "tracking",
    "evidence",
    "hash",
    "prev",
    "alert",
  ];
  return [
    keys.join(","),
    ...rows.map((r) =>
      keys
        .map((k) => {
          const value = String(r[k]);
          return '"' + (/^[\s]*[=+@-]/.test(value) ? "'" : "") + value.replaceAll('"', '""') + '"';
        })
        .join(","),
    ),
  ].join("\r\n");
}
