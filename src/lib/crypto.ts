/**
 * Cryptography helpers on the Web Crypto API (works in the browser and on the server).
 * SHA-256 (audit log, ledger, commitments), PBKDF2-SHA256 (stored passwords) and
 * TOTP / RFC 6238 with HMAC-SHA1 (authenticator apps).
 */
const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('This browser does not support secure hashing (Web Crypto).');
  return s;
};
const enc = new TextEncoder();

export const toHex = (buf: ArrayBuffer | Uint8Array) =>
  Array.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
export const fromHex = (hex: string) => new Uint8Array((hex.match(/.{2}/g) ?? []).map(h => parseInt(h, 16)));

export function randomBytes(n: number): Uint8Array {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return b;
}
export const randomHex = (n: number) => toHex(randomBytes(n));

/** SHA-256 of a UTF-8 string, as 64 lowercase hex characters. */
export async function sha256Hex(input: string): Promise<string> {
  return toHex(await subtle().digest('SHA-256', enc.encode(input)));
}

/** Compare two strings without stopping at the first difference. */
export function constantTimeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

// ---------- Passwords: PBKDF2-SHA256 ----------
export const PBKDF2_ITERATIONS = 210_000;
export type PasswordHash = { salt: string; hash: string; iterations: number };

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await subtle().importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, 256);
  return toHex(bits);
}
export async function hashPassword(password: string, iterations = PBKDF2_ITERATIONS, salt = randomBytes(16)): Promise<PasswordHash> {
  return { salt: toHex(salt), hash: await pbkdf2(password, salt, iterations), iterations };
}
export async function verifyPassword(password: string, stored: PasswordHash): Promise<boolean> {
  const h = await pbkdf2(password, fromHex(stored.salt), stored.iterations);
  return constantTimeEqual(h, stored.hash);
}
export const isPasswordHash = (v: unknown): v is PasswordHash =>
  !!v && typeof v === 'object' && typeof (v as PasswordHash).salt === 'string' && typeof (v as PasswordHash).hash === 'string' && typeof (v as PasswordHash).iterations === 'number';

// ---------- Base32 (RFC 4648) ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(bytes: Uint8Array): string {
  let bits = 0, value = 0, out = '';
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s: string): Uint8Array {
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const c of clean) {
    value = (value << 5) | B32.indexOf(c); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}

// ---------- TOTP (RFC 6238, HMAC-SHA1, 30 s, 6 digits) ----------
export const TOTP_STEP_S = 30, TOTP_DIGITS = 6;

/** 20 random bytes as a base32 secret for authenticator apps. */
export const newTotpSecret = () => base32Encode(randomBytes(20));

async function hotp(key: Uint8Array, counter: number, digits = TOTP_DIGITS): Promise<string> {
  const msg = new Uint8Array(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) { msg[i] = c & 0xff; c = Math.floor(c / 256); }
  const k = await subtle().importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const mac = new Uint8Array(await subtle().sign('HMAC', k, msg));
  const off = mac[mac.length - 1]! & 0x0f;
  const bin = ((mac[off]! & 0x7f) << 24) | (mac[off + 1]! << 16) | (mac[off + 2]! << 8) | mac[off + 3]!;
  return String(bin % 10 ** digits).padStart(digits, '0');
}
/** Code for a raw key at a Unix time in seconds. */
export const totpAt = (key: Uint8Array, unixSeconds: number, digits = TOTP_DIGITS) => hotp(key, Math.floor(unixSeconds / TOTP_STEP_S), digits);
export const totpCode = (secretBase32: string, unixSeconds = Date.now() / 1000) => totpAt(base32Decode(secretBase32), unixSeconds);

/** Accepts the current step and one step either side. Returns the matched step or null. */
export async function verifyTotp(secretBase32: string, code: string, unixSeconds = Date.now() / 1000, window = 1): Promise<number | null> {
  const given = code.replace(/\D/g, '');
  if (given.length !== TOTP_DIGITS) return null;
  const key = base32Decode(secretBase32);
  const step = Math.floor(unixSeconds / TOTP_STEP_S);
  let match: number | null = null;
  for (let d = -window; d <= window; d++) {
    if (constantTimeEqual(await hotp(key, step + d), given) && match === null) match = step + d;
  }
  return match;
}
export const otpauthUrl = (secret: string, account: string, issuer = 'Storeverse') =>
  `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${TOTP_DIGITS}&period=${TOTP_STEP_S}`;
