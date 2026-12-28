import { describe, expect, it } from 'vitest';
import { sha256Hex } from '@/lib/crypto';
import { blockHashInput, blocksFromRows, LEDGER_GENESIS, txHashInput, verifyBlocks, type LedgerBlockRow } from '@/services/compute/ledger';

const REF = '11111111-1111-4111-8111-111111111111';
const AT = '2026-01-02T03:04:05.000Z';

async function chain(n: number): Promise<LedgerBlockRow[]> {
  const rows: LedgerBlockRow[] = [];
  let prev = LEDGER_GENESIS;
  for (let k = 0; k < n; k++) {
    const t = { kind: 'escrow_locked' as const, ref_id: REF, label: '', amount: null, at: AT, detail_hash: `d${k}` };
    const tx = await sha256Hex(txHashInput(t));
    const hash = await sha256Hex(blockHashInput(4120388 + k, prev, tx));
    rows.push({ number: 4120388 + k, kind: 'escrow_locked', ref_id: REF, label: 'Rice', parties: [], commitment: null, detail_hash: `d${k}`, at_iso: AT, tx_hash: tx, prev_hash: prev, hash });
    prev = hash;
  }
  return rows;
}

describe('ledger hash chain', () => {
  it('hashes a block as SHA-256(block_number | prev_hash | tx_hash), exactly like the database (values from public.sha256_hex)', async () => {
    const tx = await sha256Hex(txHashInput({ kind: 'escrow_locked', ref_id: REF, label: '', amount: null, at: AT, detail_hash: 'abc' }));
    expect(tx).toBe('79f38ee5f9b0ccde59dab2282352d403fa8e7211bc8ec9c622c097f77f7517f1');
    expect(blockHashInput(4120388, LEDGER_GENESIS, tx)).toBe(`4120388|${'0'.repeat(64)}|${tx}`);
    expect(await sha256Hex(blockHashInput(4120388, LEDGER_GENESIS, tx))).toBe('3180c2759cc316ab91c5dc2937de35c51dca6401b686e58adfa5f6b341b718a1');
  });
  it('verifies an untouched chain', async () => {
    expect(await verifyBlocks(blocksFromRows(await chain(4)))).toEqual({ ok: true, count: 4 });
  });
  it('detects a changed record, a re-linked block and a removed block', async () => {
    const rows = await chain(4);
    expect(await verifyBlocks(blocksFromRows(rows.map((r, k) => (k === 2 ? { ...r, detail_hash: 'changed' } : r))))).toEqual({ ok: false, broken_at: 4120390 });
    expect(await verifyBlocks(blocksFromRows(rows.map((r, k) => (k === 1 ? { ...r, prev_hash: 'f'.repeat(64) } : r))))).toEqual({ ok: false, broken_at: 4120389 });
    expect(await verifyBlocks(blocksFromRows(rows.filter((_, k) => k !== 1)))).toEqual({ ok: false, broken_at: 4120390 });
  });
  it('keeps prices off the ledger: block rows carry no amount', async () => {
    for (const b of blocksFromRows(await chain(2))) expect(b.txs[0]!.amount).toBeNull();
  });
});
