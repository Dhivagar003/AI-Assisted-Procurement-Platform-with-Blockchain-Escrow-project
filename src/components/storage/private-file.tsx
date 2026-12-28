import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileText, Loader2, Lock, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { ImageSourceButtons } from '@/components/media/image-source';
import { getSignedFileUrl, isStoragePath, SIGNED_URL_SECONDS, uploadPrivateFile, type PrivateBucket } from '@/lib/storage';

/** Signed link for a private file, renewed shortly before it expires. */
export function useSignedUrl(bucket: PrivateBucket, path: string | null | undefined) {
  return useQuery({
    queryKey: ['signed-url', bucket, path],
    queryFn: () => getSignedFileUrl(bucket, path!),
    enabled: !!path,
    staleTime: (SIGNED_URL_SECONDS - 60) * 1000,
    refetchInterval: (SIGNED_URL_SECONDS - 60) * 1000,
    retry: 1,
  });
}

const isPdf = (path: string) => /\.pdf$/i.test(path);

/** Shows a private photo (or a PDF link) through a 5-minute signed link. */
export function PrivateImage({ bucket, path, alt, className = '', width = 320, height = 160 }: { bucket: PrivateBucket; path: string | null | undefined; alt: string; className?: string; width?: number; height?: number }) {
  const { data: url, isLoading, isError } = useSignedUrl(bucket, path);
  if (!path) return <div className={`flex items-center justify-center bg-muted text-sm text-muted-foreground ${className}`}>No file</div>;
  if (isLoading) return <div className={`flex items-center justify-center bg-muted ${className}`}><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>;
  if (isError || !url) return <div className={`flex items-center justify-center gap-1 bg-muted text-xs text-muted-foreground ${className}`}><Lock className="h-3.5 w-3.5" />Not available</div>;
  if (isStoragePath(path) && isPdf(path)) return <a href={url} target="_blank" rel="noreferrer" className={`flex flex-col items-center justify-center gap-1 bg-muted text-sm font-medium text-primary ${className}`}><FileText className="h-6 w-6" />Open PDF</a>;
  return <img src={url} alt={alt} loading="lazy" decoding="async" width={width} height={height} className={`object-cover ${className}`} />;
}

/**
 * Upload area for a private bucket: Upload or Camera, streamed straight to storage. Calls back with the
 * stored path (never the file contents).
 */
export function PrivateFileDrop({ bucket, folder, label, path, onChange, compact, accept = 'image/*', disabled }: {
  bucket: PrivateBucket; folder: string; label: string; path?: string | null | undefined; onChange: (path: string) => unknown; compact?: boolean; accept?: string; disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const pick = async (files: File[]) => {
    const f = files[0];
    if (!f) return;
    setBusy(true);
    try { await onChange(await uploadPrivateFile(bucket, folder, f)); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Upload failed. Try again.'); }
    finally { setBusy(false); }
  };
  return <div className="space-y-2 rounded-md border border-dashed border-border bg-secondary/30 p-2">
    <div className={`relative flex w-full flex-col items-center justify-center gap-1 overflow-hidden rounded-md text-sm text-muted-foreground ${compact ? 'h-20' : 'h-28'}`}>
      {busy ? <><Loader2 className="h-5 w-5 animate-spin" /><span>Uploading…</span></>
        : path ? <PrivateImage bucket={bucket} path={path} alt={label} className="absolute inset-0 h-full w-full" width={240} height={160} />
        : <><Upload className="h-5 w-5" /><span>{label}</span></>}
      {path && !busy && <span className="absolute bottom-1 left-1 inline-flex items-center gap-1 rounded bg-background/90 px-1.5 text-[10px] font-semibold text-foreground"><Lock className="h-2.5 w-2.5" />{label}</span>}
    </div>
    <ImageSourceButtons onFiles={files => void pick(files)} accept={accept} disabled={busy || !!disabled} uploadLabel={path ? 'Replace' : 'Upload'} />
  </div>;
}
