import { api } from './api';
import { supabase } from './supabase';
import type { InspectionView } from './types';

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

export function checkPhoto(file: File): string | null {
  if (!PHOTO_TYPES.includes(file.type)) return `${file.name}: use a JPEG, PNG or WebP photo.`;
  if (file.size > MAX_PHOTO_BYTES) return `${file.name}: photos must be 10 MB or smaller.`;
  if (file.size === 0) return `${file.name}: the file is empty.`;
  return null;
}

/**
 * Three steps: the API issues a one-time signed upload URL, the browser
 * uploads straight to private storage, then the API checks the real file
 * (size and signature) before attaching it to the inspection.
 */
export async function uploadInspectionPhoto(applicationId: string, file: File, caption = ''): Promise<InspectionView> {
  const ticket = await api.post<{ bucket: string; path: string; token: string }>(
    `/applications/${applicationId}/inspection/photo-uploads`,
    { contentType: file.type, sizeBytes: file.size }
  );
  const { error } = await supabase.storage.from(ticket.bucket).uploadToSignedUrl(ticket.path, ticket.token, await file.arrayBuffer(), {
    contentType: file.type,
  });
  if (error) throw new Error(`Upload failed: ${error.message}`);
  return api.post<InspectionView>(`/applications/${applicationId}/inspection/photos`, {
    path: ticket.path,
    caption,
    capturedAt: file.lastModified ? new Date(file.lastModified).toISOString() : null,
  });
}
