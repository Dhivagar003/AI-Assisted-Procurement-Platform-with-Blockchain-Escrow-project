import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bell, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n";
import { formatPaise } from "@/lib/money";

const api = () => import("@/lib/api/payment.functions");
function local() {
  return (
    import.meta.env.DEV &&
    typeof window !== "undefined" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)
  );
}
function useWallet(uid: string, poll = false) {
  return useQuery({
    queryKey: ["test-wallet", uid],
    enabled: poll && !!uid && local(),
    queryFn: async () => (await api()).testWalletFn(),
    refetchInterval: 5000,
    refetchIntervalInBackground: true,
    retry: false,
    gcTime: 0,
    staleTime: 2000,
  });
}

// Only the wallet panel polls. Other views subscribe to its account-scoped cache.
export function useVendorNotices(uid: string) {
  const { data } = useWallet(uid);
  const { t } = useT();
  const [, update] = useState(0);
  const rows = (data?.orders ?? []).map((o) => {
    const key = "test-read." + uid + "." + o.receipts.at(-1)?.hash + "." + o.state;
    let read = false;
    try {
      read = localStorage.getItem(key) === "1";
    } catch {}
    return {
      key,
      read,
      title: t("flow.test") + " · " + t("flow." + o.state),
      body: o.item + " · " + formatPaise(o.credited ?? o.amount),
    };
  });
  const mark = (key?: string) => {
    try {
      for (const r of rows) if (!key || key === r.key) localStorage.setItem(r.key, "1");
    } catch {}
    update((n) => n + 1);
  };
  return { rows, mark, unread: rows.filter((r) => !r.read).length };
}

export function TestInvoiceStatus({ uid, invoice }: { uid: string; invoice: string }) {
  const { data } = useWallet(uid);
  const { t } = useT();
  const order = data?.orders.find((o) => o.invoice === invoice);
  return order ? (
    <span className="block text-xs font-semibold text-primary">
      {t("flow.test")} · {t("flow." + order.state)}
    </span>
  ) : null;
}

export function VendorTestOrders({ uid, expanded }: { uid: string; expanded: boolean }) {
  const { t } = useT();
  const wallet = useWallet(uid, true);
  const [busy, setBusy] = useState(false);
  const seen = useRef(new Set<string>());

  const [open, setOpen] = useState(expanded);
  useEffect(() => setOpen(expanded), [expanded]);
  const data = wallet.data;
  useEffect(() => {
    if (!data) return;
    let count = 0;
    for (const o of data.orders) {
      const key = "test-notice." + uid + "." + o.receipts.at(-1)?.hash + "." + o.state;
      if (seen.current.has(key)) continue;
      seen.current.add(key);
      try {
        if (localStorage.getItem(key)) continue;
        localStorage.setItem(key, "1");
      } catch {
        /* per tab */
      }
      count++;
      if (count <= 3)
        toast(t("flow.test") + " · " + t("flow." + o.state), {
          description: o.item + " · " + formatPaise(o.credited ?? o.amount),
        });
    }
  }, [data, uid, t]);
  async function dispatch(invoice: string) {
    setBusy(true);
    try {
      await (await api()).testDispatchFn({ data: { invoice } });
      setOpen(true);
      await wallet.refetch();
    } catch {
      toast.error(t("trip.address"));
    } finally {
      setBusy(false);
    }
  }
  if (!local()) return null;
  if (wallet.isError)
    return (
      <button
        type="button"
        className="mb-4 text-sm text-destructive"
        onClick={() => void wallet.refetch()}
      >
        {t("flow.offline")}
      </button>
    );
  if (!data?.orders.length) return null;
  return (
    <section
      className="mb-5 rounded-xl border border-primary/30 bg-card p-4 text-sm"
      aria-label={t("flow.wallet")}
    >
      <div className="flex flex-wrap items-center gap-3">
        <Wallet className="size-5 text-primary" />
        <strong>
          {t("flow.wallet")} · {formatPaise(data.earned)}
        </strong>
        <Button
          className="ml-auto"
          variant="outline"
          size="sm"
          onClick={() => {
            setOpen(!open);
            void wallet.refetch();
          }}
        >
          <Bell className="size-4" />
          {t("flow.alerts")} ({data.orders.length})
        </Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{t("flow.note")}</p>
      <div aria-live="polite" className="mt-2 divide-y">
        {data.orders.slice(0, open ? undefined : 1).map((o) => (
          <div key={o.invoice} className="py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{o.item}</span>
              <span className="text-xs text-muted-foreground">
                INV-{o.invoice.slice(0, 6).toUpperCase()}
              </span>
              <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-semibold text-primary">
                {t("flow." + o.state)}
              </span>
              <strong className="ml-auto">{formatPaise(o.credited ?? o.amount)}</strong>
            </div>
            {o.active && o.state === "locked" && (
              <Button
                size="sm"
                className="mt-2"
                disabled={busy || wallet.isError}
                onClick={() => void dispatch(o.invoice)}
              >
                {t("flow.dispatch")}
              </Button>
            )}
            {o.active && o.ticket && (
              <div className="mt-2 rounded-lg bg-muted p-3">
                {!o.rider ? (
                  t("job.sent")
                ) : (
                  <>
                    <strong>{o.rider}</strong> · {o.transit ? t("job.transit") : t("job.accepted")}
                    {o.pickupCode && (
                      <p>
                        {t("job.pickupCode")}{" "}
                        <code className="select-all font-bold">{o.pickupCode}</code>
                      </p>
                    )}
                    {o.position && (
                      <a
                        className="block underline"
                        target="_blank"
                        rel="noreferrer"
                        href={`https://maps.google.com/?q=${o.position.latitude},${o.position.longitude}`}
                      >
                        {t("job.map")} · {new Date(o.position.at).toLocaleTimeString()}
                      </a>
                    )}
                  </>
                )}
              </div>
            )}
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer text-muted-foreground">
                {t("demo.receipts")} ({o.receipts.length})
              </summary>
              {o.receipts.map((r) => (
                <p key={r.hash} className="mt-2">
                  {t("demo.tx." + r.action)} · #{r.block} · {t("review.gas")} {r.gasUsed} ·{" "}
                  {r.feeWei} wei
                  <code className="block select-all break-all">{r.hash}</code>
                </p>
              ))}
            </details>
          </div>
        ))}
      </div>
      <p className="break-all text-xs text-muted-foreground">
        {t("demo.vendor")} · {data.address}
      </p>
    </section>
  );
}
