import { createFileRoute } from '@tanstack/react-router';
import { AdminAlerts } from '@/components/admin/admin-pages';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/admin/alerts')({
  head: () => pageHead('Automatic alerts', 'Unusual invoices, duplicates, locations and sign-ins with the action the system took.'),
  component: AdminAlerts,
});
