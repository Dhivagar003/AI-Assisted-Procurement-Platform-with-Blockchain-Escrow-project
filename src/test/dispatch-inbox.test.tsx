import { it, expect, vi, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { DispatchPanel, useDispatchInbox } from "@/components/payment/dispatch-panel";
const api = vi.hoisted(() => ({ testJobsFn: vi.fn(), testDeliverFn: vi.fn() }));
vi.mock("@/lib/api/payment.functions", () => api);
vi.mock("@/lib/i18n", () => ({ useT: () => ({ t: (x: string) => x }) }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function Inbox() {
  const [section, go] = useState("jobs");
  const inbox = useDispatchInbox("rider", true);
  return <DispatchPanel inbox={inbox} section={section} go={go} />;
}
it("offers a vendor shipment, accepts and confirms both stages without typing a job ID", async () => {
  const ticket = "a123456789012345";
  let stage = "offered";
  api.testJobsFn.mockImplementation(async ({ data }) => {
    if (data.change?.action === "accept") stage = "accepted";
    if (data.change?.action === "pickup") stage = "transit";
    return stage === "done"
      ? []
      : [
          {
            ticket,
            reference: "INV001",
            vendor: "Workshop",
            items: "Rolling Mill × 2",
            stage,
            fee: 32,
            expires: Date.now() + 900000,
            pickup: "Shop",
            destination: "Factory",
          },
        ];
  });
  api.testDeliverFn.mockImplementation(async () => {
    stage = "done";
    return { hash: "receipt" };
  });
  vi.stubGlobal("navigator", {
    geolocation: {
      getCurrentPosition: (ok: (result: unknown) => void) =>
        ok({ coords: { latitude: 13, longitude: 80, accuracy: 4 }, timestamp: Date.now() }),
    },
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Inbox />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Rolling Mill × 2")).toBeInTheDocument();
  expect(screen.queryByText(ticket)).toBeNull();
  expect(screen.queryByText(/Factory/)).toBeNull();
  fireEvent.click(screen.getByText("job.accept"));
  await screen.findByText(/Factory/);
  fireEvent.change(screen.getByLabelText("job.askVendor"), { target: { value: "145289" } });
  fireEvent.click(screen.getByText("job.collect"));
  fireEvent.change(await screen.findByLabelText("job.askManager"), { target: { value: "034578" } });
  fireEvent.click(screen.getByText("demo.confirm"));
  await waitFor(() =>
    expect(api.testDeliverFn).toHaveBeenCalledWith({
      data: expect.objectContaining({
        ticket,
        code: "034578",
        preview: false,
      }),
    }),
  );
  await waitFor(() => expect(screen.queryByText("Rolling Mill × 2")).toBeNull());
});

it.each(["accuracy", "denied", "stale", "far", "pass", "wrong", "locked", "node"])(
  "reports %s on the assigned card",
  async (issue) => {
    vi.clearAllMocks();
    let claimed = false;
    api.testJobsFn.mockImplementation(async ({ data }) => {
      if (data.change) claimed = true;
      return [
        {
          ticket: "0123456789abcdef",
          reference: "F12345",
          items: "Pump",
          fee: 0,
          stage: claimed ? "transit" : "offered",
          expires: Date.now() + 900000,
        },
      ];
    });
    const submit = ["wrong", "locked", "node"].includes(issue);
    api.testDeliverFn.mockResolvedValue(
      ["accuracy", "far", "pass"].includes(issue) ? { ok: true, distance: issue === "far" ? 50000 : 0, hash: "" } : { ok: false, issue, value: 4 },
    );
    vi.stubGlobal("navigator", {
      geolocation: {
        getCurrentPosition: (ok: (pos: unknown) => void, fail: (err: unknown) => void) =>
          issue === "denied"
            ? fail({ code: 1 })
            : ok({
                timestamp: Date.now() - (issue === "stale" ? 62000 : 0),
                coords: {
                  latitude: 13,
                  longitude: 80,
                  accuracy: issue === "accuracy" ? 100000 : 10,
                },
              }),
      },
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <Inbox />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByText("job.accept"));
    const field = await screen.findByLabelText("job.askManager");
    if (submit) fireEvent.change(field, { target: { value: "012345" } });
    fireEvent.click(screen.getByText(submit ? "demo.confirm" : "check.button"));
    expect(await screen.findByText("check." + (["accuracy", "far"].includes(issue) ? "pass" : issue))).toBeInTheDocument();
    if (["denied", "stale"].includes(issue))
      expect(api.testDeliverFn).not.toHaveBeenCalled();
    else if (!submit) expect(api.testDeliverFn.mock.calls[0]![0].data.code).toBeUndefined();
  },
);

it("receives a broadcast without a location or response deadline", async () => {
  vi.clearAllMocks();
  api.testJobsFn.mockResolvedValue([{ticket:"0123456789abcdef",reference:"BROAD1",items:"Open shipment",stage:"offered",expires:0}]);
  const fix = { latitude: 13, longitude: 80, accuracy: 50000 };
  const at = Date.now();
  const sensor = vi.fn((ok: (pos: unknown) => void) => ok({ coords: fix, timestamp: at }));
  vi.stubGlobal("navigator", { geolocation: { getCurrentPosition: sensor } });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Inbox />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(api.testJobsFn).toHaveBeenCalled());
  expect(sensor).not.toHaveBeenCalled();
  expect(await screen.findByText("Open shipment")).toBeInTheDocument();
  expect(screen.queryByText("rank.share")).toBeNull();
  expect(screen.queryByText(/rank.respond|rank.first/)).toBeNull();
  expect(screen.getByText("job.accept")).toBeEnabled();
  expect(screen.getByText("job.reject")).toBeEnabled();
  expect(api.testJobsFn).toHaveBeenCalledWith({data:{}});
  expect(sensor).not.toHaveBeenCalled();
});

it("keeps live tracking running and accepts the manager OTP even when GPS access is denied", async () => {
  vi.clearAllMocks();
  let claimed = false, done = false;
  api.testJobsFn.mockImplementation(async ({ data }) => {
    if (data.change?.action === "accept") claimed = true;
    return done ? [] : [{
      ticket: "0123456789abcdef", reference: "TRACK1", items: "Mill",
      stage: claimed ? "transit" : "offered", expires: Date.now() + 900000,
    }];
  });
  api.testDeliverFn.mockImplementation(async () => { done = true; return { ok: true, hash: "paid" }; });
  const sensor = vi.fn((_ok, fail) => fail({ code: 1 }));
  const watch = vi.fn(ok => {
    ok({ coords: { latitude: 13.5, longitude: 80.2, accuracy: 50000 }, timestamp: Date.now() });
    return 17;
  });
  const clear = vi.fn();
  vi.stubGlobal("navigator", { geolocation: { getCurrentPosition: sensor, watchPosition: watch, clearWatch: clear } });
  render(<QueryClientProvider client={new QueryClient()}><Inbox /></QueryClientProvider>);
  fireEvent.click(await screen.findByText("job.accept"));
  fireEvent.click(await screen.findByText("job.track"));
  await waitFor(() => expect(api.testJobsFn).toHaveBeenCalledWith({ data: { change: {
    ticket: "0123456789abcdef", action: "position", latitude: 13.5, longitude: 80.2
  } } }));
  fireEvent.click(screen.getByText("rider.stop"));
  expect(clear).toHaveBeenCalledWith(17);
  fireEvent.click(screen.getByText("check.button"));
  await screen.findByText("check.denied");
  expect(sensor).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText("job.askManager"), { target: { value: "012345" } });
  fireEvent.click(screen.getByText("demo.confirm"));
  await waitFor(() => expect(api.testDeliverFn).toHaveBeenCalledWith({ data: {
    ticket: "0123456789abcdef", code: "012345", preview: false,
  } }));
  expect(sensor).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.queryByText("Mill")).toBeNull());
});
