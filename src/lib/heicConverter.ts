const HEIC_EXT_RE = /\.(heic|heif)$/i;
const HEIC_MIME_SET = new Set([
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
  'image/x-heic',
  'image/x-heif',
]);

const resolvedObjectUrls = new Map<string, string>();
const inFlightDecodes = new Map<string, Promise<string>>();

// Serialize WASM HEIC decoding so multiple HEIC thumbnails do not spike memory on mobile.
let decodeQueue: Promise<void> = Promise.resolve();

function enqueueDecode<T>(task: () => Promise<T>): Promise<T> {
  const run = decodeQueue.then(task, task);
  decodeQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export function isHeicMedia(filename: string, mimeType = ''): boolean {
  const cleanName = (filename || '').trim().split(/[?#]/)[0] || '';
  if (HEIC_EXT_RE.test(cleanName)) return true;
  const mime = (mimeType || '').toLowerCase().trim();
  return HEIC_MIME_SET.has(mime);
}

export function isLikelyNativeHeicBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isSafari = /Safari/i.test(ua) && !/(Chrome|Chromium|CriOS|FxiOS|Edg|EdgiOS|OPR|Android)/i.test(ua);
  return isSafari;
}

export function getCachedDecodedHeicUrl(url: string): string | null {
  return resolvedObjectUrls.get(url) ?? null;
}

function withCorsCacheKey(url: string): string {
  if (/[?&]cors=/.test(url)) return url;
  return `${url}${url.includes('?') ? '&' : '?'}cors=1`;
}

export function formatHeicDecodeError(err: unknown): string {
  if (err instanceof Error && err.message) {
    if (err.name === 'TypeError' && /failed to fetch|networkerror|load failed/i.test(err.message)) {
      return 'Gagal mengunduh file dari server (kemungkinan diblokir CORS atau koneksi).';
    }
    return err.message;
  }
  if (typeof err === 'string' && err.trim()) return err.trim();
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    const msg = (err as { message: string }).message.trim();
    if (msg) return msg;
  }
  return 'Format HEIC tidak dapat didekode oleh browser ini.';
}

function detectNativeImageMime(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png';
  }
  // GIF: GIF8
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return 'image/gif';
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function looksLikeTextOrHtml(bytes: Uint8Array): string | null {
  const sample = new TextDecoder('utf-8', { fatal: false }).decode(bytes.slice(0, 200)).trim();
  if (/^(<!doctype\s+html|<html|<\?xml|\{"error")/i.test(sample)) {
    return sample.slice(0, 120);
  }
  return null;
}

function extractFtypBrand(bytes: Uint8Array): string {
  if (bytes.length < 12) return '';
  const boxType = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
  if (boxType !== 'ftyp') return '';
  return String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).replace(/\0/g, '').trim();
}

async function loadHeicConverter() {
  return import('heic-to');
}

export async function convertHeicFileToJpeg(file: File): Promise<File> {
  const mime = (file.type || '').toLowerCase().trim();
  const extMatch = HEIC_EXT_RE.test(file.name || '');
  const mimeMatch = HEIC_MIME_SET.has(mime);

  // Skip loading the WASM decoder for standard non-HEIC files.
  const isStandardNativeImage =
    !extMatch &&
    (mime === 'image/jpeg' ||
      mime === 'image/png' ||
      mime === 'image/webp' ||
      mime === 'image/gif' ||
      mime === 'image/avif');
  if (isStandardNativeImage || (!extMatch && mime.startsWith('video/'))) {
    return file;
  }

  try {
    const { heicTo, isHeic } = await loadHeicConverter();
    let shouldConvert = extMatch || mimeMatch;
    if (!shouldConvert && (!mime || mime === 'application/octet-stream')) {
      shouldConvert = await isHeic(file);
    }
    if (!shouldConvert) return file;

    const jpegBlob = await enqueueDecode(() =>
      heicTo({
        blob: file,
        type: 'image/jpeg',
        quality: 0.9,
      })
    );

    const baseName = (file.name || 'foto').replace(/\.(heic|heif)$/i, '');
    const nextName = `${baseName || 'foto'}.jpg`;
    return new File([jpegBlob], nextName, {
      type: 'image/jpeg',
      lastModified: file.lastModified || Date.now(),
    });
  } catch {
    // Fall back to uploading the original file so the upload isn't blocked.
    return file;
  }
}

export function decodeHeicUrlToObjectUrl(url: string): Promise<string> {
  const cached = resolvedObjectUrls.get(url);
  if (cached) return Promise.resolve(cached);

  const existing = inFlightDecodes.get(url);
  if (existing) return existing;

  const promise = (async () => {
    const fetchUrl = withCorsCacheKey(url);
    const resp = await fetch(fetchUrl, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
    });
    if (!resp.ok) {
      throw new Error(`Server mengembalikan HTTP ${resp.status} saat mengambil file HEIC.`);
    }

    const buffer = await resp.arrayBuffer();
    if (buffer.byteLength === 0) {
      throw new Error('File HEIC di server kosong (0 byte).');
    }

    const bytes = new Uint8Array(buffer);

    // If the file is actually JPEG/PNG/GIF/WebP saved with a .heic extension, render it directly.
    const nativeMime = detectNativeImageMime(bytes);
    if (nativeMime) {
      const directUrl = URL.createObjectURL(new Blob([bytes], { type: nativeMime }));
      resolvedObjectUrls.set(url, directUrl);
      return directUrl;
    }

    const textErr = looksLikeTextOrHtml(bytes);
    if (textErr) {
      throw new Error(`Server mengirim teks/error, bukan gambar HEIC (${textErr}).`);
    }

    const brand = extractFtypBrand(bytes);
    const heicBlob = new Blob([bytes], { type: 'image/heic' });
    const { heicTo } = await loadHeicConverter();

    let jpegBlob: Blob;
    try {
      jpegBlob = await enqueueDecode(() =>
        heicTo({
          blob: heicBlob,
          type: 'image/jpeg',
          quality: 0.88,
        })
      );
    } catch (decodeErr) {
      const detail = formatHeicDecodeError(decodeErr);
      throw new Error(
        `Dekode HEIC${brand ? ` (${brand})` : ''} gagal: ${detail}`
      );
    }

    const objectUrl = URL.createObjectURL(jpegBlob);
    resolvedObjectUrls.set(url, objectUrl);
    return objectUrl;
  })().finally(() => {
    inFlightDecodes.delete(url);
  });

  inFlightDecodes.set(url, promise);
  return promise;
}
