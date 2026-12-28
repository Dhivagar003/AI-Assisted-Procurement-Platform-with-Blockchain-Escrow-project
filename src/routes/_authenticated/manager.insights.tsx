import { createFileRoute } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { sourcingQuery } from '@/lib/sourcing-query';
import { AnomalyAlerts, ManagerAnalytics } from '@/components/ai/insights';
import { PageHeader } from '@/components/app/manager-ui';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/_authenticated/manager/insights')({
  head: () => pageHead('Insights & alerts', 'Spend by category, vendor performance, savings and automatic anomaly alerts.'),
  component: Page,
});

function Page() {
  const { data } = useSuspenseQuery(sourcingQuery);
  return <div className="space-y-4"><PageHeader title="Insights & alerts" subtitle="Worked out automatically from your invoices and deliveries." />
    <ManagerAnalytics managerId={data.profile.id} /><AnomalyAlerts managerId={data.profile.id} /></div>;
}
