import { createFileRoute } from '@tanstack/react-router';
import { AdminVerification } from '@/components/admin/admin-pages';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/admin/verification')({
  head: () => pageHead('Automatic verification feed', 'Business details and delivery partner documents checked automatically, with the reason for each result.'),
  component: AdminVerification,
});
