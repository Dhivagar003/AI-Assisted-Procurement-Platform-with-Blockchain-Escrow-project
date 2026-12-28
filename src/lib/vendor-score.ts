import { distanceKm } from './sourcing-rules';

export const NEUTRAL = 50;
export type ScoreInput = { distanceKm: number | null; rating: number | null; avgResponseHours: number | null; matchShare: number };

/** 0-100: distance 40%, rating 25%, response time 20%, category match 15%. Unknown values score neutral. */
export function vendorScore(v: ScoreInput) {
  const dist = v.distanceKm == null ? NEUTRAL : Math.max(0, 100 - v.distanceKm); // 0 km = 100, 100+ km = 0
  const rating = v.rating == null ? NEUTRAL : (v.rating / 5) * 100;
  const speed = v.avgResponseHours == null ? NEUTRAL : Math.max(0, 100 - v.avgResponseHours * 2); // 50h+ = 0
  const match = Math.min(1, Math.max(0, v.matchShare)) * 100;
  return Math.round(dist * 0.4 + rating * 0.25 + speed * 0.2 + match * 0.15);
}

export function phoneValid(p: string) { return /^(?:\+?91[\s-]?)?[6-9]\d{9}$/.test(p.replace(/[\s-]/g, '')); }

export function inRadius(km: number | null, radius: number | 'all') { return radius === 'all' || (km != null && km <= radius); }

export const kmBetween = (a: { latitude: number | null; longitude: number | null } | null, b: { latitude: number | null; longitude: number | null }) =>
  a && a.latitude != null && a.longitude != null && b.latitude != null && b.longitude != null
    ? distanceKm({ latitude: a.latitude, longitude: a.longitude }, { latitude: b.latitude, longitude: b.longitude }) : null;
