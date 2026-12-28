import { createFileRoute } from '@tanstack/react-router';
import { AdminDisputes } from '@/components/admin/admin-pages';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/admin/disputes')({
  head: () => pageHead('Dispute handling', 'Payment disputes reviewed automatically from handover codes and proof photos.'),
  component: AdminDisputes,
});
