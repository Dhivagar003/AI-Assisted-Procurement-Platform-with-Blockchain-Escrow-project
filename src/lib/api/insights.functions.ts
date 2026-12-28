/**
 * Privileged views computed on the server over the whole database: trust scores, anomaly alerts,
 * automatic verification, the ledger, the hash-only auditor views and chain checks.
 * Each function verifies the caller's role and returns only what that role may see.
 */
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { revealProof } from '@/lib/reconciliation';
import { sha256Hex } from '@/lib/crypto';

type Ctx = { supabase: { from: (t: 'user_roles') => { select: (c: string) => { eq: (k: string, v: string) => { maybeSingle: () => PromiseLike<{ data: { role: string } | null }> } } } }; userId: string };
async function roleOf(context: Ctx) {
  const { data } = await context.supabase.from('user_roles').select('role').eq('user_id', context.userId).maybeSingle();
  return data?.role ?? null;
}
const pseudonym = async (id: string) => `acct-${(await sha256Hex(`pseudonym|${id}`)).slice(0, 10)}`;
const forbid = () => { throw new Error('You do not have access to this view.'); };
const BUSINESS = ['manager', 'vendor', 'delivery'];

// ---------- trust ----------
export const getTrustScoreFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ subject_id: z.string().uuid(), kind: z.enum(['vendor', 'partner']) }).parse(d))
  .handler(async ({ data, context }) => {
    if (!BUSINESS.includes((await roleOf(context as never)) ?? '')) forbid();
    const [{ loadFullDb, ctxOf }, { computeTrust }] = await Promise.all([import('./full-db.server'), import('@/services/compute/trust')]);
    const db = await loadFullDb();
    return computeTrust(db, ctxOf(db), data.subject_id, data.kind);
  });

export const listTrustScoresFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!BUSINESS.includes((await roleOf(context as never)) ?? '')) forbid();
    const [{ loadFullDb, ctxOf }, { computeTrust }] = await Promise.all([import('./full-db.server'), import('@/services/compute/trust')]);
    const db = await loadFullDb(); const ctx = ctxOf(db);
    return db.accounts.filter(a => a.role === 'vendor' || a.role === 'delivery').map(a => computeTrust(db, ctx, a.id, a.role === 'vendor' ? 'vendor' : 'partner')).sort((a, b) => b.score - a.score);
  });

// ---------- automated admin feeds ----------
export const adminFeedFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ feed: z.enum(['verification', 'trust_changes', 'alerts']) }).parse(d))
  .handler(async ({ data, context }) => {
    if (!BUSINESS.includes((await roleOf(context as never)) ?? '')) forbid();
    const [{ loadFullDb, ctxOf }, t] = await Promise.all([import('./full-db.server'), import('@/services/compute/trust')]);
    const db = await loadFullDb(); const ctx = ctxOf(db);
    // Each account sees the automatic checks, score changes and alerts about itself only.
    const me = context.userId;
    if (data.feed === 'verification') return { verification: t.verificationFeed(db, ctx, id => db.gstin[id] ?? '').filter(x => x.subject_id === me) };
    if (data.feed === 'trust_changes') return { trust_changes: t.trustChanges(db).filter(x => x.subject_id === me) };
    return { alerts: t.autoAlerts(db, ctx, id => db.decisions[id] ?? {}).filter(x => x.owner_id === me) };
  });

/** Alerts for the signed-in manager or vendor (with market-wide fair prices). */
export const myAnomaliesFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const role = await roleOf(context as never);
    if (role !== 'manager' && role !== 'vendor') return [];
    const [{ loadFullDb, ctxOf }, t] = await Promise.all([import('./full-db.server'), import('@/services/compute/trust')]);
    const db = await loadFullDb(); const ctx = ctxOf(db);
    const dec = db.decisions[context.userId] ?? {};
    return (role === 'vendor' ? t.detectVendorAnomalies(db, ctx, context.userId) : t.detectAnomalies(db, ctx, context.userId))
      .map(a => dec[a.id] ? { ...a, status: dec[a.id]!.status, note: dec[a.id]!.note } : a)
      .sort((a, b) => Number(a.status !== 'open') - Number(b.status !== 'open') || b.at.localeCompare(a.at));
  });

/** Fair-price band for one invoice, from catalog and invoice prices across the market. */
export const fairPriceFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ invoice_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const [{ loadFullDb }, { fairPriceFor }] = await Promise.all([import('./full-db.server'), import('@/services/compute/pricing')]);
    const db = await loadFullDb();
    const inv = db.invoices.find(i => i.id === data.invoice_id);
    if (!inv || (inv.manager_id !== context.userId && inv.vendor_id !== context.userId)) return null;
    return fairPriceFor(db, inv);
  });

// ---------- ledger ----------
/** Every stored ledger block (append-only table written by the database workflow functions), oldest first. */
async function loadLedger() {
  const [{ supabaseAdmin }, { blocksFromRows }] = await Promise.all([import('@/integrations/supabase/client.server'), import('@/services/compute/ledger')]);
  const rows: import('@/services/compute/ledger').LedgerBlockRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseAdmin.from('ledger_blocks').select('number, kind, ref_id, label, parties, commitment, detail_hash, at_iso, tx_hash, prev_hash, hash').order('number').range(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as never[]));
    if (!data || data.length < 1000) break;
  }
  return { rows, blocks: blocksFromRows(rows) };
}

export const ledgerBlocksFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ q: z.string().max(100).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const role = await roleOf(context as never);
    if (!role) forbid();
    const { rows, blocks: all } = await loadLedger();
    // A manager's team members count as parties of their business's records.
    const { data: tenant } = await context.supabase.rpc('tenant_of', { _uid: context.userId });
    const me = new Set([context.userId, tenant ?? context.userId]);
    const mine = new Set(rows.filter(r => (r.parties ?? []).some(p => me.has(p))).map(r => Number(r.number)));
    const s = data.q?.trim().toLowerCase().replace(/^0x/, '').replace(/…/g, '');
    // People outside a record see its hashes but not what it was for.
    const blocks = all.map(b => (mine.has(b.number) ? b : { ...b, txs: b.txs.map(t => ({ ...t, label: 'Private record' })) }));
    return blocks.filter(b => !s || String(b.number).includes(s) || b.hash.includes(s) || b.txs.some(t => t.tx_hash.includes(s) || t.label.toLowerCase().includes(s))).reverse();
  });

export const verifyLedgerFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ tamper_test: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    if (!(await roleOf(context as never))) forbid();
    const { verifyBlocks } = await import('@/services/compute/ledger');
    const { blocks } = await loadLedger();
    // Tamper test: change one record in a copy to show that the check catches it.
    if (data.tamper_test && blocks.length) { const k = Math.floor(blocks.length / 2); blocks[k] = { ...blocks[k]!, txs: [{ ...blocks[k]!.txs[0]!, at: new Date(0).toISOString() }] }; }
    return verifyBlocks(blocks);
  });

/** Auditor check of one price commitment: it still hashes into its transaction and its block. */
export const verifyCommitmentFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ block_number: z.number().int(), tamper_test: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    if ((await roleOf(context as never)) !== 'auditor') forbid();
    const { txHashInput, blockHashInput } = await import('@/services/compute/ledger');
    const b = (await loadLedger()).blocks.find(x => x.number === data.block_number);
    const t0 = b?.txs[0];
    if (!b || !t0 || t0.kind !== 'price_commitment') return { found: false as const };
    const t = data.tamper_test ? { ...t0, commitment: `${t0.commitment}0` } : t0;
    const ok = (await sha256Hex(txHashInput(t))) === t0.tx_hash && (await sha256Hex(blockHashInput(b.number, b.prev_hash, t0.tx_hash))) === b.hash;
    return { found: true as const, ok };
  });

// ---------- audit chain ----------
const auditInput = (r: { seq: number; who_id: string; action: string; detail: string; at_iso: string; prev_hash: string }) => `${r.seq}|${r.who_id}|${r.action}|${r.detail}|${r.at_iso}|${r.prev_hash}`;

async function loadAudit() {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const out: { seq: number; id: string; who_id: string; action: string; detail: string; at_iso: string; prev_hash: string; hash: string }[] = [];
  for (let from = 0; ; from = out.length) {
    const { data, error } = await supabaseAdmin.from('audit_log').select('seq, id, who_id, action, detail, at_iso, prev_hash, hash').order('seq').range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []).map(r => ({ ...r, seq: Number(r.seq) })));
    if (!data?.length) break;
  }
  return out;
}

/** Recompute every audit hash and link. Returns the first broken entry, or ok with the count. */
export const verifyAuditChainFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ tamper_test: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    if (!(await roleOf(context as never))) forbid();
    const rows = await loadAudit();
    if (data.tamper_test && rows.length) { const k = Math.floor(rows.length / 2); rows[k] = { ...rows[k]!, detail: `${rows[k]!.detail} (edited)` }; }
    let prev = '0'.repeat(64);
    for (const r of rows) {
      if (r.prev_hash !== prev || (await sha256Hex(auditInput(r))) !== r.hash) return { ok: false as const, broken_at: r.seq, entry_id: r.id, count: rows.length };
      prev = r.hash;
    }
    return { ok: true as const, count: rows.length };
  });

// ---------- Ledger auditor (hash-only) ----------
async function requireAuditor(context: unknown) { if ((await roleOf(context as Ctx)) !== 'auditor') forbid(); }

export const auditorDataFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ view: z.enum(['audit', 'blocks', 'sealed', 'ai']) }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAuditor(context);
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    if (data.view === 'audit') {
      const rows = await loadAudit();
      return { audit: (await Promise.all(rows.map(async r => ({ seq: r.seq, actor: await pseudonym(r.who_id), action: r.action, at: r.at_iso, hash: r.hash, prev_hash: r.prev_hash })))).reverse() };
    }
    if (data.view === 'blocks') {
      const { blocks } = await loadLedger();
      return { blocks: (await Promise.all(blocks.map(async b => { const t = b.txs[0]!; return { number: b.number, hash: b.hash, prev_hash: b.prev_hash, at: b.at, kind: t.kind, tx_hash: t.tx_hash, ref: await pseudonym(t.ref_id), ...(t.commitment ? { commitment: t.commitment } : {}) }; }))).reverse() };
    }
    if (data.view === 'sealed') {
      const [{ data: rows }, { data: reqs }] = await Promise.all([supabaseAdmin.from('sealed_quotes').select('request_id, vendor_id, commitment, committed_at, revealed'), supabaseAdmin.from('requests').select('id, sealed').not('sealed', 'is', null)]);
      type Sealed = { deadline: string; reveal_window_min: number };
      const out = [];
      for (const r of rows ?? []) {
        const sealed = ((reqs ?? []).find(q => q.id === r.request_id)?.sealed ?? null) as Sealed | null;
        out.push({ request: await pseudonym(r.request_id), vendor: await pseudonym(r.vendor_id), commitment: r.commitment, committed_at: r.committed_at, revealed: revealProof(r.revealed), sealed:sealed ? {deadline:sealed.deadline,reveal_window_min:sealed.reveal_window_min} : null });
      }
      return { sealed: out };
    }
    const { data: recs } = await supabaseAdmin.from('ai_decisions').select('seq, id, actor, feature, decision, input_hash, output_hash, at_iso, prev_hash, hash').order('seq', { ascending: false }).limit(1000);
    return { ai: await Promise.all((recs ?? []).map(async r => ({ id: r.id, seq: Number(r.seq), actor: await pseudonym(r.actor), feature: r.feature, decision: r.decision, input_hash: r.input_hash, output_hash: r.output_hash, at: r.at_iso, prev_hash: r.prev_hash, hash: r.hash }))) };
  });

/** Check one AI decision record: its own hash and its link to the record before it. Owner or auditor. */
export const verifyAiRecordFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), tamper_test: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data: r } = await supabaseAdmin.from('ai_decisions').select('*').eq('id', data.id).maybeSingle();
    if (!r) return { found: false as const };
    if (r.actor !== context.userId && (await roleOf(context as never)) !== 'auditor') forbid();
    const { data: prev } = await supabaseAdmin.from('ai_decisions').select('hash').eq('seq', Number(r.seq) - 1).maybeSingle();
    const decision = data.tamper_test ? (r.decision === 'approved' ? 'rejected' : 'approved') : r.decision;
    const again = await sha256Hex(`${r.seq}|${r.actor}|${r.feature}|${decision}|${r.input_hash}|${r.output_hash}|${r.at_iso}|${r.prev_hash}`);
    const prevOk = r.prev_hash === (Number(r.seq) === 1 ? '0'.repeat(64) : prev?.hash);
    return { found: true as const, ok: prevOk && again === r.hash, hash: r.hash };
  });

/** Live counts for the automated admin overview. */
export const systemHealthFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await roleOf(context as never))) forbid();
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const t0 = Date.now();
    const [{ count: audit }, { count: open }] = await Promise.all([
      supabaseAdmin.from('audit_log').select('seq', { count: 'exact', head: true }),
      supabaseAdmin.from('delivery_jobs').select('id', { count: 'exact', head: true }).in('status', ['open', 'assigned']),
    ]);
    const { aiProviderInfo } = await import('./ai-provider.server');
    const ai = aiProviderInfo();
    return {
      db_ms: Date.now() - t0, audit_entries: audit ?? 0, open_jobs: open ?? 0,
      services: [
        { name: 'Security (sign-in guard, audit chain)', mode: 'Live' as const, status: 'Healthy' as const },
        { name: 'Language model', mode: ai.configured ? 'Live' as const : 'Rules' as const, status: 'Healthy' as const, detail: ai.label },
        { name: 'ML scoring', mode: process.env['ML_API_URL'] ? 'Live' as const : 'Rules' as const, status: 'Healthy' as const, detail: process.env['ML_API_URL'] ? 'Your ML server' : 'Built-in rules' },
        { name: 'Ledger', mode: 'Live' as const, status: 'Healthy' as const },
      ],
    };
  });

export const hybridStatusFn = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await roleOf(context as never))) forbid();
    const { checkpoint } = await import('./hybrid.server');
    if (!process.env['HYBRID_CONTRACT']) return checkpoint([]);
    return checkpoint((await loadLedger()).blocks);
  });

export const auditReportFn = createServerFn({method:'POST'})
 .middleware([requireSupabaseAuth])
 .inputValidator((input:unknown)=>z.object({
  q:z.string().max(160),role:z.string().max(32),action:z.string().max(256),alerts:z.boolean(),
  from:z.string().max(10),to:z.string().max(10),page:z.number().int().nonnegative(),all:z.boolean()
 }).parse(input))
 .handler(async({data,context})=>{
   const role=await roleOf(context as never);
   if(role!=='admin'&&role!=='auditor')forbid();
   const {report}=await import('./report.server');
   const {filterAudit}=await import('../audit-report');
   let local=false;
   if(import.meta.env.DEV){
    const {canDemo}=await import('./test-payment.server');
    const {getRequest}=await import('@tanstack/react-start/server');
    local=canDemo(getRequest());
   }
   const {rows,localError}=await report(await loadAudit(),role==='admin',local);
   return {...filterAudit(rows,data,data.page,data.all),local,localError,
    alerts:rows.filter(r=>r.alert).length,actions:[...new Set(rows.map(r=>r.action))].sort(),roles:[...new Set(rows.map(r=>r.role))].sort()};
 });
