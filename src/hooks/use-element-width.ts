import { useEffect, useState, type RefObject } from 'react';

/** Width of an element, updated on resize — for layouts that depend on the space they sit in. */
export function useElementWidth(ref: RefObject<HTMLElement | null>, fallback = 0): number {
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => { if (e) setW(e.contentRect.width); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}
