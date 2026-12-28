import { createFileRoute } from '@tanstack/react-router';
import { AdminOverview } from '@/components/admin/admin-pages';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/admin/')({
  head: () => pageHead('Automated admin — overview', 'System health, waiting checks, open alerts, disputes and ledger activity, all run by rules.'),
  component: AdminOverview,
});
