import { createFileRoute, redirect } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { sourcingQuery } from '@/lib/sourcing-query';
import { portalQuery, deliveryQuery } from '@/lib/portal-query';
import { pageHead } from '@/lib/page-head';
import { VendorOnboardingGate } from '@/components/vendor-onboarding';
import { VendorWorkspace } from '@/components/vendor-workspace';

type Search = { section?: string; with?: string };

/** Vendor workspace. Sections live in the `section` search param so links, breadcrumbs and search can open them. */
export const Route = createFileRoute('/_authenticated/sourcing')({
  ssr: false,
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(typeof s['section'] === 'string' ? { section: s['section'] } : {}),
    ...(typeof s['with'] === 'string' ? { with: s['with'] } : {}),
  }),
  beforeLoad: ({ context }) => { if (context.user.role !== 'vendor') throw redirect({ to: '/not-allowed', search: { area: 'vendor' } }); },
  head: () => pageHead('Vendor workspace', 'Incoming requests, quotes, invoices, orders, delivery jobs and your catalog.'),
  loader: async ({ context }) => {
    await Promise.all([context.queryClient.ensureQueryData(sourcingQuery), context.queryClient.ensureQueryData(portalQuery), context.queryClient.ensureQueryData(deliveryQuery)]);
  },
  component: VendorPage,
});

function VendorPage() {
  const { data } = useSuspenseQuery(sourcingQuery);
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return <VendorOnboardingGate profile={data.profile}>
    <VendorWorkspace data={data} section={search.section ?? 'overview'} withId={search.with}
      go={(section, extra) => navigate({ search: { section, ...extra } })} />
  </VendorOnboardingGate>;
}
