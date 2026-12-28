import {invoiceDraft} from '@/lib/invoice-export';
import { TestCheckout } from './test-checkout';
/**
 * "Lock in escrow" checkout for one pending invoice.
 * - Pine Labs (cards, UPI, net banking): the server creates the order, the browser goes to the Pine Labs
 *   hosted checkout and comes back to /manager/invoices?payment=…, where this dialog reopens and waits
 *   for the signed confirmation.
 * - UPI transfer (fallback when the gateway is not switched on, or by choice): pay the escrow UPI
 *   account by QR, then enter the bank reference; Storeverse support verifies it before the escrow locks.
 * The amount always comes from the database in whole paise.
 */
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { CheckCircle2, CreditCard, Loader2, Lock, QrCode, ShieldCheck, Smartphone, XCircle } from 'lucide-react';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useStepUp } from '@/components/security/step-up';
import { call } from '@/lib/local/helpers';
import { refresh } from '@/lib/local/store';
import { formatPaise } from '@/lib/money';
import { confirmPaymentWebhookFn, createPaymentSessionFn, paymentOptionsFn } from '@/lib/api/payment.functions';
import type { BusinessInvoice } from '@/lib/types';
import { invoiceTotalPaise } from '@/lib/response-rules';
import { useT } from '@/lib/i18n';
import { upiUri } from '@/lib/upi';

type Step =
  | { kind: 'choose' }
  | { kind: 'demo' }
  | { kind: 'redirecting' }
  | { kind: 'upi'; paymentId: string; amountPaise: number; uri: string; qr: string; txn: string }
  | { kind: 'verifying'; paymentId: string }
  | { kind: 'confirming'; paymentId: string }
  | { kind: 'locked' }
  | { kind: 'failed'; message: string };


export function CheckoutModal({ invoice, vendorName, open, onOpenChange, resumePaymentId }: {
  invoice: BusinessInvoice | null; vendorName: string; open: boolean; onOpenChange: (o: boolean) => void; resumePaymentId?: string | null;
}) {
  const stepUp = useStepUp();
  const { t } = useT();
  const queries = useQueryClient();
  const options = useServerFn(paymentOptionsFn);
  const createSession = useServerFn(createPaymentSessionFn);
  const confirm = useServerFn(confirmPaymentWebhookFn);
  const [step, setStep] = useState<Step>(resumePaymentId ? { kind: 'confirming', paymentId: resumePaymentId } : { kind: 'choose' });
  const [busy, setBusy] = useState(false);
  const [reference, setReference] = useState('');
  const { data: methods, isLoading, isError, refetch } = useQuery({ queryKey: ['payment-options', 'checkout-v2'], queryFn: () => options(), enabled: open, staleTime: 0, retry: 1 });
  const amount = invoice ? invoiceTotalPaise(invoice) : 0;

  useEffect(() => { if (open && resumePaymentId) setStep({ kind: 'confirming', paymentId: resumePaymentId }); }, [open, resumePaymentId]);
  useEffect(() => { if (!open) { setStep({ kind: 'choose' }); setReference(''); } }, [open]);

  // Waiting for the signed result (gateway) or for support's verification (UPI): check every few seconds.
  const waitingFor = step.kind === 'confirming' || step.kind === 'verifying' ? step.paymentId : null;
  const started = useRef(0);
  useEffect(() => {
    if (!waitingFor || !open) return;
    started.current = Date.now();
    let stop = false;
    const tick = async () => {
      try {
        const r = await confirm({ data: { payment_id: waitingFor } });
        if (stop) return;
        if (r.status === 'captured') {
          setStep({ kind: 'locked' });
          await refresh(['payments', 'invoices', 'escrow', 'notifications']);
          await queries.invalidateQueries({ queryKey: ['sourcing'] });
          return;
        }
        if (r.status === 'failed' || r.status === 'cancelled') { setStep({ kind: 'failed', message: r.failure_reason || 'The payment did not go through. No money was taken from escrow.' }); return; }
        if (step.kind === 'confirming' && Date.now() - started.current > 3 * 60_000) { setStep({ kind: 'failed', message: 'Pine Labs has not confirmed this payment yet. If money left your account it will be matched automatically; check again in a few minutes.' }); return; }
      } catch { /* keep waiting; a network blip should not end the checkout */ }
      if (!stop) timer = setTimeout(tick, step.kind === 'verifying' ? 10_000 : 3_000);
    };
    let timer = setTimeout(tick, 600);
    return () => { stop = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waitingFor, open]);

  async function payOnline() {
    if (!invoice || !(await stepUp('Lock invoice payment in escrow'))) return;
    setBusy(true);
    try {
      setStep({ kind: 'redirecting' });
      const s = await createSession({ data: { invoice_id: invoice.id } });
      window.location.assign(s.redirect_url);
    } catch (e) {
      setStep({ kind: 'failed', message: e instanceof Error ? e.message : 'Could not start the checkout.' });
    } finally { setBusy(false); }
  }

  async function payUpi() {
    if (!invoice || !methods?.upi || !(await stepUp('Lock invoice payment in escrow'))) return;
    setBusy(true);
    try {
      const s = await call<{ payment_id: string; merchant_txn_id: string; amount_paise: number }>('start_invoice_payment', { p_invoice: invoice.id, p_provider: 'upi_manual' }, ['payments']);
      const uri = upiUri(methods.upi.vpa, methods.upi.name, Number(s.amount_paise), `Storeverse ${invoice.item}`, s.merchant_txn_id);
      const qr = await QRCode.toDataURL(uri, { margin: 1, width: 240, errorCorrectionLevel: 'M' });
      setStep({ kind: 'upi', paymentId: s.payment_id, amountPaise: Number(s.amount_paise), uri, qr, txn: s.merchant_txn_id });
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not start the UPI payment.'); }
    finally { setBusy(false); }
  }

  async function submitReference(paymentId: string) {
    setBusy(true);
    try {
      await call('submit_upi_reference', { p_payment: paymentId, p_reference: reference }, ['payments']);
      setStep({ kind: 'verifying', paymentId });
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save the reference.'); }
    finally { setBusy(false); }
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[90dvh] max-w-md overflow-y-auto">
      <DialogTitle className="flex items-center gap-2"><Lock className="h-5 w-5 text-primary" />{t(step.kind === 'demo' ? 'demo.title' : 'checkout.title')}</DialogTitle>
      <DialogDescription>
        {step.kind === 'demo' ? invoice?.item : invoice ? t('checkout.intro', { vendor: vendorName, item: invoice.item }) : t('checkout.checking')}
      </DialogDescription>

      {invoice && step.kind !== 'locked' && <div className="flex items-baseline justify-between rounded-lg border border-border bg-muted/40 px-4 py-3">
        <span className="text-sm text-muted-foreground">{t('checkout.amount')}</span><span className="text-xl font-bold tabular-nums">{formatPaise(step.kind === 'upi' ? step.amountPaise : amount)}</span>
      </div>}

      {invoice && step.kind==='choose' && <button type="button" className="text-sm underline" onClick={()=>{
        const url=URL.createObjectURL(new Blob([JSON.stringify(invoiceDraft(invoice),null,2)],{type:'application/json'}));
        const a=document.createElement('a');a.href=url;a.download='GST-draft-'+invoice.id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      }}>{t('review.draft')}</button>}
      {step.kind === 'choose' && (isLoading ? <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t('checkout.loading')}</p> : <div className="space-y-3">
        {isError && <div role="alert" className="space-y-2 text-sm"><p>{t('demo.optionsFailed')}</p>
          <Button type="button" variant="outline" onClick={()=>void refetch()}>{t('hybrid.retry')}</Button></div>}
        {import.meta.env.DEV && !isError && !methods?.demo && <p role="status" className="rounded-lg border p-3 text-sm">{t('demo.useLocal')}</p>}
        {methods?.demo && invoice && <Button className="w-full" type="button" disabled={busy} onClick={()=>setStep({kind:'demo'})}>{t('demo.title')}</Button>}
        {methods?.gateway && <Button className="h-auto w-full justify-start gap-3 py-3 text-left" disabled={busy} onClick={payOnline}>
          <CreditCard className="h-5 w-5 shrink-0" /><span><span className="block font-semibold">{t('checkout.gateway')}</span><span className="block text-xs opacity-80">{t('checkout.gatewayHint')}{methods.env === 'test' ? ` · ${t('checkout.testMode')}` : ''}</span></span>
        </Button>}
        {methods?.upi && <Button variant="outline" className="h-auto w-full justify-start gap-3 py-3 text-left" disabled={busy} onClick={payUpi}>
          <QrCode className="h-5 w-5 shrink-0" /><span><span className="block font-semibold">{t('checkout.upi')}</span><span className="block text-xs text-muted-foreground">{t('checkout.upiHint')}</span></span>
        </Button>}
        {!import.meta.env.DEV && !isError && !methods?.demo && !methods?.gateway && !methods?.upi && <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">{t('checkout.none')}</p>}
        {(methods?.gateway || methods?.upi) && <p className="flex items-start gap-2 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" />{t('checkout.privacy')}</p>}
      </div>)}

      {step.kind === 'demo' && invoice && <TestCheckout key={invoice.id} invoice={invoice.id} amount={amount} />}
      {step.kind === 'redirecting' && <p className="flex items-center gap-2 py-4 text-sm"><Loader2 className="h-4 w-4 animate-spin" />{t('checkout.redirecting')}</p>}

      {step.kind === 'upi' && <div className="space-y-3">
        <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-card p-4">
          <img src={step.qr} alt="UPI payment QR code" width={200} height={200} className="rounded-md" />
          <p className="text-center text-sm">{t('checkout.scan')} <span className="font-mono font-semibold">{methods?.upi?.vpa}</span></p>
          <a href={step.uri} className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"><Smartphone className="h-4 w-4" />{t('checkout.openApp')}</a>
          <p className="text-xs text-muted-foreground">{t('checkout.note')}: {step.txn}</p>
        </div>
        <label className="block text-sm font-medium" htmlFor="upi-ref">{t('checkout.reference')}</label>
        <input id="upi-ref" className="input-premium font-mono uppercase" inputMode="text" autoComplete="off" maxLength={35} value={reference} onChange={e => setReference(e.target.value.replace(/[^A-Za-z0-9]/g, ''))} placeholder="e.g. 412345678901" />
        <Button className="w-full" disabled={busy || reference.length < 6} onClick={() => submitReference(step.paymentId)}>{busy ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}{t('checkout.paid')}</Button>
      </div>}

      {step.kind === 'verifying' && <div className="space-y-2 py-2 text-sm">
        <p className="flex items-center gap-2 font-medium"><Loader2 className="h-4 w-4 animate-spin text-primary" />{t('checkout.verifying')}</p>
        <p className="text-muted-foreground">{t('checkout.verifyingHint')}</p>
      </div>}

      {step.kind === 'confirming' && <div className="space-y-2 py-2 text-sm">
        <p className="flex items-center gap-2 font-medium"><Loader2 className="h-4 w-4 animate-spin text-primary" />{t('checkout.confirming')}</p>
        <p className="text-muted-foreground">{t('checkout.confirmingHint')}</p>
      </div>}

      {step.kind === 'locked' && <div className="space-y-3 py-2 text-center">
        <CheckCircle2 className="mx-auto h-12 w-12 text-success" />
        <p className="text-lg font-semibold">{t('checkout.locked')}</p>
        <p className="text-sm text-muted-foreground">{t('checkout.lockedHint')}</p>
        <Button className="w-full" onClick={() => onOpenChange(false)}>{t('checkout.done')}</Button>
      </div>}

      {step.kind === 'failed' && <div className="space-y-3 py-2">
        <p className="flex items-start gap-2 text-sm"><XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />{step.message}</p>
        <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => onOpenChange(false)}>{t('checkout.close')}</Button>{invoice?.status === 'pending' && <Button onClick={() => setStep({ kind: 'choose' })}>{t('checkout.retry')}</Button>}</div>
      </div>}
    </DialogContent>
  </Dialog>;
}
