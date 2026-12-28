import { createFileRoute } from "@tanstack/react-router";
import { RoleLogin } from '@/components/role-login';
import { pageHead } from '@/lib/page-head';
import { toLoginRole } from '@/lib/business-rules';

export const Route = createFileRoute("/login")({
  validateSearch: (s: Record<string, unknown>) => ({ role: toLoginRole(s['role']) }),
  head: () => pageHead('Sign in', 'Sign in to your Storeverse manager, vendor or delivery account.'),
  component: Login,
});

function Login() {
  const { role } = Route.useSearch();
  return <RoleLogin key={role} role={role} />;
}
