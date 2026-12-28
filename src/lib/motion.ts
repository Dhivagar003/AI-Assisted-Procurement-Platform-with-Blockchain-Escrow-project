import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Shared motion settings. Every animated surface uses these curves so the app moves the same way
 * everywhere. Animations use the Web Animations API on existing elements (no remounting), so
 * screen state, focus and scroll are never lost when something animates.
 */
export const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
export const EASE_SHEET = 'cubic-bezier(0.32, 0.72, 0, 1)';
export const ENTER_MS = 200;

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Opacity + small rise. Reduced motion: opacity only. `lift: false` keeps it to a fade. */
export function enterFrames(lift = true): Keyframe[] {
  return lift && !prefersReducedMotion()
    ? [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0)' }]
    : [{ opacity: 0 }, { opacity: 1 }];
}

function animate(el: Element, frames: Keyframe[], duration = ENTER_MS) {
  if (typeof (el as HTMLElement).animate !== 'function') return;
  (el as HTMLElement).animate(frames, { duration: prefersReducedMotion() ? 160 : duration, easing: EASE_OUT, fill: 'backwards' });
}

/** Plays a gentle entry on `ref` whenever `key` changes (not on first render). */
export function useEnterOnChange(ref: RefObject<HTMLElement | null>, key: unknown, { lift = true } = {}) {
  const first = useRef(true);
  useIsoLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    if (ref.current) animate(ref.current, enterFrames(lift));
  }, [key]);
}

/**
 * Step-by-step forms: when `key` (the step) changes, the container eases between the old and new
 * height instead of jumping, and its children dissolve in. Children marked `data-motion-static`
 * (for example the Back / Next bar) stay put.
 */
export function useStepMotion(ref: RefObject<HTMLElement | null>, key: unknown) {
  const first = useRef(true);
  const lastH = useRef(0);
  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const to = el.offsetHeight;
    const from = lastH.current;
    lastH.current = to;
    if (first.current) { first.current = false; return; }
    const reduce = prefersReducedMotion();
    // If the top of the new step is above the screen (the user pressed Next at the bottom),
    // bring it back into view so the step starts at its first field.
    const top = el.getBoundingClientRect().top;
    if (top < 72) window.scrollTo({ top: Math.max(0, window.scrollY + top - 96), behavior: reduce ? 'auto' : 'smooth' });
    if (!reduce && from > 0 && Math.abs(to - from) > 2 && typeof el.animate === 'function') {
      const prev = el.style.overflow;
      el.style.overflow = 'clip';
      const a = el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 240, easing: EASE_OUT });
      const done = () => { el.style.overflow = prev; };
      a.onfinish = done; a.oncancel = done;
    }
    for (const child of Array.from(el.children)) {
      if (!(child as HTMLElement).hasAttribute?.('data-motion-static')) animate(child, enterFrames());
    }
  }, [key]);
  // Track height changes inside a step (errors appearing, sections opening) so the next step
  // animates from the real current height.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => { lastH.current = el.offsetHeight; });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
}
