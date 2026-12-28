import type React from 'react';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useRouter } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { getUser, onAuthChange } from '@/lib/local/auth';
import { subscribe } from '@/lib/local/store';
import type { SessionUser } from '@/lib/types';
import { applyTheme } from '@/lib/theme';

// Reused across hot reloads during development so mounted providers keep matching.
const g = globalThis as { __sessionCtx?: React.Context<SessionUser | null> };
const SessionContext = (g.__sessionCtx ??= createContext<SessionUser | null>(null));
export const useAccount = () => useContext(SessionContext);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const router = useRouter();
  const queries = useQueryClient();
  useEffect(() => {
    const first = getUser();
    setUser(first);
    applyTheme(first);
    const offAuth = onAuthChange((_event, next) => {
      setUser(next);
      applyTheme(next);
      queries.clear(); // never show one account's data to the next account
      void router.invalidate();
    });
    // Any change to the local data (this window or another one) refreshes the screens.
    let last = first?.id ?? null;
    const offStore = subscribe(() => {
      const now = getUser();
      if ((now?.id ?? null) !== last) {
        last = now?.id ?? null;
        setUser(now);
        applyTheme(now);
        queries.clear();
        void router.invalidate();
        return;
      }
      applyTheme(now);
      void queries.invalidateQueries();
    });
    return () => { offAuth(); offStore(); };
  }, [router, queries]);
  return <SessionContext.Provider value={user}>{children}</SessionContext.Provider>;
}
