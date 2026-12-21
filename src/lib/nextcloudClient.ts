import type { MediaType } from '../types';

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB per file

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/heic',
]);

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-m4v',
]);

export function getNextcloudProxyUrl(): string | null {
  const raw = (import.meta.env.VITE_NEXTCLOUD_PROXY_URL as string | undefined)?.trim();
  if (!raw) return null;
  if (!/^https?:\/\/[^\s]+$/i.test(raw)) return null;
  return raw.replace(/\/+$/, '');
}

export function isNextcloudProxyConfigured(): boolean {
  return getNextcloudProxyUrl() !== null;
}

export function validateMediaFile(file: File): { type: MediaType; mimeType: string } {
  const isImage = ALLOWED_IMAGE_MIMES.has(file.type) || file.type.startsWith('image/');
  const isVideo = ALLOWED_VIDEO_MIMES.has(file.type) || file.type.startsWith('video/');
  if (!isImage && !isVideo) {
    throw new Error(`Tipe file tidak didukung: ${file.name}. Gunakan foto atau video.`);
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error(`Ukuran file "${file.name}" melebihi batas 50 MB.`);
  }
  return {
    type: isVideo ? 'video' : 'image',
    mimeType: file.type || (isVideo ? 'video/mp4' : 'image/jpeg'),
  };
}

export interface NextcloudUploadResult {
  url: string;
  nextcloudPath: string;
  filename: string;
  mimeType: string;
  size: number;
  type: MediaType;
}

export async function uploadFileToNextcloud(params: {
  file: File;
  citySlug: string;
  cityId: string;
  placeId: string;
  mediaId: string;
  uploadedBy: string;
  idToken: string;
}): Promise<NextcloudUploadResult> {
  const proxyUrl = getNextcloudProxyUrl();
  if (!proxyUrl) {
    throw new Error('Endpoint proxy Nextcloud (VITE_NEXTCLOUD_PROXY_URL) belum dikonfigurasi.');
  }

  const validated = validateMediaFile(params.file);
  const form = new FormData();
  form.append('file', params.file);
  form.append('citySlug', params.citySlug);
  form.append('cityId', params.cityId);
  form.append('placeId', params.placeId);
  form.append('mediaId', params.mediaId);
  form.append('uploadedBy', params.uploadedBy);

  const separator = proxyUrl.includes('?') ? '&' : '?';
  const resp = await fetch(`${proxyUrl}${separator}action=upload`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.idToken}`,
    },
    body: form,
  });

  let payload: Record<string, unknown> = {};
  try {
    payload = (await resp.json()) as Record<string, unknown>;
  } catch {
    // non-JSON response
  }

  if (!resp.ok) {
    const serverMsg =
      typeof payload.error === 'string' && payload.error.trim()
        ? payload.error
        : `Upload ke Nextcloud gagal (${resp.status}).`;
    throw new Error(serverMsg);
  }

  const url = typeof payload.url === 'string' ? payload.url.trim() : '';
  const nextcloudPath = typeof payload.nextcloudPath === 'string' ? payload.nextcloudPath.trim() : '';
  const filename = typeof payload.filename === 'string' ? payload.filename.trim() : params.file.name;

  if (!url || !/^https?:\/\/[^\s]+$/i.test(url)) {
    throw new Error('Respons proxy Nextcloud tidak menyertakan URL media yang valid.');
  }

  return {
    url,
    nextcloudPath,
    filename,
    mimeType: typeof payload.mimeType === 'string' ? payload.mimeType : validated.mimeType,
    size: typeof payload.size === 'number' && Number.isFinite(payload.size) ? payload.size : params.file.size,
    type: validated.type,
  };
}

export async function deleteFileFromNextcloud(params: {
  nextcloudPath: string;
  idToken: string;
}): Promise<void> {
  const proxyUrl = getNextcloudProxyUrl();
  if (!proxyUrl || !params.nextcloudPath) return;

  const separator = proxyUrl.includes('?') ? '&' : '?';
  try {
    await fetch(
      `${proxyUrl}${separator}action=delete&path=${encodeURIComponent(params.nextcloudPath)}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${params.idToken}`,
        },
      }
    );
  } catch {
    // best-effort remote cleanup
  }
}
