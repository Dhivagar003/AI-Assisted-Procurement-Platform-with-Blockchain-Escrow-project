import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { PrivateFileDrop, PrivateImage } from '@/components/storage/private-file';

type Evidence = { id: string; path: string; note: string; created_at: string; uploaded_by: string };

/** Damage evidence for a held or disputed payment, kept in the private `disputes` bucket. */
export function DisputeEvidence({ invoiceId, canAdd }: { invoiceId: string; canAdd: boolean }) {
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const { data: rows = [] } = useQuery({
    queryKey: ['dispute-evidence', invoiceId],
    queryFn: async () => {
      const { data, error } = await supabase.from('dispute_evidence').select('id, path, note, created_at, uploaded_by').eq('invoice_id', invoiceId).order('created_at');
      if (error) throw new Error(error.message);
      return (data ?? []) as Evidence[];
    },
  });
  if (!canAdd && rows.length === 0) return null;
  const save = async (path: string) => {
    const { error } = await supabase.rpc('add_dispute_evidence', { p_invoice: invoiceId, p_path: path, p_note: note });
    if (error) { toast.error(error.message.replace(/^.*ERROR:\s*/i, '')); return; }
    setNote('');
    toast.success('Evidence added. Only the people on this order, support and auditors can open it.');
    await qc.invalidateQueries({ queryKey: ['dispute-evidence', invoiceId] });
  };
  return <div className="mt-3 space-y-2 border-t border-border pt-3">
    <p className="flex items-center gap-1.5 text-xs font-semibold"><Camera className="h-3.5 w-3.5" />Evidence ({rows.length}/10)</p>
    {rows.length > 0 && <ul className="grid grid-cols-3 gap-2">{rows.map(r => <li key={r.id}>
      <PrivateImage bucket="disputes" path={r.path} alt={r.note || 'Dispute evidence'} className="h-20 w-full rounded-md" width={160} height={80} />
      {r.note && <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">{r.note}</p>}
    </li>)}</ul>}
    {canAdd && rows.length < 10 && <div className="grid gap-2 sm:grid-cols-[1fr_12rem]">
      <input className="input-premium py-2 text-sm" maxLength={500} placeholder="What does this photo show? (optional)" value={note} onChange={e => setNote(e.target.value)} />
      <PrivateFileDrop compact bucket="disputes" folder={invoiceId} label="Add photo or PDF" accept="image/*,application/pdf" onChange={save} />
    </div>}
  </div>;
}
