import type { ReactNode } from 'react';
import { Lightbulb, PencilRuler } from 'lucide-react';
import type { RequestItem } from '@/lib/types';
import { PhotoThumbs } from './photo-thumbs';

export function CustomChip({ label = 'Custom item' }: { label?: string }) {
  return <span className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold text-primary"><PencilRuler className="h-3 w-3" aria-hidden />{label}</span>;
}
export function OpenToSuggestionsChip() {
  return <span className="inline-flex items-center gap-1 rounded-md border border-warning/40 bg-warning/10 px-1.5 py-0.5 text-[11px] font-semibold text-foreground"><Lightbulb className="h-3 w-3 text-warning" aria-hidden />Open to suggestions</span>;
}

/** One requested item: name, quantity, specs and — for custom items — the chip, photos and note. Older items without the new fields render as before. */
export function RequestItemDetails({ item, aside, actions, thumbSize = 48 }: { item: RequestItem; aside?: ReactNode; actions?: ReactNode; thumbSize?: number }) {
  return <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-2">
    <div className="min-w-0 flex-1 space-y-1.5">
      <p className="flex flex-wrap items-center gap-1.5"><span className="font-medium">{item.name}</span>{item.is_custom && <CustomChip />}{item.open_to_suggestions && <OpenToSuggestionsChip />}
        <span className="text-muted-foreground">· {item.quantity} {item.unit}{!item.is_custom && item.specs ? ` · ${item.specs}` : ''}</span></p>
      {item.is_custom && <p className="text-xs text-muted-foreground">{item.custom_category ? `New category: ${item.custom_category}` : item.category}{item.specs ? ` · ${item.specs}` : ''}</p>}
      {item.note && <p className="text-xs text-muted-foreground">Note: {item.note}</p>}
      {item.photos?.length ? <PhotoThumbs photos={item.photos} alt={item.name} size={thumbSize} /> : null}
      {actions}
    </div>
    {aside}
  </div>;
}
