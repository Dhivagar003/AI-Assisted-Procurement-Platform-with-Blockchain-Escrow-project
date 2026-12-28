import { createFileRoute } from '@tanstack/react-router';
import { HelpPage } from '@/components/portal/pages/help-page';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/_authenticated/manager/help')({
  head: () => pageHead('Help centre', 'FAQs, contact support and report a problem.'),
  component: Page,
});

function Page() {
  return <HelpPage role="manager" />;
}
