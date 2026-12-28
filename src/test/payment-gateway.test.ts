import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  constantTimeEqualHex, hmacSha256Hex, interpretPluralResult, sortedPayload, utf8ToBase64, verifyPluralSignature, verifyPluralWebhook,
} from '@/lib/api/payment.server';

const SECRET = 'A1B2C3D4E5F60718293A4B5C6D7E8F90A1B2C3D4E5F60718293A4B5C6D7E8F90';
const nodeHmac = (msg: string) => createHmac('sha256', Buffer.from(SECRET, 'hex')).update(msg).digest('hex').toUpperCase();

describe('Pine Labs (Plural) signatures', () => {
  it('signs with HMAC-SHA256 over the hex-decoded secret, upper-case hex (matches an independent implementation)', async () => {
    expect(await hmacSha256Hex(SECRET, 'merchant_id=106598&amount=1000')).toBe(nodeHmac('merchant_id=106598&amount=1000'));
  });
  it('sorts fields by name and leaves out the signature fields', () => {
    expect(sortedPayload({ b: '2', a: '1', dia_secret: 'X', dia_secret_type: 'SHA256', c: '' })).toBe('a=1&b=2&c=');
    expect(sortedPayload({ ppc_Z: '1', ppc_A: '2', ppc_DIA_SECRET: 'X', ppc_DIA_SECRET_TYPE: 'SHA256' })).toBe('ppc_A=2&ppc_Z=1');
  });
  it('accepts a correctly signed return post and rejects a tampered amount', async () => {
    const fields = { merchant_id: '106598', unique_merchant_txn_id: 'SV1', pine_pg_txn_status: '4', txn_response_code: '1', amount_in_paisa: '16799' };
    const sig = nodeHmac(sortedPayload(fields));
    expect(await verifyPluralSignature({ ...fields, dia_secret: sig, dia_secret_type: 'SHA256' }, sig, SECRET)).toBe(true);
    expect(await verifyPluralSignature({ ...fields, amount_in_paisa: '1' }, sig, SECRET)).toBe(false);
    expect(await verifyPluralSignature(fields, '', SECRET)).toBe(false);
  });
  it('accepts a webhook whose X-VERIFY is the HMAC of the base64 body, and rejects a changed body', async () => {
    const body = JSON.stringify({ event_name: 'payment.captured', merchant_response: { unique_merchant_txn_id: 'SV1', amount_in_paisa: 16799 } });
    const sig = nodeHmac(Buffer.from(body).toString('base64'));
    expect(utf8ToBase64(body)).toBe(Buffer.from(body).toString('base64'));
    expect(await verifyPluralWebhook(body, sig, SECRET)).toBe(true);
    expect(await verifyPluralWebhook(body.replace('16799', '1'), sig, SECRET)).toBe(false);
    expect(await verifyPluralWebhook('not json', sig, SECRET)).toBe(false);
  });
  it('compares signatures without regard to letter case and rejects different lengths', () => {
    expect(constantTimeEqualHex('abcd', 'ABCD')).toBe(true);
    expect(constantTimeEqualHex('abcd', 'abc')).toBe(false);
    expect(constantTimeEqualHex('', '')).toBe(false);
  });
});

describe('Pine Labs payment results', () => {
  it('treats status 4 with response code 1 as captured', () => {
    const r = interpretPluralResult({ unique_merchant_txn_id: 'SV1', pine_pg_transaction_id: '777', pine_pg_txn_status: '4', txn_response_code: '1', amount_in_paisa: '16799' });
    expect(r).toMatchObject({ outcome: 'captured', merchantTxnId: 'SV1', gatewayTxnId: '777', amountPaise: 16799 });
  });
  it('treats rejected or cancelled statuses as failed and anything else as pending', () => {
    expect(interpretPluralResult({ pine_pg_txn_status: '-7', txn_response_code: '0' }).outcome).toBe('failed');
    expect(interpretPluralResult({ pine_pg_txn_status: '-10', txn_response_code: '0' }).outcome).toBe('failed');
    expect(interpretPluralResult({ pine_pg_txn_status: '1', txn_response_code: '0' }).outcome).toBe('pending');
    expect(interpretPluralResult({ pine_pg_txn_status: '4', txn_response_code: '0' }).outcome).toBe('pending');
  });
  it('reads inquiry replies by their parent transaction status', () => {
    const r = interpretPluralResult({ ppc_UniqueMerchantTxnID: 'SV2', ppc_Parent_TxnStatus: '4', ppc_ParentTxnResponseCode: '1', ppc_Amount: '500', ppc_PinePGTxnStatus: '9' });
    expect(r).toMatchObject({ outcome: 'captured', merchantTxnId: 'SV2', amountPaise: 500 });
  });
});
