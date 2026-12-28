import { createFileRoute } from '@tanstack/react-router';
import { LedgerExplorer } from '@/components/ledger/ledger';
import { PageHeader } from '@/components/app/manager-ui';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/_authenticated/manager/ledger')({
  head: () => pageHead('Ledger', 'Tamper-proof record of approved invoices, payments and completed deliveries.'),
  component: Page,
});

function Page() {
  return <div className="space-y-4"><PageHeader title="Ledger" subtitle="Approved invoices, payment holds and completed deliveries, each linked to the one before." /><LedgerExplorer /></div>;
}
