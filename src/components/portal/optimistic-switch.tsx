import { useEffect, useState, type ComponentProps } from 'react';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

/**
 * Switch that flips instantly on tap and shows a pending state until the save settles.
 * If the save fails, it falls back to the stored value.
 */
export function OptimisticSwitch({ checked, onCheckedChange, className, ...rest }: Omit<ComponentProps<typeof Switch>, 'onCheckedChange' | 'checked'> & { checked: boolean; onCheckedChange: (v: boolean) => unknown }) {
  const [pending, setPending] = useState<boolean | null>(null);
  useEffect(() => { setPending(null); }, [checked]);
  return <Switch {...rest} checked={pending ?? checked} aria-busy={pending !== null || undefined} data-pending={pending !== null || undefined}
    className={cn(pending !== null && 'opacity-70', className)}
    onCheckedChange={async v => { setPending(v); try { await onCheckedChange(v); } finally { setPending(null); } }} />;
}
