import { useCallback, useEffect, useState } from 'react';

const PREFIX = 'storeverse.draft.';

/**
 * Text state that survives reloads, dropped connections and accidental navigation.
 * Stored on this device only; an empty value removes the draft.
 */
export function useDraft(key: string | null | undefined, initial = ''): [string, (v: string) => void] {
  const storageKey = key ? PREFIX + key : null;
  const [value, setValue] = useState(initial);
  useEffect(() => {
    if (!storageKey) { setValue(initial); return; }
    try { setValue(localStorage.getItem(storageKey) ?? initial); } catch { setValue(initial); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);
  const set = useCallback((v: string) => {
    setValue(v);
    if (!storageKey) return;
    try { if (v) localStorage.setItem(storageKey, v); else localStorage.removeItem(storageKey); } catch { /* storage full or blocked */ }
  }, [storageKey]);
  return [value, set];
}
