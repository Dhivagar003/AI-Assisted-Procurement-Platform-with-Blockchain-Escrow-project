/**
 * Pure ML-style scoring over a data snapshot (no randomness, no network).
 * The same functions run in the browser on the rows the account can see and on the server over the
 * whole database. A real model can replace any of them behind `src/services/ai-ml-service.ts`.
 */
import type { LocalDB } from '@/lib/local/store';
import type { BusinessInvoice, DeliveryJob, Profile } from '@/lib/types';
import {learnDemand,fitPrice} from './learning';
import { catalogs } from '@/lib/catalog';
import { distanceKm } from '@/lib/sourcing-rules';
import { invoiceSum, itemsOf } from '@/lib/response-rules';

type Db = Pick<LocalDB, 'inventory' | 'invoices' | 'requests' | 'responses' | 'jobs' | 'profiles' | 'accounts'>;

// ---------- Fair price ----------
export type PricePosition = 'below' | 'near' | 'above';
export type FairPrice = { expected_min: number; expected_max: number; actual: number; position: PricePosition; pct_from_mid: number; basis: string };

/** Below the range, inside it ("near"), or above it. */
export function classifyPrice(actual: number, min: number, max: number): PricePosition {
  if (actual < min) return 'below';
  if (actual > max) return 'above';
  return 'near';
}

const median = (xs: number[]) => { const s = xs.slice().sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };

/**
 * Expected unit price for an item: median of vendor catalog prices and past invoice prices for the
 * same item name. Returns null when there is no price history yet.
 */
export function expectedUnitPrice(db: Db, item: string, excludeInvoice?: string): { mid: number; basis: string } | null {
  const name = item.trim().toLowerCase();
  const catalog = db.inventory.filter(r => r.item.trim().toLowerCase() === name && r.unit_price > 0).map(r => r.unit_price);
  const past = db.invoices.filter(i => i.id !== excludeInvoice && i.status !== 'rejected').flatMap(i => (i.lines ?? []).filter(l => l.name.trim().toLowerCase() === name && l.unit_price > 0).map(l => l.unit_price));
  const all = [...catalog, ...past];
  if (!all.length) return null;
  const parts = [catalog.length ? `${catalog.length} catalog price${catalog.length === 1 ? '' : 's'}` : '', past.length ? `${past.length} past invoice${past.length === 1 ? '' : 's'}` : ''].filter(Boolean);
  return { mid: median(all), basis: parts.join(' and ') };
}

export function fairPriceFor(db: Db, invoice: Pick<BusinessInvoice, 'lines' | 'item' | 'quantity' | 'unit_price'> & { id?: string }): FairPrice {
  const lines = invoice.lines?.length ? invoice.lines : [{ name: invoice.item, quantity: invoice.quantity, unit: 'piece', unit_price: invoice.unit_price }];
  const single=lines.length===1?lines[0]:undefined;
  if(single?.unit){
    const samples=db.invoices.filter(i=>i.id!==invoice.id && i.status==='delivered').flatMap(i=>(i.lines??[]).filter(l=>l.name.trim().toLowerCase()===single.name.trim().toLowerCase() && l.unit===single.unit).map(l=>l.unit_price));
    const fitted=fitPrice(samples,single.unit_price);
    if(fitted)return {expected_min:fitted.low*single.quantity,expected_max:fitted.high*single.quantity,actual:single.unit_price*single.quantity,position:classifyPrice(single.unit_price,fitted.low,fitted.high),pct_from_mid:Math.round(100*(single.unit_price-fitted.mid)/fitted.mid),basis:'Robust price band from '+samples.length+' delivered lines'};
  }
  let mid = 0, actual = 0, known = 0; const bases = new Set<string>();
  for (const l of lines) {
    actual += l.unit_price * l.quantity;
    const e = expectedUnitPrice(db, l.name, invoice.id);
    if (e) { mid += e.mid * l.quantity; known++; bases.add(e.basis); } else mid += l.unit_price * l.quantity;
  }
  const min = Math.round(mid * 0.85), max = Math.round(mid * 1.15);
  return {
    expected_min: min, expected_max: max, actual, position: known ? classifyPrice(actual, min, max) : 'near',
    pct_from_mid: known && mid ? Math.round((actual - mid) / mid * 100) : 0,
    basis: known ? [...bases].join(' and ') : 'no price history yet for these items',
  };
}

// ---------- Delivery time estimate ----------
export type DeliveryEstimate = { minutes: number; low: number; high: number; confidence: number; distance_km: number | null; basis: string };
const SPEED: Record<string, number> = { Bicycle: 12, Bike: 24, Scooter: 22, Auto: 20, 'Mini truck': 18, Van: 20 };

export function estimateFor(job: Pick<DeliveryJob, 'pickup_lat' | 'pickup_lng' | 'drop_lat' | 'drop_lng' | 'size' | 'weight_kg'>, vehicle?: string): DeliveryEstimate {
  const known = job.pickup_lat != null && job.pickup_lng != null && job.drop_lat != null && job.drop_lng != null;
  const km = known ? Math.round(distanceKm({ latitude: job.pickup_lat!, longitude: job.pickup_lng! }, { latitude: job.drop_lat!, longitude: job.drop_lng! }) * 1.3 * 10) / 10 : null;
  const speed = SPEED[vehicle ?? ''] ?? 21;
  const handling = 12 + (job.size === 'Large' ? 15 : job.size === 'Medium' ? 6 : 0) + Math.min(20, job.weight_kg / 10);
  const minutes = Math.round(handling + ((km ?? 8) / speed) * 60);
  const spread = known ? 0.22 : 0.45;
  return { minutes, low: Math.max(10, Math.round(minutes * (1 - spread * 0.7))), high: Math.round(minutes * (1 + spread)), confidence: known ? 84 : 58, distance_km: km, basis: known ? 'road distance, package size and typical traffic' : 'no drop pin, so a typical city distance is assumed' };
}

// ---------- Demand forecast (moving average of real requests) ----------
export type ForecastRow = { method?:string; id: string; item: string; category: string; quantity: number; history: number[]; forecast: number[]; next4: number; low_stock: boolean; reorder: number; trend: 'up' | 'flat' | 'down' };

export function forecastFor(db: Db, vendorId: string, now = Date.now()): ForecastRow[] {
  const me = db.profiles.find(p => p.id === vendorId);
  const rows = db.inventory.filter(r => r.vendor_id === vendorId);
  const week = 7 * 864e5;
  const trade = db.requests.filter(q => !me?.business_type || !q.business_type || q.business_type === me.business_type);
  return rows.map(r => {
    const name = r.item.toLowerCase();
    const history = Array.from({ length: 8 }, (_, w) => {
      const from = now - (8 - w) * week, to = from + week;
      return trade.filter(q => Date.parse(q.created_at) >= from && Date.parse(q.created_at) < to)
        .reduce((s, q) => s + itemsOf(q).filter(i => i.name.toLowerCase() === name).reduce((a, i) => a + i.quantity, 0), 0);
    });
    const recent = history.slice(-4).reduce((a, b) => a + b, 0) / 4, older = history.slice(0, 4).reduce((a, b) => a + b, 0) / 4;
    const slope = (recent - older) / 4;
    const trained=learnDemand(history);
    const forecast = trained?.forecast ?? Array.from({ length: 4 }, (_, k) => Math.max(0, Math.round(recent + slope * (k + 1))));
    const next4 = forecast.reduce((a, b) => a + b, 0);
    const safety = Math.ceil(next4 * 0.2);
    const qty = r.in_stock ? r.quantity : 0;
    return { method:trained?'Ridge trend · MAE '+trained.mae.toFixed(1)+' vs '+trained.baseline.toFixed(1)+' last-week baseline':'Moving average', id: r.id, item: r.item, category: r.category, quantity: qty, history, forecast, next4, low_stock: next4 > 0 && qty < forecast[0]! + forecast[1]!, reorder: Math.max(0, next4 + safety - qty), trend: (slope > 0.3 ? 'up' : slope < -0.3 ? 'down' : 'flat') as ForecastRow['trend'] };
  }).sort((a, b) => Number(b.low_stock) - Number(a.low_stock) || b.reorder - a.reorder || b.next4 - a.next4);
}

// ---------- Manager insights ----------
export type ManagerInsights = {
  spend_by_category: { name: string; value: number }[];
  vendors: { id: string; name: string; orders: number; spend: number; rating: number | null; on_time: number; response_hours: number | null }[];
  savings: { expected: number; actual: number; saved: number; invoices: number };
};

const categoryName = (item: string) => Object.values(catalogs).flat().find(x => x.items.some(it => it.name === item))?.name ?? 'Other';
const nameOf = (db: Db, id: string) => { const p = db.profiles.find(x => x.id === id); return p?.business_name || p?.display_name || 'Vendor'; };

export function managerInsights(db: Db, managerId: string): ManagerInsights {
  const paid = db.invoices.filter(i => i.manager_id === managerId && ['approved', 'dispatched', 'delivered'].includes(i.status));
  const cat = new Map<string, number>();
  paid.forEach(i => {
    const lines = i.lines?.length ? i.lines : [{ name: i.item, quantity: i.quantity, unit_price: i.unit_price, unit: '' }];
    lines.forEach(l => { const c = categoryName(l.name); cat.set(c, (cat.get(c) ?? 0) + l.quantity * l.unit_price); });
  });
  const vendors = [...new Set(paid.map(i => i.vendor_id))].map(id => {
    const mine = paid.filter(i => i.vendor_id === id);
    const jobs = db.jobs.filter(j => j.vendor_id === id && j.manager_id === managerId && j.status === 'completed');
    const onTime = jobs.filter(j => { const due = Date.parse(j.required_by); return Number.isNaN(due) || !j.completed_at || Date.parse(j.completed_at) <= due + 864e5; }).length;
    const times = db.responses.filter(r => r.vendor_id === id).flatMap(r => { const q = db.requests.find(x => x.id === r.request_id); return q ? [(Date.parse(r.created_at) - Date.parse(q.created_at)) / 36e5] : []; });
    const p = db.profiles.find(x => x.id === id);
    return { id, name: nameOf(db, id), orders: mine.length, spend: mine.reduce((s, i) => s + invoiceSum(i), 0), rating: p?.vendor_rating ?? null,
      on_time: jobs.length ? Math.round(onTime / jobs.length * 100) : 0, response_hours: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length * 10) / 10 : null };
  }).sort((a, b) => b.spend - a.spend);
  let expected = 0, actual = 0;
  paid.forEach(i => { const f = fairPriceFor(db, i); expected += (f.expected_min + f.expected_max) / 2; actual += f.actual; });
  return { spend_by_category: [...cat.entries()].map(([name, value]) => ({ name, value: Math.round(value) })).sort((a, b) => b.value - a.value), vendors, savings: { expected: Math.round(expected), actual: Math.round(actual), saved: Math.round(expected - actual), invoices: paid.length } };
}

// ---------- Quote ranking and dispatch scoring ----------
export type QuoteRank = { vendor_id: string; name: string; score: number; price: number | null; distance_km: number | null; rating: number | null; eta_hours: number | null; stock_share: number; rank: number };

const firstNumber = (s?: string) => { const m = s?.replace(/,/g, '').match(/\d+(\.\d+)?/); return m ? Number(m[0]) : null; };
export function etaHours(s?: string) {
  if (!s) return null; const n = firstNumber(s) ?? 1; const t = s.toLowerCase();
  return t.includes('week') ? n * 168 : t.includes('day') ? n * 24 : t.includes('hour') || t.includes('hr') ? n : t.includes('min') ? n / 60 : n * 24;
}

export function rankQuotesFor(db: Db, requestId: string): QuoteRank[] {
  const req = db.requests.find(r => r.id === requestId);
  if (!req) return [];
  const items = itemsOf(req);
  const rows = db.responses.filter(r => r.request_id === requestId && r.status === 'accepted').map(r => {
    const v = db.profiles.find(p => p.id === r.vendor_id);
    const dist = v?.latitude != null && v.longitude != null && req.latitude != null && req.longitude != null ? Math.round(distanceKm({ latitude: req.latitude, longitude: req.longitude }, { latitude: v.latitude, longitude: v.longitude }) * 10) / 10 : null;
    const stock = items.length ? items.filter(i => db.inventory.some(x => x.vendor_id === r.vendor_id && x.item === i.name && x.in_stock && x.quantity >= i.quantity)).length / items.length : 0;
    return { vendor_id: r.vendor_id, name: v?.business_name || v?.display_name || 'Vendor', price: firstNumber(r.price_range), distance_km: dist, rating: v?.vendor_rating ?? null, eta_hours: etaHours(r.delivery_eta), stock_share: stock };
  });
  const norm = (vals: (number | null)[], lowerIsBetter: boolean) => {
    const xs = vals.filter((x): x is number => x != null); const lo = Math.min(...xs), hi = Math.max(...xs);
    return vals.map(v => v == null || !xs.length ? 0.5 : hi === lo ? 1 : lowerIsBetter ? (hi - v) / (hi - lo) : (v - lo) / (hi - lo));
  };
  const p = norm(rows.map(r => r.price), true), d = norm(rows.map(r => r.distance_km), true), rt = norm(rows.map(r => r.rating), false), e = norm(rows.map(r => r.eta_hours), true);
  return rows.map((r, k) => ({ ...r, score: Math.round((p[k]! * 0.3 + d[k]! * 0.2 + rt[k]! * 0.2 + e[k]! * 0.15 + r.stock_share * 0.15) * 100), rank: 0 }))
    .sort((a, b) => b.score - a.score).map((r, k) => ({ ...r, rank: k + 1 }));
}

const LIVE_WINDOW_MS = 10 * 60 * 1000;
const isLive = (p: Pick<Profile, 'online' | 'live_at'>, now = Date.now()) => !!p.online && !!p.live_at && now - Date.parse(p.live_at) < LIVE_WINDOW_MS;
export type DispatchScore = { partner_id: string; name: string; distance_km: number | null; live: boolean; rating: number | null; vehicle: string; score: number };

export function scoreDispatch(db: Db, jobId: string): DispatchScore[] {
  const job = db.jobs.find(j => j.id === jobId);
  if (!job) return [];
  const pickup = job.pickup_lat != null && job.pickup_lng != null ? { latitude: job.pickup_lat, longitude: job.pickup_lng } : null;
  return db.accounts.filter(a => a.role === 'delivery').flatMap(a => {
    const p = db.profiles.find(x => x.id === a.id);
    if (!p || !p.partner_approved || p.latitude == null || p.longitude == null) return [];
    const km = pickup ? Math.round(distanceKm(pickup, { latitude: p.latitude, longitude: p.longitude }) * 10) / 10 : null;
    const live = isLive(p);
    const rating = p.partner_rating ?? null;
    return [{ partner_id: a.id, name: p.display_name || p.username, distance_km: km, live, rating, vehicle: p.vehicle || 'Vehicle not set',
      score: Math.round((live ? 35 : 10) + (km == null ? 15 : Math.max(0, 40 - km * 4)) + (rating ?? 4) * 5) }];
  }).sort((a, b) => b.score - a.score);
}
