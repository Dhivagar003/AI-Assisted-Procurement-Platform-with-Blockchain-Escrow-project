import { describe, expect, it } from 'vitest';
import { DICTIONARIES, langFromSetting, t } from '@/lib/i18n';
import { DELIVERY_STAGES } from '@/lib/delivery-actions';

describe('Tamil screen text', () => {
  it('has a Tamil translation for every English string', () => {
    for (const key of Object.keys(DICTIONARIES.en)) {
      const ta = (DICTIONARIES.ta as Record<string, string>)[key];
      expect(ta, key).toBeTruthy();
      expect(ta, key).not.toBe((DICTIONARIES.en as Record<string, string>)[key]);
    }
  });
  it('translates every delivery stage', () => {
    for (const s of DELIVERY_STAGES) expect(t('ta', `stage.${s}`)).not.toBe(s);
  });
  it('keeps the same {placeholders} in both languages', () => {
    const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
    for (const [key, en] of Object.entries(DICTIONARIES.en)) expect(holes((DICTIONARIES.ta as Record<string, string>)[key]!), key).toEqual(holes(en));
  });
  it('reads the Settings language choice', () => {
    expect(langFromSetting('தமிழ் (Tamil)')).toBe('ta');
    expect(langFromSetting('English')).toBe('en');
    expect(langFromSetting(undefined)).toBe('en');
  });
  it('fills placeholders and falls back to English text for unknown keys', () => {
    expect(t('en', 'payment.locked', { amount: '₹10.00', provider: 'Pine Labs' })).toBe('₹10.00 locked in escrow via Pine Labs — waiting for dispatch.');
    expect(t('ta', 'status.unknown_state')).toBe('unknown_state');
  });
});
