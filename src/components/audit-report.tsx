import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { auditReportFn } from "@/lib/api/insights.functions";
import { getUser } from "@/lib/local/auth";
import { useT } from "@/lib/i18n";
import { csvReport, pageSize, type Filters } from "@/lib/audit-report";
import { download } from "./security/security-centre";
import { verifyAuditChain } from "@/services/security-service";
import { toast } from "sonner";

const empty: Filters = { q: "", role: "", action: "", from: "", to: "", alerts: false };
export function AuditReport() {
  const { t } = useT();
  const [filters, set] = useState(empty);
  const [page, go] = useState(0);
  const [busy, work] = useState(false);
  const [verified, show] = useState("");
  const user = getUser();
  const fetchRows = (all: boolean) => auditReportFn({ data: { ...filters, page, all } });
  const list = useQuery({
    queryKey: ["system-audit", user?.id, user?.role, filters, page],
    queryFn: () => fetchRows(false),
    refetchInterval: 30000,
    retry: 1,
  });
  const data = list.data;
  const update = (patch: Partial<Filters>) => {
    set({ ...filters, ...patch });
    go(0);
  };
  async function run(task: string) {
    work(true);
    try {
      if (task === "verify") {
        show("");
        const result = await verifyAuditChain(() => {});
        if (result.status !== "success") throw Error();
        const r = result.data;
        show(r.ok ? t("audit.ok") + " · " + r.count : t("audit.broken") + " #" + r.broken_at);
        await list.refetch();
      } else {
        const report = await fetchRows(true);
        if (report.localError) throw Error();
        if (task === "csv") download("audit.csv", csvReport(report.rows), "text/csv");
        else {
          const { savePdf } = await import("@/lib/audit-pdf");
          savePdf(report.rows);
        }
      }
    } catch {
      toast.error(t("audit.error"));
    } finally {
      work(false);
    }
  }
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-display text-lg font-semibold">{t("audit.title")}</h2>
        {["verify", "csv", "pdf"].map((task) => (
          <Button
            key={task}
            size="sm"
            variant="outline"
            disabled={
              busy || list.isError || (task !== "verify" && (!data?.total || data.localError))
            }
            onClick={() => void run(task)}
          >
            {t("audit." + task)}
          </Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {t("audit.note")} {data?.local && !data.localError && t("audit.local")}
      </p>
      {verified && <p role="status">{verified}</p>}
      {data?.localError && (
        <p role="alert" className="text-destructive">
          {t("audit.localError")}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <input
          className="input-premium sm:col-span-2"
          maxLength={160}
          aria-label={t("audit.search")}
          placeholder={t("audit.search")}
          value={filters.q}
          onChange={(e) => update({ q: e.target.value })}
        />
        {(["role", "action"] as const).map((k) => (
          <select
            key={k}
            aria-label={t("audit." + k)}
            className="input-premium min-w-0"
            value={filters[k]}
            onChange={(e) => update({ [k]: e.target.value })}
          >
            <option value="">{t("audit." + k)}</option>
            {(data?.[k === "role" ? "roles" : "actions"] || [filters[k]])
              .filter(Boolean)
              .map((x) => (
                <option key={x}>{x}</option>
              ))}
          </select>
        ))}
        {(["from", "to"] as const).map((k) => (
          <label key={k} className="text-xs">
            {t("audit." + k)}
            <input
              type="date"
              className="input-premium"
              value={filters[k]}
              onChange={(e) => update({ [k]: e.target.value })}
            />
          </label>
        ))}
        <Button
          className="self-end"
          variant={filters.alerts ? "default" : "outline"}
          aria-pressed={filters.alerts}
          onClick={() => update({ alerts: !filters.alerts })}
        >
          {t("audit.alerts")} ({data?.alerts ?? 0})
        </Button>
        <Button className="self-end" variant="ghost" onClick={() => update(empty)}>
          {t("audit.reset")}
        </Button>
      </div>
      {list.isError ? (
        <Button onClick={() => void list.refetch()}>{t("audit.retry")}</Button>
      ) : !data ? (
        <p>{t("audit.loading")}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="mr-auto">
              {data.total} {t("audit.results")} · {page + 1} /{" "}
              {Math.max(1, Math.ceil(data.total / pageSize))}
            </span>
            <Button size="sm" variant="outline" disabled={!page} onClick={() => go(page - 1)}>
              {t("audit.prev")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={(page + 1) * pageSize >= data.total}
              onClick={() => go(page + 1)}
            >
              {t("audit.next")}
            </Button>
          </div>
          <div className="divide-y divide-border">
            {data.rows.map((r) => (
              <details className="py-3 text-sm" key={r.source + r.seq}>
                <summary className="cursor-pointer">
                  <b>{r.action}</b>{" "}
                  <span className="text-xs text-muted-foreground">
                    {r.source} #{r.seq} · {new Date(r.at).toLocaleString("en-IN")} · {r.role} ·{" "}
                    {r.actor.split(" · ")[0]}
                  </span>
                  {r.invoice && (
                    <span className="mt-1 block font-mono text-xs">
                      INV-{r.invoice.slice(0, 6).toUpperCase()} {r.tracking && " · " + r.tracking}
                    </span>
                  )}
                  {r.alert && (
                    <span className="block text-sm font-medium text-destructive">{r.alert}</span>
                  )}
                </summary>
                <dl className="mt-2 grid gap-1 break-all rounded-md bg-muted p-3 font-mono text-xs">
                  {(["actor", "invoice", "tracking", "evidence", "hash", "prev"] as const).map(
                    (k) =>
                      r[k] && (
                        <div key={k}>
                          <dt className="font-bold">{t("audit.field." + k)}</dt>
                          <dd>{r[k]}</dd>
                        </div>
                      ),
                  )}
                </dl>
              </details>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
