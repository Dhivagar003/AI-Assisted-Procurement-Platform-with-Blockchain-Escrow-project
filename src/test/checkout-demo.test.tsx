import { expect, it, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  canDemo,
  execute,
  wallet,
  dispatch,
  deliver,
  riderQueue,
  trips,
} from "@/lib/api/test-payment.server";
import { CheckoutModal } from "@/components/payment/checkout-modal";
import type { BusinessInvoice } from "@/lib/types";

const mocks = vi.hoisted(() => ({ call: vi.fn(), options: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/api/payment.functions", () => ({
  testPaymentFn: mocks.call,
  paymentOptionsFn: mocks.options,
  createPaymentSessionFn: vi.fn(),
  confirmPaymentWebhookFn: vi.fn(),
}));
vi.mock("@/lib/local/helpers", () => ({ call: vi.fn() }));
vi.mock("@/lib/local/store", () => ({ refresh: vi.fn() }));
vi.mock("@/components/security/step-up", () => ({ useStepUp: () => async () => true }));
vi.mock("@/lib/i18n", () => ({ useT: () => ({ t: (key: string) => key }) }));

afterEach(() => vi.unstubAllEnvs());
it("allows normal localhost dev and respects explicit disablement", () => {
  vi.stubEnv("STOREVERSE_TEST_PAYMENTS", undefined);
  expect(canDemo(new Request("http://127.0.0.1:8080/"))).toBe(true);
  expect(canDemo(new Request("http://10.46.25.243:8080/"))).toBe(false);
  vi.stubEnv("STOREVERSE_TEST_PAYMENTS", "0");
  expect(canDemo(new Request("http://localhost:8080/"))).toBe(false);
  vi.stubEnv("STOREVERSE_TEST_PAYMENTS", "1");
  expect(canDemo(new Request("http://localhost:8080/"))).toBe(true);
  expect(canDemo(new Request("https://shop.example/"))).toBe(false);
  expect(
    canDemo(new Request("http://localhost:8080/", { headers: { origin: "https://shop.example" } })),
  ).toBe(false);
});
const invoice = crypto.randomUUID();
const row = {
  id: invoice,
  online: true,
  display_name: "Test rider",
  item: "Mill",
  quantity: 2,
  address: "Workshop",
  delivery_address: "Shop",
  manager_id: crypto.randomUUID(),
  latitude: 13,
  longitude: 80,
  vendor_id: crypto.randomUUID(),
  status: "pending",
  payment_status: "unpaid",
  currency: "INR",
};
function db(ok = true, role = "manager") {
  return {
    rpc: (name: string) => ({
      data: name === "team_can" ? ok : name === "tenant_of" ? row.manager_id : 2370000,
    }),
    from: () => ({
      select: () => ({
        eq: () => ({
          single: () => ({ data: row }),
          maybeSingle: () => ({ data: { role } }),
          order: () => ({
            range: () => ({ data: [{ ...row, id: invoice, item: "Electric Rolling Mill" }] }),
          }),
        }),
      }),
    }),
  } as unknown as Parameters<typeof execute>[1];
}
it("rejects unauthorized users and mismatched prices before submitting a transaction", async () => {
  await expect(wallet(db(), row.vendor_id)).rejects.toThrow("access");
  await expect(dispatch(db(true, "vendor"), "other", invoice)).rejects.toThrow("access");
  await expect(deliver(db(true, "vendor"), row.vendor_id, "bad", "123456")).rejects.toThrow(
    "access",
  );
  const input = { invoice, expected: 123, action: "lock" as const, code: "" };
  await expect(execute(input, db(false), "user")).rejects.toThrow("access");
  await expect(execute(input, db(), "user")).rejects.toThrow("changed");
});
function openPopup() {
  const bill = {
    id: invoice,
    item: "Electric Rolling Mill",
    quantity: 1,
    unit_price: 23700,
    delivery_charge: 0,
  } as BusinessInvoice;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CheckoutModal invoice={bill} vendorName="Shop" open onOpenChange={() => {}} />
    </QueryClientProvider>,
  );
}
it("explains the local address requirement on LAN", async () => {
  mocks.options.mockResolvedValue({ demo: false, gateway: false, upi: null });
  openPopup();
  await screen.findByText("demo.useLocal");
  expect(screen.queryByText("checkout.none")).toBeNull();
});
it("separates a failed lookup from disabled payments", async () => {
  mocks.options.mockRejectedValue(new Error("offline"));
  openPopup();
  await screen.findByText("demo.optionsFailed", {}, { timeout: 10000 });
  expect(screen.queryByText("checkout.none")).toBeNull();
});
it.runIf(process.env["TEST_HARDHAT"] === "1")(
  "runs the checkout controls against local Solidity with simulated Supabase and sign-in",
  async () => {
    mocks.call.mockImplementation(async ({ data }) => ({
      ok: true,
      snapshot: await execute(data, db(), "user"),
    }));
    vi.stubEnv("STOREVERSE_TEST_PAYMENTS", undefined);
    mocks.options.mockResolvedValue({
      demo: canDemo(new Request("http://127.0.0.1:8080/")),
      gateway: false,
      upi: null,
    });
    openPopup();
    fireEvent.click(await screen.findByText("demo.title"));
    async function click(label: string) {
      const btn = await screen.findByText("demo." + label, {}, { timeout: 30000 });
      await waitFor(() => expect(btn).toBeEnabled(), { timeout: 30000 });
      fireEvent.click(btn);
    }
    await click("lock");
    await screen.findByText("flow.wait", {}, { timeout: 30000 });
    expect(screen.getByText("₹76,300.00")).toBeInTheDocument();
    const vendor = db(true, "vendor");
    expect((await wallet(vendor, row.vendor_id)).orders[0]?.state).toBe("locked");
    await dispatch(vendor, row.vendor_id, invoice);
    const rider = db(true, "delivery");
    const [offer] = await riderQueue(rider, "driver");
    expect(offer?.items).toBe("Mill × 2");
    expect(offer?.destination).toBe("");
    const ticket = offer!.ticket;
    const [claimed] = await riderQueue(rider, "driver", { ticket, action: "accept" });
    expect(claimed?.destination).toBe("Shop");
    const pickupQR = (await trips(vendor, row.vendor_id, {})).find((t) => t.ticket === ticket)!.qr;
    await trips(rider, "driver", {
      ticket,
      action: "proof",
      scan: pickupQR,
      photo: "data:image/jpeg;base64,/9j/AQ==",
    });
    const pickup = (await wallet(vendor, row.vendor_id)).orders[0]!.pickupCode;
    await riderQueue(rider, "driver", { ticket, action: "pickup", code: pickup });
    const dropQR = (await trips(db(), row.manager_id, {})).find((t) => t.ticket === ticket)!.qr;
    await trips(rider, "driver", {
      ticket,
      action: "proof",
      scan: dropQR,
      photo: "data:image/jpeg;base64,/9j/AA==",
    });
    await trips(db(), row.manager_id, {
      ticket,
      action: "approve",
      quantityOK: true,
      conditionOK: true,
    });
    const code = (
      await execute({ invoice, expected: 2370000, action: "view", code: "" }, db(), "user")
    ).practice;
    expect(code).toMatch(/^\d{6}$/);
    await deliver(db(true, "delivery"), "driver", ticket, code, {
      latitude: 13,
      longitude: 80,
      accuracy: 5,
      at: Date.now(),
    });
    fireEvent.click(screen.getByText("hybrid.retry"));
    await click("release");
    await screen.findByText("demo.released", {}, { timeout: 30000 });
    const paid = await wallet(vendor, row.vendor_id);
    expect(paid.earned).toBe(2370000);
    expect(paid.orders[0]?.state).toBe("released");
    expect(screen.getAllByText("₹23,700.00")[1]).toBeInTheDocument();
    expect(screen.getAllByText(/^0x[a-f0-9]{64}$/i)).toHaveLength(3);
  },
  120000,
);
