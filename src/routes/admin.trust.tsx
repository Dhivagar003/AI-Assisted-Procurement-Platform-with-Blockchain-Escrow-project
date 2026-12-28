import { createFileRoute } from '@tanstack/react-router';
import { AdminTrust } from '@/components/admin/admin-pages';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/admin/trust')({
  head: () => pageHead('Trust score changes', 'Current trust scores of vendors and delivery partners and every automatic change.'),
  component: AdminTrust,
});
