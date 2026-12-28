import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, it, vi, expect } from "vitest";
import { deliverySignup, initialVehicle, vehicleSchema } from "@/lib/delivery/registration";
import { RegistrationFields } from "@/components/delivery/registration-fields";
import { DeliveryApp } from "@/components/delivery/workspace";
import { useDemoLocation } from "@/components/delivery/demo-location";
import { partnersNear } from "@/lib/delivery-actions";

const mock = vi.hoisted(() => ({
  call: vi.fn().mockResolvedValue({}),
  profile: {
    id: "partner",
    display_name: "Anu",
    username: "rider",
    vehicle: "Bike",
    online: false,
    partner_approved: false,
    latitude: null,
    longitude: null,
  },
}));
vi.mock("@/lib/delivery/registration", async (original) => ({
  ...(await original<typeof import("@/lib/delivery/registration")>()),
  deliveryDemo: true,
}));
vi.mock("@/lib/local/helpers", () => ({
  call: mock.call,
  requireUser: () => ({ role: "delivery" }),
}));
vi.mock("@/lib/local/store", () => ({
  subscribe: () => () => {},
  read: () => ({
    accounts: [{ id: "partner", role: "delivery" }],
    profiles: [mock.profile],
    kv: { "storeverse.delivery.partner": { vehicle: "Bike", reg: "TN01AB1234" } },
  }),
  update: vi.fn(),
}));
vi.mock("@/lib/local/auth", () => ({ getUser: () => null }));
vi.mock("@/components/portal/portal-shell", () => ({
  PortalShell: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/components/payment/dispatch-panel",()=>({useDispatchInbox:()=>({open:0,active:0}),DispatchPanel:()=>null}));
vi.mock("@/components/delivery/sections", () => ({
  DeliverySections: ({ section }: { section: string }) => <p>Workspace {section}</p>,
}));
vi.mock("@/components/delivery/onboarding", () => ({ Onboarding: () => <p>Old setup</p> }));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useQuery: () => ({ data: { jobs: [], me: "partner" } }),
}));
vi.mock("@/components/site-header", () => ({ SiteHeader: () => null }));
afterEach(() => {
  cleanup();
  mock.profile.online = false;
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const account = {
  email: "anu@example.com",
  password: "Example123!",
  display_name: "Anu",
  phone: "+91 98765 43210",
};
it("creates a demo signup without username, business, location or documents", () => {
  const r = deliverySignup.parse({
    ...account,
    vehicle: "Bicycle",
    reg: "TN01AB1234",
    approved: true,
  });
  expect(r).toMatchObject({ phone: "9876543210", business_name: "", reg: "", vehicle: "Bicycle" });
  expect(r.username).toMatch(/^rider_[a-f0-9]{16}$/);
  expect(r).not.toHaveProperty("approved");
  expect(deliverySignup.safeParse({ ...account, phone: "123", vehicle: "Bicycle" }).success).toBe(
    false,
  );
});
it("requires a registration number for every motor vehicle", () => {
  for (const vehicle of ["Bike", "Scooter", "Auto", "Van", "Mini truck"]) {
    expect(vehicleSchema.safeParse({ vehicle }).success).toBe(false);
    expect(vehicleSchema.parse({ vehicle, reg: "tn 01 ab 1234" }).reg).toBe("TN01AB1234");
  }
  expect(vehicleSchema.safeParse({ vehicle: "Unlisted" }).success).toBe(false);
});
it("takes only vehicle fields from signup and preserves subsequent edits", () => {
  const data = { vehicle: "Bike", reg: "TN01AB1234", approved: true, online: true, location: "on" };
  expect(initialVehicle(data, undefined)).toEqual({ vehicle: "Bike", reg: "TN01AB1234" });
  expect(initialVehicle(data, { vehicle: "Bicycle" })).toBeNull();
  expect(initialVehicle({ approved: true }, undefined)).toBeNull();
});
it("hides vehicle number for a bicycle and offers a password visibility control", () => {
  render(<RegistrationFields errors={{}} />);
  const type = screen.getByLabelText("Vehicle type");
  fireEvent.change(type, { target: { value: "Van" } });
  expect(screen.getByLabelText("Vehicle number")).toBeRequired();
  fireEvent.change(type, { target: { value: "Bicycle" } });
  expect(screen.queryByLabelText("Vehicle number")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show password" }));
  expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
});
it("opens the dashboard with no approval, signup wizard, automatic GPS or document checks", async () => {
  const watch = vi.fn();
  vi.stubGlobal("navigator", { geolocation: { watchPosition: watch } });
  render(<DeliveryApp userId="partner" email={account.email} section="overview" go={vi.fn()} />);
  expect(screen.getByText("Workspace overview")).toBeInTheDocument();
  expect(screen.queryByText("Old setup")).toBeNull();
  expect(mock.call).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Go online" }));
  await waitFor(() =>
    expect(mock.call).toHaveBeenCalledWith(
      "update_partner_status",
      { p: { vehicle: "Bike", online: true } },
      ["profiles"],
    ),
  );
  expect(watch).not.toHaveBeenCalled();
});
it("lists an online demo rider without a map pin or false document approval", () => {
  expect(partnersNear(null)).toHaveLength(0);
  mock.profile.online = true;
  expect(partnersNear(null)).toMatchObject([
    { id: "partner", distance_km: null, latitude: null, longitude: null, live: false },
  ]);
  expect(mock.profile.partner_approved).toBe(false);
});
it("starts live GPS only after consent and stops it when the assignment ends", () => {
  const watchPosition = vi.fn(() => 5),
    clearWatch = vi.fn();
  vi.stubGlobal("navigator", { geolocation: { watchPosition, clearWatch } });
  const hook = renderHook((jobs: string) => useDemoLocation(true, jobs), { initialProps: "order" });
  expect(watchPosition).not.toHaveBeenCalled();
  act(() => hook.result.current.toggle());
  expect(watchPosition).toHaveBeenCalledTimes(1);
  hook.rerender("");
  expect(clearWatch).toHaveBeenCalledWith(5);
  expect(hook.result.current.sharing).toBe(false);
});
