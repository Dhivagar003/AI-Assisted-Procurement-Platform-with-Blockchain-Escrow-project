import { checkUpload, IMAGE_ACCEPT } from '@/lib/validation';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Upload, ZoomIn } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { ImageSourceButtons } from '@/components/media/image-source';

/** Pick an image, preview the crop (drag to move, slider to zoom) and save it as a small data URL. */
export function ImagePicker({ value, onChange, aspect = 1, round = false, label, outWidth = 320, className = '' }: {
  value?: string | undefined; onChange: (url: string) => void; aspect?: number; round?: boolean; label: string; outWidth?: number; className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [error, setError] = useState('');
  async function pick(file?: File) {
    if (!file) return;
    const c = await checkUpload(file, ['image/jpeg', 'image/png', 'image/webp']);
    if (!c.ok) { setError(c.message); return; }
    setError('');
    const r = new FileReader();
    r.onload = () => setSrc(String(r.result));
    r.readAsDataURL(file);
  }
  return <div className={className}>
    <button type="button" onClick={() => input.current?.click()} aria-label={label}
      className={`group relative flex w-full items-center justify-center overflow-hidden border border-dashed border-border bg-muted/40 text-sm text-muted-foreground transition hover:border-primary ${round ? 'rounded-full' : 'rounded-xl'}`} style={{ aspectRatio: String(aspect) }}>
      {value ? <img src={value} alt={label} loading="lazy" decoding="async" width={240} height={240} className="absolute inset-0 h-full w-full object-cover" /> : <span className="flex flex-col items-center gap-1 p-2 text-center"><Upload className="h-5 w-5" />{label}</span>}
      {value && <span className="absolute inset-x-0 bottom-0 bg-background/80 py-1 text-center text-[11px] font-semibold text-foreground reveal-on-hover opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100 group-focus-within:opacity-100">Change</span>}
      <input ref={input} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={e => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
    </button>
    <ImageSourceButtons className="mt-2" facing={round ? 'user' : 'environment'} onFiles={files => void pick(files[0])} />
    {error && <p role="alert" className="mt-1 text-xs font-medium text-destructive">{error}</p>}
    <CropDialog src={src} aspect={aspect} round={round} outWidth={outWidth} onClose={() => setSrc(null)} onSave={url => { onChange(url); setSrc(null); }} />
  </div>;
}

function CropDialog({ src, aspect, round, outWidth, onClose, onSave }: { src: string | null; aspect: number; round: boolean; outWidth: number; onClose: () => void; onSave: (url: string) => void }) {
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const W = 288, H = Math.round(W / aspect);
  useEffect(() => {
    setZoom(1); setPos({ x: 0, y: 0 }); setImg(null);
    if (!src) return;
    const i = new Image(); i.onload = () => setImg(i); i.src = src;
  }, [src]);
  const base = img ? Math.max(W / img.width, H / img.height) : 1;
  const scale = base * zoom;
  const dw = img ? img.width * scale : 0, dh = img ? img.height * scale : 0;
  const clamp = (p: { x: number; y: number }) => ({ x: Math.min(0, Math.max(W - dw, p.x)), y: Math.min(0, Math.max(H - dh, p.y)) });
  const offset = clamp({ x: (W - dw) / 2 + pos.x, y: (H - dh) / 2 + pos.y });
  const down = (e: PointerEvent) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y }; };
  const move = (e: PointerEvent) => { if (drag.current) setPos({ x: drag.current.px + e.clientX - drag.current.x, y: drag.current.py + e.clientY - drag.current.y }); };
  function save() {
    if (!img) return;
    const c = document.createElement('canvas'); const k = outWidth / W;
    c.width = outWidth; c.height = Math.round(H * k);
    c.getContext('2d')?.drawImage(img, offset.x * k, offset.y * k, dw * k, dh * k);
    onSave(c.toDataURL('image/jpeg', 0.85));
  }
  return <Dialog open={!!src} onOpenChange={o => { if (!o) onClose(); }}>
    <DialogContent className="sm:max-w-sm">
      <DialogTitle>Crop image</DialogTitle><DialogDescription>Drag to position. Use the slider to zoom.</DialogDescription>
      <div tabIndex={0} role="group" aria-label="Crop area. Drag, or use the arrow keys, to move the picture." data-no-press className="mx-auto max-w-full touch-none select-none overflow-hidden bg-muted" style={{ width: W, height: H, borderRadius: round ? 9999 : 12, cursor: 'grab' }} onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
        onKeyDown={e => { const d = e.shiftKey ? 24 : 8; const m: Record<string, [number, number]> = { ArrowLeft: [d, 0], ArrowRight: [-d, 0], ArrowUp: [0, d], ArrowDown: [0, -d] }; const v = m[e.key]; if (v) { e.preventDefault(); setPos(p => ({ x: p.x + v[0], y: p.y + v[1] })); } }}>
        {img && <img src={src!} alt="Crop preview" draggable={false} style={{ position: 'relative', left: offset.x, top: offset.y, width: dw, height: dh, maxWidth: 'none' }} />}
      </div>
      <label className="flex items-center gap-3 text-sm"><ZoomIn className="h-4 w-4 text-muted-foreground" /><Slider min={1} max={3} step={0.01} value={[zoom]} onValueChange={v => setZoom(v[0] ?? 1)} aria-label="Zoom" /></label>
      <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save} disabled={!img}>Save</Button></div>
    </DialogContent>
  </Dialog>;
}
