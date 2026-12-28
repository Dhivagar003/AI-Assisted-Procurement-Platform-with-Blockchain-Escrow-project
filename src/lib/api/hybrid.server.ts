import { BASE_BLOCK, LEDGER_GENESIS, verifyBlocks, type LedgerBlock } from '@/services/compute/ledger';

export async function checkpoint(blocks: LedgerBlock[]) {
  const to = process.env['HYBRID_CONTRACT'];
  if (!to) return { state: 'off', count: 0 };
  try {
    if (!/^0x[0-9a-f]{40}$/i.test(to)) throw Error();
    // Storeverse.checkpoint() returns the height and tip in one atomic read.
    const response = await fetch('http://127.0.0.1:8545', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(3000),
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call',
        params: [{ to, data: '0xc2c4c5c1' }, 'latest'] }),
    });
    const { result } = await response.json();
    if (typeof result !== 'string' || !/^0x[0-9a-f]{128}$/i.test(result)) throw Error();
    const count = Number(BigInt(result.slice(0, 66))) - BASE_BLOCK + 1;
    const tip = count === 0 ? LEDGER_GENESIS : blocks[count - 1]?.hash;
    if (tip !== result.slice(66) || !(await verifyBlocks(blocks)).ok ||
      blocks.some((b,i) => b.number !== BASE_BLOCK + i)) return { state: 'invalid', count: 0 };
    return { state: count === blocks.length ? (count ? 'verified' : 'empty') : 'pending', count };
  } catch {
    return { state: 'offline', count: 0 };
  }
}
