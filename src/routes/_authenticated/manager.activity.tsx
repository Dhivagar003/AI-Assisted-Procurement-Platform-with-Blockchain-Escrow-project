import { createFileRoute } from '@tanstack/react-router';
import { ActivityPage } from '@/components/portal/pages/activity-page';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/_authenticated/manager/activity')({
  head: () => pageHead('Activity log', 'A timeline of what you did.'),
  component: Page,
});

function Page() {
  return <ActivityPage />;
}
