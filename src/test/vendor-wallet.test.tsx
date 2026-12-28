import { it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  VendorTestOrders,
  TestInvoiceStatus,
  useVendorNotices,
} from "@/components/payment/test-orders";

const api = vi.hoisted(() => ({ testWalletFn: vi.fn(), testDispatchFn: vi.fn() }));
vi.mock("@/lib/api/payment.functions", () => api);
vi.mock("@/lib/i18n", () => ({ useT: () => ({ t: (key: string) => key }) }));

function Bell() {
  const notices = useVendorNotices("vendor");
  return <button onClick={() => notices.mark()}>Unread {notices.unread}</button>;
}

it("shows a vendor alert, marks it read and shows automatic routing after dispatch", async () => {
  localStorage.clear();
  const order = {
    invoice: "abcdef",
    active: true,
    state: "locked",
    amount: 2179782,
    item: "Blades",
    receipts: [{ hash: "0x123", block: 8, action: "deposit" }],
  };
  api.testWalletFn.mockImplementation(async () => ({
    earned: 0,
    address: "test",
    orders: [{ ...order }],
  }));
  api.testDispatchFn.mockImplementation(async () =>
    Object.assign(order, { state: "dispatched", ticket: "1234567890123456" }),
  );
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <Bell />
      <VendorTestOrders uid="vendor" expanded />
      <TestInvoiceStatus uid="vendor" invoice="abcdef" />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText("Unread 1"));
  expect(screen.getByText("Unread 0")).toBeTruthy();
  fireEvent.click(await screen.findByText("flow.dispatch"));
  expect(await screen.findByText("job.sent")).toBeTruthy();
  expect(api.testDispatchFn).toHaveBeenCalledWith({ data: { invoice: "abcdef" } });
  expect(await screen.findByText("flow.test · flow.dispatched")).toBeTruthy();
  expect(await screen.findByText("Unread 1")).toBeTruthy();
  view.unmount();
});
