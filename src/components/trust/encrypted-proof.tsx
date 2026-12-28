import { useState } from 'react';
import { Eye, EyeOff, FileLock2, Loader2, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { ImageSourceButtons } from '@/components/media/image-source';
import { useSignedUrl } from '@/components/storage/private-file';
import { uploadPrivateFile } from '@/lib/storage';
import { getUser } from '@/lib/local/auth';

export const ENCRYPTED_LABEL = 'Encrypted, private storage';
export const ENCRYPTED_NOTE = 'Visible only to you and automated verification';

/** Lock line shown on every ID proof and document card. */
export function EncryptedNote({ className = '' }: { className?: string }) {
  return <div className={`flex items-start gap-2 text-xs ${className}`}>
    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
    <span><b className="font-semibold text-foreground">{ENCRYPTED_LABEL}</b><span className="block text-muted-foreground">{ENCRYPTED_NOTE}</span></span>
  </div>;
}

/**
 * Masked preview of an uploaded proof kept in the private `documents` bucket (opened through a
 * 5-minute signed link). Only the owner can tap to reveal it; it hides again on demand.
 */
export function EncryptedProof({ src, label, compact = false }: { src: string; label: string; compact?: boolean }) {
  const [shown, setShown] = useState(false);
  const { data: url } = useSignedUrl('documents', src);
  return <div className={`relative overflow-hidden rounded-md border border-border bg-muted ${compact ? 'h-24' : 'h-32'}`}>
    {url && <img src={url} alt={shown ? label : `${label} (hidden)`} loading="lazy" decoding="async" width={240} height={160}
      className={`absolute inset-0 h-full w-full object-cover transition duration-300 motion-reduce:transition-none ${shown ? '' : 'proof-masked'}`} />}
    {!shown ? <button type="button" onClick={e => { e.stopPropagation(); setShown(true); }} aria-label={`Reveal ${label}`}
      className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-background/40 text-xs font-semibold text-foreground">
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-card shadow"><FileLock2 className="h-4 w-4 text-primary" /></span>
      <span className="rounded bg-card/90 px-1.5">{label} · tap to reveal</span>
    </button> : <Button type="button" size="sm" variant="secondary" className="absolute right-1 top-1 h-7 px-2 text-xs" onClick={e => { e.stopPropagation(); setShown(false); }}><EyeOff />Hide</Button>}
    <span className="absolute bottom-1 left-1 inline-flex items-center gap-1 rounded bg-card/90 px-1.5 text-[10px] font-semibold text-foreground"><Lock className="h-3 w-3 text-primary" />Encrypted</span>
    {shown && <span className="sr-only" role="status"><Eye />{label} revealed</span>}
  </div>;
}

/**
 * Upload slot for an ID proof or document: Upload or Camera, streamed to the owner's folder in the
 * private `documents` bucket. Calls back with the stored path, then shows a masked preview.
 */
export function ProofDrop({ label, value, onChange, compact = true }: { label: string; value?: string | undefined; onChange: (path: string) => void; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const pick = async (files: File[]) => {
    const f = files[0], me = getUser();
    if (!f || !me) return;
    setBusy(true);
    try { onChange(await uploadPrivateFile('documents', me.id, f)); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Upload failed. Try again.'); }
    finally { setBusy(false); }
  };
  return <div className="space-y-2 rounded-md border border-dashed border-border bg-secondary/30 p-2">
    {busy ? <div className={`flex items-center justify-center gap-2 text-sm text-muted-foreground ${compact ? 'h-16' : 'h-24'}`}><Loader2 className="h-4 w-4 animate-spin" />Uploading…</div>
      : value ? <EncryptedProof src={value} label={label} compact={compact} />
      : <div className={`flex flex-col items-center justify-center gap-1 text-center text-sm text-muted-foreground ${compact ? 'h-16' : 'h-24'}`}><FileLock2 className="h-5 w-5 text-primary" /><span>{label}</span></div>}
    <ImageSourceButtons onFiles={files => void pick(files)} disabled={busy} uploadLabel={value ? 'Replace' : 'Upload'} />
    <EncryptedNote />
  </div>;
}
