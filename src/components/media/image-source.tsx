import { checkUpload, IMAGE_ACCEPT, type UploadCheck, type UploadKind } from '@/lib/validation';
import { toast } from 'sonner';
import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, ImagePlus, Loader2, RefreshCw, SwitchCamera } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useMediaQuery } from '@/hooks/use-media';

type CamState = 'starting' | 'live' | 'denied' | 'unavailable' | 'error';

/** Turn a captured data URL into a File so camera shots go through the same checks as uploads. */
export async function dataUrlToFile(dataUrl: string, name = `camera-${Date.now()}.jpg`): Promise<File> {
  const blob = await (await fetch(dataUrl)).blob();
  return new File([blob], name, { type: blob.type || 'image/jpeg' });
}

/** Live camera preview with capture. Shows clear states when the camera is blocked or missing. */
export function CameraDialog({ open, onClose, onCapture, facing = 'environment', title = 'Take a photo', onFallback }: {
  open: boolean; onClose: () => void; onCapture: (dataUrl: string) => void; facing?: 'environment' | 'user'; title?: string;
  /** Opens the device's own camera picker when the live preview is not possible. */
  onFallback?: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [state, setState] = useState<CamState>('starting');
  const [mode, setMode] = useState(facing);
  const [attempt, setAttempt] = useState(0);
  const stop = () => { stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; };

  useEffect(() => {
    if (!open) { stop(); return; }
    let cancelled = false;
    setState('starting');
    (async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) { setState('unavailable'); return; }
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: mode, width: { ideal: 1280 } }, audio: false });
        if (cancelled) { s.getTracks().forEach(t => t.stop()); return; }
        stream.current = s;
        if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => undefined); }
        setState('live');
      } catch (e) {
        const n = e instanceof DOMException ? e.name : '';
        setState(n === 'NotAllowedError' || n === 'SecurityError' ? 'denied' : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'unavailable' : 'error');
      }
    })();
    return () => { cancelled = true; stop(); };
  }, [open, mode, attempt]);

  function capture() {
    const v = video.current; if (!v || !v.videoWidth) return;
    const scale = Math.min(1, 1280 / v.videoWidth);
    const c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
    c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
    onCapture(c.toDataURL('image/jpeg', 0.85)); stop(); onClose();
  }

  return <Dialog open={open} onOpenChange={o => { if (!o) { stop(); onClose(); } }}>
    <DialogContent className="sm:max-w-lg">
      <DialogTitle className="flex items-center gap-2"><Camera className="h-5 w-5 text-primary" />{title}</DialogTitle>
      <DialogDescription>Point the camera at the item or document and press Capture.</DialogDescription>
      <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl border border-border bg-muted">
        <video ref={video} muted playsInline className={`absolute inset-0 h-full w-full object-cover ${state === 'live' ? '' : 'invisible'}`} />
        {state === 'starting' && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Starting camera…</p>}
        {state !== 'live' && state !== 'starting' && <div role="alert" className="max-w-xs space-y-2 p-4 text-center text-sm">
          <CameraOff className="mx-auto h-8 w-8 text-destructive" />
          <p className="font-semibold">{state === 'denied' ? 'Camera permission is blocked' : state === 'unavailable' ? 'No camera found on this device' : 'The camera could not start'}</p>
          <p className="text-muted-foreground">{state === 'denied' ? 'Allow camera access from the lock icon next to the web address, then try again. You can also upload a photo instead.' : 'You can upload a photo from your files instead.'}</p>
        </div>}
      </div>
      <div className="flex flex-wrap justify-between gap-2">
        <div className="flex gap-2">
          {state === 'live' && <Button type="button" variant="ghost" size="sm" onClick={() => setMode(m => m === 'user' ? 'environment' : 'user')}><SwitchCamera />Switch camera</Button>}
          {state !== 'live' && state !== 'starting' && <Button type="button" variant="ghost" size="sm" onClick={() => setAttempt(a => a + 1)}><RefreshCw />Try again</Button>}
          {state !== 'live' && state !== 'starting' && onFallback && <Button type="button" variant="outline" size="sm" onClick={() => { onClose(); onFallback(); }}><ImagePlus />Upload instead</Button>}
        </div>
        <div className="flex gap-2"><Button type="button" variant="outline" onClick={() => { stop(); onClose(); }}>Cancel</Button><Button type="button" onClick={capture} disabled={state !== 'live'}><Camera />Capture</Button></div>
      </div>
    </DialogContent>
  </Dialog>;
}

/**
 * The two ways to add a picture: Upload (files) and Camera.
 * Phones and tablets open the device camera directly; desktops get a live camera preview.
 */
export function ImageSourceButtons({ onFiles, multiple = false, accept = 'image/*', disabled, size = 'sm', uploadLabel = 'Upload', cameraLabel = 'Camera', facing = 'environment', className = '', stopPropagation = false }: {
  onFiles: (files: File[]) => void; multiple?: boolean; accept?: string; disabled?: boolean; size?: 'sm' | 'default';
  uploadLabel?: string; cameraLabel?: string; facing?: 'environment' | 'user'; className?: string; stopPropagation?: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null), camRef = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState('');
  const allowed: UploadKind[] = accept.includes('pdf') ? ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] : ['image/jpeg', 'image/png', 'image/webp'];
  /** Every file is checked (type, 5 MB limit, first bytes) before the screen sees it. */
  const safeFiles = async (files: File[]) => {
    const checks = await Promise.all(files.map(f => checkUpload(f, allowed)));
    const good = files.filter((_, i) => checks[i]!.ok);
    const bad = checks.find((c): c is Extract<UploadCheck, { ok: false }> => !c.ok);
    setUploadError(bad ? bad.message : '');
    if (bad) toast.error(bad.message);
    if (good.length) onFiles(good);
  };
  const coarse = useMediaQuery('(any-pointer: coarse)');
  const [camOpen, setCamOpen] = useState(false);
  const stop = (e: React.SyntheticEvent) => { if (stopPropagation) e.stopPropagation(); };
  return <div className={`flex flex-wrap items-center justify-center gap-2 ${className}`} onClick={stop}>
    <Button type="button" size={size} variant="outline" disabled={disabled} onClick={() => fileRef.current?.click()}><ImagePlus />{uploadLabel}</Button>
    <Button type="button" size={size} variant="outline" disabled={disabled} onClick={() => (coarse ? camRef.current?.click() : setCamOpen(true))}><Camera />{cameraLabel}</Button>
    <input ref={fileRef} type="file" accept={accept === 'image/*' ? IMAGE_ACCEPT : accept} multiple={multiple} hidden aria-label="Upload photo files" onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) void safeFiles(f); }} />
    <input ref={camRef} type="file" accept="image/*" capture={facing} hidden aria-label="Take a photo with the camera" onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) void safeFiles(f); }} />
    <CameraDialog open={camOpen} facing={facing} onClose={() => setCamOpen(false)} onFallback={() => fileRef.current?.click()}
      onCapture={url => { void dataUrlToFile(url).then(f => safeFiles([f])); }} />
    {uploadError && <p role="alert" className="basis-full text-center text-xs font-medium text-destructive">{uploadError}</p>}
  </div>;
}

/** Read a picked file as a data URL. */
export const readAsDataUrl = (file: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
