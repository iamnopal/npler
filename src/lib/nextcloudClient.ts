import type { MediaType } from '../types';
import { convertHeicFileToJpeg, isHeicMedia } from './heicConverter';

export { isHeicMedia };

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB per file

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/pjpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
  'image/x-heic',
  'image/x-heif',
  'image/tiff',
  'image/x-adobe-dng',
  'image/x-canon-cr2',
  'image/x-canon-cr3',
  'image/x-nikon-nef',
  'image/x-sony-arw',
  'image/x-fuji-raf',
  'image/x-olympus-orf',
  'image/x-panasonic-rw2',
  'image/x-panasonic-raw',
  'image/x-pentax-pef',
  'image/x-samsung-srw',
  'image/x-dcraw',
]);

const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'application/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-m4v',
  'video/x-matroska',
  'video/mkv',
  'application/x-matroska',
  'video/x-msvideo',
  'video/avi',
  'video/msvideo',
]);

const IMAGE_EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif',
  raw: 'image/x-dcraw',
  dng: 'image/x-adobe-dng',
  cr2: 'image/x-canon-cr2',
  cr3: 'image/x-canon-cr3',
  nef: 'image/x-nikon-nef',
  arw: 'image/x-sony-arw',
  raf: 'image/x-fuji-raf',
  orf: 'image/x-olympus-orf',
  rw2: 'image/x-panasonic-rw2',
  pef: 'image/x-pentax-pef',
  srw: 'image/x-samsung-srw',
};

const VIDEO_EXT_TO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  webm: 'video/webm',
  m4v: 'video/x-m4v',
};

const RAW_EXTENSIONS = new Set([
  'raw',
  'dng',
  'cr2',
  'cr3',
  'nef',
  'arw',
  'raf',
  'orf',
  'rw2',
  'pef',
  'srw',
]);

export const SUPPORTED_FORMATS_LABEL =
  'JPG, JPEG, PNG, HEIC/HEIF, RAW (DNG/CR2/CR3/NEF/ARW), MP4, MOV, MKV, AVI';

export const MEDIA_FILE_ACCEPT = [
  'image/*',
  'video/*',
  ...Object.keys(IMAGE_EXT_TO_MIME).map((ext) => `.${ext}`),
  ...Object.keys(VIDEO_EXT_TO_MIME).map((ext) => `.${ext}`),
].join(',');

export function getFileExtension(filename: string): string {
  const clean = filename.trim().split(/[?#]/)[0] || '';
  const idx = clean.lastIndexOf('.');
  if (idx <= 0 || idx === clean.length - 1) return '';
  return clean.slice(idx + 1).toLowerCase();
}

export function isRawMedia(filename: string, mimeType = ''): boolean {
  const ext = getFileExtension(filename);
  if (RAW_EXTENSIONS.has(ext)) return true;
  const mime = mimeType.toLowerCase();
  return (
    mime.includes('dng') ||
    mime.includes('cr2') ||
    mime.includes('cr3') ||
    mime.includes('nef') ||
    mime.includes('arw') ||
    mime.includes('raf') ||
    mime.includes('orf') ||
    mime.includes('rw2') ||
    mime.includes('pef') ||
    mime.includes('srw') ||
    mime.includes('dcraw') ||
    mime === 'image/x-panasonic-raw'
  );
}

export function getMediaFormatLabel(filename: string, mimeType = ''): string {
  const ext = getFileExtension(filename);
  if (ext) return ext.toUpperCase();
  const mime = mimeType.toLowerCase();
  if (mime.includes('heic')) return 'HEIC';
  if (mime.includes('heif')) return 'HEIF';
  if (mime.includes('matroska') || mime.includes('mkv')) return 'MKV';
  if (mime.includes('msvideo') || mime.includes('avi')) return 'AVI';
  if (mime.includes('quicktime')) return 'MOV';
  if (mime.includes('mp4')) return 'MP4';
  if (mime.includes('png')) return 'PNG';
  if (mime.includes('jpeg')) return 'JPG';
  if (mime.startsWith('video/')) return 'VIDEO';
  if (isRawMedia(filename, mimeType)) return 'RAW';
  return 'MEDIA';
}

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
  const mime = (file.type || '').toLowerCase().trim();
  const ext = getFileExtension(file.name);

  if (
    mime === 'image/svg+xml' ||
    mime === 'text/html' ||
    mime === 'application/xhtml+xml' ||
    mime === 'text/javascript' ||
    mime === 'application/javascript'
  ) {
    throw new Error(`Tipe file tidak didukung: ${file.name}.`);
  }

  const isKnownImageMime = ALLOWED_IMAGE_MIMES.has(mime);
  const isKnownVideoMime = ALLOWED_VIDEO_MIMES.has(mime);
  const extImageMime = IMAGE_EXT_TO_MIME[ext];
  const extVideoMime = VIDEO_EXT_TO_MIME[ext];

  const isImage = isKnownImageMime || Boolean(extImageMime);
  const isVideo = isKnownVideoMime || Boolean(extVideoMime);

  if (!isImage && !isVideo) {
    throw new Error(
      `Format "${file.name}" belum didukung. Gunakan ${SUPPORTED_FORMATS_LABEL}.`
    );
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error(`Ukuran file "${file.name}" melebihi batas 50 MB.`);
  }

  const isGenericMime = !mime || mime === 'application/octet-stream';
  if (extImageMime) {
    return {
      type: 'image',
      mimeType: isGenericMime || mime.startsWith('video/') ? extImageMime : mime,
    };
  }
  if (extVideoMime) {
    return {
      type: 'video',
      mimeType: isGenericMime ? extVideoMime : mime,
    };
  }
  if (isVideo && !isKnownImageMime) {
    return {
      type: 'video',
      mimeType: isGenericMime ? 'video/mp4' : mime,
    };
  }
  return {
    type: 'image',
    mimeType: isGenericMime ? 'image/jpeg' : mime,
  };
}

export interface NextcloudUploadResult {
  url: string;
  nextcloudPath: string;
  filename: string;
  originalName: string;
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

  // Validate original file first, then auto-convert HEIC/HEIF to JPEG so every browser displays it instantly.
  validateMediaFile(params.file);
  const uploadFile = isHeicMedia(params.file.name, params.file.type)
    ? await convertHeicFileToJpeg(params.file)
    : params.file;
  const validated = validateMediaFile(uploadFile);

  const form = new FormData();
  form.append('file', uploadFile);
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
  const filename = typeof payload.filename === 'string' ? payload.filename.trim() : uploadFile.name;

  if (!url || !/^https?:\/\/[^\s]+$/i.test(url)) {
    throw new Error('Respons proxy Nextcloud tidak menyertakan URL media yang valid.');
  }

  return {
    url,
    nextcloudPath,
    filename,
    originalName: uploadFile.name,
    mimeType: typeof payload.mimeType === 'string' ? payload.mimeType : validated.mimeType,
    size: typeof payload.size === 'number' && Number.isFinite(payload.size) ? payload.size : uploadFile.size,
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
