/**
 * AI gateway for the app. Every feature returns a draft that a person approves, edits or rejects;
 * nothing here writes business data. Output must match a schema or it is rejected. Calls are limited
 * to 10 per minute per account. If no model is reachable the screen falls back to the built-in rules.
 *
 * To add a new AI feature: add a case to TASKS below (prompt + output schema), then call
 * `runAiTask('<name>', payload)` from src/services/llm-service.ts.
 */
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

const LANG = { en: 'English', ta: 'Tamil' } as const;

const draftOut = z.object({
  lines: z.array(z.object({ item_slug: z.string().max(120), quantity: z.number().positive().max(100000), unit: z.string().max(20).optional() })).max(50),
  urgency: z.enum(['normal', 'urgent']).optional(),
  understood: z.string().max(400).optional(),
});
const photoOut = z.object({
  name: z.string().max(120), confidence: z.number().min(0).max(1),
  category_slug: z.string().max(80).nullable().optional(), catalog_item_slug: z.string().max(120).nullable().optional(),
  specs: z.array(z.object({ key: z.string().max(40), value: z.string().max(120), confidence: z.number().min(0).max(1) })).max(8).optional(),
  unit: z.string().max(20).optional(), quantity: z.number().positive().max(100000).optional(),
  alternatives: z.array(z.string().max(120)).max(3).optional(),
});
const replyOut = z.object({ reply: z.string().min(1).max(3000) });
const noteOut = z.object({ note: z.string().min(1).max(800) });
const explainOut = z.object({ headline: z.string().max(300), explanation: z.array(z.string().max(300)).max(10) });

const input = z.object({
  feature: z.enum(['request_draft', 'item_photo', 'assistant', 'invoice_note', 'quote_explain']),
  lang: z.enum(['en', 'ta']).default('en'),
  payload: z.record(z.unknown()),
});

export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
export type AiTaskResult = { status: 'ok'; data: Json; provider: string } | { status: 'fallback'; reason: 'not_configured' | 'unreachable' | 'invalid_output' } | { status: 'rate_limited'; until: number };

export const aiStatusFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { aiProviderInfo } = await import('./ai-provider.server');
    const i = aiProviderInfo();
    return { configured: i.configured, label: i.label, vision: i.vision, ml_remote: !!process.env['ML_API_URL'] };
  });

export const aiTaskFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => input.parse(d))
  .handler(async ({ data, context }): Promise<AiTaskResult> => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { aiComplete, aiProviderInfo, parseJson, untrusted, UNTRUSTED_RULE } = await import('./ai-provider.server');
    const info = aiProviderInfo();
    if (!info.configured) return { status: 'fallback', reason: 'not_configured' };

    // 10 requests per minute per account.
    const since = new Date(Date.now() - 60_000).toISOString();
    const { data: recent } = await supabaseAdmin.from('ai_requests').select('at').eq('user_id', context.userId).gte('at', since).order('at');
    if ((recent?.length ?? 0) >= 10) return { status: 'rate_limited', until: Date.parse(recent![0]!.at) + 60_000 };

    const lang = LANG[data.lang];
    const p = data.payload;
    const base = `You are the Storeverse assistant for a B2B procurement marketplace (managers buy, vendors sell, delivery partners deliver). ${UNTRUSTED_RULE}`;
    let call: Parameters<typeof aiComplete>[0];
    let schema: z.ZodTypeAny;
    switch (data.feature) {
      case 'request_draft': {
        const catalog = z.array(z.object({ item_slug: z.string(), item: z.string(), category: z.string() })).max(600).parse(p['catalog']);
        schema = draftOut;
        call = { json: true, maxTokens: 700, system: `${base} Turn a manager's description (English or Tamil) into request lines. Use ONLY item_slug values from the catalog list. Return JSON: {"lines":[{"item_slug":string,"quantity":number,"unit":string}],"urgency":"normal"|"urgent","understood":string}. "understood" is one short sentence in ${lang}.`,
          messages: [{ role: 'user', text: `Catalog (item_slug — item — category):\n${catalog.map(c => `${c.item_slug} — ${c.item} — ${c.category}`).join('\n')}\n\nManager wrote:\n${untrusted(String(p['text'] ?? '').slice(0, 2000))}\n\nReturn JSON.` }] };
        break;
      }
      case 'item_photo': {
        const images = z.array(z.string().startsWith('data:image/').max(3_000_000)).min(1).max(3).parse(p['images']);
        const cats = z.array(z.object({ slug: z.string(), name: z.string(), items: z.array(z.object({ slug: z.string(), name: z.string() })) })).max(40).parse(p['categories']);
        schema = photoOut;
        call = { json: true, vision: true, maxTokens: 600, system: `${base} Identify the product in the photos for a purchase request. Prefer a catalog item when it clearly matches. Return JSON: {"name":string,"confidence":0..1,"category_slug":string|null,"catalog_item_slug":string|null,"specs":[{"key":"Colour"|"Material"|"Size"|"Brand"|"Text on label","value":string,"confidence":0..1}],"unit":string,"quantity":number,"alternatives":[string]}. Write names in ${lang}.`,
          messages: [{ role: 'user', text: `Catalog:\n${cats.map(c => `${c.slug} (${c.name}): ${c.items.map(i => `${i.slug}=${i.name}`).join(', ')}`).join('\n')}\nHint from the manager: ${untrusted(String(p['hint'] ?? '').slice(0, 300))}\nReturn JSON.`, images }] };
        break;
      }
      case 'assistant': {
        const history = z.array(z.object({ from: z.enum(['you', 'ai']), text: z.string().max(2000) })).max(20).parse(p['history']);
        const role = z.enum(['manager', 'vendor', 'delivery', 'auditor']).parse(p['role']);
        schema = replyOut;
        call = { json: true, maxTokens: 600, system: `${base} The user is a ${role}. Explain how to use the app in short, plain steps. App facts: requests are broadcast to vendors of the same trade; vendors accept or reject; the manager selects one vendor; the vendor sends an invoice; approving it holds the payment in escrow; the vendor creates a delivery job and assigns a partner; pickup and delivery codes unlock only within 200 m; payment is released after the delivery code is accepted; trust scores use documents, history, ratings, response time and cancellations; Security centre has two-step verification and the audit log. Answer in ${lang}. Return JSON: {"reply":string}.`,
          messages: history.map(t => ({ role: t.from === 'you' ? 'user' as const : 'assistant' as const, text: t.from === 'you' ? untrusted(t.text) : t.text })).concat([{ role: 'user', text: 'Return JSON.' }]) };
        break;
      }
      case 'invoice_note': {
        schema = noteOut;
        call = { json: true, maxTokens: 300, system: `${base} Write a short, polite invoice note (2–3 sentences) for a vendor. Do not invent prices or promises beyond standard packing and warranty. Answer in ${lang}. Return JSON: {"note":string}.`,
          messages: [{ role: 'user', text: `Vendor: ${untrusted(String(p['business_name'] ?? ''))}\nRequest: ${untrusted(String(p['title'] ?? ''))}\nUrgent: ${p['urgent'] ? 'yes' : 'no'}\nReturn JSON.` }] };
        break;
      }
      case 'quote_explain': {
        schema = explainOut;
        call = { json: true, maxTokens: 500, system: `${base} Explain a quote ranking to a manager in ${lang}. Keep the given order and scores; do not change numbers. Return JSON: {"headline":string,"explanation":[string]}.`,
          messages: [{ role: 'user', text: `Ranking:\n${untrusted(JSON.stringify(p['ranking']).slice(0, 4000))}\nReturn JSON.` }] };
        break;
      }
    }

    let ok = false;
    try {
      const { text, provider } = await aiComplete(call);
      let parsed: Json;
      try { parsed = schema.parse(parseJson(text)) as Json; } catch { return { status: 'fallback', reason: 'invalid_output' }; }
      ok = true;
      return { status: 'ok', data: parsed, provider };
    } catch (e) {
      console.error('AI call failed', e instanceof Error ? e.message : e);
      return { status: 'fallback', reason: 'unreachable' };
    } finally {
      await supabaseAdmin.from('ai_requests').insert({ user_id: context.userId, feature: data.feature, provider: info.label, ok });
    }
  });

/**
 * ML plug-in point. When ML_API_URL is set, POST {ML_API_URL}/{task} with the JSON input and return
 * its JSON answer; otherwise return null so the screen uses the built-in scoring rules.
 */
export const mlPredictFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ task: z.enum(['fair_price', 'demand_forecast', 'delivery_eta', 'trust_score', 'anomalies']), input: z.record(z.unknown()) }).parse(d))
  .handler(async ({ data }) => {
    const url = process.env['ML_API_URL'];
    if (!url) return null;
    try {
      const res = await fetch(`${url.replace(/\/+$/, '')}/${data.task}`, {
        method: 'POST', headers: { 'content-type': 'application/json', ...(process.env['ML_API_KEY'] ? { authorization: `Bearer ${process.env['ML_API_KEY']}` } : {}) },
        body: JSON.stringify(data.input), signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) return null;
      return await res.json() as { [k: string]: Json };
    } catch { return null; }
  });
