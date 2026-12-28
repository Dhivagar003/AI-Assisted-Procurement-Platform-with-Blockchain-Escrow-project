import { jsPDF } from "jspdf";
import type { AuditRow } from "./audit-report";
export function makePdf(rows: AuditRow[]) {
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const time = new Date().toISOString();
  let y = 0;
  function header() {
    doc.setFont("helvetica", "bold").setFontSize(16).setTextColor(16, 75, 70);
    doc.text("Storeverse   /   Audit report", 15, 18);
    doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(65, 74, 87);
    doc.text(
      time + "     |     " + rows.length + " records     |     Page " + doc.getNumberOfPages(),
      15,
      25,
    );
    doc.text("Hardhat entries are local tests. Each source has a separate hash chain.", 15, 31);
    y = 42;
  }
  header();
  for (const r of rows) {
    doc.setFont("courier", "normal").setFontSize(8);
    const lines = [
      r.source + " #" + r.seq + "   " + r.at + "   " + r.action,
      r.role + "   " + r.actor,
      r.invoice && "Invoice   " + r.invoice,
      r.tracking && "Tracking  " + r.tracking,
      r.evidence && "Evidence  " + r.evidence,
      "Hash      " + r.hash,
      "Previous  " + r.prev,
      r.alert && "Alert     " + r.alert,
    ]
      .filter(Boolean)
      .flatMap((s) => doc.splitTextToSize(s, 178) as string[]);
    if (y + lines.length * 4 > 280) {
      doc.addPage();
      header();
    }
    doc.setFont("courier", "normal").setFontSize(8).text(lines, 15, y, { lineHeightFactor: 1.4 });
    y += lines.length * 4 + 2;
    doc.setDrawColor(200, 212, 212).line(15, y, 195, y);
    y += 6;
  }
  return doc;
}
export function savePdf(rows: AuditRow[]) {
  makePdf(rows).save("Storeverse-audit.pdf");
}
