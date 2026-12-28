import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { call } from "@/lib/local/helpers";
import { useT } from "@/lib/i18n";
import { useStepUp } from "@/components/security/step-up";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

export function useDispatchTick(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    let stopped = false,
      running = false;
    const tick = async () => {
      if (running || stopped) return;
      running = true;
      try {
        const { error } = await supabase.rpc("dispatch_tick" as never, { p_job: null } as never);
        if (error?.code === "PGRST202") stopped = true;
      } catch {
        /* Next poll retries transient errors. */
      } finally {
        running = false;
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), 15000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [enabled]);
}
export function EnableDispatch({ job }: { job: string }) {
  const { t } = useT(),
    verify = useStepUp();
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <p>{t("trip.autoHelp")}</p>
      <Button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            if (await verify(t("trip.auto"))) {
              await call("dispatch_tick", { p_job: job }, ["jobs", "activity"]);
              toast.success(t("trip.autoOn"));
            }
          } catch (e) {
            toast.error(e instanceof Error ? e.message : t("trip.failed"));
          } finally {
            setBusy(false);
          }
        }}
      >
        {t("trip.auto")}
      </Button>
    </div>
  );
}
