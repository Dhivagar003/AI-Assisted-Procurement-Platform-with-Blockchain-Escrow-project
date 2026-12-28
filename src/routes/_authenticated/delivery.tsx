import { createFileRoute, redirect } from '@tanstack/react-router';
import { pageHead } from '@/lib/page-head';
import { portalQuery, deliveryQuery } from '@/lib/portal-query';
import { DeliveryApp } from '@/components/delivery/workspace';

type Search = { section?: string; with?: string };

/** Delivery Partner workspace. Sections live in the `section` search param. */
export const Route = createFileRoute('/_authenticated/delivery')({
  ssr: false,
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(typeof s['section'] === 'string' ? { section: s['section'] } : {}),
    ...(typeof s['with'] === 'string' ? { with: s['with'] } : {}),
  }),
  beforeLoad: ({ context }) => { if (context.user.role !== 'delivery') throw redirect({ to: '/not-allowed', search: { area: 'delivery' } }); },
  head: () => pageHead('Delivery Partner', 'Nearby delivery jobs, active deliveries, earnings and your documents.'),
  loader: async ({ context }) => {
    await Promise.all([context.queryClient.ensureQueryData(portalQuery), context.queryClient.ensureQueryData(deliveryQuery)]);
  },
  component: Delivery,
});

function Delivery() {
  const { user } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return <DeliveryApp userId={user.id} email={user.email} section={search.section ?? 'overview'} withId={search.with}
    go={(section, extra) => navigate({ search: { section, ...extra } })} />;
}
