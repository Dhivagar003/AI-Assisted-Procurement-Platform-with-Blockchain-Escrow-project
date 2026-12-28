/**
 * Strict input validation and safe uploads (frontend only).
 * Every form parses its values with one of these schemas and shows the field errors inline.
 * The same rules are enforced again on the server (database functions and server checks).
 */
import { z } from 'zod';

// ---------- Sanitising ----------
// Control characters except tab and newline (C0, DEL, C1) plus bidi overrides that can disguise text.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;
/** Trim, strip control characters and cap the length. Single-line text also folds newlines to spaces. */
export function sanitizeText(value: unknown, max = 500, multiline = false): string {
  let s = String(value ?? '').replace(CONTROL, '');
  if (!multiline) s = s.replace(/[\r\n\t]+/g, ' ');
  return s.trim().slice(0, max);
}
const text = (min: number, max: number, label: string, multiline = false) =>
  z.preprocess(v => sanitizeText(v, max, multiline), z.string()
    .min(min, min <= 1 ? `Enter ${label}.` : `${label[0]!.toUpperCase()}${label.slice(1)} must be at least ${min} characters.`)
    .max(max, `Keep ${label} under ${max} characters.`));
const optionalText = (max: number, multiline = false) => z.preprocess(v => sanitizeText(v, max, multiline), z.string().max(max));

// ---------- Shared fields ----------
/** Indian mobile number: 10 digits starting 6–9. Accepts +91, 0, spaces and dashes, stores the 10 digits. */
export const indianPhone = z.preprocess(
  v => String(v ?? '').replace(/[\s-]/g, '').replace(/^(\+91|91|0)(?=\d{10}$)/, ''),
  z.string().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9.'),
);
export const email = z.preprocess(v => sanitizeText(v, 254).toLowerCase(), z.string().email('Enter a valid email address.'));
export const password = z.string().min(8, 'Password must be at least 8 characters.').max(128, 'Keep the password under 128 characters.');
const money = (label: string) => z.coerce.number({ invalid_type_error: `Enter ${label}.` }).min(0, `${label[0]!.toUpperCase()}${label.slice(1)} cannot be negative.`).max(100_000_000, `${label[0]!.toUpperCase()}${label.slice(1)} is too large.`);

// ---------- Forms ----------
export const signUpSchema = z.object({
  email, password,
  username: z.preprocess(v => sanitizeText(v, 30).toLowerCase(), z.string().regex(/^[a-z0-9_]{3,30}$/, 'Use 3–30 letters, numbers or underscores.')),
  display_name: text(2, 80, 'your name'),
  business_name: optionalText(120),
});
export const signInSchema = z.object({ email, password: z.string().min(1, 'Enter your password.').max(128) });

export const addressSchema = z.object({
  label: optionalText(60),
  line: text(5, 300, 'the address'),
  pincode: z.preprocess(v => sanitizeText(v, 6), z.string().regex(/^[1-9]\d{5}$/, 'Enter a 6-digit PIN code.')).optional(),
});
export const deliveryAddress = text(5, 300, 'the delivery address', true);

export const requestFormSchema = z.object({
  title: text(3, 120, 'a title'),
  contact_name: text(2, 80, 'the contact name'),
  company_name: text(2, 120, 'the company name'),
  phone: indianPhone,
  delivery_address: deliveryAddress,
  notes: optionalText(1000, true),
});
export const customItemSchema = z.object({
  name: text(2, 120, 'the item name'),
  quantity: z.coerce.number({ invalid_type_error: 'Enter a quantity.' }).int('Use a whole number.').min(1, 'Quantity must be at least 1.').max(100_000, 'Quantity is too large.'),
  description: optionalText(1000, true),
});
export const invoiceLineSchema = z.object({
  name: text(1, 200, 'the line name'),
  quantity: z.coerce.number().positive('Quantity must be more than 0.').max(100_000),
  unit: optionalText(20),
  unit_price: money('the unit price'),
});
export const invoiceSchema = z.object({
  lines: z.array(invoiceLineSchema).min(1, 'Add at least one line.').max(100),
  delivery_charge: money('the delivery charge'),
  gst_percent: z.coerce.number().min(0, 'GST cannot be negative.').max(28, 'GST in India is at most 28%.'),
  delivery_estimate: text(1, 80, 'a delivery estimate'),
  note: optionalText(1000, true),
});
export const messageSchema = z.object({ body: text(1, 2000, 'a message', true) });
export const payoutSchema = z.object({
  holder: text(2, 80, 'the account holder name'),
  account: z.preprocess(v => String(v ?? '').replace(/\s/g, ''), z.string().regex(/^\d{9,18}$/, 'Account numbers have 9–18 digits.')),
  ifsc: z.preprocess(v => sanitizeText(v, 11).toUpperCase(), z.string().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'IFSC looks like ABCD0123456.')),
  upi: z.preprocess(v => sanitizeText(v, 60), z.string().regex(/^$|^[\w.-]{2,}@[a-zA-Z]{2,}$/, 'UPI ID looks like name@bank.')).optional(),
});
export const profileSchema = z.object({
  display_name: text(2, 80, 'your name'),
  business_name: optionalText(120),
  phone: z.union([z.literal(''), indianPhone]).optional(),
  address: optionalText(300, true),
  bio: optionalText(500, true),
});

/** Field → first error message, for inline errors under each input. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of error.issues) { const k = i.path.join('.') || 'form'; if (!out[k]) out[k] = i.message; }
  return out;
}
/** Parse and return either clean data or inline field errors. */
export function validate<T extends z.ZodTypeAny>(schema: T, data: unknown): { ok: true; data: z.infer<T> } | { ok: false; errors: Record<string, string> } {
  const r = schema.safeParse(data);
  return r.success ? { ok: true, data: r.data } : { ok: false, errors: fieldErrors(r.error) };
}

// ---------- Safe uploads ----------
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
export type UploadKind = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
export const ALLOWED_UPLOADS: Record<UploadKind, { ext: string[]; label: string }> = {
  'image/jpeg': { ext: ['jpg', 'jpeg'], label: 'JPG' },
  'image/png': { ext: ['png'], label: 'PNG' },
  'image/webp': { ext: ['webp'], label: 'WebP' },
  'application/pdf': { ext: ['pdf'], label: 'PDF' },
};
export const UPLOAD_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';

/** The real type from the file's first bytes, or null when it is not one of the allowed types. */
export function sniffType(b: Uint8Array): UploadKind | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return 'image/png';
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp';
  if (b.length >= 5 && String.fromCharCode(...b.slice(0, 5)) === '%PDF-') return 'application/pdf';
  return null;
}

export type UploadCheck = { ok: true; type: UploadKind } | { ok: false; reason: 'too_big' | 'empty' | 'blocked_type' | 'wrong_type' | 'mismatch' | 'unreadable'; message: string };
/** Pure check on name, declared type, size and first bytes. */
export function checkUploadBytes(file: { name: string; type: string; size: number }, head: Uint8Array, allowed: readonly UploadKind[] = Object.keys(ALLOWED_UPLOADS) as UploadKind[]): UploadCheck {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const names = allowed.map(a => ALLOWED_UPLOADS[a].label).join(', ');
  if (/svg|html?|xml|javascript/.test(file.type) || ['svg', 'svgz', 'html', 'htm', 'xhtml', 'xml', 'js'].includes(ext))
    return { ok: false, reason: 'blocked_type', message: `SVG and HTML files are not allowed. Use ${names}.` };
  if (file.size === 0) return { ok: false, reason: 'empty', message: 'This file is empty.' };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, reason: 'too_big', message: `This file is ${(file.size / 1048576).toFixed(1)} MB. The limit is 5 MB.` };
  const real = sniffType(head);
  if (!real || !allowed.includes(real)) return { ok: false, reason: 'wrong_type', message: `Only ${names} files are allowed.` };
  if ((file.type && file.type !== real) || (ext && !ALLOWED_UPLOADS[real].ext.includes(ext)))
    return { ok: false, reason: 'mismatch', message: `This file says it is ${ext.toUpperCase() || file.type} but its contents are ${ALLOWED_UPLOADS[real].label}. Rename it or pick another file.` };
  return { ok: true, type: real };
}

/** Read the first bytes of a file and run `checkUploadBytes`. */
export async function checkUpload(file: File | Blob & { name?: string }, allowed?: readonly UploadKind[]): Promise<UploadCheck> {
  try {
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    return checkUploadBytes({ name: (file as File).name ?? 'file', type: file.type, size: file.size }, head, allowed);
  } catch { return { ok: false, reason: 'unreadable', message: 'This file could not be read. Try another file.' }; }
}
