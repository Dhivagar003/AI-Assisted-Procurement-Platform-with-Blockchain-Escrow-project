import type React from 'react';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, KeyRound, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { CodeInput } from '@/components/portal/code-input';
import { Button } from '@/components/ui/button';
import { useCountdown, useFlow } from '@/lib/flow';
import { requestStepUp, verifyStepUp, type StepUpChallenge } from '@/services/security-service';
import { FlowMessage } from '@/components/trust/kit';

type Ask = (action: string) => Promise<boolean>;
// Kept on globalThis so a hot reload of this file during development reuses the same context
// instead of creating a second one that the already-mounted provider does not supply.
const g = globalThis as { __stepUpCtx?: React.Context<Ask | null> };
const Ctx = (g.__stepUpCtx ??= createContext<Ask | null>(null));
/** Without a provider, risky actions are refused (never allowed through unverified). */
const refuse: Ask = async () => { console.error('Step-up check unavailable: <StepUpProvider> is missing, so the action was blocked.'); return false; };

/**
 * Step-up verification before risky actions. Usage:
 *   const stepUp = useStepUp(); if (!(await stepUp('Approve invoice'))) return;
 * Resolves true only after a correct authenticator code (or password); false when cancelled.
 */
export function useStepUp(): Ask {
  return useContext(Ctx) ?? refuse;
}

export function StepUpProvider({ children }: { children: ReactNode }) {
  const [action, setAction] = useState<string | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);
  const ask = useCallback<Ask>(a => new Promise(res => { resolver.current?.(false); resolver.current = res; setAction(a); }), []);
  const finish = (v: boolean) => { resolver.current?.(v); resolver.current = null; setAction(null); };
  return <Ctx.Provider value={ask}>{children}{action && <StepUpDialog action={action} onDone={finish} />}</Ctx.Provider>;
}

function StepUpDialog({ action, onDone }: { action: string; onDone: (ok: boolean) => void }) {
  const send = useFlow<StepUpChallenge>();
  const check = useFlow<{ verified_at: string }>();
  const [code, setCode] = useState('');
  const ch = send.state.data;
  const left = useCountdown(ch?.expires_at);
  const start = () => { setCode(''); check.reset(); void send.run(() => requestStepUp(action)); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { start(); }, []);
  const verify = async () => {
    if (!ch || (ch.method === 'totp' ? code.length !== 6 : !code)) return;
    const r = await check.run(() => verifyStepUp(ch.challenge_id, code));
    if (r?.status === 'success') setTimeout(() => onDone(true), 700);
    else setCode('');
  };
  const sending = send.state.status === 'loading', checking = check.state.status === 'loading', okDone = check.state.status === 'success';
  const blocked = check.state.status === 'blocked' || send.state.status === 'blocked';
  return <Dialog open onOpenChange={o => { if (!o) onDone(false); }}>
    <DialogContent className="sm:max-w-md">
      <DialogTitle className="flex items-center gap-2"><KeyRound className="h-5 w-5 text-primary" />Confirm it's you</DialogTitle>
      <DialogDescription>“{action}” needs a quick check. The action only continues after it passes.</DialogDescription>
      {okDone ? <div className="flex flex-col items-center gap-2 py-6 text-center" role="status"><CheckCircle2 className="h-10 w-10 text-success" /><p className="font-semibold">Verified</p><p className="text-sm text-muted-foreground">Continuing…</p></div>
      : !ch ? <div className="space-y-3">
          {sending || send.state.status === 'idle' ? <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" />Preparing the check…</p> : <FlowMessage state={send.state} onRetry={start} />}
        </div>
      : <form className="space-y-3" onSubmit={e => { e.preventDefault(); void verify(); }}>
          {ch.method === 'totp' ? <>
            <p className="text-sm">Enter the 6-digit code from {ch.channel}. {left > 0 ? null : <span className="font-semibold text-destructive">This check expired.</span>}</p>
            <div className="flex justify-center"><CodeInput length={6} size="md" value={code} onChange={setCode} autoFocus onComplete={() => void verify()} disabled={checking || blocked || left === 0} label="Six digit code" /></div>
          </> : <>
            <p className="text-sm">Type your password to continue. Turn on two-step verification in Security centre to use an authenticator code instead.</p>
            <label className="block"><span className="sr-only">Password</span><input type="password" autoFocus autoComplete="current-password" className="input-premium" value={code} onChange={e => setCode(e.target.value)} disabled={checking || blocked || left === 0} placeholder="Your password" /></label>
          </>}
          <FlowMessage state={check.state} onRetry={check.state.reason === 'timeout' ? start : undefined} />
          <div className="flex flex-wrap justify-between gap-2">
            {left === 0 ? <Button type="button" variant="ghost" size="sm" onClick={start}>Start again</Button> : <span />}
            <div className="flex gap-2"><Button type="button" variant="outline" onClick={() => onDone(false)}>Cancel</Button><Button type="submit" disabled={checking || blocked || left === 0 || (ch.method === 'totp' ? code.length !== 6 : !code)}>{checking ? <Loader2 className="animate-spin" /> : null}Verify</Button></div>
          </div>
        </form>}
    </DialogContent>
  </Dialog>;
}
