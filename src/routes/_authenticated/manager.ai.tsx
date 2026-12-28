import { createFileRoute } from '@tanstack/react-router';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AiActivityList, AiSettingsPanel } from '@/components/ai/insights';
import { PageHeader } from '@/components/app/manager-ui';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/_authenticated/manager/ai')({
  head: () => pageHead('AI activity', 'Every AI suggestion with your decision, plus AI feature settings.'),
  component: Page,
});

function Page() {
  return <div className="space-y-4"><PageHeader title="AI activity" subtitle="The AI only drafts. You approve, edit or reject every suggestion." />
    <Tabs defaultValue="activity"><TabsList><TabsTrigger value="activity">Activity</TabsTrigger><TabsTrigger value="settings">Settings</TabsTrigger></TabsList>
      <TabsContent value="activity" className="mt-4"><AiActivityList auditLink /></TabsContent>
      <TabsContent value="settings" className="mt-4"><AiSettingsPanel role="manager" /></TabsContent></Tabs></div>;
}
