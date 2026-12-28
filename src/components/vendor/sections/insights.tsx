import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PageTitle, Panel } from '@/components/portal/format';
import { AiActivityList, AiSettingsPanel, AnomalyAlerts, DemandForecast } from '@/components/ai/insights';
import { TrustScoreBadge } from '@/components/trust/trust-score';
import { LedgerExplorer } from '@/components/ledger/ledger';
import type { VendorData } from '@/components/vendor-workspace';

/** Vendor insights: own trust score, demand forecast and anomaly alerts. */
export function VendorInsights({ data }: { data: VendorData }) {
  const id = data.profile.id;
  return <div className="space-y-4">
    <PageTitle title="Insights" subtitle="Your trust score, what buyers are likely to order next, and anything unusual on your account." />
    <Panel title="Your trust score">
      <div className="flex flex-wrap items-center gap-4"><TrustScoreBadge subjectId={id} kind="vendor" size="lg" />
        <p className="max-w-md text-sm text-muted-foreground">Managers see this score when they compare quotes. It rises with complete business details, delivered orders, good ratings and quick replies. Tap it to see each part.</p></div>
    </Panel>
    <DemandForecast vendorId={id} />
    <AnomalyAlerts managerId={id} />
  </div>;
}

/** Vendor AI activity and settings. */
export function VendorAi() {
  return <div className="space-y-4">
    <PageTitle title="AI activity" subtitle="The AI only drafts invoice prices and partner suggestions. You approve, edit or reject every one." />
    <Tabs defaultValue="activity"><TabsList><TabsTrigger value="activity">Activity</TabsTrigger><TabsTrigger value="settings">Settings</TabsTrigger></TabsList>
      <TabsContent value="activity" className="mt-4"><AiActivityList /></TabsContent>
      <TabsContent value="settings" className="mt-4"><AiSettingsPanel role="vendor" /></TabsContent></Tabs>
  </div>;
}

export function VendorLedger() {
  return <div className="space-y-4">
    <PageTitle title="Ledger explorer" subtitle="Approved invoices, payment holds and completed deliveries, each block linked to the one before." />
    <LedgerExplorer />
  </div>;
}
