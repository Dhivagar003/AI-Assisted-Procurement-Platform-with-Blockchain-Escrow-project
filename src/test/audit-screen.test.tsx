import { it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuditReport } from "@/components/audit-report";
const fn = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/insights.functions", () => ({ auditReportFn: fn }));
vi.mock("@/lib/local/auth", () => ({ getUser: () => ({ id: "local", role: "auditor" }) }));
vi.mock("@/lib/i18n", () => ({ useT: () => ({ t: (k: string) => k }) }));
vi.mock("@/services/security-service", () => ({
  verifyAuditChain: async () => ({ status: "success", data: { ok: true, count: 40 } }),
}));
vi.mock("@/components/security/security-centre", () => ({ download: vi.fn() }));
it("shows local integrity warnings, verified counts and tracking filters", async () => {
  const query = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  fn.mockResolvedValue({
    total: 1,
    local: true,
    localError: true,
    actions: [],
    roles: [],
    alerts: 0,
    rows: [
      {
        seq: 1,
        actor: "acct-masked",
        invoice: "abc123456",
        tracking: "SV-99",
        source: "Cloud",
        action: "Offer accepted",
        role: "delivery",
        at: "2026-01-01T00:00:00Z",
      },
    ],
  });
  const { unmount } = render(
    <QueryClientProvider client={query}>
      <AuditReport />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Offer accepted")).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("audit.localError");
  expect(screen.getByText("audit.pdf")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("audit.search"), { target: { value: "SV-99" } });
  await waitFor(() =>
    expect(fn).toHaveBeenCalledWith({ data: expect.objectContaining({ q: "SV-99", page: 0 }) }),
  );
  fireEvent.click(screen.getByText("audit.verify"));
  expect(await screen.findByRole("status")).toHaveTextContent("40");
  unmount();
  query.clear();
});
