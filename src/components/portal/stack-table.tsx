import { useLayoutEffect, useRef, type ReactNode } from 'react';

/** Copies each column header onto its cells as data-label, honouring rowSpan/colSpan. */
export function labelCells(root: ParentNode) {
  root.querySelectorAll('table').forEach(table => {
    const heads = [...table.querySelectorAll(':scope > thead > tr:last-child > th')].map(th => (th as HTMLElement).dataset['label'] ?? th.textContent?.trim() ?? '');
    if (!heads.length) return;
    const carry: number[] = [];
    table.querySelectorAll(':scope > tbody > tr').forEach(tr => {
      let col = 0;
      for (const cell of [...tr.children] as HTMLTableCellElement[]) {
        while ((carry[col] ?? 0) > 0) { carry[col]!--; col++; }
        if (!cell.hasAttribute('data-label-fixed')) cell.setAttribute('data-label', heads[col] ?? '');
        if (cell.rowSpan > 1) carry[col] = cell.rowSpan - 1;
        col += Math.max(1, cell.colSpan);
      }
      for (let c = col; c < carry.length; c++) if ((carry[c] ?? 0) > 0) carry[c]!--;
    });
  });
}

/**
 * Responsive table wrapper. With room (container >= 46rem) it is a normal table with sticky headers;
 * in a narrow space (< 40rem, e.g. phones or the list side of a master-detail) each row becomes a
 * stacked card of label/value rows. The size comes from the space it sits in, not the screen.
 */
export function StackTable({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    labelCells(el);
    if (typeof MutationObserver === 'undefined') return;
    const mo = new MutationObserver(() => labelCells(el));
    mo.observe(el, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);
  return <div ref={ref} className="stack-table"><div className={`stack-table__scroll ${className}`}>{children}</div></div>;
}
