import type React from 'react';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { buttonVariants } from '@/components/ui/button';

export type ConfirmOptions = { title: string; description?: ReactNode; confirmLabel?: string; cancelLabel?: string; destructive?: boolean };
type Ask = (o: ConfirmOptions) => Promise<boolean>;
// Reused across hot reloads during development so mounted providers keep matching.
const g = globalThis as { __confirmCtx?: React.Context<Ask> };
const Ctx = (g.__confirmCtx ??= createContext<Ask>(async () => false));

/** Styled replacement for window.confirm. `const ok = await confirm({ title: '…' })`. */
export const useConfirm = () => useContext(Ctx);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);
  const ask = useCallback<Ask>(o => new Promise(resolve => { resolver.current = resolve; setOpts(o); }), []);
  const close = (v: boolean) => { resolver.current?.(v); resolver.current = null; setOpts(null); };
  return <Ctx.Provider value={ask}>
    {children}
    <AlertDialog open={!!opts} onOpenChange={o => { if (!o) close(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{opts?.title}</AlertDialogTitle>
          {opts?.description && <AlertDialogDescription>{opts.description}</AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => close(false)}>{opts?.cancelLabel ?? 'Cancel'}</AlertDialogCancel>
          <AlertDialogAction className={opts?.destructive ? buttonVariants({ variant: 'destructive' }) : undefined} onClick={() => close(true)}>{opts?.confirmLabel ?? 'Confirm'}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </Ctx.Provider>;
}
