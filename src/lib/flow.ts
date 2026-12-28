/**
 * Small state machine for interactive flows (Group B). Every flow moves between
 * idle → loading → success | error | blocked | needs_approval, driven only by service results.
 */
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { ServiceResult } from '@/services/kit';

export type FlowStatus = 'idle' | 'loading' | 'success' | 'error' | 'blocked' | 'needs_approval';
export type FlowState<T> = { status: FlowStatus; data?: T | undefined; message?: string | undefined; reason?: string | undefined; until?: number | undefined };
export type FlowEvent<T> = { type: 'START' } | { type: 'RESULT'; result: ServiceResult<T> } | { type: 'FAIL'; message: string } | { type: 'RESET' } | { type: 'SET'; state: FlowState<T> };

export function flowReducer<T>(s: FlowState<T>, e: FlowEvent<T>): FlowState<T> {
  switch (e.type) {
    case 'START': return { status: 'loading', data: s.data };
    case 'RESULT': {
      const r = e.result;
      if (r.status === 'success') return { status: 'success', data: r.data };
      if (r.status === 'needs_approval') return { status: 'needs_approval', data: r.data, message: r.message };
      if (r.status === 'blocked') return { status: 'blocked', message: r.message, reason: r.reason, until: r.until, data: s.data };
      return { status: 'error', message: r.message, reason: r.reason, data: s.data };
    }
    case 'FAIL': return { status: 'error', message: e.message, data: s.data };
    case 'RESET': return { status: 'idle' };
    case 'SET': return e.state;
  }
}

export function useFlow<T>(initial: FlowState<T> = { status: 'idle' }) {
  const [state, dispatch] = useReducer(flowReducer<T>, initial);
  const busy = useRef(false);
  const run = useCallback(async (task: () => Promise<ServiceResult<T>>) => {
    if (busy.current) return null;
    busy.current = true;
    dispatch({ type: 'START' });
    try { const r = await task(); dispatch({ type: 'RESULT', result: r }); return r; }
    catch (err) { dispatch({ type: 'FAIL', message: err instanceof Error ? err.message : 'Something went wrong.' }); return null; }
    finally { busy.current = false; }
  }, []);
  const reset = useCallback(() => dispatch({ type: 'RESET' }), []);
  const set = useCallback((s: FlowState<T>) => dispatch({ type: 'SET', state: s }), []);
  return { state, run, reset, set };
}

/** Seconds left until a time, refreshed every second; 0 when passed or missing. */
export function useCountdown(until?: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until || until <= Date.now()) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [until]);
  return until ? Math.max(0, Math.ceil((until - now) / 1000)) : 0;
}
