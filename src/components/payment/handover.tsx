import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";

export function HandoverQR({ value, pickup }: { value: string; pickup: boolean }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let live = true;
    setSrc("");
    import("qrcode")
      .then((m) => m.toDataURL(value, { width: 224, margin: 4 }))
      .then((url) => {
        if (live) setSrc(url);
      })
      .catch(() => {
        if (live) setSrc("error");
      });
    return () => {
      live = false;
    };
  }, [value]);
  return (
    <figure>
      <figcaption>
        {pickup ? "Pickup" : "Delivery"} QR · Show only to the assigned partner at handover.
      </figcaption>
      {src === "error"
        ? "QR unavailable. Refresh to retry."
        : src && <img src={src} alt="Handover QR" />}
    </figure>
  );
}
async function readQR(file: File) {
  if (file.size > 10000000) throw Error();
  const bitmap = await createImageBitmap(file);
  const c = document.createElement("canvas"),
    scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  c.width = bitmap.width * scale;
  c.height = bitmap.height * scale;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0, c.width, c.height);
  bitmap.close();
  const decode = (await import("jsqr")).default;
  return decode(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height)?.data;
}
async function jpeg(file: File) {
  if (file.size > 10000000 || !file.type.startsWith("image/")) throw Error();
  const bitmap = await createImageBitmap(file);
  const c = document.createElement("canvas"),
    scale = Math.min(1, 760 / Math.max(bitmap.width, bitmap.height));
  c.width = bitmap.width * scale;
  c.height = bitmap.height * scale;
  c.getContext("2d")!.drawImage(bitmap, 0, 0, c.width, c.height);
  bitmap.close();
  const data = c.toDataURL("image/jpeg", 0.65);
  if (data.length > 350000) throw Error();
  return data;
}

export function CaptureProof({
  ticket,
  pickup,
  refresh,
}: {
  ticket: string;
  pickup: boolean;
  refresh: () => Promise<unknown>;
}) {
  const [qr, setQR] = useState<File>(),
    [photo, setPhoto] = useState<File>(),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  async function submit() {
    if (!qr || !photo) return;
    setBusy(true);
    setMessage("");
    try {
      const scan = await readQR(qr);
      if (!scan?.startsWith("SV1-" + ticket + "-"))
        return setMessage("Choose a clear image of the correct order QR.");
      if ((await readQR(photo))?.startsWith("SV1-"))
        return setMessage("Choose a separate photo of the goods.");
      const api = await import("@/lib/api/payment.functions");
      await api.testTripsFn({ data: { ticket, action: "proof", scan, photo: await jpeg(photo) } });
      await refresh();
    } catch {
      setMessage("Check the current QR and use a new, smaller photo of the goods. Then retry.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset disabled={busy} className="grid gap-3 rounded-lg border p-3">
      <legend>{pickup ? "Pickup" : "Delivery"} proof</legend>
      <label>
        1. Photograph or upload the {pickup ? "vendor" : "manager"} QR from Tracking
        <input
          className="block max-w-full"
          type="file"
          accept="image/*"
          onChange={(e) => setQR(e.target.files?.[0])}
        />
      </label>
      <label>
        2. Add a photo of the goods
        <input
          className="block max-w-full"
          type="file"
          accept="image/*"
          onChange={(e) => setPhoto(e.target.files?.[0])}
        />
      </label>
      <Button disabled={busy || !qr || !photo} onClick={() => void submit()}>
        {busy ? "Checking…" : "Verify QR and save photo"}
      </Button>
      {message && <p role="alert">{message}</p>}
    </fieldset>
  );
}
