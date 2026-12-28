import { createFileRoute } from '@tanstack/react-router';
import { SettingsPage } from '@/components/portal/pages/settings-page';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/_authenticated/manager/settings')({
  head: () => pageHead('Settings', 'Account, notifications, security, appearance and preferences.'),
  component: Page,
});

function Page() {
  return <SettingsPage role="manager" defaultViews={[{ value: 'overview', label: 'Overview' }, { value: 'requests', label: 'Requests & quotes' }, { value: 'new-request', label: 'New request' }, { value: 'invoices', label: 'Invoices' }]} />;
}
