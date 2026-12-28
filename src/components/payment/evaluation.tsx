import { useState } from "react";
import { useT } from "@/lib/i18n";
import { evaluate } from "@/services/compute/evaluate";
export function Evaluation() {
  const { t } = useT();
  const [r, set] = useState<ReturnType<typeof evaluate> | null>(null),
    [error, fail] = useState(false);
  return (
    <details className="mb-5 rounded-xl border p-4 text-sm">
      <summary className="cursor-pointer font-semibold">{t("ops.model")}</summary>
      <p className="my-3">{t("ops.schema")}</p>
      <code className="block break-all">
        {JSON.stringify([{ week: 1, vendor: "A", pricePaise: 1200, units: 10, onTime: true }])}
      </code>
      <input
        className="my-3 max-w-full"
        type="file"
        accept=".json"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          set(null);
          fail(false);
          if (f)
            try {
              if (f.size > 2000000) throw Error();
              set(evaluate(await f.text()));
            } catch {
              fail(true);
            }
        }}
      />
      {error && <p role="alert">{t("ops.invalid")}</p>}
      {r && (
        <div className="grid gap-3 sm:grid-cols-2">
          <p>
            {t("ops.forecast")} {r.next} · MAE {r.mae.toFixed(2)} / {r.baseline.toFixed(2)}
          </p>
          <p>
            {t("ops.holdout")} {r.count} · Brier {r.brier.toFixed(3)}
          </p>
          <p>
            {t("ops.flags")} {r.flags.join(", ") || "—"}
          </p>
          <ol>
            {t("ops.rank")}
            {r.vendors.map((v) => (
              <li key={v.vendor}>
                {v.vendor} · {(v.probability * 100).toFixed(1)}% ({v.n})
              </li>
            ))}
          </ol>
        </div>
      )}
    </details>
  );
}
