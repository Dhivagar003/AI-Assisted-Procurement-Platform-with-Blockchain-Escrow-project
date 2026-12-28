import { z } from "zod";
import { indianPhone, signUpSchema } from "../validation";
import { randomHex } from "../crypto";

// The launcher enables this only for the academic demo. Production keeps onboarding.
export const deliveryDemo = import.meta.env.DEV && import.meta.env["VITE_DELIVERY_DEMO"] === "1";
export const vehicles = ["Bicycle", "Bike", "Scooter", "Auto", "Mini truck", "Van"] as const;

export const vehicleSchema = z
  .object({
    vehicle: z.enum(vehicles, { errorMap: () => ({ message: "Choose your vehicle type." }) }),
    reg: z
      .string()
      .optional()
      .default("")
      .transform((v) => v.toUpperCase().replace(/[ -]/g, "")),
  })
  .transform(({ vehicle, reg }, ctx) => {
    if (vehicle === "Bicycle") return { vehicle, reg: "" };
    if (!/^(?=.*[A-Z])(?=.*[0-9])[A-Z0-9]{4,15}$/.test(reg)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reg"],
        message: "Enter the vehicle number, for example TN 01 AB 1234.",
      });
      return z.NEVER;
    }
    return { vehicle, reg };
  });
export const deliverySignup = signUpSchema
  .pick({ email: true, password: true, display_name: true })
  .extend({ phone: indianPhone })
  .and(vehicleSchema)
  .transform((v) => ({ ...v, username: "rider_" + randomHex(8), business_name: "" }));

export function initialVehicle(metadata: unknown, saved: unknown) {
  if (saved && typeof saved === "object" && "vehicle" in saved && saved.vehicle) return null;
  const result = vehicleSchema.safeParse(metadata);
  return result.success ? result.data : null;
}
