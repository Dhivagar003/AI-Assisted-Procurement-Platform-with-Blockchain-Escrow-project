import { useQuery } from "@tanstack/react-query";
import { Copy, RefreshCw, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { walletAccountFn } from "@/lib/api/payment.functions";
import { getUser } from "@/lib/local/auth";
import { formatPaise } from "@/lib/money";
import { useT } from "@/lib/i18n";

export function MyWallet() {
  const { t } = useT();
  const user = getUser();
  const q = useQuery({
    queryKey: ["wallet-account", user?.role, user?.id],
    queryFn: () => walletAccountFn(),
    retry: false,
    refetchInterval: 30000,
  });
  const w = q.data;
  const manager = w?.role === "manager";
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t("wa.copied"));
    } catch {
      toast.error(t("wa.select"));
    }
  };
  return (
    <section className="mx-auto max-w-5xl space-y-5">
      <header className="flex items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 font-display text-2xl font-bold">
          <Wallet className="text-primary" />
          {t("wa.title")}
        </h1>
        <Button
          variant="outline"
          size="sm"
          disabled={q.isFetching}
          onClick={() => void q.refetch()}
        >
          <RefreshCw className={q.isFetching ? "animate-spin" : ""} />
          {t("wa.refresh")}
        </Button>
      </header>
      <p className="text-sm text-muted-foreground">{t("wa.test")}</p>
      {q.isPending ? (
        <p role="status">{t("wa.loading")}</p>
      ) : q.isError ? (
        <p role="alert">{t("wa.error")}</p>
      ) : !w ? (
        <p>{t("wa.off")}</p>
      ) : (
        <>
          <div className="rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/10 to-card p-5 sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <b className="capitalize">
                {w.role} · {t(manager ? "wa.limit" : "wa.balance")}
              </b>
              <span className="rounded-full border bg-card px-3 py-1">Hardhat · 31337</span>
            </div>
            <p className="my-4 text-3xl font-bold tabular-nums sm:text-4xl">
              {formatPaise(w.balance)}
            </p>
            <p className="text-xs text-muted-foreground">{t("wa.address")}</p>
            <div className="flex items-center gap-2">
              <code className="select-all break-all text-sm">{w.address}</code>
              <Button
                size="icon"
                variant="ghost"
                aria-label={t("wa.copy")}
                onClick={() => void copy(w.address)}
              >
                <Copy />
              </Button>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3 border-t pt-4">
              <div>
                <p className="text-xs text-muted-foreground">
                  {t(manager ? "wa.held" : "wa.pending")}
                </p>
                <b>{formatPaise(w.held)}</b>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">
                  {t(manager ? "wa.refund" : "wa.received")}
                </p>
                <b>{formatPaise(manager ? w.refunded : w.paid)}</b>
              </div>
            </div>
          </div>
          <h2 className="font-semibold">
            {t("wa.history")} ({w.entries.length})
          </h2>
          {!w.entries.length && (
            <p className="rounded-xl border p-6 text-sm text-muted-foreground">{t("wa.empty")}</p>
          )}
          {w.entries.map((row) => (
            <details key={row.key} className="rounded-xl border bg-card p-4">
              <summary className="cursor-pointer text-sm">
                <b>
                  {row.invoice
                    ? "INV-" + row.invoice.slice(0, 6).toUpperCase()
                    : row.key.slice(0, 14)}
                </b>{" "}
                · {t("wa." + row.state)}{" "}
                <strong className="float-right">{formatPaise(row.amount)}</strong>
              </summary>
              {row.receipts.map((tx) => (
                <div key={tx.hash} className="mt-3 border-t pt-3 text-xs">
                  <b>
                    {tx.action} · #{tx.block}
                  </b>
                  <code className="mt-1 block select-all break-all text-muted-foreground">
                    {tx.hash}
                  </code>
                </div>
              ))}
            </details>
          ))}
        </>
      )}
    </section>
  );
}
