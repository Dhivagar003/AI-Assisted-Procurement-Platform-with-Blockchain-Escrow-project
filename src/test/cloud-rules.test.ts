import { describe, expect, it } from 'vitest';
import { base32Encode, sha256Hex, totpAt, totpCode, verifyTotp } from '@/lib/crypto';
import { checkTotp, entryHash, GENESIS_HASH, verifyChain } from '@/services/security-service';
import { computePriceCommitment, DISPUTE_REVIEW_MS, escrowStateOf, priceCommitmentInput, sealedPhase, sealedVendorState, toPaise } from '@/services/blockchain-service';
import { sessionTimeoutState, MAX_SESSION_MS, DEFAULT_IDLE_MIN, IDLE_CHOICES } from '@/lib/session-timeout';
import { missingFor } from '@/components/delivery/onboarding';
import { emptyProfile } from '@/lib/delivery/profile';

describe('SHA-256 audit chain', () => {
  it('matches the known vector for "abc"', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('audit hash is SHA-256(seq | actor | action | detail | time | prev_hash)', async () => {
    const e = { seq: 1, who_id: 'u1', action: 'Signed in', detail: 'x', at: '2026-01-01T00:00:00Z' };
    expect(await entryHash(GENESIS_HASH, e)).toBe(await sha256Hex(`1|u1|Signed in|x|2026-01-01T00:00:00Z|${GENESIS_HASH}`));
  });
  it('names the first broken entry', async () => {
    const a = { id: 'a', seq: 1, who_id: 'u', action: 'A', detail: '', at: 't1', prev_hash: GENESIS_HASH, hash: '' };
    a.hash = await entryHash(GENESIS_HASH, a);
    const b = { id: 'b', seq: 2, who_id: 'u', action: 'B', detail: '', at: 't2', prev_hash: a.hash, hash: '' };
    b.hash = await entryHash(a.hash, b);
    expect(await verifyChain([a, b])).toEqual({ ok: true, count: 2 });
    expect(await verifyChain([{ ...a, detail: 'tampered' }, b])).toEqual({ ok: false, broken_at: 1, entry_id: 'a' });
  });
});

describe('TOTP (RFC 6238)', () => {
  const key = new TextEncoder().encode('12345678901234567890');
  it('secret 12345678901234567890 at Unix time 59 gives 287082', async () => {
    expect(await totpAt(key, 59)).toBe('287082');
  });
  it('accepts one 30-second step either side and nothing further', async () => {
    const secret = base32Encode(key);
    const t = 1_000_000_020;
    expect(await verifyTotp(secret, await totpCode(secret, t - 30), t)).not.toBeNull();
    expect(await verifyTotp(secret, await totpCode(secret, t + 30), t)).not.toBeNull();
    expect(await verifyTotp(secret, await totpCode(secret, t - 90), t)).toBeNull();
  });
  it('reports an old code as expired and a used code as reused', async () => {
    const secret = base32Encode(key);
    const now = 1_000_000_020_000;
    expect((await checkTotp(secret, await totpCode(secret, now / 1000 - 120), now)).verdict).toBe('expired');
    const ok = await checkTotp(secret, await totpCode(secret, now / 1000), now);
    expect(ok.verdict).toBe('ok');
    expect((await checkTotp(secret, await totpCode(secret, now / 1000), now, ok.step!)).verdict).toBe('reused');
  });
});

describe('session timeout', () => {
  const base = { startedAt: 0, idleMs: 15 * 60_000 };
  it('defaults to 15 minutes idle with 5, 15 or 30 to choose from and an 8-hour maximum', () => {
    expect(DEFAULT_IDLE_MIN).toBe(15);
    expect([...IDLE_CHOICES]).toEqual([5, 15, 30]);
    expect(MAX_SESSION_MS).toBe(8 * 3600_000);
  });
  it('warns 60 seconds before idle logout and logs out at 15 minutes', () => {
    expect(sessionTimeoutState({ ...base, now: 13 * 60_000, lastActive: 0 }).kind).toBe('active');
    expect(sessionTimeoutState({ ...base, now: 14 * 60_000 + 1, lastActive: 0 }).kind).toBe('warning');
    expect(sessionTimeoutState({ ...base, now: 15 * 60_000, lastActive: 0 })).toEqual({ kind: 'expired', reason: 'idle' });
  });
  it('ends at 8 hours even when active', () => {
    expect(sessionTimeoutState({ ...base, now: 8 * 3600_000, lastActive: 8 * 3600_000 - 1000 })).toEqual({ kind: 'expired', reason: 'max' });
  });
});

describe('price commitments', () => {
  it('commitment = SHA-256(request_id | vendor_id | salt | total_in_paise)', async () => {
    expect(priceCommitmentInput('r1', 'v1', 'aa', toPaise(1234.5))).toBe('r1|v1|aa|123450');
    expect(await computePriceCommitment('r1', 'v1', 'aa', 123450)).toBe(await sha256Hex('r1|v1|aa|123450'));
    expect(await computePriceCommitment('r1', 'v1', 'aa', 123451)).not.toBe(await computePriceCommitment('r1', 'v1', 'aa', 123450));
  });
});

describe('sealed quotes', () => {
  const sealed = { deadline: new Date(10_000).toISOString(), reveal_window_min: 1 };
  it('moves committing → reveal open → closed on the clock', () => {
    expect(sealedPhase(sealed, 9_999)).toBe('committing');
    expect(sealedPhase(sealed, 10_000)).toBe('reveal_open');
    expect(sealedPhase(sealed, 70_000)).toBe('closed');
  });
  it('marks each vendor state', () => {
    const c = { vendor_id: 'v', commitment: 'h', committed_at: '' };
    expect(sealedVendorState('committing', null)).toBe('committing');
    expect(sealedVendorState('committing', c)).toBe('waiting');
    expect(sealedVendorState('closed', c)).toBe('missed');
    expect(sealedVendorState('closed', { ...c, revealed: { price_range: 'a', amount: 1, at: '', verified: false } })).toBe('mismatch');
  });
});

describe('dispute decision after 24 hours', () => {
  const disputed = { state: 'disputed' as const, disputed_at: new Date(0).toISOString(), updated_at: new Date(0).toISOString() };
  const at = (now: number, delivery_ok: boolean) => escrowStateOf({ invoice_status: 'dispatched', job_assigned: true, delivery_ok, record: disputed, now });
  it('stays in review for 24 hours', () => {
    expect(DISPUTE_REVIEW_MS).toBe(24 * 60 * 60_000);
    expect(at(DISPUTE_REVIEW_MS - 1, false)).toBe('disputed');
  });
  it('refunds when the delivery code was never accepted, releases when it was', () => {
    expect(at(DISPUTE_REVIEW_MS, false)).toBe('refunded');
    expect(at(DISPUTE_REVIEW_MS, true)).toBe('released');
  });
});

describe('delivery partner email verification', () => {
  const filled = { ...emptyProfile, name: 'Ravi Kumar', dob: '1995-01-01', email: 'ravi@example.com', emName: 'Anu', emPhone: '9876543210', photo: 'p', selfie: 's' };
  it('blocks personal details until the email is verified', () => {
    expect(missingFor(1, { ...filled, emailVerified: false })).toEqual(['Verified email']);
  });
  it('passes once the email is verified, with no phone number needed', () => {
    expect(missingFor(1, { ...filled, emailVerified: true, phone: '' })).toEqual([]);
  });
});
