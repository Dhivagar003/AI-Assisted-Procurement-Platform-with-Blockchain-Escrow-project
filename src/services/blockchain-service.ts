/**
 * Ledger service: tamper-evident records of approved invoices, completed deliveries and escrow events,
 * a block explorer, escrow (payment held until the delivery code is accepted), price commitments and
 * sealed quotes (commit and reveal).
 *
 * Records come from the database and are hashed into a SHA-256 chain on the server
 * (src/services/compute/ledger.ts). Escrow, commitments and sealed quotes are enforced by database
 * functions. Escrow is funded online (Pine Labs or a verified UPI transfer, locked by lock_escrow_payment)
 * or recorded for cash on delivery; the escrow states record who may release funds and when.
 */
import { read, refresh } from '@/lib/local/store';
import { getUser } from '@/lib/local/auth';
import { call } from '@/lib/local/helpers';
import { invoiceSum } from '@/lib/response-rules';
import { toPaise } from '@/lib/money';
import { constantTimeEqual, randomHex, sha256Hex } from '@/lib/crypto';
import { blocked, fail, kvGet, kvSet, ok, type ServiceResult } from './kit';
import { canDispute, canRelease, DISPUTE_REVIEW_MS, escrowStateOf, type EscrowState, type LedgerBlock, type LedgerKind } from './compute/ledger';
export { canDispute, canRelease, DISPUTE_REVIEW_MS, escrowStateOf, LEDGER_GENESIS, blockHashInput, txHashInput, verifyBlocks } from './compute/ledger';
export type { EscrowState, LedgerBlock, LedgerKind, LedgerTx } from './compute/ledger';

export const KIND_LABEL: Record<LedgerKind, string> = { invoice_approved: 'Invoice approved', escrow_locked: 'Payment locked in escrow', delivery_completed: 'Delivery completed', escrow_released: 'Payment released', escrow_disputed: 'Dispute raised', escrow_refunded: 'Payment refunded', price_commitment: 'Price commitment' };
const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
const insights = () => import('@/lib/api/insights.functions');

// ---------- Escrow ----------
export type Escrow = { invoice_id: string; state: EscrowState; amount: number; funding: 'cod' | 'online'; locked_at: string | null; reason?: string | undefined; review_ends_at?: number | undefined; updated_at: string | null };
function escrowOf(invoiceId: string, now = Date.now()): Escrow | null {
  const db = read();
  const inv = db.invoices.find(i => i.id === invoiceId);
  if (!inv) return null;
  const job = db.jobs.find(j => j.invoice_id === invoiceId && j.status !== 'cancelled');
  const record = db.escrow.find(e => e.invoice_id === invoiceId) ?? null;
  const state = escrowStateOf({ invoice_status: inv.status, job_assigned: !!job?.partner_id, delivery_ok: !!job?.delivery_ok, record, now });
  const amount = record?.amount_paise ? record.amount_paise / 100 : record?.amount ?? invoiceSum(inv);
  return { invoice_id: invoiceId, state, amount, funding: record?.funding ?? (inv.payment_method === 'online' ? 'online' : 'cod'), locked_at: record?.locked_at ?? null, reason: record?.reason ?? undefined,
    review_ends_at: record?.state === 'disputed' ? Date.parse(record.disputed_at ?? record.updated_at) + DISPUTE_REVIEW_MS : undefined, updated_at: record?.updated_at ?? null };
}

export async function getEscrow(invoiceId: string): Promise<Escrow | null> { return escrowOf(invoiceId); }

export async function releaseEscrow(invoiceId: string): Promise<ServiceResult<Escrow>> {
  const e = escrowOf(invoiceId);
  if (!e) return fail('Invoice not found.', 'missing');
  if (!canRelease(e.state)) return blocked('Release unlocks after the delivery code is accepted.', 'locked');
  try { await call('release_escrow', { p_invoice: invoiceId }, ['escrow', 'activity', 'audit']); }
  catch (err) { return fail(errText(err, 'Could not release the payment. Try again.'), 'network'); }
  return ok(escrowOf(invoiceId)!);
}

export async function disputeEscrow(invoiceId: string, reason: string): Promise<ServiceResult<Escrow>> {
  const e = escrowOf(invoiceId);
  if (!e) return fail('Invoice not found.', 'missing');
  if (!canDispute(e.state)) return blocked('A dispute can only be raised while the payment is held.', 'locked');
  try { await call('dispute_escrow', { p_invoice: invoiceId, p_reason: reason }, ['escrow', 'activity', 'audit']); }
  catch (err) { return fail(errText(err, 'Could not raise the dispute. Try again.'), 'network'); }
  return ok(escrowOf(invoiceId)!);
}

export type DisputeCase = { invoice_id: string; item: string; amount: number; reason: string; raised_at: string; state: EscrowState; steps: { label: string; done: boolean }[] };
/** Disputes the signed-in account is part of. */
export async function listDisputes(): Promise<DisputeCase[]> {
  await refresh(['escrow', 'invoices', 'jobs']);
  const db = read(); const now = Date.now();
  return db.escrow.filter(r => r.state === 'disputed' || r.state === 'refunded').flatMap(r => {
    const i = db.invoices.find(x => x.id === r.invoice_id); if (!i) return [];
    const e = escrowOf(i.id, now)!;
    const job = db.jobs.find(j => j.invoice_id === i.id);
    const decided = e.state === 'refunded' || e.state === 'released';
    return [{ invoice_id: i.id, item: i.item, amount: e.amount, reason: r.reason ?? '', raised_at: r.disputed_at ?? r.updated_at, state: e.state,
      steps: [{ label: 'Dispute received', done: true }, { label: `Evidence collected (${job ? `handover codes${job.delivery_ok ? ', delivery confirmed' : ', delivery not confirmed'}` : 'invoice only'})`, done: true },
        { label: 'Automated review (24 hours)', done: decided }, { label: e.state === 'released' ? 'Payment released to the vendor (delivery was confirmed)' : 'Refund to the manager', done: decided }] }];
  }).sort((a, b) => b.raised_at.localeCompare(a.raised_at));
}

// ---------- Price commitments ----------
/** commitment = SHA-256(request_id | vendor_id | salt | total_in_paise). Only the commitment goes on the ledger. */
export const priceCommitmentInput = (requestId: string, vendorId: string, salt: string, totalPaise: number) => `${requestId}|${vendorId}|${salt}|${Math.round(totalPaise)}`;
export const computePriceCommitment = (requestId: string, vendorId: string, salt: string, totalPaise: number) => sha256Hex(priceCommitmentInput(requestId, vendorId, salt, totalPaise));
export { toPaise } from '@/lib/money';
/** New random salt (16 bytes) and its commitment for an invoice total. */
export async function commitPrice(requestId: string, vendorId: string, totalRupees: number): Promise<{ commitment: string; salt: string }> {
  const salt = randomHex(16);
  return { salt, commitment: await computePriceCommitment(requestId, vendorId, salt, toPaise(totalRupees)) };
}

export type PriceCheck = { commitment: string; matches: boolean };
/** Recompute the commitment from the invoice as it is stored now. "Changed" means the price no longer matches what was committed. */
export async function verifyInvoicePrice(invoiceId: string): Promise<ServiceResult<PriceCheck>> {
  const inv = read().invoices.find(i => i.id === invoiceId);
  if (!inv) return fail('Invoice not found.', 'missing');
  if (!inv.price_commitment || !inv.price_salt) return fail('This invoice has no price commitment.', 'no_commitment');
  const again = await computePriceCommitment(inv.request_id, inv.vendor_id, inv.price_salt, toPaise(invoiceSum(inv)));
  return ok({ commitment: inv.price_commitment, matches: constantTimeEqual(again, inv.price_commitment) });
}

// ---------- Ledger records and explorer ----------
export type LedgerRecord = { tx_hash: string; block_number: number; block_hash: string; at: string; kind: LedgerKind };
export async function getLedgerRecord(kind: 'invoice_approved' | 'delivery_completed', refId: string): Promise<LedgerRecord | null> {
  const b = (await listBlocks()).find(x => x.txs.some(t => t.kind === kind && t.ref_id === refId));
  return b ? { tx_hash: b.txs[0]!.tx_hash, block_number: b.number, block_hash: b.hash, at: b.at, kind } : null;
}

/** Blocks, newest first. Records you are not part of show their hashes only. */
export async function listBlocks(q?: string): Promise<LedgerBlock[]> {
  const { ledgerBlocksFn } = await insights();
  return ledgerBlocksFn({ data: q ? { q } : {} });
}

/** Recompute every ledger hash on the server. `tamperTest` changes one record in a copy to show the failure state. */
export async function verifyLedger(onProgress?: (pct: number) => void, opts?: { tamperTest?: boolean }): Promise<ServiceResult<{ ok: true; count: number } | { ok: false; broken_at: number }>> {
  onProgress?.(10);
  try {
    const { verifyLedgerFn } = await insights();
    const r = await verifyLedgerFn({ data: { tamper_test: !!opts?.tamperTest } });
    onProgress?.(100);
    return ok(r);
  } catch (e) { return fail(errText(e, 'Could not check the ledger. Try again.'), 'network'); }
}

// ---------- Ledger auditor (hash-only views) ----------
export type AuditorBlock = { number: number; hash: string; prev_hash: string; at: string; kind: LedgerKind; tx_hash: string; ref: string; commitment?: string | undefined };
export async function listAuditorBlocks(q?: string): Promise<AuditorBlock[]> {
  const { auditorDataFn } = await insights();
  const blocks = ((await auditorDataFn({ data: { view: 'blocks' } })) as { blocks: AuditorBlock[] }).blocks;
  const s = q?.trim().toLowerCase().replace(/^0x/, '').replace(/…/g, '');
  return blocks.filter(b => !s || String(b.number).includes(s) || b.hash.includes(s) || b.tx_hash.includes(s) || b.ref.includes(s));
}

export type CommitmentCheck = { block_number: number; ok: boolean };
/** Auditor check: the commitment on the ledger still hashes into its transaction and block. No price is needed or shown. */
export async function verifyCommitmentOnLedger(blockNumber: number, opts?: { tamperTest?: boolean }): Promise<ServiceResult<CommitmentCheck>> {
  try {
    const { verifyCommitmentFn } = await insights();
    const r = await verifyCommitmentFn({ data: { block_number: blockNumber, tamper_test: !!opts?.tamperTest } });
    if (!r.found) return fail('No price commitment in that block.', 'missing');
    return ok({ block_number: blockNumber, ok: r.ok });
  } catch (e) { return fail(errText(e, 'Could not check the commitment. Try again.'), 'network'); }
}

// ---------- Sealed quotes (commit and reveal) ----------
export const SEALED_REVEAL_WINDOW_MIN = 30;
export type SealedCommit = { vendor_id: string; commitment: string; committed_at: string; revealed?: { price_range: string; amount: number; at: string; verified: boolean } | undefined };
export type SealedPhase = 'committing' | 'reveal_open' | 'closed';
export type SealedVendorState = 'committing' | 'waiting' | 'reveal_open' | 'revealed' | 'mismatch' | 'missed';
/** The vendor's salt stays in the vendor's own saved settings until reveal. */
const saltKey = (vendorId: string, requestId: string) => `sealed.salt.${vendorId}.${requestId}`;
/** commitment = SHA-256(request_id | vendor_id | salt | price_range | amount_in_paise). The database recomputes it at reveal. */
export const sealedCommitInput = (requestId: string, vendorId: string, salt: string, priceRange: string, amountPaise: number) => `${requestId}|${vendorId}|${salt}|${priceRange.trim()}|${Math.round(amountPaise)}`;

export function sealedPhase(sealed: { deadline: string; reveal_window_min: number }, now: number): SealedPhase {
  const d = Date.parse(sealed.deadline);
  if (now < d) return 'committing';
  return now < d + sealed.reveal_window_min * 60_000 ? 'reveal_open' : 'closed';
}
export function sealedVendorState(phase: SealedPhase, commit: SealedCommit | null): SealedVendorState {
  if (commit?.revealed) return commit.revealed.verified ? 'revealed' : 'mismatch';
  if (phase === 'committing') return commit ? 'waiting' : 'committing';
  if (!commit) return 'missed';
  return phase === 'reveal_open' ? 'reveal_open' : 'missed';
}

export type SealedView = { request_id: string; deadline: string; reveal_closes_at: string; phase: SealedPhase; count: number; mine: (SealedCommit & { state: SealedVendorState }) | null;
  vendors: { vendor_id: string; state: SealedVendorState; price_range?: string | undefined; amount?: number | undefined; flagged: boolean }[] };

export async function getSealedQuotes(requestId: string): Promise<SealedView | null> {
  await refresh(['sealed']);
  const db = read();
  const req = db.requests.find(r => r.id === requestId);
  if (!req?.sealed) return null;
  const u = getUser();
  const now = Date.now();
  const phase = sealedPhase(req.sealed, now);
  const commits: SealedCommit[] = db.sealed.filter(s => s.request_id === requestId).map(s => ({ vendor_id: s.vendor_id, commitment: s.commitment, committed_at: s.committed_at, ...(s.revealed ? { revealed: s.revealed } : {}) }));
  const mineRaw = u ? commits.find(c => c.vendor_id === u.id) ?? null : null;
  const isManager = u?.id === req.manager_id;
  const vendors = isManager && phase !== 'committing' ? commits.map(c => { const st = sealedVendorState(phase, c); return { vendor_id: c.vendor_id, state: st, flagged: st === 'mismatch' || st === 'missed', ...(c.revealed ? { price_range: c.revealed.price_range, amount: c.revealed.amount } : {}) }; }) : [];
  return { request_id: requestId, deadline: req.sealed.deadline, reveal_closes_at: new Date(Date.parse(req.sealed.deadline) + req.sealed.reveal_window_min * 60_000).toISOString(), phase,
    count: isManager ? commits.length : mineRaw ? 1 : 0,
    mine: mineRaw || (u && u.role === 'vendor') ? { ...(mineRaw ?? { vendor_id: u!.id, commitment: '', committed_at: '' }), state: sealedVendorState(phase, mineRaw) } : null, vendors };
}

export async function commitSealedQuote(requestId: string, priceRange: string, amount: number): Promise<ServiceResult<{ commitment: string }>> {
  const u = getUser();
  const req = read().requests.find(r => r.id === requestId);
  if (!u || u.role !== 'vendor' || !req?.sealed) return fail('Only vendors can send a sealed quote.', 'forbidden');
  if (sealedPhase(req.sealed, Date.now()) !== 'committing') return blocked('The deadline has passed. Sealed quotes are closed.', 'closed');
  if (!(amount > 0) || amount > 100_000_000) return fail('Enter an amount above ₹0.', 'invalid');
  if (!priceRange.trim()) return fail('Enter a price range.', 'invalid');
  const salt = randomHex(16);
  const commitment = await sha256Hex(sealedCommitInput(requestId, u.id, salt, priceRange, toPaise(amount)));
  kvSet(saltKey(u.id, requestId), salt);
  try { await call('commit_sealed_quote', { p_request: requestId, p_commitment: commitment }, ['sealed', 'activity', 'audit']); }
  catch (e) { return fail(errText(e, 'Could not save your sealed quote. Try again.'), 'network'); }
  return ok({ commitment });
}

export async function revealSealedQuote(requestId: string, priceRange: string, amount: number): Promise<ServiceResult<{ verified: boolean }>> {
  const u = getUser();
  const req = read().requests.find(r => r.id === requestId);
  if (!u || !req?.sealed) return fail('Sealed quote not found.', 'missing');
  const salt = kvGet<string>(saltKey(u.id, requestId), '');
  let r: string;
  try { r = await call<string>('reveal_sealed_quote', { p_request: requestId, p_price_range: priceRange.trim(), p_amount: amount, p_salt: salt }, ['sealed', 'activity', 'audit']); }
  catch (e) { return fail(errText(e, 'Could not check your reveal. Try again.'), 'network'); }
  if (r === 'not_open') return blocked('Reveal opens when the deadline passes.', 'not_open', Date.parse(req.sealed.deadline));
  if (r === 'missed') return blocked('The reveal window has closed. This quote was missed.', 'missed');
  if (r === 'no_commit') return fail('You did not commit a sealed quote for this request.', 'no_commit');
  if (r === 'duplicate') return fail('You already revealed this quote.', 'duplicate');
  return ok({ verified: r === 'verified' });
}

export type AuditorSealed = { request: string; vendor: string; commitment: string; committed_at: string; state: SealedVendorState };
export async function listAuditorSealed(): Promise<AuditorSealed[]> {
  const { auditorDataFn } = await insights();
  const rows = ((await auditorDataFn({ data: { view: 'sealed' } })) as { sealed: { request: string; vendor: string; commitment: string; committed_at: string; revealed: { verified: boolean } | null; sealed: { deadline: string; reveal_window_min: number } | null }[] }).sealed;
  const now = Date.now();
  return rows.map(r => ({ request: r.request, vendor: r.vendor, commitment: r.commitment, committed_at: r.committed_at,
    state: sealedVendorState(r.sealed ? sealedPhase(r.sealed, now) : 'closed', { vendor_id: '', commitment: r.commitment, committed_at: r.committed_at, ...(r.revealed ? { revealed: { price_range: '', amount: 0, at: '', verified: r.revealed.verified } } : {}) }) }))
    .sort((a, b) => b.committed_at.localeCompare(a.committed_at));
}
