/**
 * AI and ML service: numeric predictions and scores (fair price, delivery time, demand forecast,
 * manager insights, quote ranking, dispatch scoring).
 *
 * Built-in models are the pure functions in src/services/compute/pricing.ts, run over real data.
 * To plug in your own ML server, set ML_API_URL (and optionally ML_API_KEY) in Cloud secrets: each
 * call below first asks POST {ML_API_URL}/{task} and falls back to the built-in model when it does not
 * answer. Keep the names and shapes so screens do not change.
 */
import { read } from '@/lib/local/store';
import * as M from './compute/pricing';
export { classifyPrice, etaHours, estimateFor } from './compute/pricing';
export type { DeliveryEstimate, DispatchScore, FairPrice, ForecastRow, ManagerInsights, PricePosition, QuoteRank } from './compute/pricing';

type MlTask = 'fair_price' | 'demand_forecast' | 'delivery_eta' | 'trust_score' | 'anomalies';
let remote: boolean | null = null;
/** Ask the external ML server when one is configured. Returns null to use the built-in model. */
async function ml<T>(task: MlTask, input: Record<string, unknown>, valid: (x: unknown) => x is T): Promise<T | null> {
  
  try {
    const { mlPredictFn } = await import('@/lib/api/ai.functions');
    const r = await mlPredictFn({ data: { task, input } });
    if (r === null) { remote = remote ?? false; return null; }
    remote = true;
    return valid(r) ? r : null;
  } catch { return null; }
}
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object';

/** Expected unit price from the catalog and invoice prices this account can see. */
export const expectedUnitPrice = (item: string) => M.expectedUnitPrice(read(), item);
export const fairPriceFor = (invoice: Parameters<typeof M.fairPriceFor>[1]) => M.fairPriceFor(read(), invoice);

/** Fair-price band for an invoice, from prices across the whole market (computed on the server). */
export async function getFairPrice(invoiceId: string): Promise<M.FairPrice | null> {
  const inv = read().invoices.find(i => i.id === invoiceId);
  if (!inv) return null;
  const remoteAnswer = await ml('fair_price', { invoice: { lines: inv.lines, item: inv.item, quantity: inv.quantity, unit_price: inv.unit_price } },
    (x): x is M.FairPrice => isObj(x) && typeof x['expected_min'] === 'number' && typeof x['expected_max'] === 'number');
  if (remoteAnswer) return { ...remoteAnswer, actual: remoteAnswer.actual ?? M.fairPriceFor(read(), inv).actual, position: M.classifyPrice(remoteAnswer.actual ?? M.fairPriceFor(read(), inv).actual, remoteAnswer.expected_min, remoteAnswer.expected_max) };
  try {
    const { fairPriceFn } = await import('@/lib/api/insights.functions');
    return (await fairPriceFn({ data: { invoice_id: invoiceId } })) ?? M.fairPriceFor(read(), inv);
  } catch { return M.fairPriceFor(read(), inv); }
}

export async function getDeliveryEstimate(jobId: string): Promise<M.DeliveryEstimate | null> {
  const db = read();
  const job = db.jobs.find(j => j.id === jobId);
  if (!job) return null;
  const vehicle = job.partner_id ? db.profiles.find(p => p.id === job.partner_id)?.vehicle : undefined;
  const r = await ml('delivery_eta', { pickup: [job.pickup_lat, job.pickup_lng], drop: [job.drop_lat, job.drop_lng], size: job.size, weight_kg: job.weight_kg, vehicle: vehicle ?? null },
    (x): x is M.DeliveryEstimate => isObj(x) && typeof x['minutes'] === 'number' && typeof x['low'] === 'number' && typeof x['high'] === 'number');
  return r ?? M.estimateFor(job, vehicle);
}

export async function getDemandForecast(vendorId: string): Promise<M.ForecastRow[]> {
  const local = M.forecastFor(read(), vendorId);
  const r = await ml('demand_forecast', { vendor_id: vendorId, items: local.map(x => ({ id: x.id, item: x.item, history: x.history, quantity: x.quantity })) },
    (x): x is { rows: { id: string; forecast: number[] }[] } => isObj(x) && Array.isArray(x['rows']));
  if (!r) return local;
  return local.map(row => {
    const f = r.rows.find(x => x.id === row.id)?.forecast;
    if (!Array.isArray(f) || f.length !== 4 || !f.every(v=>Number.isFinite(v)&&v>=0)) return row;
    const next4 = f.reduce((a, b) => a + b, 0);
    return { ...row, method:"ML service", forecast: f, next4, low_stock: next4 > 0 && row.quantity < f[0]! + f[1]!, reorder: Math.max(0, next4 + Math.ceil(next4 * 0.2) - row.quantity) };
  });
}

export async function getManagerInsights(managerId: string): Promise<M.ManagerInsights> { return M.managerInsights(read(), managerId); }
export const rankQuotesFor = (requestId: string) => M.rankQuotesFor(read(), requestId);
export const scoreDispatch = (jobId: string) => M.scoreDispatch(read(), jobId);
