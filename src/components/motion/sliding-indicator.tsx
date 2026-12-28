import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
type Box = { x: number; y: number; w: number; h: number };

/**
 * A pill that glides under the selected option of a tab list or segmented button group.
 * Render it as the first child of the group.
 * The container gets `has-indicator` (see styles.css) so options sit above the pill and drop their
 * own selected background once the pill has measured itself; before that (SSR, first paint) the
 * options keep their normal selected look, so there is never a frame without a selected state.
 */
export function SlidingIndicator({ selector = '[data-state="active"], [aria-pressed="true"], [aria-selected="true"]', className }: {
  selector?: string; className?: string;
}) {
  // The pill measures its own parent: a parent ref is not attached yet when a child's layout effect runs.
  const self = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [animate, setAnimate] = useState(false);
  useIsoLayoutEffect(() => {
    const root = self.current?.parentElement;
    if (!root) return;
    const measure = () => {
      const el = Array.from(root.querySelectorAll<HTMLElement>(selector)).find(n => n.parentElement === root);
      if (!el) { setBox(null); root.removeAttribute('data-indicator-ready'); return; }
      const next = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
      setBox(b => (b && b.x === next.x && b.y === next.y && b.w === next.w && b.h === next.h ? b : next));
      root.setAttribute('data-indicator-ready', '');
    };
    measure();
    const raf = requestAnimationFrame(() => setAnimate(true));
    const mo = new MutationObserver(measure);
    mo.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-state', 'aria-pressed', 'aria-selected', 'class'] });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(root);
    Array.from(root.children).forEach(c => ro?.observe(c));
    return () => { cancelAnimationFrame(raf); mo.disconnect(); ro?.disconnect(); root.removeAttribute('data-indicator-ready'); };
  }, [selector]);

  return <span ref={self} aria-hidden data-no-press
    className={cn('slide-indicator pointer-events-none absolute left-0 top-0 rounded-md', animate && 'slide-indicator--animate', className)}
    style={box ? { width: box.w, height: box.h, transform: `translate3d(${box.x}px, ${box.y}px, 0)` } : { opacity: 0 }} />;
}
