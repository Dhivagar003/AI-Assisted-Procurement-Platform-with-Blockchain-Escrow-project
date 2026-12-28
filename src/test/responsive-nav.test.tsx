import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LayoutDashboard, ClipboardList, PlusCircle, FileText, Store, Settings } from 'lucide-react';
import type { AnchorHTMLAttributes } from 'react';
import { setDevice } from './media';

const navigate = vi.fn();
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to: _to, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to?: string }) => <a href="#" {...rest}>{children}</a>,
  useNavigate: () => navigate,
  useRouter: () => ({ history: { back: vi.fn() } }),
}));

const { PortalShell } = await import('@/components/portal/portal-shell');

const nav = [
  { key: 'overview', label: 'Overview', short: 'Home', Icon: LayoutDashboard, link: { to: '/manager' } },
  { key: 'requests', label: 'Requests & quotes', short: 'Requests', Icon: ClipboardList, link: { to: '/manager/requests' } },
  { key: 'new-request', label: 'New request', short: 'New', Icon: PlusCircle, link: { to: '/manager/new-request' } },
  { key: 'invoices', label: 'Invoices', Icon: FileText, link: { to: '/manager/invoices' } },
  { key: 'vendors', label: 'Vendors', Icon: Store, link: { to: '/manager/vendors' } },
  { key: 'settings', label: 'Settings', Icon: Settings, link: { to: '/manager/settings' } },
];

function renderShell() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>
    <PortalShell role="manager" nav={nav} current="overview" primary={['overview', 'requests', 'new-request', 'invoices']} shortcuts={{ requests: 'requests', invoices: 'invoices', newRequest: 'new-request' }}>
      <p>Page content</p>
    </PortalShell>
  </QueryClientProvider>);
}

describe('Responsive portal navigation', () => {
  beforeEach(() => { cleanup(); navigate.mockReset(); });

  it('phone (390px): shows the bottom navigation with 4 main sections plus More, and no sidebar', () => {
    setDevice({ width: 390, pointer: 'coarse' });
    renderShell();
    const bottom = screen.getByRole('navigation', { name: 'Main sections' });
    const buttons = within(bottom).getAllByRole('button');
    expect(buttons.map(b => b.textContent)).toEqual(['Home', 'Requests', 'New', 'Invoices', 'More']);
    expect(screen.queryByRole('complementary', { name: 'Sidebar' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Open menu' })).toBeInTheDocument();
  });

  it('desktop (1280px): shows the full sidebar with every section and no bottom navigation', () => {
    setDevice({ width: 1280, pointer: 'fine' });
    renderShell();
    const sidebar = screen.getByRole('complementary', { name: 'Sidebar' });
    const sections = within(sidebar).getByRole('navigation', { name: 'Manager sections' });
    expect(within(sections).getAllByRole('button')).toHaveLength(6);
    expect(within(sections).getByRole('button', { name: /Vendors/ })).toHaveTextContent('Vendors');
    expect(screen.queryByRole('navigation', { name: 'Main sections' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Expand menu' })).toBeNull();
  });

  it('tablet (820px): shows an icon-only sidebar rail that can be expanded', () => {
    setDevice({ width: 820, pointer: 'coarse' });
    renderShell();
    expect(screen.getByRole('complementary', { name: 'Sidebar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Expand menu' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('navigation', { name: 'Main sections' })).toBeNull();
  });

  it('every layout has a skip link to the main content', () => {
    setDevice({ width: 390, pointer: 'coarse' });
    renderShell();
    expect(screen.getByRole('link', { name: 'Skip to main content' })).toHaveAttribute('href', '#main-content');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content');
  });
});
