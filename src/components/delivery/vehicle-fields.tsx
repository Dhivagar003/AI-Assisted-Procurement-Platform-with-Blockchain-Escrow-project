import { Field } from "@/components/auth-shell";
import { vehicles } from "@/lib/delivery/registration";
import { useT } from "@/lib/i18n";

export function VehicleFields({
  vehicle,
  onVehicle,
  registration = "",
  errors,
}: {
  vehicle: string;
  onVehicle: (value: string) => void;
  registration?: string;
  errors: Record<string, string>;
}) {
  const { t } = useT();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className={vehicle && vehicle !== "Bicycle" ? "min-w-0" : "sm:col-span-2"}>
        <span className="mb-2 block text-xs font-medium uppercase tracking-[0.15em] text-muted-foreground">
          {t("rider.vehicle")}
        </span>
        <select
          required
          name="vehicle"
          value={vehicle}
          onChange={(e) => onVehicle(e.currentTarget.value)}
          className="input-premium"
          aria-invalid={!!errors["vehicle"]}
          aria-describedby={errors["vehicle"] ? "vehicle-error" : undefined}
        >
          <option value="">{t("rider.choose")}</option>
          {vehicles.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
        {errors["vehicle"] && (
          <span id="vehicle-error" role="alert" className="mt-1 block text-sm text-destructive">
            {errors["vehicle"]}
          </span>
        )}
      </label>
      {vehicle && vehicle !== "Bicycle" && (
        <Field
          name="reg"
          label={t("rider.reg")}
          defaultValue={registration}
          placeholder="TN 01 AB 1234"
          autoCapitalize="characters"
          maxLength={20}
          error={errors["reg"]}
        />
      )}
    </div>
  );
}
