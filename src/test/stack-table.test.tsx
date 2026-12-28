import { describe, expect, it } from 'vitest';
import { labelCells } from '@/components/portal/stack-table';

describe('Stacked table labels', () => {
  it('copies headers onto cells, skipping columns covered by a rowSpan', () => {
    document.body.innerHTML = `<table><thead><tr><th>Category</th><th>Item</th><th>Price</th></tr></thead>
      <tbody><tr><td rowspan="2">Consumables</td><td>Saw blades</td><td>90</td></tr><tr><td>Carbide burs</td><td>60</td></tr></tbody></table>`;
    labelCells(document.body);
    const rows = document.querySelectorAll('tbody tr');
    expect([...rows[0]!.children].map(c => c.getAttribute('data-label'))).toEqual(['Category', 'Item', 'Price']);
    expect([...rows[1]!.children].map(c => c.getAttribute('data-label'))).toEqual(['Item', 'Price']);
  });
});
