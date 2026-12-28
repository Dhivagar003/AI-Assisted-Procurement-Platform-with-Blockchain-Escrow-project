import { useSyncExternalStore } from 'react';

/** Breakpoints shared with the CSS: phone < 640, tablet 640–1023, desktop >= 1024. */
export const PHONE_QUERY = '(max-width: 639.98px)';
export const DESKTOP_QUERY = '(min-width: 1024px)';
export const FINE_POINTER_QUERY = '(hover: hover) and (pointer: fine)';
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

const mql = (q: string) => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(q) : null);

/** Live media-query match. Re-renders on change (resize, rotation, zoom, pointer change). */
export function useMediaQuery(query: string, serverValue = false): boolean {
  return useSyncExternalStore(
    cb => {
      const m = mql(query);
      if (!m) return () => {};
      if (m.addEventListener) m.addEventListener('change', cb); else m.addListener?.(cb);
      return () => { if (m.removeEventListener) m.removeEventListener('change', cb); else m.removeListener?.(cb); };
    },
    () => mql(query)?.matches ?? serverValue,
    () => serverValue,
  );
}

export type Viewport = 'phone' | 'tablet' | 'desktop';

/** Layout size class from the viewport width. Never derived from the user agent. */
export function useViewport(): Viewport {
  const phone = useMediaQuery(PHONE_QUERY);
  const desktop = useMediaQuery(DESKTOP_QUERY, true);
  return phone ? 'phone' : desktop ? 'desktop' : 'tablet';
}

export const useFinePointer = () => useMediaQuery(FINE_POINTER_QUERY, true);
export const useReducedMotion = () => useMediaQuery(REDUCED_MOTION_QUERY);
