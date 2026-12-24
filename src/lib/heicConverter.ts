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

export function getCachedDecodedHeicUrl(url: string): string | null {
  return resolvedObjectUrls.get(url) ?? null;
}

function withCorsCacheKey(url: string): string {
  try {
    const parsed = new URL(url, window.location.href);
    if (!parsed.searchParams.has('cors')) {
      parsed.searchParams.set('cors', '1');
    }
    return parsed.toString();
  } catch {
    return url;
  }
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
      throw new Error(`Gagal memuat file HEIC (HTTP ${resp.status}).`);
    }
    const blob = await resp.blob();
    const { heicTo } = await loadHeicConverter();

    const jpegBlob = await enqueueDecode(() =>
      heicTo({
        blob,
        type: 'image/jpeg',
        quality: 0.88,
      })
    );

    const objectUrl = URL.createObjectURL(jpegBlob);
    resolvedObjectUrls.set(url, objectUrl);
    return objectUrl;
  })().finally(() => {
    inFlightDecodes.delete(url);
  });

  inFlightDecodes.set(url, promise);
  return promise;
}
