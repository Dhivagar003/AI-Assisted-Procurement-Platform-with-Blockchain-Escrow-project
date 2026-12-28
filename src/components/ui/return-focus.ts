import * as React from "react";

/**
 * Radix only returns focus on close when the dialog was opened by its own <Trigger>.
 * Most dialogs here are opened from state (buttons, menus, shortcuts), so remember what had
 * focus when the dialog opened and put focus back there when it closes.
 */
export function useReturnFocus<E extends Event>(onOpen?: (e: E) => void, onClose?: (e: E) => void) {
  const prev = React.useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: (e: E) => {
      const a = typeof document !== "undefined" ? document.activeElement : null;
      prev.current = a instanceof HTMLElement && a !== document.body ? a : null;
      onOpen?.(e);
    },
    onCloseAutoFocus: (e: E) => {
      onClose?.(e);
      if (e.defaultPrevented) return;
      const el = prev.current;
      if (el && el.isConnected) { e.preventDefault(); el.focus({ preventScroll: true }); }
    },
  };
}
