import { afterEach, expect, it, vi } from 'vitest';
import { checkpoint } from '@/lib/api/hybrid.server';
import { BASE_BLOCK, LEDGER_GENESIS, txHashInput, blockHashInput } from '@/services/compute/ledger';
import { sha256Hex } from '@/lib/crypto';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
function rpc(number: number, hash: string) {
  vi.stubEnv('HYBRID_CONTRACT', '0x' + '1'.repeat(40));
  const result = '0x' + number.toString(16).padStart(64, '0') + hash;
  vi.stubGlobal('fetch', async () => ({ json: async () => ({ result }) }));
}
it('distinguishes a waiting checkpoint from an invalid chain and a verified chain', async () => {
  const tx = { kind: 'escrow_locked' as const, ref_id: 'inv', at: '2026', amount: null, label: '' };
  const tx_hash = await sha256Hex(txHashInput(tx));
  const hash = await sha256Hex(blockHashInput(BASE_BLOCK, LEDGER_GENESIS, tx_hash));
  const block = { number: BASE_BLOCK, hash, at: tx.at, prev_hash: LEDGER_GENESIS, txs: [{ ...tx, tx_hash }] };
  rpc(BASE_BLOCK - 1, LEDGER_GENESIS);
  expect((await checkpoint([])).state).toBe('empty');
  expect((await checkpoint([block])).state).toBe('pending');
  rpc(BASE_BLOCK, hash);
  expect(await checkpoint([block])).toEqual({ state: 'verified', count: 1 });
  expect((await checkpoint([])).state).toBe('invalid');
  block.txs[0]!.ref_id = 'changed';
  expect((await checkpoint([block])).state).toBe('invalid');
});
it('fails closed on absent or invalid configuration', async () => {
  vi.stubEnv('HYBRID_CONTRACT', '');
  expect((await checkpoint([])).state).toBe('off');
  vi.stubEnv('HYBRID_CONTRACT', 'bad address');
  expect((await checkpoint([])).state).toBe('offline');
});
