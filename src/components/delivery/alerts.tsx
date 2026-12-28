import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
export function DeviceAlerts() {
  const { t } = useT(),
    [busy, set] = useState(false);
  const key = import.meta.env["VITE_VAPID_PUBLIC"];
  if (!key || !import.meta.env.PROD) return null;
  async function toggle(on: boolean) {
    set(true);
    try {
      if (on && (await Notification.requestPermission()) !== "granted") throw Error();
      const reg = await navigator.serviceWorker.register("/worker.js");
      const pm = (await navigator.serviceWorker.ready).pushManager;
      const sub =
        (await pm.getSubscription()) ??
        (on ? await pm.subscribe({ applicationServerKey: key, userVisibleOnly: true }) : null);
      if (sub) {
        const { error } = await supabase.rpc(
          "push_register" as never,
          { p_device: sub.toJSON(), enabled: on } as never,
        );
        if (error) throw error;
        if (!on) await sub.unsubscribe();
      }
      toast.success(t("trip.saved"));
    } catch {
      toast.error(t("ops.error"));
    } finally {
      set(false);
    }
  }
  return (
    <div className="flex flex-wrap gap-2">
      <Button disabled={busy} onClick={() => toggle(true)}>
        {t("ops.enable")}
      </Button>
      <Button variant="outline" disabled={busy} onClick={() => toggle(false)}>
        {t("ops.stop")}
      </Button>
    </div>
  );
}
