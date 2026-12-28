import * as React from "react";

/**
 * Drag handle for bottom sheets: a downward swipe past the threshold presses the sheet's
 * close button. Swipe is never the only way to close — Esc, the close button and tapping
 * outside still work.
 * While dragging the sheet follows the finger 1:1; a short drag springs back, and a dismiss
 * slides out from where the finger let go (no snap back to the top first).
 */
export function useSwipeDismiss(threshold = 90) {
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const start = React.useRef<number | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dy, setDy] = React.useState(0);
  const [phase, setPhase] = React.useState<"idle" | "drag" | "settle" | "dismiss">("idle");
  React.useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const later = (fn: () => void, ms: number) => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(fn, ms); };
  const settle = () => { setPhase("settle"); setDy(0); later(() => setPhase("idle"), 360); };
  const handle = {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => { start.current = e.clientY; setPhase("drag"); e.currentTarget.setPointerCapture?.(e.pointerId); },
    onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => { if (start.current != null) setDy(Math.max(0, e.clientY - start.current)); },
    onPointerUp: () => {
      if (start.current == null) return;
      start.current = null;
      if (dy > threshold) {
        // Keep the offset so the closing slide starts from here; reset once the sheet has gone.
        setPhase("dismiss");
        closeRef.current?.click();
        later(() => { setDy(0); setPhase("idle"); }, 450);
      } else settle();
    },
    onPointerCancel: () => { start.current = null; settle(); },
  };
  const style = (s?: React.CSSProperties): React.CSSProperties | undefined => {
    if (phase === "drag" && dy) return { ...s, transform: `translateY(${dy}px)`, transition: "none" };
    if (phase === "dismiss" && dy) return { ...s, transform: `translateY(${dy}px)` };
    if (phase === "settle") return { ...s, transform: "translateY(0)", transition: "transform 340ms var(--ease-sheet)" };
    return s;
  };
  return { closeRef, dy, handle, style };
}

export function SheetHandle({ handle, className = "" }: { handle: ReturnType<typeof useSwipeDismiss>["handle"]; className?: string }) {
  return <div aria-hidden data-no-press className={`sheet-handle absolute inset-x-0 top-0 flex h-6 items-center justify-center ${className}`} {...handle}>
    <span className="h-1.5 w-10 rounded-full bg-muted-foreground/40 transition-[width,background-color] duration-200" />
  </div>;
}
