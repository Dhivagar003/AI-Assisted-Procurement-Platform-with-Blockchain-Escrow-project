import { expect, it, vi, afterEach } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { CaptureProof } from "@/components/payment/handover";
import QRCode from "qrcode";
import jsQR from "jsqr";

afterEach(cleanup);
it("decodes the QR format used by the two handovers", () => {
  const value = "SV1-0123456789abcdef-" + "ad".repeat(20);
  const grid = QRCode.create(value).modules;
  const width = (grid.size + 8) * 6;
  const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
  for (let y = 0; y < width; y++)
    for (let x = 0; x < width; x++) {
      const a = Math.floor(y / 6) - 4,
        b = Math.floor(x / 6) - 4;
      if (a >= 0 && b >= 0 && a < grid.size && b < grid.size && grid.get(a, b)) {
        const start = 4 * (y * width + x);
        pixels.fill(0, start, start + 3);
      }
    }
  expect(jsQR(pixels, width, width)?.data).toBe(value);
});
it("requires a separate QR and goods photo for each stage", () => {
  for (const pickup of [true, false]) {
    const view = render(<CaptureProof ticket="test" pickup={pickup} refresh={vi.fn()} />);
    const button = screen.getByRole("button");
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Photograph or upload/), {
      target: { files: [new File([], "qr.png")] },
    });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/photo of the goods/), {
      target: { files: [new File([], "goods.jpg")] },
    });
    expect(button).toBeEnabled();
    view.unmount();
  }
});
