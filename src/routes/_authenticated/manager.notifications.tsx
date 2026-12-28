import { createFileRoute } from '@tanstack/react-router';
import { NotificationsPage } from '@/components/portal/pages/notifications-page';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/_authenticated/manager/notifications')({
  head: () => pageHead('Notifications', 'Requests, quotes, invoices, deliveries and messages.'),
  component: Page,
});

function Page() {
  return <NotificationsPage />;
}
