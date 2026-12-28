/**
 * Language model service: request drafting from plain text (English or Tamil), photo-based item
 * suggestions, quote summaries, invoice notes, dispatch explanations, the assistant drawer, AI
 * settings and the AI decision log.
 *
 * Model calls run on the server (src/lib/api/ai.functions.ts) through the provider set in server
 * environment variables: your own OpenAI-compatible model (AI_API_URL, e.g. Ollama with Qwen). When no model
 * answers, each feature falls back to built-in rules and says so. Nothing here acts on its own: every
 * suggestion waits for a person to approve, edit or reject it, and that choice is recorded with hashes.
 */
import { supabase } from '@/integrations/supabase/client';
import { read, refresh } from '@/lib/local/store';
import { getUser } from '@/lib/local/auth';
import { catalogFor, type CatalogCategory } from '@/lib/catalog';
import { averageColour, colourName } from '@/lib/image-tools';
import { itemsOf } from '@/lib/response-rules';
import { limit, tryAgainText } from '@/lib/rate-limit';
import { classifyPrice, expectedUnitPrice, rankQuotesFor, scoreDispatch, type DispatchScore, type PricePosition, type QuoteRank } from './ai-ml-service';
import { blocked, fail, kvGet, kvSet, ok, sha256Hex, type ServiceResult } from './kit';
import type { AiTaskResult } from '@/lib/api/ai.functions';

const me = () => { const u = getUser(); if (!u) throw new Error('Please sign in again.'); return u; };
/** Same limit as the server (10 per minute per account), checked early so the screen can say so. */
const aiLimit = <T,>(): ServiceResult<T> | null => { const u = getUser(); const r = limit('ai', u?.id ?? 'anon'); return r.allowed ? null : blocked<T>(tryAgainText(r), 'rate_limited', r.until); };

type Feature = 'request_draft' | 'item_photo' | 'assistant' | 'invoice_note' | 'quote_explain';
/** Run one AI task on the server. Returns null when the screen should use the built-in rules. */
async function runAiTask(feature: Feature, payload: Record<string, unknown>, lang: 'en' | 'ta' = 'en'): Promise<{ data: unknown; provider: string } | { limited: number } | null> {
  try {
    const { aiTaskFn } = await import('@/lib/api/ai.functions');
    const r: AiTaskResult = await aiTaskFn({ data: { feature, lang, payload } });
    if (r.status === 'ok') return { data: r.data, provider: r.provider };
    if (r.status === 'rate_limited') return { limited: r.until };
    return null;
  } catch (e) { console.error('AI task failed', e); return null; }
}

export type AiStatus = { configured: boolean; label: string; vision: boolean; ml_remote: boolean };
export async function getAiStatus(): Promise<AiStatus> {
  try { const { aiStatusFn } = await import('@/lib/api/ai.functions'); return await aiStatusFn(); }
  catch { return { configured: false, label: 'Built-in rules', vision: false, ml_remote: false }; }
}

export type AiFeature = 'request_draft' | 'item_photo' | 'quote_summary' | 'invoice_helper' | 'dispatch' | 'route_estimate' | 'assistant';
export const AI_FEATURES: { key: AiFeature; label: string; roles: string[] }[] = [
  { key: 'request_draft', label: 'Request drafting', roles: ['manager'] },
  { key: 'item_photo', label: 'Custom item from photo', roles: ['manager'] },
  { key: 'quote_summary', label: 'Quote summary', roles: ['manager'] },
  { key: 'invoice_helper', label: 'Invoice helper', roles: ['vendor'] },
  { key: 'route_estimate', label: 'Route estimation', roles: ['delivery'] },
  { key: 'dispatch', label: 'Dispatch suggestions', roles: ['vendor', 'delivery'] },
  { key: 'assistant', label: 'Assistant', roles: ['manager', 'vendor', 'delivery'] },
];

// ---------- Settings ----------
export type AiSettings = { features: Record<AiFeature, boolean>; language: 'en' | 'ta' };
const settingsKey = (uid: string) => `ai.settings.${uid}`;
const defaults: AiSettings = { features: { request_draft: true, item_photo: true, quote_summary: true, invoice_helper: true, dispatch: true, route_estimate: true, assistant: true }, language: 'en' };
export async function getAiSettings(): Promise<AiSettings> {
  const s = kvGet<AiSettings | null>(settingsKey(me().id), null);
  return s ? { features: { ...defaults.features, ...s.features }, language: s.language ?? 'en' } : defaults;
}
export async function saveAiSettings(s: AiSettings) { kvSet(settingsKey(me().id), s); return { success: true }; }

// ---------- Decision log ----------
export type AiDecision = 'approved' | 'edited' | 'rejected';
/** One AI decision record. `hash` = SHA-256(seq | actor | feature | decision | input_hash | output_hash | at | prev_hash). */
export type AiActivity = { id: string; feature: AiFeature; summary: string; decision: AiDecision; detail: string; at: string; audit_id: string;
  seq?: number | undefined; actor?: string | undefined; input_hash?: string | undefined; output_hash?: string | undefined; prev_hash?: string | undefined; hash?: string | undefined };
export const AI_GENESIS = '0'.repeat(64);
export type AiDecisionRecord = { id: string; seq: number; actor: string; feature: AiFeature; decision: AiDecision; input_hash: string; output_hash: string; prev_hash: string; hash: string; at: string; audit_id: string };
export const aiRecordInput = (r: Omit<AiDecisionRecord, 'hash' | 'id' | 'audit_id'>) => `${r.seq}|${r.actor}|${r.feature}|${r.decision}|${r.input_hash}|${r.output_hash}|${r.at}|${r.prev_hash}`;
export const aiRecordHash = (r: Omit<AiDecisionRecord, 'hash' | 'id' | 'audit_id'>) => sha256Hex(aiRecordInput(r));

/** Record what the AI suggested and what the person decided. The database chains it and writes the audit log. */
export async function recordAiDecision(input: { feature: AiFeature; summary: string; decision: AiDecision; detail?: string; input?: string; output?: string }) {
  me();
  const input_hash = await sha256Hex(input.input ?? `${input.feature}|${input.summary}|${input.detail ?? ''}`);
  const output_hash = await sha256Hex(input.output ?? `${input.decision}|${input.summary}`);
  const { data, error } = await supabase.rpc('record_ai_decision', { p_feature: input.feature, p_decision: input.decision, p_summary: input.summary.slice(0, 200), p_detail: (input.detail ?? '').slice(0, 300), p_input_hash: input_hash, p_output_hash: output_hash });
  if (error) throw new Error('Could not record your decision. Try again.');
  await refresh(['aiDecisions', 'activity', 'audit']);
  return { success: true, audit_id: (data as { audit_id?: string } | null)?.audit_id ?? '' };
}
export async function listAiActivity(): Promise<AiActivity[]> {
  await refresh(['aiDecisions']);
  return read().aiDecisions.map(r => ({ id: r.id, feature: r.feature as AiFeature, summary: r.summary, decision: r.decision, detail: r.detail, at: r.at_iso, audit_id: r.audit_id, seq: r.seq, actor: r.actor, input_hash: r.input_hash, output_hash: r.output_hash, prev_hash: r.prev_hash, hash: r.hash }))
    .sort((a, b) => (b.seq ?? 0) - (a.seq ?? 0));
}
/** Check one record's hash and its link to the record before it (on the server). */
export async function verifyAiRecord(id: string, opts?: { tamperTest?: boolean }): Promise<ServiceResult<{ ok: boolean; hash: string }>> {
  try {
    const { verifyAiRecordFn } = await import('@/lib/api/insights.functions');
    const r = await verifyAiRecordFn({ data: { id, tamper_test: !!opts?.tamperTest } });
    if (!r.found) return fail('Record not found.', 'missing');
    return ok({ ok: r.ok, hash: r.hash });
  } catch (e) { return fail(e instanceof Error ? e.message : 'Could not check the record.', 'network'); }
}
/** AI decision records with pseudonymous actors only (Ledger auditor). */
export async function listAuditorAiRecords(): Promise<{ id: string; seq: number; actor: string; feature: AiFeature; decision: AiDecision; input_hash: string; output_hash: string; at: string; prev_hash: string; hash: string }[]> {
  const { auditorDataFn } = await import('@/lib/api/insights.functions');
  return ((await auditorDataFn({ data: { view: 'ai' } })) as { ai: { id: string; seq: number; actor: string; feature: AiFeature; decision: AiDecision; input_hash: string; output_hash: string; at: string; prev_hash: string; hash: string }[] }).ai;
}

// ---------- Request drafting ----------
export type DraftLine = { category: string; category_slug: string; item: string; item_slug: string; quantity: number; unit: string };
export type RequestDraft = { lines: DraftLine[]; urgency: 'normal' | 'urgent'; notes: string; understood: string; source: string };

const TAMIL_WORDS: Record<string, string> = {
  'வெல்டர்': 'welder', 'வெல்டிங்': 'welder', 'தராசு': 'scale', 'எடை': 'scale', 'உலை': 'furnace', 'உருக்கு': 'melting', 'மோதிரம்': 'ring', 'வளையல்': 'bangle', 'சுத்தம்': 'cleaner',
  'பாலிஷ்': 'polishing', 'மெருகு': 'polishing', 'அச்சு': 'press', 'கம்பி': 'wire', 'ரோலிங்': 'rolling', 'மில்': 'mill', 'சுத்தி': 'hammer', 'பைல்': 'file', 'ஊதுகுழல்': 'torch', 'டார்ச்': 'torch',
};
const TAMIL_NUMBERS: Record<string, number> = { 'ஒன்று': 1, 'ஒரு': 1, 'இரண்டு': 2, 'மூன்று': 3, 'நான்கு': 4, 'ஐந்து': 5, 'ஆறு': 6, 'ஏழு': 7, 'எட்டு': 8, 'ஒன்பது': 9, 'பத்து': 10 };
const EN_NUMBERS: Record<string, number> = { one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, dozen: 12, twenty: 20 };
const STOP = new Set(['with', 'and', 'for', 'set', 'machine', 'system', 'high', 'the', 'kg']);

/** Built-in rules: plain text → request lines from the catalog. */
export function parseRequestText(text: string, businessType: string): Omit<RequestDraft, 'source'> | null {
  const cats = catalogFor(businessType);
  let t = ` ${text.toLowerCase()} `;
  for (const [ta, en] of Object.entries(TAMIL_WORDS)) t = t.split(ta).join(` ${en} `);
  for (const [ta, n] of Object.entries(TAMIL_NUMBERS)) t = t.split(ta).join(` ${n} `);
  const urgent = /urgent|asap|today|immediately|அவசர/.test(t);
  const segments = t.split(/,|;|\band\b|\balso\b|மற்றும்|\n|\./).map(s => s.trim()).filter(Boolean);
  const lines: DraftLine[] = [];
  for (const seg of segments) {
    const words = seg.split(/[^a-z0-9\u0B80-\u0BFF]+/).filter(Boolean);
    let best: { score: number; c: (typeof cats)[number]; i: (typeof cats)[number]['items'][number] } | null = null;
    for (const c of cats) for (const i of c.items) {
      const tokens = i.name.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !STOP.has(w));
      const score = tokens.filter(tk => words.some(w => w === tk || (w.length > 3 && (tk.startsWith(w) || w.startsWith(tk))))).length / Math.max(1, tokens.length) + tokens.filter(tk => words.includes(tk)).length * 0.01;
      if (score > 0 && (!best || score > best.score)) best = { score, c, i };
    }
    if (!best || best.score < 0.3) continue;
    const num = words.map(w => /^\d+$/.test(w) ? Number(w) : EN_NUMBERS[w]).find((n): n is number => typeof n === 'number' && n > 0 && n < 100000) ?? 1;
    const existing = lines.find(l => l.item_slug === best!.i.slug);
    if (existing) existing.quantity += num;
    else lines.push({ category: best.c.name, category_slug: best.c.slug, item: best.i.name, item_slug: best.i.slug, quantity: num, unit: 'piece' });
  }
  if (!lines.length) return null;
  return { lines, urgency: urgent ? 'urgent' : 'normal', notes: text.trim().slice(0, 400), understood: lines.map(l => `${l.quantity} × ${l.item}`).join(', ') + (urgent ? ' · urgent' : '') };
}

export async function draftRequest(text: string, businessType: string, lang: 'en' | 'ta' = 'en'): Promise<ServiceResult<RequestDraft>> {
  const rl = aiLimit<RequestDraft>(); if (rl) return rl;
  if (!text.trim()) return fail('Type or say what you need first.', 'empty');
  const cats = catalogFor(businessType);
  const catalog = cats.flatMap(c => c.items.map(i => ({ item_slug: i.slug, item: i.name, category: c.name }))).slice(0, 600);
  const ai = catalog.length ? await runAiTask('request_draft', { text, catalog }, lang) : null;
  if (ai && 'limited' in ai) return blocked('Too many AI requests. Try again in a minute.', 'rate_limited', ai.limited);
  if (ai) {
    const out = ai.data as { lines: { item_slug: string; quantity: number; unit?: string }[]; urgency?: 'normal' | 'urgent'; understood?: string };
    const lines: DraftLine[] = out.lines.flatMap(l => {
      const c = cats.find(x => x.items.some(i => i.slug === l.item_slug)); const i = c?.items.find(x => x.slug === l.item_slug);
      return c && i ? [{ category: c.name, category_slug: c.slug, item: i.name, item_slug: i.slug, quantity: Math.max(1, Math.round(l.quantity)), unit: l.unit || 'piece' }] : [];
    });
    if (lines.length) return { status: 'needs_approval', data: { lines, urgency: out.urgency ?? 'normal', notes: text.trim().slice(0, 400), understood: out.understood || lines.map(l => `${l.quantity} × ${l.item}`).join(', '), source: ai.provider }, message: 'Check the draft before it is added to your request.' };
  }
  const draft = parseRequestText(text, businessType);
  if (!draft) return fail("I couldn't match that to items in your catalog. Try naming the item, for example \"2 laser welders and 1 carat scale\".", 'not_understood');
  return { status: 'needs_approval', data: { ...draft, source: 'Built-in rules' }, message: 'Check the draft before it is added to your request.' };
}

// ---------- Quote summary ----------
export type RankedQuote = QuoteRank & { price_position: PricePosition | null };
export type QuoteTie = { vendor_ids: [string, string]; reason: string };
export type QuoteSummary = {
  ranking: RankedQuote[]; headline: string; explanation: string[];
  /** Usual total for the requested items; each quote's starting price is classified against it. */
  expected: { min: number; max: number; basis: string } | null;
  tie: QuoteTie | null;
};

const etaText = (h: number) => h >= 24 ? `${Math.round(h / 24)} day(s)` : `${Math.max(1, Math.round(h))} h`;
/** Two quotes tie when their overall scores match. The reason says where each one is stronger. */
export function findTie(ranking: QuoteRank[]): QuoteTie | null {
  const [a, b] = ranking;
  if (!a || !b || a.score !== b.score) return null;
  const wins = (x: QuoteRank, y: QuoteRank) => [
    x.price != null && y.price != null && x.price < y.price ? 'cheaper' : null,
    x.eta_hours != null && y.eta_hours != null && x.eta_hours < y.eta_hours ? 'faster' : null,
    x.distance_km != null && y.distance_km != null && x.distance_km < y.distance_km ? 'closer' : null,
    (x.rating ?? 0) > (y.rating ?? 0) ? 'better rated' : null,
    x.stock_share > y.stock_share ? 'has more in stock' : null,
  ].filter(Boolean).join(' and ');
  const wa = wins(a, b), wb = wins(b, a);
  const parts = [wa && `${a.name} is ${wa}`, wb && `${b.name} is ${wb}`].filter(Boolean);
  return { vendor_ids: [a.vendor_id, b.vendor_id], reason: `Both score ${a.score}/100. ${parts.length ? `${parts.join(', while ')}.` : 'They are level on price, speed, distance, rating and stock.'} Choose the one that matters more to you.` };
}

function expectedFor(requestId: string): QuoteSummary['expected'] {
  const req = read().requests.find(r => r.id === requestId);
  const items = req ? itemsOf(req) : [];
  if (!items.length) return null;
  let mid = 0; const bases = new Set<string>();
  for (const i of items) { const e = expectedUnitPrice(i.name); if (!e) return null; mid += e.mid * i.quantity; bases.add(e.basis); }
  return { min: Math.round(mid * 0.85), max: Math.round(mid * 1.15), basis: [...bases].join(' and ') };
}

/** Rank the accepted quotes for a request (optionally only the vendors ticked for comparison). */
export async function summarizeQuotes(requestId: string, onlyVendors?: string[]): Promise<ServiceResult<QuoteSummary>> {
  const ranking = rankQuotesFor(requestId).filter(r => !onlyVendors?.length || onlyVendors.includes(r.vendor_id)).map((r, k) => ({ ...r, rank: k + 1 }));
  if (!ranking.length) return fail('No accepted quotes to compare yet.', 'no_quotes');
  const expected = expectedFor(requestId);
  const ranked: RankedQuote[] = ranking.map(r => ({ ...r, price_position: r.price != null && expected ? classifyPrice(r.price, expected.min, expected.max) : null }));
  const tie = findTie(ranking);
  const top = ranking[0]!;
  const why = [
    top.price != null ? `starting price ₹${top.price.toLocaleString('en-IN')}` : null,
    top.distance_km != null ? `${top.distance_km} km away` : null,
    top.rating != null ? `rated ${top.rating}` : 'a new vendor',
    top.eta_hours != null ? `delivers in about ${etaText(top.eta_hours)}` : null,
    top.stock_share ? `${Math.round(top.stock_share * 100)}% of items in stock` : null,
  ].filter(Boolean);
  const explanation = ranking.map(r => `${r.rank}. ${r.name} — score ${r.score}/100${r.price != null ? `, from ₹${r.price.toLocaleString('en-IN')}` : ''}${r.distance_km != null ? `, ${r.distance_km} km` : ''}${r.rating != null ? `, ★ ${r.rating}` : ', new'}${r.eta_hours != null ? `, about ${etaText(r.eta_hours)}` : ''}.`);
  const headline = tie ? `${ranking[0]!.name} and ${ranking[1]!.name} are tied.` : ranking.length === 1 ? `${top.name} is the only accepted vendor: ${why.join(', ')}.` : `${top.name} looks best: ${why.join(', ')}.`;
  return { status: 'needs_approval', data: { ranking: ranked, headline, explanation, expected, tie } };
}

// ---------- Invoice helper (Vendor) ----------
export type InvoiceSuggestion = { prices: { name: string; suggested: number | null; basis: string }[]; note: string; source: string };
export async function suggestInvoice(requestId: string, lang: 'en' | 'ta' = 'en'): Promise<ServiceResult<InvoiceSuggestion>> {
  { const rl = aiLimit<InvoiceSuggestion>(); if (rl) return rl; }
  const u = me(); const db = read();
  const req = db.requests.find(r => r.id === requestId);
  if (!req) return fail('This request is no longer available.', 'missing');
  const prices = itemsOf(req).map(i => {
    const mine = db.inventory.find(x => x.vendor_id === u.id && x.item === i.name && x.unit_price > 0);
    if (mine) return { name: i.name, suggested: mine.unit_price, basis: 'your catalog price' };
    const e = expectedUnitPrice(i.name);
    return e ? { name: i.name, suggested: e.mid, basis: e.basis } : { name: i.name, suggested: null, basis: 'no price history yet — enter your price' };
  });
  const p = db.profiles.find(x => x.id === u.id);
  const fallback = `Thank you for choosing ${p?.business_name || 'us'}. Prices include standard packing. Goods are genuine with manufacturer warranty where applicable. Payment due on delivery.${req.urgency === 'urgent' ? ' Marked urgent — we will dispatch as soon as possible.' : ''}`;
  const ai = await runAiTask('invoice_note', { business_name: p?.business_name ?? '', title: req.title, urgent: req.urgency === 'urgent' }, lang);
  if (ai && 'limited' in ai) return { status: 'needs_approval', data: { prices, note: fallback, source: 'Built-in rules' } };
  return { status: 'needs_approval', data: { prices, note: ai ? (ai.data as { note: string }).note : fallback, source: ai ? ai.provider : 'Built-in rules' } };
}

// ---------- Dispatch suggestion (Vendor) ----------
export type DispatchSuggestion = { pick: DispatchScore; reasons: string[]; others: DispatchScore[] };
export async function suggestDispatch(jobId: string): Promise<ServiceResult<DispatchSuggestion>> {
  const ranked = scoreDispatch(jobId);
  if (!ranked.length) return fail('No approved delivery partners with a shared location yet.', 'empty');
  const pick = ranked[0]!;
  const reasons = [pick.live ? 'Live right now' : 'Recently active', pick.distance_km != null ? `${pick.distance_km} km from your shop` : 'Distance unknown', pick.rating != null ? `Rated ${pick.rating} by vendors` : 'New partner', pick.vehicle];
  return { status: 'needs_approval', data: { pick, reasons, others: ranked.slice(1, 4) } };
}

// ---------- Assistant ----------
export type ChatTurn = { from: 'you' | 'ai'; text: string };
export type AssistantLang = 'en' | 'ta';
type Answer = { match: RegExp; roles?: string[]; reply: string; ta: string };
const ANSWERS: Answer[] = [
  { match: /new request|create request|draft|order|புதிய கோரிக்கை|கோரிக்கை|ஆர்டர்/i, roles: ['manager'],
    reply: 'Open New request from the menu. Tap "Tap to choose a category" to pick items from your catalog, or "Add a custom item" for anything not in the list. Then add delivery details, choose vendors and send.',
    ta: 'மெனுவில் "புதிய கோரிக்கை" திறக்கவும். உங்கள் பட்டியலிலிருந்து பொருட்களைத் தேர்ந்தெடுக்க வகையைத் தட்டவும்; பட்டியலில் இல்லாதவற்றுக்கு "Add a custom item" பயன்படுத்தவும். பிறகு டெலிவரி விவரங்கள், விற்பனையாளர்களைத் தேர்ந்து அனுப்பவும்.' },
  { match: /compare|best vendor|quote|ஒப்பிட|விலைப்புள்ளி/i, roles: ['manager'],
    reply: 'Open the request, go to Accepted, tick two or more vendors and press Compare. Price, distance, rating and delivery time sit side by side, and you choose.',
    ta: 'கோரிக்கையைத் திறந்து "ஏற்றுக்கொண்டவை" பகுதியில் இரண்டு அல்லது மேற்பட்ட விற்பனையாளர்களைத் தேர்ந்து ஒப்பிடவும். விலை, தூரம், மதிப்பீடு, டெலிவரி நேரம் அருகருகே தெரியும்; தேர்வு உங்களுடையது.' },
  { match: /invoice|bill|விலைப்பட்டியல்|இன்வாய்ஸ்/i, roles: ['vendor'],
    reply: 'After you are selected, open the request and press Create invoice. "Suggest prices" fills prices from your catalog for you to check and approve.',
    ta: 'நீங்கள் தேர்வு செய்யப்பட்ட பிறகு கோரிக்கையைத் திறந்து "விலைப்பட்டியல் உருவாக்கு" அழுத்தவும். "விலைகளைப் பரிந்துரை" உங்கள் பட்டியலிலிருந்து விலைகளை நிரப்பும்; நீங்கள் சரிபார்த்து அனுமதிக்கவும்.' },
  { match: /partner|dispatch|delivery job|பங்குதாரர்|டெலிவரி வேலை/i, roles: ['vendor'],
    reply: 'Once the manager approves your invoice, create a delivery job in Orders and delivery. "Suggest a partner" ranks live partners nearby; you still send the offer.',
    ta: 'மேலாளர் விலைப்பட்டியலை அனுமதித்ததும் "ஆர்டர்கள்" பகுதியில் டெலிவரி வேலையை உருவாக்கவும். "பங்குதாரரைப் பரிந்துரை" அருகிலுள்ள பங்குதாரர்களை வரிசைப்படுத்தும்; அனுப்புவது நீங்கள்தான்.' },
  { match: /code|otp|pickup|drop|unlock|குறியீடு|ஓடிபி|பிக்அப்/i,
    reply: 'Handover codes unlock only when your live location is within 200 m of the pickup or drop point. Ask the vendor for the pickup code and the manager for the delivery code.',
    ta: 'நீங்கள் பிக்அப் அல்லது டிராப் இடத்திலிருந்து 200 மீட்டருக்குள் இருக்கும்போது மட்டுமே குறியீடு திறக்கும். பிக்அப் குறியீட்டை விற்பனையாளரிடமும், டெலிவரி குறியீட்டை மேலாளரிடமும் கேளுங்கள்.' },
  { match: /earn|payout|bank|வருமானம்|சம்பாத்|வங்கி|பணம் பெறும்/i, roles: ['delivery'],
    reply: 'Earnings and payouts shows your weekly totals. Changing payout details in Partner details needs a fresh confirmation for safety.',
    ta: '"வருமானம்" பகுதியில் வாராந்திர மொத்தம் உள்ளது. "பங்குதாரர் விவரங்கள்" பகுதியில் பணம் பெறும் விவரங்களை மாற்ற புதிய உறுதிப்படுத்தல் தேவை.' },
  { match: /escrow|payment hold|payment|release|refund|பணம்|ரீஃபண்ட்/i,
    reply: 'For approved invoices the payment is shown as held. It is released after the delivery code is accepted. A dispute is decided automatically after 24 hours: refund if the delivery code was never accepted, release otherwise. Payment is cash on delivery.',
    ta: 'அனுமதிக்கப்பட்ட விலைப்பட்டியலின் பணம் நிறுத்தி வைக்கப்படும். டெலிவரி குறியீடு ஏற்கப்பட்ட பிறகு விடுவிக்கப்படும். புகார் 24 மணி நேரத்தில் தானாக முடிவு செய்யப்படும். பணம் டெலிவரியின் போது செலுத்தப்படும்.' },
  { match: /trust|score|rating|நம்பிக்கை|மதிப்பீடு/i,
    reply: 'Your trust score is worked out automatically from documents, completed orders, ratings, response time and cancellations. Tap the score badge to see each part.',
    ta: 'உங்கள் நம்பிக்கை மதிப்பெண் ஆவணங்கள், முடிந்த ஆர்டர்கள், மதிப்பீடுகள், பதில் நேரம், ரத்துகள் ஆகியவற்றிலிருந்து தானாகக் கணக்கிடப்படுகிறது. ஒவ்வொரு பகுதியையும் பார்க்க மதிப்பெண்ணைத் தட்டவும்.' },
  { match: /catalog|item|welder|furnace|mill|scale|பட்டியல்|பொருள்/i,
    reply: 'Your catalog follows the business type chosen at setup. Open New request, pick a category to see its items, or search by item name.',
    ta: 'உங்கள் பட்டியல் அமைப்பின்போது தேர்ந்த வணிக வகையைப் பொறுத்தது. புதிய கோரிக்கையில் ஒரு பிரிவைத் தேர்ந்து பொருட்களைப் பார்க்கவும், அல்லது பெயரால் தேடவும்.' },
  { match: /two.?step|mfa|security|password|பாதுகாப்பு|கடவுச்சொல்|சரிபார்ப்|இரண்டு-படி/i,
    reply: 'Open Security centre from your menu to turn on two-step verification with an authenticator app, see sign-ins and check the tamper-evident audit log.',
    ta: 'இரண்டு-படி சரிபார்ப்பை இயக்க, உள்நுழைவுகளைப் பார்க்க, தணிக்கைப் பதிவைச் சரிபார்க்க மெனுவில் "பாதுகாப்பு மையம்" திறக்கவும்.' },
];
const FALLBACK = { en: 'I can help with requests, quotes, invoices, deliveries, codes, trust scores and security settings. Try asking "how do I compare quotes?"', ta: 'கோரிக்கைகள், விலைப்புள்ளிகள், விலைப்பட்டியல்கள், டெலிவரி, குறியீடுகள், பாதுகாப்பு பற்றி உதவ முடியும். "விலைப்புள்ளிகளை எப்படி ஒப்பிடுவது?" என்று கேட்டுப் பாருங்கள்.' };

/** Built-in rules answer for a question. */
export function assistantReply(role: string, question: string, lang: AssistantLang = 'en'): string {
  const hit = ANSWERS.find(a => a.match.test(question) && (!a.roles || a.roles.includes(role)));
  return hit ? (lang === 'ta' ? hit.ta : hit.reply) : FALLBACK[lang];
}

export const ASSISTANT_PROMPTS: Record<string, Record<AssistantLang, string[]>> = {
  manager: { en: ['How do I compare quotes?', 'How do I create a new request?', 'How does the payment hold work?', 'What is in my catalog?'],
    ta: ['விலைப்புள்ளிகளை எப்படி ஒப்பிடுவது?', 'புதிய கோரிக்கையை எப்படி உருவாக்குவது?', 'பணம் நிறுத்தி வைப்பு எப்படி வேலை செய்கிறது?', 'என் பட்டியலில் என்ன உள்ளது?'] },
  vendor: { en: ['How do I fill an invoice?', 'How do I pick a delivery partner?', 'How is my trust score worked out?', 'How do I turn on two-step verification?'],
    ta: ['விலைப்பட்டியலை எப்படி நிரப்புவது?', 'டெலிவரி பங்குதாரரை எப்படித் தேர்வு செய்வது?', 'என் நம்பிக்கை மதிப்பெண் எப்படிக் கணக்கிடப்படுகிறது?', 'இரண்டு-படி சரிபார்ப்பை எப்படி இயக்குவது?'] },
  delivery: { en: ['When does the pickup code unlock?', 'Where are my earnings?', 'How is my trust score worked out?', 'How do I change payout details?'],
    ta: ['பிக்அப் குறியீடு எப்போது திறக்கும்?', 'என் வருமானம் எங்கே?', 'என் நம்பிக்கை மதிப்பெண் எப்படிக் கணக்கிடப்படுகிறது?', 'பணம் பெறும் விவரங்களை எப்படி மாற்றுவது?'] },
};

export async function askAssistant(role: string, history: ChatTurn[], opts?: { lang?: AssistantLang }): Promise<ServiceResult<{ reply: string; source: string }>> {
  { const rl = aiLimit<{ reply: string; source: string }>(); if (rl) return rl; }
  const lang = opts?.lang ?? 'en';
  const last = [...history].reverse().find(t => t.from === 'you')?.text ?? '';
  if (!last.trim()) return fail(lang === 'ta' ? 'மன்னிக்கவும், புரியவில்லை. வேறு விதமாகக் கேளுங்கள்.' : "Sorry, I couldn't understand that. Try asking another way.", 'not_understood');
  const ai = await runAiTask('assistant', { role, history: history.slice(-20).map(t => ({ from: t.from, text: t.text.slice(0, 2000) })) }, lang);
  if (ai && 'limited' in ai) return blocked('Too many AI requests. Try again in a minute.', 'rate_limited', ai.limited);
  if (ai) return ok({ reply: (ai.data as { reply: string }).reply, source: ai.provider });
  return ok({ reply: assistantReply(role, last, lang), source: 'Built-in rules' });
}

// ---------- Custom item from a photo (Manager) ----------
export type FieldGuess<T> = { value: T; confidence: number };
export type ItemImageInput = { name: string; dataUrl?: string | undefined; hint?: string | undefined; averageColour?: [number, number, number] | null | undefined };
export type ItemImageAnalysis = {
  category: FieldGuess<{ slug: string | null; name: string }>;
  name: FieldGuess<string>;
  catalog_match: { category_slug: string; item_slug: string; item_name: string } | null;
  specs: (FieldGuess<string> & { key: string })[];
  unit: FieldGuess<string>;
  quantity: FieldGuess<number>;
  alternatives: string[];
  /** Which engine produced the suggestion ("Built-in rules" when no vision model answered). */
  source: string;
};
export const NAME_CONFIDENCE_MIN = 0.4;
export const confidenceLevel = (c: number): 'High' | 'Medium' | 'Low' => (c >= 0.75 ? 'High' : c >= 0.5 ? 'Medium' : 'Low');
export const isLowConfidence = (r: ItemImageAnalysis) => r.name.confidence < NAME_CONFIDENCE_MIN;

const PHOTO_NOISE = new Set(['img', 'image', 'photo', 'pic', 'picture', 'dsc', 'dcim', 'whatsapp', 'screenshot', 'scan', 'camera', 'file', 'jpg', 'jpeg', 'png', 'webp', 'heic', 'final', 'new', 'copy', 'edit', 'pxl', 'mvimg', 'the', 'and', 'for', 'with', 'this', 'that', 'need', 'some', 'like', 'item', 'thing']);
const MATERIALS = ['stainless steel', 'steel', 'brass', 'copper', 'gold', 'silver', 'aluminium', 'aluminum', 'iron', 'plastic', 'wood', 'wooden', 'glass', 'ceramic', 'rubber', 'leather', 'cotton', 'silk', 'nylon', 'paper'];
const BRANDS = ['bosch', 'stanley', 'taparia', '3m', 'philips', 'havells', 'godrej', 'prestige', 'samsung', 'lg', 'dettol', 'colgate', 'tata', 'amul', 'nestle', 'loreal', 'wella', 'ray-ban', 'titan', 'hp', 'dell', 'lenovo', 'makita', 'dewalt'];
const UNIT_WORDS: Record<string, string> = { box: 'box', boxes: 'box', pack: 'pack', packs: 'pack', packet: 'pack', set: 'set', sets: 'set', kg: 'kg', litre: 'litre', liter: 'litre', bottle: 'bottle', strip: 'strip', pair: 'pair', roll: 'roll', dozen: 'dozen' };
const titleCase = (t: string) => t.replace(/\b[a-z]/g, c => c.toUpperCase());
const clamp01 = (n: number) => Math.round(Math.max(0, Math.min(0.97, n)) * 100) / 100;
const photoWords = (text: string) => text.toLowerCase().replace(/\.(jpe?g|png|webp|heic)\b/g, ' ').split(/[^a-z0-9-]+/).flatMap(w => w.split('-'))
  .filter(w => w.length > 2 && !PHOTO_NOISE.has(w) && !/^\d+$/.test(w) && !/^(19|20)\d{2}\d*$/.test(w) && !/^\d+[a-z]{1,4}$/.test(w));

/** Built-in rules when no vision model is available: file name + typed hint + main colour. Deterministic. */
export function guessItemFromPhoto(images: ItemImageInput[], ctx: { businessType: string | null; categories: CatalogCategory[] }): ItemImageAnalysis {
  const hint = images.map(i => i.hint ?? '').find(Boolean) ?? '';
  const raw = [hint, ...images.map(i => i.name)].join(' ');
  const words = [...new Set(photoWords(raw))];
  const ranked = ctx.categories.flatMap(c => c.items.map(i => {
    const tokens = i.name.toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length > 2 && !STOP.has(t));
    const hit = tokens.filter(t => words.some(w => w === t || (w.length > 3 && (t.startsWith(w) || w.startsWith(t))))).length;
    return { c, i, score: tokens.length ? hit / tokens.length : 0 };
  })).filter(x => x.score > 0).sort((a, b) => b.score - a.score);
  const best = ranked[0] && ranked[0].score >= 0.5 ? ranked[0] : null;
  const typed = words.filter(w => !MATERIALS.includes(w) && !BRANDS.includes(w) && !UNIT_WORDS[w]).slice(0, 4).join(' ');

  let name: FieldGuess<string>;
  if (!best && !typed) name = { value: 'Unidentified item', confidence: 0.2 };
  else if (best) name = { value: best.i.name, confidence: clamp01(0.5 + 0.4 * best.score) };
  else name = { value: titleCase(typed), confidence: clamp01(0.45 + Math.min(3, typed.split(' ').length) * 0.05) };

  const catByWord = !best ? ctx.categories.find(c => words.some(w => w.length > 3 && c.name.toLowerCase().includes(w))) ?? ranked[0]?.c : undefined;
  const category: ItemImageAnalysis['category'] = best ? { value: { slug: best.c.slug, name: best.c.name }, confidence: 0.86 }
    : catByWord ? { value: { slug: catByWord.slug, name: catByWord.name }, confidence: 0.5 }
    : { value: { slug: null, name: 'Other category' }, confidence: 0.3 };

  const specs: ItemImageAnalysis['specs'] = [];
  const colour = images.find(i => i.averageColour)?.averageColour;
  const cn = colour ? colourName(colour) : null;
  if (cn) specs.push({ key: 'Colour', value: cn.name, confidence: clamp01(0.48 + cn.saturation * 0.35) });
  const lower = raw.toLowerCase();
  const material = MATERIALS.find(m => lower.includes(m));
  if (material) specs.push({ key: 'Material', value: titleCase(material.replace('aluminum', 'aluminium')), confidence: 0.85 });
  const size = raw.match(/(\d+(?:\.\d+)?)\s?(mm|cm|inch|in|kg|gm|g|ml|ltr|l|ton|w|v)\b/i);
  if (size) specs.push({ key: 'Size', value: `${size[1]} ${size[2]!.toLowerCase()}`, confidence: 0.8 });
  const brand = BRANDS.find(b => new RegExp(`\\b${b}\\b`).test(lower));
  if (brand) specs.push({ key: 'Brand', value: titleCase(brand), confidence: 0.75 });
  const label = raw.split(/[^A-Za-z0-9-]+/).find(w => /^[A-Za-z]{1,4}-?\d{2,}[A-Za-z0-9]*$/.test(w) && !/^(img|dsc|pxl|vid)/i.test(w));
  if (label) specs.push({ key: 'Text on label', value: label.toUpperCase(), confidence: 0.6 });

  const unitWord = words.find(w => UNIT_WORDS[w]);
  const unit = { value: unitWord ? UNIT_WORDS[unitWord]! : 'piece', confidence: unitWord ? 0.72 : 0.55 };
  const qm = hint.match(/(?:x\s?(\d{1,5})\b)|(?:\b(\d{1,5})\s?(?:pcs|pieces|nos|units|boxes|packs|sets|x)\b)/i);
  const quantity = { value: qm ? Number(qm[1] ?? qm[2]) : 1, confidence: qm ? 0.7 : 0.4 };
  const alternatives = [...new Set([...ranked.filter(r => r.i.name !== name.value).slice(0, 2).map(r => r.i.name), ...(best && typed ? [titleCase(typed)] : [])])].filter(a => a && a !== name.value).slice(0, 3);
  return { category, name, catalog_match: best ? { category_slug: best.c.slug, item_slug: best.i.slug, item_name: best.i.name } : null, specs, unit, quantity, alternatives, source: 'Built-in rules' };
}

/** Look at up to 3 photos of an item and suggest what it is. The manager always reviews the result. */
export async function analyseItemImage(image: ItemImageInput | ItemImageInput[], ctx: { businessType: string | null; categories: CatalogCategory[] }, lang: 'en' | 'ta' = 'en'): Promise<ServiceResult<ItemImageAnalysis>> {
  { const rl = aiLimit<ItemImageAnalysis>(); if (rl) return rl; }
  const images = (Array.isArray(image) ? image : [image]).slice(0, 3);
  if (!images.length) return fail('Add a photo first.', 'empty');
  const urls = images.map(i => i.dataUrl).filter((u): u is string => !!u && u.startsWith('data:image/'));
  if (urls.length) {
    const ai = await runAiTask('item_photo', { images: urls, hint: images.map(i => i.hint ?? '').find(Boolean) ?? '', categories: ctx.categories.slice(0, 40).map(c => ({ slug: c.slug, name: c.name, items: c.items.map(i => ({ slug: i.slug, name: i.name })) })) }, lang);
    if (ai && 'limited' in ai) return blocked('Too many AI requests. Try again in a minute.', 'rate_limited', ai.limited);
    if (ai) {
      const d = ai.data as { name: string; confidence: number; category_slug?: string | null; catalog_item_slug?: string | null; specs?: { key: string; value: string; confidence: number }[]; unit?: string; quantity?: number; alternatives?: string[] };
      const cat = ctx.categories.find(c => c.slug === d.category_slug) ?? ctx.categories.find(c => c.items.some(i => i.slug === d.catalog_item_slug));
      const item = cat?.items.find(i => i.slug === d.catalog_item_slug);
      return { status: 'needs_approval', message: 'AI suggestion, you review. Nothing is added until you press Apply.', data: {
        category: cat ? { value: { slug: cat.slug, name: cat.name }, confidence: d.confidence } : { value: { slug: null, name: 'Other category' }, confidence: 0.3 },
        name: { value: item?.name ?? d.name, confidence: d.confidence },
        catalog_match: cat && item ? { category_slug: cat.slug, item_slug: item.slug, item_name: item.name } : null,
        specs: (d.specs ?? []).map(s => ({ key: s.key, value: s.value, confidence: s.confidence })),
        unit: { value: d.unit || 'piece', confidence: d.unit ? 0.7 : 0.5 },
        quantity: { value: d.quantity ?? 1, confidence: d.quantity ? 0.7 : 0.4 },
        alternatives: d.alternatives ?? [], source: ai.provider,
      } };
    }
  }
  const withColour = await Promise.all(images.map(async i => i.averageColour !== undefined || !i.dataUrl ? i : { ...i, averageColour: await averageColour(i.dataUrl) }));
  return { status: 'needs_approval', data: guessItemFromPhoto(withColour, ctx), message: 'Suggestion from built-in rules (no vision model answered). Check every field before applying.' };
}
