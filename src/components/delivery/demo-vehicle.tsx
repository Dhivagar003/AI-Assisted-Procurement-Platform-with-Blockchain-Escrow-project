import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { vehicleSchema } from "@/lib/delivery/registration";
import { validate } from "@/lib/validation";
import { updatePartnerStatus } from "@/lib/delivery-actions";
import { useT } from "@/lib/i18n";
import { Panel } from "@/components/portal/format";
import { Button } from "@/components/ui/button";
import { VehicleFields } from "./vehicle-fields";
import type { PartnerProfile } from "@/lib/delivery/profile";
import type { PartnerPatch } from "./workspace";

export function DemoVehicle({ profile, patch }: { profile: PartnerProfile; patch: PartnerPatch }) {
  const { t } = useT();
  const [vehicle, setVehicle] = useState(profile.vehicle);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = validate(vehicleSchema, Object.fromEntries(new FormData(event.currentTarget)));
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setBusy(true);
    try {
      await updatePartnerStatus({ data: { vehicle: result.data.vehicle } });
      patch(result.data);
      setErrors({});
      toast.success(t("rider.saved"));
    } catch {
      toast.error(t("rider.failed"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel title={t("rider.vehicleSection")}>
      <form onSubmit={save} noValidate className="space-y-4">
        <VehicleFields
          vehicle={vehicle}
          onVehicle={setVehicle}
          registration={profile.reg}
          errors={errors}
        />
        <Button disabled={busy}>{t("rider.save")}</Button>
      </form>
    </Panel>
  );
}
