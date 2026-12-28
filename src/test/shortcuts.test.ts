import { describe, expect, it } from 'vitest';
import { isTypingTarget, resolveShortcut } from '@/lib/shortcuts';

const key = (k: string, target: EventTarget | null = document.body) => ({ key: k, metaKey: false, ctrlKey: false, altKey: false, target });
const opts = { manager: true };

describe('Keyboard shortcuts', () => {
  it('g then d opens the dashboard; g then r requests; g then i invoices', () => {
    for (const [second, action] of [['d', 'go-dashboard'], ['r', 'go-requests'], ['i', 'go-invoices']] as const) {
      const first = resolveShortcut(key('g'), null, 1000, opts);
      expect(first.action).toBeNull();
      expect(resolveShortcut(key(second), first.pending, 1500, opts).action).toBe(action);
    }
  });

  it('the g prefix expires after 1.2 seconds', () => {
    const first = resolveShortcut(key('g'), null, 1000, opts);
    expect(resolveShortcut(key('d'), first.pending, 2500, opts).action).toBeNull();
  });

  it('"/" focuses search and "?" opens the help list', () => {
    expect(resolveShortcut(key('/'), null, 0, opts).action).toBe('search');
    expect(resolveShortcut(key('?'), null, 0, opts).action).toBe('help');
  });

  it('"n" starts a new request for managers only', () => {
    expect(resolveShortcut(key('n'), null, 0, { manager: true }).action).toBe('new-request');
    expect(resolveShortcut(key('n'), null, 0, { manager: false }).action).toBeNull();
  });

  it('never fires while typing in an input, textarea or select', () => {
    const input = document.createElement('input');
    const area = document.createElement('textarea');
    expect(isTypingTarget(input)).toBe(true);
    expect(isTypingTarget(area)).toBe(true);
    expect(resolveShortcut(key('/', input), null, 0, opts).action).toBeNull();
    expect(resolveShortcut(key('n', area), null, 0, opts).action).toBeNull();
    const box = document.createElement('input'); box.type = 'checkbox';
    expect(isTypingTarget(box)).toBe(false);
  });
});
