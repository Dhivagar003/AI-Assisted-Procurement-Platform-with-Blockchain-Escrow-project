/**
 * Real map (Leaflet + OpenStreetMap tiles, no key needed) with vendor pins, delivery partner pins
 * with Live badges, and an optional pickup → drop route.
 * Loads only in the browser. If the map cannot load or nothing has coordinates yet, a clean
 * fallback lists the coordinates instead, so the screen never breaks.
 */
import { useEffect, useRef, useState } from 'react';
import { MapPin, Navigation } from 'lucide-react';

export type MapPinKind = 'vendor' | 'partner' | 'pickup' | 'drop' | 'me';
export type LiveMapPin = { id: string; latitude: number; longitude: number; label: string; kind: MapPinKind; live?: boolean };
type Point = { latitude: number; longitude: number };

const TILE_URL = (import.meta.env['VITE_MAP_TILE_URL'] as string | undefined) || 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Road route from the public OSRM demo server, falling back to a straight line. */
async function roadRoute(from: Point, to: Point): Promise<[number, number][]> {
  try {
    const res = await fetch(`https://router.project-osrm.org/route/v1/driving/${from.longitude},${from.latitude};${to.longitude},${to.latitude}?overview=full&geometries=geojson`);
    if (!res.ok) throw new Error(String(res.status));
    const json = await res.json() as { routes?: { geometry: { coordinates: [number, number][] } }[] };
    const c = json.routes?.[0]?.geometry.coordinates;
    if (c?.length) return c.map(([lng, lat]) => [lat, lng]);
  } catch { /* offline or rate limited: straight line */ }
  return [[from.latitude, from.longitude], [to.latitude, to.longitude]];
}

export function LiveMap({ pins, route, height = 'h-72', className = '' }: { pins: LiveMapPin[]; route?: { from: Point; to: Point } | null | undefined; height?: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hint, setHint] = useState(false);
  const valid = pins.filter(p => Number.isFinite(p.latitude) && Number.isFinite(p.longitude));
  const key = JSON.stringify([valid.map(p => [p.id, p.latitude.toFixed(5), p.longitude.toFixed(5), p.live, p.label]), route]);

  useEffect(() => {
    if (!box.current || (!valid.length && !route)) return;
    let cancelled = false;
    let map: import('leaflet').Map | null = null;
    (async () => {
      try {
        const L = (await import('leaflet')).default;
        await import('leaflet/dist/leaflet.css');
        if (cancelled || !box.current) return;
        // Touch: one finger scrolls the page, two fingers pan/zoom the map (cooperative gestures).
        const coarse = window.matchMedia?.('(any-pointer: coarse)').matches ?? false;
        map = L.map(box.current, { zoomControl: false, attributionControl: true, scrollWheelZoom: false, dragging: !coarse });
        L.control.zoom({ position: coarse ? 'bottomright' : 'topleft' }).addTo(map);
        setLoading(false);
        L.tileLayer(TILE_URL, { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
        const bounds: [number, number][] = [];
        for (const p of valid) {
          const html = `<div class="map-pin map-pin--${p.kind}"><span class="map-pin__dot"></span><span class="map-pin__label">${esc(p.label)}${p.live ? '<span class="map-pin__live">● Live</span>' : ''}</span></div>`;
          L.marker([p.latitude, p.longitude], { icon: L.divIcon({ html, className: '', iconSize: [0, 0] }), title: p.label }).addTo(map);
          bounds.push([p.latitude, p.longitude]);
        }
        if (route) {
          bounds.push([route.from.latitude, route.from.longitude], [route.to.latitude, route.to.longitude]);
          const line = await roadRoute(route.from, route.to);
          if (cancelled || !map) return;
          const color = getComputedStyle(box.current).getPropertyValue('--primary').trim() || '#555';
          L.polyline(line, { color, weight: 4, opacity: 0.85, dashArray: line.length === 2 ? '8 8' : undefined }).addTo(map);
        }
        if (bounds.length === 1) map.setView(bounds[0]!, 14);
        else map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
      } catch { if (!cancelled) setFailed(true); }
    })();
    const el = box.current;
    let hintTimer = 0;
    const onTouch = (e: TouchEvent) => {
      if (!map) return;
      if (e.touches.length >= 2) { map.dragging.enable(); setHint(false); }
      else if (e.type === 'touchmove' && e.touches.length === 1 && !map.dragging.enabled()) { setHint(true); window.clearTimeout(hintTimer); hintTimer = window.setTimeout(() => setHint(false), 1400); }
    };
    const onTouchEnd = (e: TouchEvent) => { if (map && e.touches.length === 0 && (window.matchMedia?.('(any-pointer: coarse)').matches ?? false)) map.dragging.disable(); };
    el.addEventListener('touchstart', onTouch, { passive: true });
    el.addEventListener('touchmove', onTouch, { passive: true });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    // Keep tiles filling the box after rotation, resize or a list/map toggle.
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => map?.invalidateSize()) : null;
    ro?.observe(el);
    return () => { cancelled = true; ro?.disconnect(); window.clearTimeout(hintTimer); el.removeEventListener('touchstart', onTouch); el.removeEventListener('touchmove', onTouch); el.removeEventListener('touchend', onTouchEnd); map?.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (failed || (!valid.length && !route)) return <MapFallback pins={valid} route={route} height={height} className={className} reason={failed ? 'The map could not load (offline or blocked). Coordinates are shown instead.' : 'No locations shared yet. Pins appear once a location is saved or live location is on.'} />;
  return <div className={`relative z-0 ${height} w-full overflow-hidden rounded-lg border border-border ${className}`}>
    <div ref={box} className="absolute inset-0" role="region" aria-label={`Map with ${valid.length} location${valid.length === 1 ? '' : 's'}`} />
    {loading && <div aria-hidden className="absolute inset-0 animate-pulse bg-muted" />}
    <div aria-hidden data-show={hint} className="map-gesture-hint absolute inset-0 z-[500] flex items-center justify-center bg-foreground/40 p-4 text-center text-sm font-semibold text-background">Use two fingers to move the map</div>
    <p className="sr-only">On touch screens, use two fingers to move or zoom the map. The locations are also listed on this page.</p>
  </div>;
}

function MapFallback({ pins, route, height, className, reason }: { pins: LiveMapPin[]; route?: { from: Point; to: Point } | null | undefined; height: string; className: string; reason: string }) {
  const fmt = (p: Point) => `${p.latitude.toFixed(4)}, ${p.longitude.toFixed(4)}`;
  return <div className={`flex ${height} w-full flex-col justify-between overflow-auto rounded-lg border border-dashed border-border bg-muted/40 p-4 ${className}`}>
    <ul className="space-y-1.5 text-sm">
      {pins.map(p => <li key={p.id} className="flex items-center gap-2"><MapPin className="h-4 w-4 shrink-0 text-primary" /><span className="font-medium">{p.label}</span>{p.live && <span className="text-xs font-semibold text-success">● Live</span>}<span className="ml-auto font-mono text-xs text-muted-foreground">{fmt(p)}</span></li>)}
      {route && <li className="flex items-center gap-2"><Navigation className="h-4 w-4 shrink-0 text-accent" /><span className="font-medium">Route</span><span className="ml-auto font-mono text-xs text-muted-foreground">{fmt(route.from)} → {fmt(route.to)}</span></li>}
    </ul>
    <p className="mt-3 text-xs text-muted-foreground">{reason}</p>
  </div>;
}
