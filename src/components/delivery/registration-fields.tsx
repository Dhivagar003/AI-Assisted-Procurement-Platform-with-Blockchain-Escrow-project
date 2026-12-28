import { useState } from "react";
import { Eye, EyeOff, UserRound } from "lucide-react";
import { useT } from "@/lib/i18n";
import { Field } from "@/components/auth-shell";
import { VehicleFields } from "./vehicle-fields";

export function RegistrationFields({ errors }: { errors: Record<string, string> }) {
  const { t } = useT();
  const [vehicle, setVehicle] = useState("");
  const [visible, setVisible] = useState(false);
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={t("rider.name")}
          name="display_name"
          autoComplete="name"
          maxLength={80}
          error={errors["display_name"]}
        />
        <Field
          label={t("rider.phone")}
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="98765 43210"
          maxLength={18}
          error={errors["phone"]}
        />
      </div>
      <Field
        label={t("rider.email")}
        type="email"
        autoComplete="email"
        name="email"
        error={errors["email"]}
      />
      <div className="relative [&_input]:pr-12">
        <Field
          label={t("rider.password")}
          type={visible ? "text" : "password"}
          name="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          placeholder={t("rider.passwordHint")}
          error={errors["password"]}
        />
        <button
          className="absolute right-1 top-[1.7rem] grid size-10 place-items-center rounded-lg text-muted-foreground hover:bg-muted"
          type="button"
          aria-label={t(visible ? "rider.hidePassword" : "rider.showPassword")}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
      <VehicleFields vehicle={vehicle} onVehicle={setVehicle} errors={errors} />
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <UserRound size={15} className="shrink-0" />
        {t("rider.photo")}
      </p>
    </>
  );
}
