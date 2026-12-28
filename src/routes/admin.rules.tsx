import { createFileRoute } from '@tanstack/react-router';
import { AdminRules } from '@/components/admin/admin-pages';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/admin/rules')({
  head: () => pageHead('Automated admin rules', 'The rules for sign-in, money, delivery codes, pricing, trust and AI.'),
  component: AdminRules,
});
