import { createFileRoute } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { sourcingQuery } from '@/lib/sourcing-query';
import { useBusinessType } from '@/lib/business-type';
import { SecurityCentre } from '@/components/security/security-centre';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/_authenticated/manager/security')({
  head: () => pageHead('Security centre', 'Security score, data access, two-step verification and the tamper-proof audit log.'),
  component: Page,
});

function Page() {
  const { data } = useSuspenseQuery(sourcingQuery);
  const bt = useBusinessType(data.profile.id);
  return <SecurityCentre role="manager" businessType={bt.value} />;
}
