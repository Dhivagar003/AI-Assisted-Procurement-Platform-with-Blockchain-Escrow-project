import { useState, type ReactNode } from 'react';
import { Check, Pencil, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { recordAiDecision, type AiDecision, type AiFeature } from '@/services/llm-service';

/**
 * Human approval gate: the AI never acts alone. Each decision is recorded on the AI activity page and audit log.
 * Pass `children` to show an editable suggestion inside the gate (buttons move below it).
 */
export function AiApprovalGate({
  feature, summary, detail, onApprove, onEdit, onReject, disabled, approveDisabled, children, badge,
  label = 'Draft by AI, needs your approval', approveLabel = 'Approve', rejectLabel = 'Reject', approveDecision = 'approved', quiet = false,
}: {
  feature: AiFeature; summary: string; detail?: string | undefined; onApprove?: () => void; onEdit?: () => void; onReject?: () => void; disabled?: boolean;
  /** Blocks only the approve button (e.g. until highlighted fields are checked). */
  approveDisabled?: boolean;
  children?: ReactNode; badge?: ReactNode; label?: string; approveLabel?: string; rejectLabel?: string;
  /** Record "edited" instead of "approved" when the person changed the suggestion before approving. */
  approveDecision?: Extract<AiDecision, 'approved' | 'edited'>;
  /** Skip the gate's own toasts when the screen shows its own. */
  quiet?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const decide = async (decision: AiDecision, cb?: () => void) => {
    setBusy(true);
    try {
      await recordAiDecision({ feature, summary, decision, ...(detail ? { detail } : {}) });
      cb?.();
      if (!quiet) toast.success(decision === 'approved' ? 'Approved.' : decision === 'edited' ? 'Edit the draft below.' : 'Suggestion rejected.');
    }
    catch { toast.error('Could not record your decision. Try again.'); }
    finally { setBusy(false); }
  };
  const approve = <Button size="sm" disabled={busy || disabled || approveDisabled} onClick={() => void decide(approveDecision, onApprove)}><Check />{approveLabel}</Button>;
  const edit = onEdit && <Button size="sm" variant="outline" disabled={busy || disabled} onClick={() => void decide('edited', onEdit)}><Pencil />Edit</Button>;
  const reject = <Button size="sm" variant="ghost" disabled={busy || disabled} onClick={() => void decide('rejected', onReject)}><X />{rejectLabel}</Button>;
  const title = <span className="mr-auto inline-flex items-center gap-1 text-xs font-semibold"><Sparkles className="h-3.5 w-3.5 text-primary" />{label}</span>;

  if (!children) return <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 p-2">
    {title}{approve}{edit}{reject}
  </div>;
  return <section aria-label={label} className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-3">
    <div className="flex flex-wrap items-center gap-2">{title}{badge}</div>
    {children}
    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-primary/20 pt-3">{reject}{edit}{approve}</div>
  </section>;
}
