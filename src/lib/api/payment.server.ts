/**
 * Server only: Pine Labs (Plural) payment gateway for escrow, plus the manual UPI escrow account.
 *
 * Follows Pine Labs' Plural Edge v2.1 integration guide (github.com/pluralonline/plural-pg-docs):
 * - Accept Payment:  POST {base}/api/v2/accept/payment  body {"request": base64(JSON)}, header X-VERIFY
 *                    = HMAC-SHA256(secret, base64 payload). Redirect mode returns a token and a hosted
 *                    checkout URL (cards, UPI, net banking).
 * - Browser return:  Pine Labs POSTs the result to our return URL with `dia_secret` = HMAC-SHA256 over the
 *                    other fields sorted by name and joined as key=value&key=value.
 * - Webhook:         header X-VERIFY = HMAC-SHA256(secret, base64(raw JSON body)).
 * - Inquiry/Refund:  POST {base}/api/PG/V2 (form) with ppc_DIA_SECRET over the sorted ppc_* fields.
 * The secret key is hex; HMAC output is upper-case hex.
 *
 * Environment (server only):
 *   PLURAL_MERCHANT_ID, PLURAL_ACCESS_CODE, PLURAL_SECRET_KEY, PLURAL_ENV = test | prod
 *   PLURAL_API_BASE   optional override of the gateway host (defaults: test https://uat.pinepg.in, prod https://pinepg.in)
 *   ESCROW_UPI_VPA, ESCROW_UPI_NAME   optional escrow UPI account for manual transfers verified by support
 */

import {matchesCapture} from '@/lib/reconciliation';
export type PluralConfig = { merchantId: string; accessCode: string; secret: string; env: 'test' | 'prod'; base: string };

export function pluralConfig(): PluralConfig | null {
  if (process.env['STOREVERSE_PRACTICE_ONLY'] === '1') return null;
  const merchantId = process.env['PLURAL_MERCHANT_ID']?.trim();
  const accessCode = process.env['PLURAL_ACCESS_CODE']?.trim();
  const secret = process.env['PLURAL_SECRET_KEY']?.trim();
  if (!merchantId || !accessCode || !secret) return null;
  const env = process.env['PLURAL_ENV']?.trim().toLowerCase() === 'prod' ? 'prod' : 'test';
  const base = (process.env['PLURAL_API_BASE']?.trim() || (env === 'prod' ? 'https://pinepg.in' : 'https://uat.pinepg.in')).replace(/\/+$/, '');
  return { merchantId, accessCode, secret, env, base };
}

/** Escrow UPI account for manual transfers (verified by Storeverse support before the escrow locks). */
export function upiEscrowAccount(): { vpa: string; name: string } | null {
  if (process.env['STOREVERSE_PRACTICE_ONLY'] === '1') return null;
  const vpa = process.env['ESCROW_UPI_VPA']?.trim();
  if (!vpa || !/^[A-Za-z0-9._-]{2,256}@[A-Za-z]{2,64}$/.test(vpa)) return null;
  return { vpa, name: process.env['ESCROW_UPI_NAME']?.trim() || 'Storeverse Escrow' };
}

// ---------- signing ----------
const enc = new TextEncoder();

function secretBytes(secret: string): Uint8Array {
  const hex = secret.trim();
  if (/^[0-9a-fA-F]+$/.test(hex) && hex.length % 2 === 0) {
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return out;
  }
  return enc.encode(hex); // keys that are not hex are used as text
}

/** HMAC-SHA256 as upper-case hex (Pine Labs format). */
export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', secretBytes(secret) as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message) as BufferSource));
  return Array.from(sig, b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function utf8ToBase64(s: string): string {
  const bytes = enc.encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const SIGNATURE_KEYS = new Set(['dia_secret', 'dia_secret_type', 'ppc_dia_secret', 'ppc_dia_secret_type']);

/** "a=1&b=2" over every field except the signature fields, sorted by name (ordinal). */
export function sortedPayload(fields: Record<string, string>): string {
  return Object.keys(fields).filter(k => !SIGNATURE_KEYS.has(k.toLowerCase())).sort().map(k => `${k}=${fields[k] ?? ''}`).join('&');
}

export function constantTimeEqualHex(a: string, b: string): boolean {
  const x = a.trim().toUpperCase(), y = b.trim().toUpperCase();
  if (!x || x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

/** Check the `dia_secret` Pine Labs sends to the return URL and in inquiry responses. */
export async function verifyPluralSignature(payload: Record<string, string>, receivedSignature: string, secret = pluralConfig()?.secret): Promise<boolean> {
  if (!secret || !receivedSignature) return false;
  return constantTimeEqualHex(await hmacSha256Hex(secret, sortedPayload(payload)), receivedSignature);
}

/** Check the X-VERIFY header of a Pine Labs webhook: HMAC over base64 of the JSON body. */
export async function verifyPluralWebhook(rawBody: string, xVerify: string, secret = pluralConfig()?.secret): Promise<boolean> {
  if (!secret || !xVerify) return false;
  const candidates = [rawBody];
  try { const compact = JSON.stringify(JSON.parse(rawBody)); if (compact !== rawBody) candidates.push(compact); } catch { return false; }
  for (const body of candidates) if (constantTimeEqualHex(await hmacSha256Hex(secret, utf8ToBase64(body)), xVerify)) return true;
  return false;
}

// ---------- results ----------
export type PluralOutcome = 'captured' | 'failed' | 'pending';
const pick = (f: Record<string, string>, ...names: string[]) => { for (const n of names) { const hit = Object.keys(f).find(k => k.toLowerCase() === n.toLowerCase()); if (hit && f[hit] !== undefined) return String(f[hit]); } return ''; };
const FAILED_STATUSES = new Set(['-6', '-7', '-8', '-10', '13', '14', '15']);

/** Purchase result from a return-URL post, webhook body or inquiry response (status 4 + response code 1 = success). */
export function interpretPluralResult(f: Record<string, string>): { outcome: PluralOutcome; merchantTxnId: string; gatewayTxnId: string; amountPaise: number | null; message: string } {
  const parentStatus = pick(f, 'ppc_Parent_TxnStatus', 'parent_txn_status');
  const parentCode = pick(f, 'ppc_ParentTxnResponseCode', 'parent_txn_response_code');
  const status = parentStatus || pick(f, 'pine_pg_txn_status', 'ppc_PinePGTxnStatus');
  const code = parentStatus ? parentCode : pick(f, 'txn_response_code', 'ppc_TxnResponseCode');
  const amount = pick(f, 'amount_in_paisa', 'ppc_Amount');
  const outcome: PluralOutcome = status === '4' && code === '1' ? 'captured' : FAILED_STATUSES.has(status) ? 'failed' : 'pending';
  return {
    outcome,
    merchantTxnId: pick(f, 'unique_merchant_txn_id', 'ppc_UniqueMerchantTxnID'),
    gatewayTxnId: pick(f, 'pine_pg_transaction_id', 'ppc_PinePGTransactionID'),
    amountPaise: /^\d+$/.test(amount) ? Number(amount) : null,
    message: pick(f, 'parent_txn_response_message', 'ppc_ParentTxnResponseMessage', 'txn_response_msg', 'ppc_TxnResponseMessage'),
  };
}

// ---------- API calls ----------
function requireConfig(): PluralConfig {
  const c = pluralConfig();
  if (!c) throw new Error('Pine Labs is not configured (PLURAL_MERCHANT_ID, PLURAL_ACCESS_CODE, PLURAL_SECRET_KEY).');
  return c;
}

const tenDigitMobile = (phone?: string | null) => { const d = (phone ?? '').replace(/\D/g, '').slice(-10); return /^[6-9]\d{9}$/.test(d) ? d : undefined; };

/**
 * Create a Pine Labs order (Accept Payment, redirect mode) for an escrow payment and return the order
 * token, the hosted checkout URL and the merchant access code.
 */
export async function createPluralOrderPayload(amountInPaise: number, invoiceId: string, managerEmail: string | null, managerPhone: string | null,
  opts: { merchantTxnId: string; returnUrl: string }): Promise<{ token: string; redirectUrl: string; accessCode: string; merchantId: string; env: 'test' | 'prod' }> {
  const c = requireConfig();
  if (!Number.isSafeInteger(amountInPaise) || amountInPaise <= 0) throw new Error('The amount must be a whole number of paise above zero.');
  const mobile = tenDigitMobile(managerPhone);
  const body = {
    merchant_data: { merchant_id: Number(c.merchantId), merchant_access_code: c.accessCode, unique_merchant_txn_id: opts.merchantTxnId, merchant_return_url: opts.returnUrl },
    payment_data: { amount_in_paisa: amountInPaise },
    // 1 = cards, 3 = net banking, 10 = UPI. Navigation mode 2 = hosted redirect checkout. Transaction type 1 = purchase.
    txn_data: { navigation_mode: 2, payment_mode: '1,3,10', transaction_type: 1, time_stamp: Date.now() },
    customer_data: { ...(managerEmail ? { email_id: managerEmail } : {}), ...(mobile ? { mobile_no: mobile } : {}) },
    udf_data: { udf_field_1: invoiceId, udf_field_2: 'storeverse-escrow' },
  };
  const request = utf8ToBase64(JSON.stringify(body));
  const res = await fetch(`${c.base}/api/v2/accept/payment`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', 'X-VERIFY': await hmacSha256Hex(c.secret, request) },
    body: JSON.stringify({ request }),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Pine Labs answered ${res.status}: ${text.slice(0, 300)}`);
  let out: { token?: string; response_code?: number | string; response_message?: string; redirect_url?: string };
  try { out = JSON.parse(text) as typeof out; } catch { throw new Error(`Pine Labs sent an unreadable reply: ${text.slice(0, 200)}`); }
  if (String(out.response_code) !== '1' || !out.token || !out.redirect_url) throw new Error(`Pine Labs refused the order: ${out.response_message ?? text.slice(0, 200)}`);
  return { token: out.token, redirectUrl: out.redirect_url.trim().replace(/\s+/g, ''), accessCode: c.accessCode, merchantId: c.merchantId, env: c.env };
}

async function pgV2(fields: Record<string, string>): Promise<Record<string, string>> {
  const c = requireConfig();
  const signed = { ...fields, ppc_DIA_SECRET_TYPE: 'SHA256', ppc_DIA_SECRET: await hmacSha256Hex(c.secret, sortedPayload(fields)) };
  const res = await fetch(`${c.base}/api/PG/V2`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams(signed).toString(),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Pine Labs answered ${res.status}: ${text.slice(0, 300)}`);
  let out: Record<string, unknown>;
  try { out = JSON.parse(text) as Record<string, unknown>; } catch { throw new Error(`Pine Labs sent an unreadable reply: ${text.slice(0, 200)}`); }
  const flat = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v == null ? '' : String(v)]));
  const sig = pick(flat, 'ppc_DIA_SECRET');
  if (!(await verifyPluralSignature(flat, sig, c.secret))) throw new Error('Pine Labs reply failed the signature check.');
  return flat;
}

/** Payment Inquiry: the authoritative status of a purchase, with a verified signature. */
export async function inquirePluralPayment(merchantTxnId: string) {
  const c = requireConfig();
  const r = await pgV2({ ppc_MerchantID: c.merchantId, ppc_MerchantAccessCode: c.accessCode, ppc_TransactionType: '3', ppc_UniqueMerchantTxnID: merchantTxnId });
  const parsed=interpretPluralResult(r);
  if(parsed.merchantTxnId!==merchantTxnId)throw new Error('Inquiry reference mismatch');
  return { ...parsed, raw: r };
}

/** Refund a captured purchase (escrow dispute decided for the buyer). */
export async function processPluralRefund(paymentId: string, amountInPaise: number, reason: string, refundTxnId: string): Promise<{ status: 'initiated' | 'succeeded' | 'failed'; message: string; refundTxnId: string }> {
  const c = requireConfig();
  if (!paymentId) throw new Error('This payment has no Pine Labs transaction id to refund.');
  if (!Number.isSafeInteger(amountInPaise) || amountInPaise <= 0) throw new Error('The refund amount must be a whole number of paise above zero.');
  const r = await pgV2({
    ppc_MerchantID: c.merchantId, ppc_MerchantAccessCode: c.accessCode, ppc_TransactionType: '10', ppc_PinePGTransactionID: paymentId,
    ppc_Amount: String(amountInPaise), ppc_CurrencyCode: '356', ppc_UniqueMerchantTxnID: refundTxnId,
  });
  const status = pick(r, 'ppc_PinePGTxnStatus'), code = pick(r, 'ppc_TxnResponseCode');
  const message = `${pick(r, 'ppc_TxnResponseMessage')}${reason ? ` · ${reason}` : ''}`.slice(0, 300);
  return { status: status === '6' || status === '9' ? 'succeeded' : code === '1' ? 'initiated' : 'failed', message, refundTxnId: pick(r, 'ppc_PinePGTransactionID') || refundTxnId };
}

// ---------- settling a verified gateway result ----------
/**
 * Apply a verified Pine Labs result to the payment with that merchant transaction id:
 * captured → lock the escrow (amount re-checked in the database); failed → mark the payment failed.
 */
export async function settlePluralResult(result: ReturnType<typeof interpretPluralResult>, signature: string, opts: { fromInquiry?: boolean } = {}): Promise<{ payment_id: string | null; status: string }> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  if (!result.merchantTxnId) return { payment_id: null, status: 'unknown_payment' };
  const { data: p } = await supabaseAdmin.from('payments').select('id, invoice_id, status, provider, amount_paise').eq('merchant_txn_id', result.merchantTxnId).maybeSingle();
  if (!p || p.provider !== 'plural') return { payment_id: null, status: 'unknown_payment' };
  if(p.status==='captured')return {payment_id:p.id,status:'already_locked'};
  if (result.outcome === 'captured' && !opts.fromInquiry) {
    // Defence in depth: a signed browser post or webhook is only trusted once Pine Labs' own status
    // inquiry (server to server) also says captured for the same amount; the gateway amount wins.
    const check = await inquirePluralPayment(result.merchantTxnId);
    if (check.outcome !== 'captured') return { payment_id: p.id, status: 'awaiting_confirmation' };
    if (!matchesCapture(result,check,Number(p.amount_paise))) {
      console.error('Pine Labs amount mismatch between callback and inquiry', result.merchantTxnId);
      return { payment_id: p.id, status: 'amount_mismatch' };
    }
    result = { ...result, amountPaise: check.amountPaise ?? result.amountPaise, gatewayTxnId: result.gatewayTxnId || check.gatewayTxnId };
  }
  if (result.outcome === 'captured') {
    if(!matchesCapture(result,result,Number(p.amount_paise)))return {payment_id:p.id,status:'amount_mismatch'};
    const { data, error } = await supabaseAdmin.rpc('lock_escrow_payment', {
      p_invoice_id: p.invoice_id, p_payment_id: p.id, p_gateway_signature: signature.slice(0, 200), ...(result.gatewayTxnId ? { p_gateway_txn_id: result.gatewayTxnId } : {}),
      ...(result.amountPaise !== null ? { p_amount_paise: result.amountPaise } : {}),
    });
    if (error) throw new Error(error.message);
    return { payment_id: p.id, status: String(data) };
  }
  if (result.outcome === 'failed') {
    await supabaseAdmin.rpc('record_payment_failure', { p_payment: p.id, p_reason: result.message || 'Payment failed at Pine Labs', ...(result.gatewayTxnId ? { p_gateway_txn: result.gatewayTxnId } : {}) });
    return { payment_id: p.id, status: 'failed' };
  }
  return { payment_id: p.id, status: p.status };
}
