/**
 * Keyboard shortcuts for the portal shells. Pure helpers so the rules can be unit-tested.
 *  /        focus search          ?        shortcuts help
 *  g d      dashboard             g r      requests
 *  g i      invoices              n        new request (Manager)
 *  Ctrl/⌘ K global search         Esc      close dialogs (handled by each dialog)
 */
export type ShortcutAction = 'search' | 'help' | 'go-dashboard' | 'go-requests' | 'go-invoices' | 'new-request';

export const SHORTCUT_LIST: { keys: string[]; label: string; managerOnly?: boolean }[] = [
  { keys: ['Ctrl', 'K'], label: 'Open global search (⌘K on Mac)' },
  { keys: ['/'], label: 'Focus search' },
  { keys: ['g', 'd'], label: 'Go to dashboard' },
  { keys: ['g', 'r'], label: 'Go to requests' },
  { keys: ['g', 'i'], label: 'Go to invoices' },
  { keys: ['n'], label: 'New request', managerOnly: true },
  { keys: ['?'], label: 'Show this list' },
  { keys: ['Esc'], label: 'Close a dialog, sheet or menu' },
];

/** True when the key press belongs to a text field, so shortcuts must not fire. */
export function isTypingTarget(el: EventTarget | null): boolean {
  if (!el || !(el instanceof Element)) return false;
  const h = el as HTMLElement;
  if (h.isContentEditable) return true;
  const tag = h.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (h as HTMLInputElement).type;
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(type);
  }
  return !!h.closest('[role="textbox"],[role="combobox"],[contenteditable="true"]');
}

type KeyLike = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'target'>;

/**
 * Feed key presses in order; returns the action to run (if any) and the new pending prefix.
 * `pending` is 'g' after a lone g, and expires after `timeout` ms.
 */
export function resolveShortcut(e: KeyLike, pending: { key: string; at: number } | null, now: number, opts: { manager: boolean; timeout?: number }): { action: ShortcutAction | null; pending: { key: string; at: number } | null } {
  if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return { action: null, pending: null };
  const fresh = pending && now - pending.at <= (opts.timeout ?? 1200) ? pending : null;
  const k = e.key;
  if (fresh?.key === 'g') {
    const map: Record<string, ShortcutAction> = { d: 'go-dashboard', r: 'go-requests', i: 'go-invoices' };
    return { action: map[k.toLowerCase()] ?? null, pending: null };
  }
  if (k === 'g' || k === 'G') return { action: null, pending: { key: 'g', at: now } };
  if (k === '/') return { action: 'search', pending: null };
  if (k === '?') return { action: 'help', pending: null };
  if ((k === 'n' || k === 'N') && opts.manager) return { action: 'new-request', pending: null };
  return { action: null, pending: null };
}
