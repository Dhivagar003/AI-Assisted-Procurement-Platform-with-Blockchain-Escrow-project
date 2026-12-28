import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { cn } from '@/lib/utils';

/**
 * One-time code entry: large separate boxes, numeric keyboard, SMS autofill
 * (autocomplete="one-time-code"), auto-advance and paste of the whole code.
 */
export function CodeInput({ length, value, onChange, onComplete, label, disabled, autoFocus, size = 'lg', className }: {
  length: number; value: string; onChange: (v: string) => void; onComplete?: (v: string) => void; label: string;
  disabled?: boolean; autoFocus?: boolean; size?: 'md' | 'lg'; className?: string;
}) {
  const optional = { ...(onComplete ? { onComplete } : {}), ...(disabled !== undefined ? { disabled } : {}), ...(autoFocus !== undefined ? { autoFocus } : {}) };
  return <InputOTP maxLength={length} value={value} onChange={v => onChange(v.replace(/\D/g, ''))} pattern="^[0-9]*$" {...optional}
    inputMode="numeric" autoComplete="one-time-code" aria-label={label} containerClassName={cn('justify-center', className)}>
    <InputOTPGroup className="gap-2">
      {Array.from({ length }, (_, i) => <InputOTPSlot key={i} index={i}
        className={cn('rounded-lg border-l font-mono font-bold first:rounded-l-lg last:rounded-r-lg', size === 'lg' ? 'h-14 w-12 text-2xl' : 'h-12 w-10 text-xl')} />)}
    </InputOTPGroup>
  </InputOTP>;
}
