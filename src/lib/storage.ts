/**
 * Private file storage. Buckets are private: files are never publicly readable, and the storage rules
 * decide who may upload or open each folder.
 *   documents/<owner id>/…   vendor trade licences, tax certificates, partner ID proofs (owner + auditors)
 *   pod-photos/<job id>/…    pickup and drop photos (assigned partner uploads; job parties + auditors view)
 *   disputes/<invoice id>/…  damage evidence (buyer team + vendor of the invoice upload; they, auditors, support view)
 * Database rows store only the path. Viewing uses short-lived signed links (5 minutes by default).
 */
import { supabase } from '@/integrations/supabase/client';
import { compressImage } from './image-tools';

export type PrivateBucket = 'documents' | 'pod-photos' | 'disputes';
export const SIGNED_URL_SECONDS = 300;
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

/** A stored path (not a legacy inline image or an absolute link). */
export const isStoragePath = (v: string | null | undefined): v is string => !!v && !/^(data:|https?:|blob:)/i.test(v);

/** Folder-safe file name: random id + a known extension. */
export function storageFileName(file: { name: string; type: string }): string {
  const ext = file.type === 'application/pdf' ? 'pdf' : file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  return `${crypto.randomUUID()}.${ext}`;
}

/** Why a file cannot be uploaded, or null. */
export function checkUpload(file: { type: string; size: number }): string | null {
  if (!ALLOWED.includes(file.type)) return 'Use a JPG, PNG, WEBP photo or a PDF.';
  if (file.size > MAX_UPLOAD_BYTES) return 'Files can be up to 10 MB.';
  return null;
}

async function dataUrlToBlob(url: string): Promise<Blob> { return (await fetch(url)).blob(); }

/**
 * Upload straight to a private bucket and return the stored path `<folder>/<random>.<ext>`.
 * Photos are resized to 1280 px JPEG first so uploads stay quick on mobile data.
 */
export async function uploadPrivateFile(bucket: PrivateBucket, folder: string, file: File): Promise<string> {
  const problem = checkUpload(file);
  if (problem) throw new Error(problem);
  let body: Blob = file, type = file.type;
  if (file.type.startsWith('image/')) {
    try { body = await dataUrlToBlob(await compressImage(file)); type = 'image/jpeg'; } catch { /* keep the original */ }
  }
  const path = `${folder}/${storageFileName({ name: file.name, type })}`;
  const { error } = await supabase.storage.from(bucket).upload(path, body, { contentType: type, upsert: false, cacheControl: '0' });
  if (error) throw new Error(/row-level security|unauthori[sz]ed|403/i.test(error.message) ? 'You cannot upload files here.' : error.message);
  return path;
}

/** Short-lived signed link for a private file (default 5 minutes). Legacy inline images pass through unchanged. */
export async function getSignedFileUrl(bucket: PrivateBucket, path: string, expiresInSeconds = SIGNED_URL_SECONDS): Promise<string> {
  if (!isStoragePath(path)) return path;
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, expiresInSeconds);
  if (error || !data?.signedUrl) throw new Error('This file is not available to you.');
  return data.signedUrl;
}

export async function deletePrivateFile(bucket: PrivateBucket, path: string) {
  if (!isStoragePath(path)) return;
  const { error } = await supabase.storage.from(bucket).remove([path]);
  if (error) throw new Error(error.message);
}
