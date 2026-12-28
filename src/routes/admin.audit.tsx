import { createFileRoute } from '@tanstack/react-router';
import { AdminAudit } from '@/components/admin/admin-pages';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/admin/audit')({
  head: () => pageHead('Audit log and ledger', 'Hash-chained audit log of every action, with a chain check, plus the ledger explorer.'),
  component: AdminAudit,
});
