import { describe, it, expect } from 'vitest';
import { isNearPoint, metresBetween, verifyChain, entryHash, GENESIS_HASH, NEAR_METERS, type AuditEntry } from '@/services/security-service';
import { MAX_LOGIN_FAILS, nextLoginGuard, type LoginGuard } from '@/lib/login-lock';
import { canRelease, escrowStateOf } from '@/services/blockchain-service';
import { assistantReply, parseRequestText } from '@/services/llm-service';
import { speechErrorState } from '@/lib/speech';

describe('location-bound handover codes', () => {
  const shop = { latitude: 11.0168, longitude: 76.9558 };
  it('unlocks within 200 m', () => {
    expect(NEAR_METERS).toBe(200);
    expect(isNearPoint(shop, { latitude: 11.0178, longitude: 76.9558 })).toBe(true); // ~111 m
  });
  it('stays locked beyond 200 m', () => {
    const far = { latitude: 11.0198, longitude: 76.9558 }; // ~333 m
    expect(metresBetween(shop, far)).toBeGreaterThan(200);
    expect(isNearPoint(shop, far)).toBe(false);
  });
});

describe('sign-in lockout', () => {
  it('pauses sign-in for 15 minutes on the 5th wrong password', () => {
    expect(MAX_LOGIN_FAILS).toBe(5);
    let g: LoginGuard | null = null;
    for (let i = 0; i < 4; i++) { const n = nextLoginGuard(g, false, 1000); expect(n.locked).toBe(false); g = n; }
    const fifth = nextLoginGuard(g, false, 1000);
    expect(fifth.locked).toBe(true);
    expect(fifth.locked_until).toBe(1000 + 15 * 60_000);
  });
  it('forgets wrong passwords older than 15 minutes and clears on success', () => {
    const old: LoginGuard = { fails: 4, locked_until: 0, updated_at: 0 };
    expect(nextLoginGuard(old, false, 15 * 60_000 + 1)).toMatchObject({ locked: false, fails: 1, attempts_left: 4 });
    expect(nextLoginGuard({ fails: 4, locked_until: 0, updated_at: 1000 }, true, 2000)).toMatchObject({ locked: false, fails: 0 });
  });
});

describe('audit chain', () => {
  const entry = async (seq: number, prev: string): Promise<AuditEntry> => { const base = { id: `e${seq}`, seq, who: 'A', who_id: 'u', role: 'manager', action: 'Signed in', detail: '', at: `2026-01-0${seq}T00:00:00Z`, place: '', device: '', ip: '' }; return { ...base, prev_hash: prev, hash: await entryHash(prev, base) }; };
  it('verifies an untouched chain and catches an edited entry', async () => {
    const a = await entry(1, GENESIS_HASH), b = await entry(2, a.hash);
    expect(await verifyChain([a, b])).toEqual({ ok: true, count: 2 });
    expect(await verifyChain([a, { ...b, detail: 'edited' }])).toEqual({ ok: false, broken_at: 2, entry_id: 'e2' });
  });
});

describe('escrow release', () => {
  it('only releases after the delivery code is accepted', () => {
    const s = (delivery_ok: boolean) => escrowStateOf({ invoice_status: 'dispatched', job_assigned: true, delivery_ok, record: null, now: 0 });
    expect(canRelease(s(false))).toBe(false);
    expect(canRelease(s(true))).toBe(true);
  });
});

describe('AI request drafting and assistant', () => {
  it('drafts Gold Smith catalog lines from plain English', () => {
    const d = parseRequestText('2 laser welders and 1 carat scale, urgent', 'gold-smith');
    expect(d?.lines.map(l => [l.item, l.quantity])).toEqual([['Laser Jewellery Welder', 2], ['High-Precision Digital Carat Scale', 1]]);
    expect(d?.urgency).toBe('urgent');
  });
  it('drafts from Tamil', () => {
    const d = parseRequestText('இரண்டு வெல்டர்', 'gold-smith');
    expect(d?.lines[0]?.quantity).toBe(2);
  });
  it('answers in Tamil when asked in Tamil', () => {
    expect(assistantReply('delivery', 'பிக்அப் குறியீடு எப்போது திறக்கும்?', 'ta')).toContain('200');
    expect(assistantReply('delivery', 'பணம் பெறும் விவரங்களை எப்படி மாற்றுவது?', 'ta')).toContain('உறுதிப்படுத்தல்');
  });
  it('maps microphone errors to the right state', () => {
    expect(speechErrorState('not-allowed')).toBe('denied');
    expect(speechErrorState('no-speech')).toBe('not_understood');
    expect(speechErrorState('network')).toBe('error');
  });
});
