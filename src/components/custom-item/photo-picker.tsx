import { useId, useState, type DragEvent } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { ImageSourceButtons } from '@/components/media/image-source';
import { ACCEPTED_IMAGE_TYPES, checkImageFile, compressImage } from '@/lib/image-tools';
import { MAX_PHOTOS } from '@/lib/custom-item';
import { PhotoThumbs } from './photo-thumbs';

/** Drag-and-drop + "Upload" + "Camera". Photos are checked, resized to 1280 px and kept as data URLs. */
export function PhotoPicker({ photos, names, onChange, alt, label = 'Photos', max = MAX_PHOTOS, large = false }: {
  photos: string[]; names: string[]; onChange: (photos: string[], names: string[]) => void; alt: string; label?: string; max?: number; large?: boolean;
}) {
  const id = useId();
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const room = max - photos.length;

  async function add(files: File[]) {
    const errs: string[] = [];
    if (files.length > room) errs.push(room <= 0 ? `You can attach up to ${max} photos. Remove one first.` : `Only ${room} more photo${room === 1 ? '' : 's'} can be added.`);
    const take = files.slice(0, Math.max(0, room));
    setBusy(true);
    const nextP = [...photos], nextN = [...names];
    for (const f of take) {
      const bad = checkImageFile(f);
      if (bad) { errs.push(bad); continue; }
      try { nextP.push(await compressImage(f)); nextN.push(f.name); }
      catch { errs.push(`We couldn't read ${f.name}. Try another photo.`); }
    }
    setBusy(false); setErrors(errs);
    if (nextP.length !== photos.length) onChange(nextP, nextN);
  }
  const onDrop = (e: DragEvent) => { e.preventDefault(); setOver(false); void add([...e.dataTransfer.files]); };
  const accept = ACCEPTED_IMAGE_TYPES.join(',');

  return <div className="space-y-2">
    <div role="group" aria-labelledby={`${id}-l`} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}
      className={`rounded-lg border-2 border-dashed p-4 text-center transition-colors ${over ? 'border-primary bg-primary/5' : 'border-border'} ${large ? 'py-8' : ''}`}>
      <p id={`${id}-l`} className="text-sm font-medium">{label} <span className="font-normal text-muted-foreground">({photos.length}/{max})</span></p>
      <p className="mt-1 hidden text-xs text-muted-foreground [@media(hover:hover)_and_(pointer:fine)]:block"><Upload className="mr-1 inline h-3.5 w-3.5" aria-hidden />Drag photos here, or</p>
      <p className="mt-1 text-xs text-muted-foreground">JPG, PNG or WebP, up to 5 MB each.</p>
      <ImageSourceButtons className="mt-3" size="default" multiple accept={accept} disabled={busy || room <= 0} onFiles={files => void add(files)} />
    </div>
    <div aria-live="polite" className="text-sm">
      {busy && <p className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Preparing photo…</p>}
      {errors.map(e => <p key={e} role="alert" className="text-destructive">{e}</p>)}
    </div>
    <PhotoThumbs photos={photos} alt={alt || 'Custom item'} size={large ? 80 : 64} onRemove={i => onChange(photos.filter((_, k) => k !== i), names.filter((_, k) => k !== i))} />
  </div>;
}
