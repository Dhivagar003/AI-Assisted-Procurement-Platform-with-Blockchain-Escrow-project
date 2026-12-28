/**
 * Saved screen state (no server). Values live in the shared local store under a key,
 * so they survive refresh, sync across windows and can be read by other screens.
 */
import { useCallback, useEffect, useState } from 'react';
import { read, subscribe, update } from '../local/store';

export function readLocal<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  const raw = read().kv[key];
  if (raw === undefined || raw === null) return fallback;
  if (Array.isArray(fallback)) return raw as T;
  return typeof raw === 'object' ? { ...fallback, ...(raw as object) } as T : raw as T;
}
export function writeLocal<T>(key: string, value: T) {
  update(db => { db.kv[key] = value; });
}

/** Like useState, but saved in the local store and shared between components and windows using the same key. */
export function useLocal<T extends object>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  useEffect(() => {
    const sync = () => setValue(readLocal(key, initial));
    sync();
    return subscribe(sync);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const patch = useCallback((change: Partial<T> | ((v: T) => Partial<T>)) => {
    const current = readLocal(key, initial);
    const next = Array.isArray(current) ? change as unknown as T : { ...current, ...(typeof change === 'function' ? change(current) : change) };
    writeLocal(key, next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return [value, patch] as const;
}

/** A saved list (templates, addresses, log entries…). */
export function useLocalList<T>(key: string) {
  const [value, setValue] = useState<T[]>([]);
  useEffect(() => {
    const sync = () => setValue((read().kv[key] as T[] | undefined) ?? []);
    sync();
    return subscribe(sync);
  }, [key]);
  const set = useCallback((next: T[] | ((v: T[]) => T[])) => {
    const current = (read().kv[key] as T[] | undefined) ?? [];
    writeLocal(key, typeof next === 'function' ? next(current) : next);
  }, [key]);
  return [value, set] as const;
}
