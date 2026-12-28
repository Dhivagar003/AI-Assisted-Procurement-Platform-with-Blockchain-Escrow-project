/**
 * Tracks the input method of the latest interaction (touch, pen, mouse or keyboard) on
 * <html data-input="…">. Hybrid devices switch per interaction, so CSS can react to how the
 * person is using the device right now instead of what the device is.
 */
export type InputKind = 'touch' | 'pen' | 'mouse' | 'keyboard';

export function lastInput(): InputKind | undefined {
  if (typeof document === 'undefined') return undefined;
  return document.documentElement.dataset['input'] as InputKind | undefined;
}

export function installInputModality(): () => void {
  if (typeof window === 'undefined') return () => {};
  const root = document.documentElement;
  const set = (k: InputKind) => { if (root.dataset['input'] !== k) root.dataset['input'] = k; };
  const onPointer = (e: PointerEvent) => set(e.pointerType === 'touch' ? 'touch' : e.pointerType === 'pen' ? 'pen' : 'mouse');
  const onKey = (e: KeyboardEvent) => { if (!e.metaKey && !e.ctrlKey && !e.altKey) set('keyboard'); };
  window.addEventListener('pointerdown', onPointer, { capture: true, passive: true });
  window.addEventListener('keydown', onKey, { capture: true });
  return () => { window.removeEventListener('pointerdown', onPointer, { capture: true }); window.removeEventListener('keydown', onKey, { capture: true }); };
}
