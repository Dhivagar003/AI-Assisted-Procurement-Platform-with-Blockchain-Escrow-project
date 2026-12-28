import { test, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TripBoard } from "@/components/payment/trip-board";
import { formatPaise } from "@/lib/money";
const auth = vi.hoisted(() => ({ role: "delivery", id: "demo" }));
vi.mock("@/lib/local/auth", () => ({ getUser: () => auth }));
vi.mock("@/lib/i18n", () => ({ useT: () => ({ t: (key: string) => key }) }));
vi.mock("@/components/live-map", () => ({ LiveMap: () => null }));
vi.mock("@/lib/api/payment.functions", () => ({
  testTripsFn: async () =>
    ["released", "delivered", "released"].map((stage, i) => ({
      invoice: "abcdef" + i,
      ticket: String(i),
      stage,
      events: [
        { stage: "delivered", at: 100 },
        { stage, at: Date.now() },
      ],
      fee: 10000,
      paid: stage === "released",
      archived: i === 2,
      total: null,
      vendorNet: null,
      items: "Mill",
    })),
}));
function view() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <TripBoard section="history" />
    </QueryClientProvider>,
  );
}
test("partner balance excludes unreleased and archived fees", async () => {
  auth.role = "delivery";
  const v = view();
  const label = await screen.findByText("trip.balance");
  expect(label.parentElement?.textContent).toContain(formatPaise(10000));
  expect(screen.getAllByText(/INV-ABCDEF/)).toHaveLength(3);
  v.unmount();
});
test("manager can rate a completed trip and access a receipt", async () => {
  auth.role = "manager";
  const v = view();
  fireEvent.click((await screen.findAllByText(/INV-ABCDEF/))[0]!);
  expect(await screen.findByText("trip.receipt")).toBeTruthy();
  expect(screen.getByText("trip.rate")).toBeTruthy();
  expect(screen.queryByText("trip.balance")).toBeNull();
  v.unmount();
});
