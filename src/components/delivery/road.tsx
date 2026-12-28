import { useQuery } from "@tanstack/react-query";
import { useT } from "@/lib/i18n";
type Point = { latitude: number; longitude: number };
export function RoadETA({
  from,
  to,
  km,
  eta,
}: {
  from: Point;
  to: Point;
  km: number;
  eta: number;
}) {
  const { t } = useT();
  const token = import.meta.env["VITE_MAPBOX_PUBLIC"];
  const coords = [from, to]
    .map((p) => [p.longitude, p.latitude].map((x) => x.toFixed(4)).join(","))
    .join(";");
  const { data } = useQuery({
    queryKey: ["route", coords],
    retry: false,
    gcTime: 0,
    refetchInterval: 60000,
    queryFn: async ({ signal }) => {
      const prefix = token
        ? "https://api.mapbox.com/directions/v5/mapbox/driving-traffic/"
        : "https://router.project-osrm.org/route/v1/driving/";
      const res = await fetch(
        prefix +
          coords +
          "?overview=false" +
          (token ? "&access_token=" + encodeURIComponent(token) : ""),
        { signal },
      );
      if (!res.ok) return null;
      const r = (await res.json()).routes?.[0];
      return Number.isFinite(r?.distance) && Number.isFinite(r.duration)
        ? { km: r.distance / 1000, eta: Math.ceil(r.duration / 60) }
        : null;
    },
  });
  return (
    <p>
      {(data?.km ?? km).toFixed(1)} km · ETA ~{data?.eta ?? eta} min ·{" "}
      {t(!data ? "trip.estimate" : token ? "ops.traffic" : "ops.road")}
    </p>
  );
}
