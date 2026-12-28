import { HandoverQR } from "./handover";
import { RoadETA } from "@/components/delivery/road";
import { useState, useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import { getUser } from "@/lib/local/auth";
import { formatPaise as money } from "@/lib/money";
import { Button } from "@/components/ui/button";
import { LiveMap, type LiveMapPin } from "@/components/live-map";
import type { Trip, TripCommand } from "@/lib/delivery/test-shipment";
const api = () => import("@/lib/api/payment.functions");
const stamp = (n: number) => new Date(n).toLocaleString();
const valid = (p: Trip["origin"]): p is NonNullable<Trip["origin"]> =>
  !!p && Number.isFinite(p.latitude) && Number.isFinite(p.longitude);
export function TripBoard({ section = "" }: { section?: string }) {
  const { t } = useT(),
    user = getUser(),
    role = user?.role;
  const enabled =
    !!user &&
    import.meta.env.DEV &&
    typeof window !== "undefined" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
  const q = useQuery({
    queryKey: ["trip-board", user?.id],
    enabled,
    gcTime: 0,
    retry: false,
    refetchInterval: 5000,
    queryFn: async () => (await api()).testTripsFn({ data: {} }),
  });
  const rows = Array.isArray(q.data) ? q.data : [];
  const seen = useRef(new Map<string, string>());
  useEffect(() => {
    for (const r of rows) {
      const state = r.events.at(-1)?.stage || r.stage;
      if (!r.archived && seen.current.get(r.ticket) !== state) {
        if (seen.current.has(r.ticket) || Date.now() - (r.events.at(-1)?.at || 0) < 15000)
          toast(t("trip." + state), { description: "INV-" + r.invoice.slice(0, 6).toUpperCase() });
        seen.current.set(r.ticket, state);
      }
    }
  }, [rows, t]);
  if (!enabled || !role) return null;
  if (q.isError) return <button onClick={() => void q.refetch()}>{t("trip.retry")}</button>;
  const rider = role === "delivery";
  const completed = (r: Trip) => r.events.some((e) => e.stage === "delivered");
  const list = rows.filter((r) =>
    section === "history" || section === "earnings"
      ? completed(r)
      : section === "active"
        ? !r.archived && ["transit", "assigned", "delivered"].includes(r.stage)
        : true,
  );
  if (!list.length)
    return section === "tracking" ? (
      <p>{q.isLoading ? "Loading trips…" : "No dispatched trips yet."}</p>
    ) : null;
  const paid = rows.filter((r) => r.paid && !r.archived);
  const sum = (after: number) =>
    paid.reduce(
      (n, r) => n + ((r.events.find((e) => e.stage === "released")?.at ?? 0) >= after ? r.fee : 0),
      0,
    );
  const now = new Date(),
    today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const week = new Date(today);
  week.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  return (
    <section className="mb-5 min-w-0 rounded-xl border bg-card p-4 text-sm">
      <h2 className="font-semibold">{t(rider ? "trip.wallet" : "trip.title")} · Hardhat</h2>
      {rider && (
        <>
          <div className="my-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
            {[
              ["balance", 0],
              ["today", +today],
              ["week", +week],
              ["month", +new Date(now.getFullYear(), now.getMonth(), 1)] as const,
            ].map(([key, time]) => (
              <div key={key} className="rounded-lg bg-muted p-3">
                <div className="text-xs text-muted-foreground">{t("trip." + key)}</div>
                <strong>{money(sum(Number(time)))}</strong>
              </div>
            ))}
          </div>
          <p className="break-all text-xs">{list[0]?.recipient}</p>
        </>
      )}
      <p className="my-2 text-xs text-muted-foreground">{t("trip.demo")}</p>
      {list.map((r) => (
        <TripCard key={r.ticket} r={r} role={role} refresh={q.refetch} />
      ))}
    </section>
  );
}
function TripCard({
  r,
  role,
  refresh,
}: {
  r: Trip;
  role: string;
  refresh: () => Promise<unknown>;
}) {
  const { t } = useT(),
    [busy, setBusy] = useState(false),
    [rating, setRating] = useState(5),
    [note, setNote] = useState("");
  const [opened, setOpened] = useState(false),
    [pending, setPending] = useState<"cancel" | "reassign" | null>(null);
  const rider = role === "delivery",
    vendor = role === "vendor",
    manager = role === "manager";
  const [quantity, setQuantity] = useState(false),
    [condition, setCondition] = useState(false);
  const ref = "INV-" + r.invoice.slice(0, 6).toUpperCase();
  const live = !r.archived && ["assigned", "transit"].includes(r.stage) && role !== "auditor";
  const target = r.stage === "assigned" ? r.origin : r.drop;
  const pins: LiveMapPin[] = [];
  if (valid(r.origin)) pins.push({ ...r.origin, id: "p", kind: "pickup", label: t("job.pickup") });
  if (valid(r.drop)) pins.push({ ...r.drop, id: "d", kind: "drop", label: t("job.drop") });
  if (r.position)
    pins.push({ ...r.position, id: "r", kind: "partner", label: r.rider, live: true });
  async function act(cmd: TripCommand) {
    setBusy(true);
    try {
      await (await api()).testTripsFn({ data: { ...cmd, ticket: r.ticket } });
      setPending(null);
      await refresh();
      toast.success(t("trip.saved"));
    } catch {
      toast.error(t("trip.failed"));
    } finally {
      setBusy(false);
    }
  }
  const receipt = () => {
    const { photo, pickupPhoto, qr, otp, position, origin, drop, ...copy } = r;
    const url = URL.createObjectURL(
      new Blob(
        [JSON.stringify({ network: "Hardhat 31337", unit: "test paise", ...copy }, null, 2)],
        { type: "application/json" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = ref + "-receipt.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <details className="border-t py-3" onToggle={(e) => setOpened(e.currentTarget.open)}>
      <summary className="cursor-pointer break-words font-medium">
        {ref} · Tracking ID {r.trackingId || r.ticket} · {r.items} ·{" "}
        <span className="text-primary">{t("trip." + r.stage)}</span>{" "}
        {r.archived && t("trip.archive")} {rider && money(r.fee)}
      </summary>
      {opened && (
        <div className="mt-3 space-y-3">
          <p>
            {r.vendor} {r.rider && " · " + r.rider}
          </p>
          {r.qr && <HandoverQR value={r.qr} pickup={vendor} />}
          {r.otp && (
            <p className="rounded-lg border p-3">
              {vendor ? "Pickup" : "Delivery"} OTP{" "}
              <strong className="tracking-widest">{r.otp}</strong> · Share only at handover.
            </p>
          )}
          {r.pickupPhoto && (
            <figure>
              <figcaption>Pickup proof</figcaption>
              <img className="max-h-60 rounded-md" src={r.pickupPhoto} alt="Pickup" />
            </figure>
          )}
          <div className="rounded-lg bg-muted p-3">
            {r.total !== null && (
              <p>
                {t("trip.total")} {money(r.total)}
              </p>
            )}
            <p>
              {t("job.fee")} {money(r.fee)} · {t(r.paid ? "trip.credited" : "trip.unpaid")}
            </p>
            {r.stage === "released" && r.vendorNet !== null && (
              <p>
                {t("trip.net")} {money(r.vendorNet)}
              </p>
            )}
            {r.recipient && (
              <p className="break-all text-xs">
                {t("trip.wallet")} · {r.recipient}
              </p>
            )}
          </div>
          {live && (
            <>
              <p>{r.position ? t("trip.last") + " " + stamp(r.position.at) : t("trip.noGPS")}</p>
              {r.km !== null && r.eta !== null && r.position && valid(target) && (
                <RoadETA from={r.position} to={target} km={r.km} eta={r.eta} />
              )}
              <LiveMap
                pins={pins}
                height="h-64"
                route={valid(r.origin) && valid(r.drop) ? { from: r.origin, to: r.drop } : null}
              />
              {valid(target) && (
                <a
                  className="block underline"
                  href={
                    "https://www.google.com/maps/dir/?api=1&destination=" +
                    target.latitude +
                    "," +
                    target.longitude
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  {t("trip.navigate")}
                </a>
              )}
            </>
          )}
          <ol className="space-y-2 border-l pl-3">
            {r.events.map((e, i) => (
              <li key={i}>
                <b>{t("trip." + e.stage)}</b> · {stamp(e.at)}
                <div className="break-all text-xs text-muted-foreground">{e.hash}</div>
              </li>
            ))}
          </ol>
          {r.photo && <img className="max-h-60 rounded-md" src={r.photo} alt={t("trip.proof")} />}
          {r.rating > 0 && (
            <p>
              ★ {r.rating}/5 · {r.feedback}
            </p>
          )}
          {!r.archived && (
            <div className="flex flex-wrap gap-2">
              {manager && r.stage === "transit" && r.deliveryVerified && !r.approved && (
                <fieldset className="grid gap-3 rounded-lg border p-4">
                  <legend>Check delivery against {r.items}</legend>
                  <label>
                    <input
                      type="checkbox"
                      checked={quantity}
                      onChange={(e) => setQuantity(e.target.checked)}
                    />{" "}
                    Quantity matches the order
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={condition}
                      onChange={(e) => setCondition(e.target.checked)}
                    />{" "}
                    Condition is acceptable
                  </label>
                  <Button
                    disabled={busy || !quantity || !condition}
                    onClick={() =>
                      void act({ action: "approve", quantityOK: quantity, conditionOK: condition })
                    }
                  >
                    Approve and show delivery OTP
                  </Button>
                </fieldset>
              )}
              {manager && !r.rating && ["delivered", "released"].includes(r.stage) && (
                <>
                  <select
                    aria-label={t("trip.rate")}
                    className="rounded border bg-background p-2"
                    value={rating}
                    onChange={(e) => setRating(Number(e.target.value))}
                  >
                    {[5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        {n} ★
                      </option>
                    ))}
                  </select>
                  <input
                    className="min-w-0 rounded border bg-background p-2"
                    placeholder={t("trip.comment")}
                    maxLength={300}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <Button disabled={busy} onClick={() => act({ action: "rate", rating, note })}>
                    {t("trip.rate")}
                  </Button>
                </>
              )}
              {(vendor || rider) && r.stage === "assigned" && (
                <Button variant="outline" onClick={() => setPending("reassign")}>
                  {t("trip.reassign")}
                </Button>
              )}
              {vendor && ["search", "assigned"].includes(r.stage) && (
                <Button variant="outline" onClick={() => setPending("cancel")}>
                  {t("trip.cancel")}
                </Button>
              )}
              {pending && (
                <div className="w-full space-y-2 rounded border p-3">
                  <p>{t("trip." + pending + "Help")}</p>
                  <Button disabled={busy} onClick={() => act({ action: pending })}>
                    {t("trip.confirm")}
                  </Button>{" "}
                  <Button variant="outline" onClick={() => setPending(null)}>
                    {t("trip.back")}
                  </Button>
                </div>
              )}
            </div>
          )}
          <Button variant="outline" onClick={receipt}>
            {t("trip.receipt")}
          </Button>
        </div>
      )}
    </details>
  );
}
