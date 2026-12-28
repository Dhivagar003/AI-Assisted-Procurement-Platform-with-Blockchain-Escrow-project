import { useSyncExternalStore } from 'react';
import { read, subscribe, type PaymentRow } from './local/store';

const snapshot = () => read().payments;
const empty: PaymentRow[] = [];

/** Escrow payments this account may see (newest first), kept live from the cloud cache. */
export function usePayments(): PaymentRow[] {
  return useSyncExternalStore(subscribe, snapshot, () => empty);
}

/** The payment that matters for an invoice: captured, else waiting for verification, else the newest. */
export function paymentFor(payments: PaymentRow[], invoiceId: string): PaymentRow | null {
  const rows = payments.filter(p => p.invoice_id === invoiceId);
  return rows.find(p => p.status === 'captured') ?? rows.find(p => p.status === 'pending_verification') ?? rows[0] ?? null;
}

export const providerLabel = (p: PaymentRow['provider']) => (p === 'plural' ? 'Pine Labs' : 'UPI transfer');
