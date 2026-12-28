import { useState } from 'react';
import { X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

/** Small photo thumbnails. Tap or Enter to enlarge; optional remove button on each. */
export function PhotoThumbs({ photos, alt, size = 56, onRemove, className }: { photos: string[]; alt: string; size?: number; onRemove?: (index: number) => void; className?: string }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!photos.length) return null;
  return <>
    <ul className={cn('flex flex-wrap gap-2', className)} aria-label={`Photos of ${alt}`}>
      {photos.map((src, i) => <li key={i} className="relative">
        <button type="button" onClick={() => setOpen(i)} aria-label={`Enlarge photo ${i + 1} of ${alt}`} className="block overflow-hidden rounded-md border border-border bg-muted" style={{ width: size, height: size }}>
          <img src={src} alt={`${alt}, photo ${i + 1}`} width={size} height={size} loading="lazy" decoding="async" className="h-full w-full object-cover" />
        </button>
        {onRemove && <button type="button" onClick={() => onRemove(i)} aria-label={`Remove photo ${i + 1}`} className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-sm hover:bg-destructive hover:text-destructive-foreground"><X className="h-3.5 w-3.5" /></button>}
      </li>)}
    </ul>
    <Dialog open={open !== null} onOpenChange={o => { if (!o) setOpen(null); }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogTitle>{alt}</DialogTitle>
        <DialogDescription>Photo {(open ?? 0) + 1} of {photos.length}</DialogDescription>
        {open !== null && photos[open] && <img src={photos[open]} alt={`${alt}, photo ${open + 1}`} className="max-h-[70dvh] w-full rounded-lg object-contain" />}
      </DialogContent>
    </Dialog>
  </>;
}
