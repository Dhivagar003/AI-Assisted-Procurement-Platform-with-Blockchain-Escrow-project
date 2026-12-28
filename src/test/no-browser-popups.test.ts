import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(__dirname, '..');
function files(dir: string): string[] {
  return readdirSync(dir).flatMap(n => { const p = join(dir, n); return statSync(p).isDirectory() ? (n === 'test' ? [] : files(p)) : /\.(tsx?|jsx?)$/.test(n) ? [p] : []; });
}

describe('no browser popups', () => {
  it('never calls window.confirm, alert or prompt', () => {
    const bad: string[] = [];
    for (const f of files(SRC)) {
      const text = readFileSync(f, 'utf8');
      text.split('\n').forEach((line, i) => {
        // `confirm({ ... })` is the styled dialog from useConfirm; plain confirm('...'), alert(...) and prompt(...) are browser popups.
        if (/\bwindow\.(confirm|alert|prompt)\s*\(/.test(line) || /(^|[^.\w])(alert|prompt)\s*\(/.test(line) || /(^|[^.\w])confirm\s*\(\s*['"`]/.test(line)) bad.push(`${f.replace(SRC, 'src')}:${i + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });
});
