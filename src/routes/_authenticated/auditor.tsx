import { createFileRoute, redirect } from '@tanstack/react-router';
import { pageHead } from '@/lib/page-head';
import { AUDITOR_SECTIONS, AuditorWorkspace, type AuditorSection } from '@/components/auditor/auditor-workspace';

/** Ledger auditor workspace (read-only, hashes only). Sections live in the `section` search param. */
export const Route = createFileRoute('/_authenticated/auditor')({
  ssr: false,
  validateSearch: (s: Record<string, unknown>): { section?: AuditorSection } =>
    (AUDITOR_SECTIONS as readonly unknown[]).includes(s['section']) ? { section: s['section'] as AuditorSection } : {},
  beforeLoad: ({ context }) => { if (context.user.role !== 'auditor') throw redirect({ to: '/not-allowed', search: { area: 'auditor' } }); },
  head: () => pageHead('Ledger auditor', 'Read-only checks on ledger blocks, audit hashes, price commitments, AI decisions and sealed quotes.'),
  component: Auditor,
});

function Auditor() {
  const { section } = Route.useSearch();
  return <AuditorWorkspace section={section ?? 'ledger'} />;
}
