import { createFileRoute } from '@tanstack/react-router';
import { ProfilePage } from '@/components/portal/pages/profile-page';
import { useBusinessType } from '@/lib/business-type';
import { useAccount } from '@/components/session-provider';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/_authenticated/manager/profile')({
  head: () => pageHead('My profile', 'Your photo, contact details, business and address.'),
  component: Page,
});

function Page() {
  const bt = useBusinessType(useAccount()?.id ?? ''); return <ProfilePage role="manager" businessTypeName={bt.app?.name} />;
}
