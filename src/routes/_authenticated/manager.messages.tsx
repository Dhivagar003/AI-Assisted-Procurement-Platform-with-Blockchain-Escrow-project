import { createFileRoute } from '@tanstack/react-router';
import { MessagesPage } from '@/components/portal/pages/messages-page';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/_authenticated/manager/messages')({
  validateSearch: (s: Record<string, unknown>): { with?: string } => (typeof s['with'] === 'string' ? { with: s['with'] } : {}),
  head: () => pageHead('Messages', 'Chat with vendors and delivery partners.'),
  component: Page,
});

function Page() {
  const { with: withId } = Route.useSearch(); const navigate = Route.useNavigate(); return <MessagesPage withId={withId} onOpen={id => navigate({ search: id ? { with: id } : {}, replace: true })} />;
}
