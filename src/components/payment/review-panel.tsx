import {TripBoard} from "@/components/payment/trip-board";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { testReviewFn } from "@/lib/api/payment.functions";
import { useT } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { useStepUp } from "@/components/security/step-up";

export function ReviewPanel({ voting = false }: { voting?: boolean }) {
  const { t } = useT(),
    call = useServerFn(testReviewFn),
    verify = useStepUp();
  const [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  const enabled =
    import.meta.env.DEV &&
    typeof window !== "undefined" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
  const q = useQuery({
    queryKey: ["test-ledger", voting],
    enabled,
    queryFn: () => call({ data: {} }),
    gcTime: 0,
    retry: false,
    refetchInterval: 15000,
  });
  if (!enabled || (!q.data && !q.error)) return null;
  async function vote(key: string, toVendor: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      if (!(await verify(t(toVendor ? "review.award" : "review.refund")))) return;
      await call({ data: { decision: { key, toVendor } } });
    } catch {
      setFailed(true);
    } finally {
      await q.refetch();
      setBusy(false);
    }
  }
  return (
    <section className="mb-4 space-y-3 rounded-xl border bg-card p-4 text-sm">
      <TripBoard/>
      <h2 className="font-semibold">{t("review.title")} · Hardhat 31337</h2>
      {voting && <p>{t(q.data?.allowed ? "review.instructions" : "review.access")}</p>}
      {(failed || q.error) && <p role="alert">{t("review.error")}</p>}
      {voting && q.data?.rows.length === 0 && <p>{t("review.empty")}</p>}
      {q.data?.rows.map((r) => (
        <details key={r.key} className="border-t pt-2">
          <summary className="cursor-pointer break-all font-mono text-xs">
            {r.key} · {t("demo.tx." + r.receipts.at(-1)?.action)}
          </summary>
          {r.receipts.map((tx) => (
            <p className="my-2 break-all text-xs" key={tx.hash}>
              {t("demo.tx." + tx.action)} · #{tx.block} · {t("review.gas")} {tx.gasUsed} ·{" "}
              {tx.feeWei} wei <code className="block">{tx.hash}</code>
            </p>
          ))}
          {voting && (
            <>
              <p>
                {t(r.delivered ? "review.yes" : "review.no")} · {t("review.votes")} ·{" "}
                {t("review.refund")} {r.refund}/2 · {t("review.award")} {r.release}/2
              </p>
              {r.voted > 0 && <p>{t("review.voted")}</p>}
              {q.data?.allowed && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {[false, true].map((toVendor) => {
                    const final = (toVendor ? r.release : r.refund) >= 2;
                    return (
                      <Button
                        variant="outline"
                        key={String(toVendor)}
                        disabled={
                          busy || (!final && (!!r.voted || Math.max(r.release, r.refund) >= 2))
                        }
                        onClick={() => void vote(r.key, toVendor)}
                      >
                        {final ? t("review.final") + " · " : ""}
                        {t(toVendor ? "review.award" : "review.refund")}
                      </Button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </details>
      ))}
    </section>
  );
}
