import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * List + detail layout driven by the space it sits in (container query), not the screen:
 * wide enough (tablet and up) shows both side by side; narrow (phone) shows the list, or the
 * detail with a Back button when something is selected.
 */
export function MasterDetail({ list, detail, hasSelection, onBack, backLabel = 'Back to list', listLabel, className = '' }: {
  list: ReactNode; detail: ReactNode; hasSelection: boolean; onBack: () => void; backLabel?: string; listLabel?: string; className?: string;
}) {
  return <div className={`@container/md ${className}`}>
    <div className="grid gap-5 @xl/md:grid-cols-[minmax(13rem,15rem)_minmax(0,1fr)] @4xl/md:grid-cols-[18rem_minmax(0,1fr)] @xl/md:gap-6">
      <section aria-label={listLabel} className={`min-w-0 ${hasSelection ? 'hidden @xl/md:block' : ''} @xl/md:sticky @xl/md:top-[calc(var(--shell-header-h)+var(--safe-top)+1rem)] @xl/md:max-h-[calc(100dvh-var(--shell-header-h)-var(--safe-top)-2rem)] @xl/md:self-start @xl/md:overflow-y-auto @xl/md:overscroll-contain @xl/md:pr-1`}>{list}</section>
      <div className={`min-w-0 ${hasSelection ? '' : 'hidden @xl/md:block'}`}>
        {hasSelection && <Button variant="ghost" className="mb-3 -ml-2 @xl/md:hidden" onClick={onBack}><ArrowLeft />{backLabel}</Button>}
        {detail}
      </div>
    </div>
  </div>;
}
