// Photo helpers for custom items: checks, in-browser resize/compress and simple colour sampling.
export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_SIDE = 1280;

/** Returns a friendly error, or null when the file can be used. Pure, so it is tested. */
export function checkImageFile(file: { name: string; type: string; size: number }): string | null {
  if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(file.type)) return `${file.name || 'This file'} isn't a JPG, PNG or WebP photo.`;
  if (file.size > MAX_IMAGE_BYTES) return `${file.name || 'This photo'} is larger than 5 MB. Choose a smaller photo.`;
  if (file.size === 0) return `${file.name || 'This photo'} is empty.`;
  return null;
}

/** Longest side scaled down to `max`, keeping the aspect ratio. Pure. */
export function fitWithin(w: number, h: number, max = MAX_IMAGE_SIDE) {
  if (w <= max && h <= max) return { width: w, height: h };
  const k = max / Math.max(w, h);
  return { width: Math.round(w * k), height: Math.round(h * k) };
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('unreadable'));
    img.src = src;
  });
}
const readAsDataUrl = (file: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(new Error('unreadable'));
  r.readAsDataURL(file);
});

/** Resize to max 1280 px and re-encode as JPEG so photos stay small in browser storage. */
export async function compressImage(file: File, max = MAX_IMAGE_SIDE, quality = 0.72): Promise<string> {
  const src = await readAsDataUrl(file);
  const img = await loadImage(src);
  if (!img.naturalWidth || !img.naturalHeight) throw new Error('unreadable');
  const { width, height } = fitWithin(img.naturalWidth, img.naturalHeight, max);
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return src;
  ctx.fillStyle = '#ffffff'; // transparent PNGs get a white background in JPEG
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const out = canvas.toDataURL('image/jpeg', quality);
  return out.startsWith('data:image/') ? out : src;
}

/** Average colour of the middle of the photo (where the item usually is), or null. */
export async function averageColour(dataUrl: string): Promise<[number, number, number] | null> {
  if (typeof document === 'undefined') return null;
  try {
    const img = await loadImage(dataUrl);
    const canvas = document.createElement('canvas');
    canvas.width = 16; canvas.height = 16;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    const w = img.naturalWidth, h = img.naturalHeight;
    ctx.drawImage(img, w * 0.25, h * 0.25, w * 0.5, h * 0.5, 0, 0, 16, 16);
    const d = ctx.getImageData(0, 0, 16, 16).data;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]!; g += d[i + 1]!; b += d[i + 2]!; }
    const n = d.length / 4;
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
  } catch { return null; }
}

/** Nearest everyday colour name and how saturated the colour is (0–1). Pure. */
export function colourName([r, g, b]: [number, number, number]): { name: string; saturation: number } {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 510;
  const sat = max === min ? 0 : (max - min) / (255 - Math.abs(max + min - 255));
  if (sat < 0.15) return { name: l > 0.85 ? 'White' : l < 0.18 ? 'Black' : l > 0.6 ? 'Silver' : 'Grey', saturation: sat };
  let hue = 0;
  const d = max - min;
  if (max === r) hue = ((g - b) / d) % 6; else if (max === g) hue = (b - r) / d + 2; else hue = (r - g) / d + 4;
  hue = (hue * 60 + 360) % 360;
  const name = hue < 15 || hue >= 345 ? (l < 0.35 ? 'Maroon' : 'Red')
    : hue < 40 ? (l < 0.45 ? 'Brown' : 'Orange')
    : hue < 65 ? (sat > 0.45 && l < 0.6 ? 'Gold' : 'Yellow')
    : hue < 170 ? 'Green' : hue < 255 ? 'Blue' : hue < 290 ? 'Purple' : 'Pink';
  return { name, saturation: Math.min(1, sat) };
}
