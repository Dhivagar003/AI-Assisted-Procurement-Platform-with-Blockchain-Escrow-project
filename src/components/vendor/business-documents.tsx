import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileCheck2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { PrivateFileDrop, PrivateImage } from '@/components/storage/private-file';
import { EncryptedNote } from '@/components/trust/encrypted-proof';
import { deletePrivateFile } from '@/lib/storage';
import { getUser } from '@/lib/local/auth';

type Kind = 'trade_license' | 'tax_certificate' | 'other';
type Doc = { id: string; kind: Kind; path: string; file_name: string; uploaded_at: string };
const KINDS: [Kind, string, string][] = [
  ['trade_license', 'Trade licence', 'Shop & establishment or municipal trade licence'],
  ['tax_certificate', 'GST / tax certificate', 'GST registration certificate (REG-06) or equivalent'],
  ['other', 'Other document', 'FSSAI licence, drug licence or any other permit'],
];

/** Vendor trade documents in the private `documents` bucket: visible only to the vendor and auditors. */
export function BusinessDocuments() {
  const me = getUser();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const { data: docs = [] } = useQuery({
    queryKey: ['vendor-documents', me?.id],
    enabled: !!me,
    queryFn: async () => {
      const { data, error } = await supabase.from('vendor_documents').select('id, kind, path, file_name, uploaded_at').eq('owner_id', me!.id).order('uploaded_at', { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []) as Doc[];
    },
  });
  if (!me) return null;
  const reload = () => qc.invalidateQueries({ queryKey: ['vendor-documents', me.id] });
  const add = async (kind: Kind, path: string) => {
    const { error } = await supabase.from('vendor_documents').insert({ kind, path, file_name: path.split('/').pop() ?? '' });
    if (error) { await deletePrivateFile('documents', path).catch(() => undefined); toast.error('Could not save the document.'); return; }
    toast.success('Document saved privately.'); await reload();
  };
  const remove = async (d: Doc) => {
    setBusy(d.id);
    try {
      const { error } = await supabase.from('vendor_documents').delete().eq('id', d.id);
      if (error) throw new Error(error.message);
      await deletePrivateFile('documents', d.path);
      await reload();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not remove it.'); }
    finally { setBusy(null); }
  };
  return <section className="rounded-xl border border-border bg-card p-5">
    <h2 className="flex items-center gap-2 font-semibold"><FileCheck2 className="h-4 w-4 text-primary" />Business documents</h2>
    <p className="mt-1 text-sm text-muted-foreground">Upload your trade licence and tax certificate. Buyers never see the files; Storeverse auditors can review them.</p>
    <div className="mt-4 grid gap-4 md:grid-cols-3">{KINDS.map(([kind, title, hint]) => {
      const mine = docs.filter(d => d.kind === kind);
      return <div key={kind} className="space-y-2">
        <div><p className="text-sm font-medium">{title}</p><p className="text-xs text-muted-foreground">{hint}</p></div>
        {mine.map(d => <div key={d.id} className="relative">
          <PrivateImage bucket="documents" path={d.path} alt={title} className="h-28 w-full rounded-md" />
          <Button size="icon" variant="secondary" className="absolute right-1 top-1 h-7 w-7" aria-label={`Remove ${title}`} disabled={busy === d.id} onClick={() => void remove(d)}><Trash2 /></Button>
          <p className="mt-1 text-[11px] text-muted-foreground">Uploaded {new Date(d.uploaded_at).toLocaleDateString('en-IN')}</p>
        </div>)}
        {mine.length < 3 && <PrivateFileDrop compact bucket="documents" folder={me.id} label={mine.length ? 'Add another page' : `Upload ${title.toLowerCase()}`} accept="image/*,application/pdf" onChange={path => add(kind, path)} />}
      </div>;
    })}</div>
    <EncryptedNote className="mt-4" />
  </section>;
}
