/**
 * Ledger blocks and escrow state — pure functions.
 * The database appends one block per event (public.ledger_append, table ledger_blocks):
 *   tx_hash    = SHA-256("tx|kind|ref_id|at|commitment|detail_hash")
 *   block hash = SHA-256(block_number | prev_hash | tx_hash)
 * The ledger never carries prices: price commitments carry only their hash, escrow locks only a
 * hash of the gateway reference. `verifyBlocks` recomputes every link with the same formulas.
 */
import type { EscrowRow } from '@/lib/local/store';
import { sha256Hex } from '@/lib/crypto';

export type LedgerKind = 'invoice_approved' | 'escrow_locked' | 'delivery_completed' | 'escrow_released' | 'escrow_disputed' | 'escrow_refunded' | 'price_commitment';
export type LedgerTx = { tx_hash: string; kind: LedgerKind; ref_id: string; label: string; amount: number | null; at: string; commitment?: string | undefined; detail_hash?: string | undefined };
export type LedgerBlock = { number: number; hash: string; prev_hash: string; at: string; txs: LedgerTx[] };
export const BASE_BLOCK = 4_120_388;
export const LEDGER_GENESIS = '0'.repeat(64);

// ---------- Escrow ----------
export type EscrowState = 'not_started' | 'funds_held' | 'waiting_delivery' | 'delivery_confirmed' | 'released' | 'disputed' | 'refunded';
/** A dispute is decided automatically after this review window: refund when the delivery code was never accepted, release otherwise. */
export const DISPUTE_REVIEW_MS = 24 * 60 * 60_000;

export function escrowStateOf(input: { invoice_status: string; job_assigned: boolean; delivery_ok: boolean; record: Pick<EscrowRow, 'state' | 'disputed_at' | 'updated_at'> | null; now: number }): EscrowState {
  const r = input.record;
  if (r?.state === 'refunded' || r?.state === 'released') return r.state;
  if (r?.state === 'disputed') {
    const decided = input.now - Date.parse(r.disputed_at ?? r.updated_at) >= DISPUTE_REVIEW_MS;
    return decided ? (input.delivery_ok ? 'released' : 'refunded') : 'disputed';
  }
  if (!['approved', 'dispatched', 'delivered'].includes(input.invoice_status)) return 'not_started';
  if (input.delivery_ok || input.invoice_status === 'delivered') return 'delivery_confirmed';
  if (!input.job_assigned && input.invoice_status === 'approved') return 'funds_held';
  return 'waiting_delivery';
}
export const canRelease = (s: EscrowState) => s === 'delivery_confirmed';
export const canDispute = (s: EscrowState) => s === 'funds_held' || s === 'waiting_delivery' || s === 'delivery_confirmed';

// ---------- Blocks ----------
export const txHashInput = (t: Omit<LedgerTx, 'tx_hash'>) => `tx|${t.kind}|${t.ref_id}|${t.at}|${t.commitment ?? ''}|${t.detail_hash ?? ''}`;
/** SHA-256 input for a block: block_number | prev_hash | tx_hash. */
export const blockHashInput = (number: number, prev: string, txHash: string) => `${number}|${prev}|${txHash}`;

/** Row shape of public.ledger_blocks. */
export type LedgerBlockRow = { number: number | string; kind: LedgerKind; ref_id: string; label: string; parties: string[] | null; commitment: string | null; detail_hash: string | null; at_iso: string; tx_hash: string; prev_hash: string; hash: string };
/** Stored blocks, oldest first, in the explorer's shape. */
export function blocksFromRows(rows: LedgerBlockRow[]): LedgerBlock[] {
  return rows.map(r => ({ number: Number(r.number), hash: r.hash, prev_hash: r.prev_hash, at: r.at_iso,
    txs: [{ tx_hash: r.tx_hash, kind: r.kind, ref_id: r.ref_id, label: r.label, amount: null, at: r.at_iso, ...(r.commitment ? { commitment: r.commitment } : {}), ...(r.detail_hash ? { detail_hash: r.detail_hash } : {}) }] }))
    .sort((a, b) => a.number - b.number);
}

export async function verifyBlocks(blocks: LedgerBlock[]): Promise<{ ok: true; count: number } | { ok: false; broken_at: number }> {
  let prev = LEDGER_GENESIS;
  const sorted = [...blocks].sort((a, c) => a.number - c.number);
  for (const [k, b] of sorted.entries()) {
    if (k > 0 && b.number !== sorted[k - 1]!.number + 1) return { ok: false, broken_at: b.number }; // a block was removed
    const t = b.txs[0]!;
    const txOk = (await sha256Hex(txHashInput(t))) === t.tx_hash;
    if (!txOk || b.prev_hash !== prev || (await sha256Hex(blockHashInput(b.number, prev, t.tx_hash))) !== b.hash) return { ok: false, broken_at: b.number };
    prev = b.hash;
  }
  return { ok: true, count: blocks.length };
}
