import { CaptureProof } from "./handover";
import { useState, useRef, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n";
import type { JobChange, RiderJob } from "@/lib/delivery/test-shipment";
import type { DeliveryGo } from "@/components/delivery/workspace";
const api = () => import("@/lib/api/payment.functions");
export function useDispatchInbox(uid: string, online: boolean) {
  const { t } = useT();
  const enabled =
    import.meta.env.DEV &&
    !!uid &&
    typeof window !== "undefined" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
  const q = useQuery({
    queryKey: ["rider-dispatch", uid, online],
    enabled,
    queryFn: async () => (await api()).testJobsFn({ data: {} }),
    refetchInterval: 4000,
    refetchIntervalInBackground: true,
    gcTime: 0,
    retry: false,
  });
  const rows = q.data ?? [];
  const seen = useRef(new Set<string>());
  useEffect(() => {
    for (const r of rows)
      if (r.stage === "offered" && !seen.current.has(r.ticket)) {
        seen.current.add(r.ticket);
        toast(t("job.new"), { description: r.items + " · " + r.vendor });
      }
  }, [rows, t]);
  const open = rows.filter((r) => r.stage === "offered").length;
  return {
    online,
    enabled,
    rows,
    open,
    active: rows.length - open,
    refresh: q.refetch,
    error: q.isError,
  };
}
export function DispatchPanel({
  inbox,
  section,
  go,
}: {
  inbox: ReturnType<typeof useDispatchInbox>;
  section: string;
  go: DeliveryGo;
}) {
  const { t } = useT();
  if (!inbox.enabled) return null;
  const rows = inbox.rows.filter(
    (r) => section === "overview" || (section === "jobs") === (r.stage === "offered"),
  );
  return (
    <div aria-live="polite">
      {inbox.error && (
        <button onClick={() => void inbox.refresh()} className="mb-3 text-destructive">
          {t("job.retry")}
        </button>
      )}
      {rows.map((r) => (
        <Card key={r.ticket} row={r} refresh={inbox.refresh} go={go} />
      ))}
    </div>
  );
}
function Card({
  row,
  refresh,
  go,
}: {
  row: RiderJob;
  refresh: () => Promise<unknown>;
  go: DeliveryGo;
}) {
  const { t, lang } = useT();
  const [reading, setReading] = useState("");
  const [code, setCode] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [sharing, setSharing] = useState(false);
  const { ticket, stage } = row;
  useEffect(() => {
    setCode("");
    setError("");
    setReading("");
  }, [stage]);
  useEffect(() => {
    if (!sharing || stage === "offered") return;
    let stopped = false,
      last = 0;
    const fail = () => {
      if (!stopped) {
        setSharing(false);
        setError(t("rider.gpsError"));
      }
    };
    if (!navigator.geolocation) {
      fail();
      return;
    }
    const watch = navigator.geolocation.watchPosition(
      (pos) => {
        if (stopped || Date.now() - last < 15000 || Date.now() - pos.timestamp > 60000) return;
        last = Date.now();
        const { latitude, longitude } = pos.coords;
        void api()
          .then((m) =>
            m.testJobsFn({ data: { change: { ticket, action: "position", latitude, longitude } } }),
          )
          .catch(fail);
      },
      fail,
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
    return () => {
      stopped = true;
      navigator.geolocation.clearWatch(watch);
    };
  }, [sharing, stage, ticket, lang]);
  async function act(action: JobChange["action"] | "deliver" | "preview") {
    setBusy(true);
    setError("");
    try {
      const m = await api();
      if (action === "deliver" || action === "preview") {
        setReading("");
        const problem = (key: string, value = 0) => {
          const message = t("check." + key, { value });
          setError(message);
          if (key === "expired" || key === "assigned" || key === "state") toast.error(message);
        };

        // Only the optional location preview asks for GPS. Confirmation does not
        // need to wait for permissions, a sensor fix or an accuracy threshold.
        let location:
          { latitude: number; longitude: number; accuracy: number; at: number } | undefined;
        if (action === "preview") {
          if (!navigator.geolocation) return problem("gps");
          const pos = await new Promise<GeolocationPosition>((ok, fail) =>
            navigator.geolocation.getCurrentPosition(ok, fail, {
              maximumAge: 0,
              enableHighAccuracy: true,
              timeout: 20000,
            }),
          ).catch((err: GeolocationPositionError) => {
            problem(err.code === 1 ? "denied" : err.code === 3 ? "timeout" : "gps");
            return null;
          });
          if (!pos) return;
          const { latitude, longitude, accuracy } = pos.coords;
          if (!Number.isFinite(accuracy) || accuracy < 0) return problem("gps");
          if (!Number.isFinite(pos.timestamp) || Math.abs(Date.now() - pos.timestamp) > 60000)
            return problem("stale");
          location = { latitude, longitude, accuracy, at: pos.timestamp };
        }
        const receipt = await m.testDeliverFn({
          data: {
            ticket,
            ...(location ? { preview: true, location } : { code, preview: false }),
          },
        });
        if (receipt.ok === false) {
          if (receipt.issue === "wrong" || receipt.issue === "locked") setCode("");
          return problem(receipt.issue, receipt.value);
        }
        if (action === "preview") {
          setReading(
            t("check.pass", {
              accuracy: Math.ceil(location!.accuracy),
              distance: receipt.distance,
            }),
          );
          return;
        }
        toast.success(t("flow.delivered"), { description: receipt.hash });
      } else {
        await m.testJobsFn({
          data: { change: { ticket, action, ...(action === "pickup" ? { code } : {}) } },
        });
      }
      await refresh();
      if (action === "accept") go("active");
      if (action === "deliver") go("history");
    } catch {
      setError(
        t(
          action === "deliver" || action === "preview"
            ? "check.network"
            : action === "pickup"
              ? "job.wrong"
              : "job.gone",
        ),
      );
      await refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mb-4 space-y-3 rounded-xl border border-primary/30 bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b className="text-primary">
          {t(
            stage === "offered" ? "job.new" : stage === "accepted" ? "job.accepted" : "job.transit",
          )}{" "}
          · Hardhat
        </b>
        <span>INV-{row.reference}</span>
      </div>
      {row.trackingId && <p>Tracking ID {row.trackingId}</p>}
      <h3 className="text-lg font-semibold">{row.items}</h3>
      <p>
        {t("job.from")} <b>{row.vendor}</b> · {t("job.fee")} ₹{row.fee}
      </p>
      {stage === "offered" ? (
        <div className="flex gap-3">
          <Button disabled={busy} onClick={() => void act("accept")}>
            {t("job.accept")}
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => void act("reject")}>
            {t("job.reject")}
          </Button>
        </div>
      ) : (
        <>
          <div className="space-y-2 rounded-lg bg-muted p-3">
            <p>
              <b>{t("job.pickup")}</b> · {row.vendor} · {row.pickup || t("job.missing")}
            </p>
            <p>
              <b>{t("job.drop")}</b> · {row.recipient} · {row.destination || t("job.missing")}
            </p>
          </div>
          {
            <Button variant="outline" onClick={() => setSharing(!sharing)}>
              {t(sharing ? "rider.stop" : "job.track")}
            </Button>
          }
          {stage === "transit" && (
            <div className="space-y-1">
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void act("preview")}
              >
                {t("check.button")}
              </Button>
              <p className="text-xs text-muted-foreground">{t("check.help")}</p>
              {reading && (
                <p role="status" className="font-medium">
                  {reading}
                </p>
              )}
            </div>
          )}
          {row.proofReady === false ? (
            <CaptureProof ticket={ticket} pickup={stage === "accepted"} refresh={refresh} />
          ) : stage === "transit" && row.approved === false ? (
            <p role="status">Waiting for the manager to check quantity and condition.</p>
          ) : (
            <>
              <label className="block">
                {t(stage === "accepted" ? "job.askVendor" : "job.askManager")}
                <input
                  value={code}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={6}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                  className="input-premium mt-2 max-w-48 block tracking-widest"
                />
              </label>
              <Button
                disabled={busy || code.length !== 6}
                onClick={() => void act(stage === "accepted" ? "pickup" : "deliver")}
              >
                {t(stage === "accepted" ? "job.collect" : "demo.confirm")}
              </Button>
            </>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
