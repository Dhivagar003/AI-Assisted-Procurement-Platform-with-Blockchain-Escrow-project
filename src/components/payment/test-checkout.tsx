import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useT } from "@/lib/i18n";
import { testPaymentFn } from "@/lib/api/payment.functions";
import { formatPaise } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { useStepUp } from "@/components/security/step-up";

type Action = "lock" | "release" | "dispute";

export function TestCheckout({ invoice, amount }: { invoice: string; amount: number }) {
  const { t } = useT();
  const call = useServerFn(testPaymentFn);
  const verify = useStepUp();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const queries = useQueryClient();
  const queryKey = ["checkout-demo", invoice, amount];
  const result = useQuery({
    queryKey,
    queryFn: () => call({ data: { invoice, expected: amount, action: "view", code: "" } }),
    retry: false,
    refetchInterval: (q) =>
      !busy && q.state.data?.ok && ["locked", "disputed"].includes(q.state.data.snapshot.state)
        ? 5000
        : false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const info = result.data?.ok ? result.data.snapshot : null;
  async function act(action: Action) {
    if (busy) return;
    setBusy(true);
    setProblem("");
    try {
      if (["lock", "release", "dispute"].includes(action) && !(await verify(t("demo." + action))))
        return;
      const r = await call({ data: { invoice, action, expected: amount, code: "" } });
      if (!r.ok) {
        setProblem(r.issue);
        await result.refetch();
      } else {
        queries.setQueryData(queryKey, r);
      }
    } catch {
      setProblem("offline");
    } finally {
      setBusy(false);
    }
  }
  const disabled = busy || result.isFetching;
  const button = (action: Action, secondary = false) => (
    <Button
      type="button"
      variant={secondary ? "outline" : "default"}
      disabled={disabled || (action === "lock" && !!info && info.available < amount)}
      onClick={() => void act(action)}
    >
      {t("demo." + action)}
    </Button>
  );
  const error =
    problem || (result.isError ? "offline" : result.data?.ok === false ? result.data.issue : "");
  return (
    <section className="space-y-3 text-sm">
      <div className="rounded-lg bg-muted p-3 text-xs leading-5">{t("demo.note")}</div>
      {info && (
        <>
          <div className="flex items-center justify-between gap-2">
            <strong aria-live="polite">{t("demo." + info.state)}</strong>
            <span className="text-xs text-muted-foreground">Hardhat · 31337</span>
          </div>
          <dl className="divide-y rounded-xl border px-3 tabular-nums">
            {(["available", "held", "earned"] as const).map((k) => (
              <div key={k} className="flex justify-between gap-2 py-2">
                <dt>{t("demo." + k)}</dt>
                <dd className="font-semibold">{formatPaise(info[k])}</dd>
              </div>
            ))}
          </dl>
          {info.state === "locked" && (
            <p role="status" className="rounded-lg border p-3">
              {info.practice ? t("flow.pin", { code: info.practice }) : t("flow.wait")}
            </p>
          )}
          {info.state === "ready" && info.available < amount && <p>{t("demo.low")}</p>}
          <div className="flex flex-wrap gap-2">
            {info.state === "ready" && button("lock")}

            {info.state === "delivered" && button("release")}
            {["locked", "delivered"].includes(info.state) && button("dispute", true)}
            {info.state === "disputed" && <p>{t("review.pending")}</p>}
          </div>
          {info.receipts.length > 0 && (
            <div className="space-y-2 border-t pt-2">
              <strong>{t("demo.receipts")}</strong>
              {info.receipts.map((r) => (
                <div key={r.hash} className="text-xs">
                  {t("demo.tx." + r.action)} · #{r.block} · {t("review.gas")} {r.gasUsed} ·{" "}
                  {r.feeWei} wei
                  <code className="mt-1 block select-all break-all text-muted-foreground">
                    {r.hash}
                  </code>
                </div>
              ))}
              <details className="text-xs">
                <summary className="cursor-pointer">{t("demo.addresses")}</summary>
                {(["actor", "contract", "vendor"] as const).map((k) => (
                  <p key={k} className="mt-2">
                    {t("demo." + k)}
                    <code className="block break-all">{info[k]}</code>
                  </p>
                ))}
              </details>
            </div>
          )}
        </>
      )}
      {disabled && <p role="status">{t("demo.wait")}</p>}
      {error && (
        <p role="alert" className="text-destructive">
          {t("demo." + error)}
        </p>
      )}
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={() => {
          setProblem("");
          void result.refetch();
        }}
      >
        {t("hybrid.retry")}
      </Button>
    </section>
  );
}
