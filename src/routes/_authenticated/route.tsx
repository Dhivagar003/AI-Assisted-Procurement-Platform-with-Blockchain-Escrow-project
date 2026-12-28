import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { authReady, getUser } from '@/lib/local/auth';
import { guardRoute } from '@/lib/route-guard';

/** Signed-out visitors go to the matching role's login; signed-in users of another role see "Not allowed". */
export const Route = createFileRoute('/_authenticated')({
  ssr: false,
  beforeLoad: async ({ location }) => {
    await authReady(); // restore the stored session after a refresh before deciding
    const user = getUser();
    const g = guardRoute(location.pathname, user);
    if (g.kind === 'login') throw redirect({ to: '/login', search: { role: g.role } });
    if (g.kind === 'not_allowed') throw redirect({ to: '/not-allowed', search: { area: g.area } });
    if (!user) throw redirect({ to: '/login', search: { role: 'manager' } });
    return { user };
  },
  component: Outlet,
});
