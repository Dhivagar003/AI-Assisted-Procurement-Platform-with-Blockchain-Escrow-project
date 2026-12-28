import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ComponentType } from 'react';
import { Route } from '@/routes/_authenticated/manager.new-request';

vi.mock('@tanstack/react-query', async importOriginal => ({
  ...await importOriginal<typeof import('@tanstack/react-query')>(),
  useQueryClient: () => ({}),
  useSuspenseQuery: () => ({ data: { profile: { id: 'demo', phone: '' }, vendors: [] } }),
}));
vi.mock('@/lib/business-type', () => ({ useBusinessType: () => ({ value: 'black-smith' }) }));
vi.mock('@/components/trust/kit', () => ({ useSvc: () => ({}), PricePrivacyBanner: () => null }));
vi.mock('@/components/security/step-up', () => ({ useStepUp: () => vi.fn() }));
vi.mock('@/lib/motion', () => ({ useStepMotion: () => {} }));
vi.mock('@/lib/local/use-action', () => ({ useAction: () => vi.fn() }));
vi.mock('@/components/app/manager-ui', () => ({ PageHeader: () => null }));
vi.mock('@/components/custom-item/custom-item-panel', () => ({ CustomItemPanel: () => null }));

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.removeItem('storeverse.draft.v2.demo');
});

it('adds two single-burner LPG gas forges on HTTP without randomUUID', () => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  const Page = Route.options.component as ComponentType;
  render(<Page />);
  for (const text of ['Tap to choose a category', 'Forges, Furnaces & Heating', 'Gas Forge', 'Single', 'LPG', 'Done']) {
    fireEvent.click(screen.getByText(text));
  }
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Quantity' }), { target: { value: '2' } });
  fireEvent.click(screen.getByText('Add to request'));
  expect(screen.getByLabelText('Items in this request')).toHaveTextContent('Gas Forge (Burners: Single, Fuel: LPG) × 2 piece');
  expect(JSON.parse(localStorage.getItem('storeverse.draft.v2.demo')!).cart).toHaveLength(1);
  fireEvent.click(screen.getByLabelText('Remove Gas Forge'));
  expect(screen.queryByLabelText('Items in this request')).toBeNull();
});
