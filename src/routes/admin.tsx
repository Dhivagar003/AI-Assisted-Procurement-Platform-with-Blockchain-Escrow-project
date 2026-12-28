import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { AdminShell } from '@/components/admin/admin-shell';
import { authReady, getUser } from '@/lib/local/auth';
import { guardRoute } from '@/lib/route-guard';

/** Read-only automated admin area for business accounts; each account sees the automatic decisions about itself. Client-rendered because the session lives in the browser. */
export const Route = createFileRoute('/admin')({
  ssr: false,
  beforeLoad: async ({ location }) => {
    await authReady(); // restore the stored session after a refresh before deciding
    const g = guardRoute(location.pathname, getUser());
    if (g.kind === 'login') throw redirect({ to: '/login', search: { role: g.role } });
    if (g.kind === 'not_allowed') throw redirect({ to: '/not-allowed', search: { area: g.area } });
  },
  component: () => <AdminShell><Outlet /></AdminShell>,
});
