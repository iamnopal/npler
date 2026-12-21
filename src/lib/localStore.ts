import baliImg from '../assets/images/bali_coastal_cliff_1797661614047.jpg';
import bandungImg from '../assets/images/bandung_pine_cafe_1797661614488.jpg';
import labuanBajoImg from '../assets/images/labuan_bajo_island_1797661614254.jpg';
import yogyakartaImg from '../assets/images/yogyakarta_temple_dawn_1797661614143.jpg';
import type { CityColumn, MediaItem, MediaType, PlaceItem, TravelDatabase } from '../types';

export const STORAGE_DATA_KEY = 'npler_travel_data_v1';
const LEGACY_CACHE_KEY = 'larasea_travel_cache_v1';

const IDB_NAME = 'npler_travel_media_db';
const IDB_VERSION = 1;
const IDB_STORE = 'media_blobs';

export const STARTER_URL_MAP: Record<string, string> = {
  'bali_coastal_cliff_1797661614047.jpg': baliImg,
  'yogyakarta_temple_dawn_1797661614143.jpg': yogyakartaImg,
  'labuan_bajo_island_1797661614254.jpg': labuanBajoImg,
  'bandung_pine_cafe_1797661614488.jpg': bandungImg,
};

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

// Cache active object URLs in memory so thumbnails don't flicker on re-render
const objectUrlCache = new Map<string, string>();
let idbPromise: Promise<IDBDatabase> | null = null;

function openMediaDB(): Promise<IDBDatabase> {
  if (idbPromise) return idbPromise;
  idbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Browser ini tidak mendukung IndexedDB untuk menyimpan media.'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      idbPromise = null;
      reject(req.error || new Error('Gagal membuka penyimpanan media IndexedDB.'));
    };
  });
  return idbPromise;
}

export async function saveMediaBlob(mediaId: string, blob: Blob): Promise<string> {
  const db = await openMediaDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(blob, mediaId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Gagal menyimpan media ke IndexedDB.'));
    tx.onabort = () => reject(tx.error || new Error('Penyimpanan media dibatalkan.'));
  });
  const existing = objectUrlCache.get(mediaId);
  if (existing) URL.revokeObjectURL(existing);
  const url = URL.createObjectURL(blob);
  objectUrlCache.set(mediaId, url);
  return url;
}

export async function getMediaBlobUrl(mediaId: string): Promise<string | null> {
  const cached = objectUrlCache.get(mediaId);
  if (cached) return cached;
  try {
    const db = await openMediaDB();
    const blob = await new Promise<Blob | undefined>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(mediaId);
      req.onsuccess = () => resolve(req.result as Blob | undefined);
      req.onerror = () => reject(req.error);
    });
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    objectUrlCache.set(mediaId, url);
    return url;
  } catch {
    return null;
  }
}

export async function deleteMediaBlob(mediaId: string): Promise<void> {
  const existing = objectUrlCache.get(mediaId);
  if (existing) {
    URL.revokeObjectURL(existing);
    objectUrlCache.delete(mediaId);
  }
  try {
    const db = await openMediaDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(mediaId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore cleanup error if DB unavailable
  }
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return base || 'kota';
}

function cleanString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function parseRating(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  const rounded = Math.round(num);
  return rounded >= 1 && rounded <= 5 ? rounded : null;
}

function parseVisitedDate(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const [y, m, d] = trimmed.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return trimmed;
}

export function createSeedDatabase(): TravelDatabase {
  const now = new Date().toISOString();

  const cities: CityColumn[] = [
    { id: 'city-bali', name: 'Bali', slug: 'bali', createdAt: now, createdBy: 'Tim Npl&Er' },
    {
      id: 'city-yogyakarta',
      name: 'Yogyakarta',
      slug: 'yogyakarta',
      createdAt: now,
      createdBy: 'Tim Npl&Er',
    },
    {
      id: 'city-labuan-bajo',
      name: 'Labuan Bajo',
      slug: 'labuan-bajo',
      createdAt: now,
      createdBy: 'Tim Npl&Er',
    },
    { id: 'city-bandung', name: 'Bandung', slug: 'bandung', createdAt: now, createdBy: 'Tim Npl&Er' },
  ];

  const places: PlaceItem[] = [
    {
      id: 'place-uluwatu',
      cityId: 'city-bali',
      name: 'Tebing Uluwatu',
      notes: 'Waktu terbaik datang pukul 16.30 untuk cahaya senja di atas tebing karang.',
      rating: 5,
      visitedDate: null,
      addedBy: 'Raka',
      createdAt: now,
      updatedAt: now,
      media: [
        {
          id: 'media-bali-1',
          type: 'image',
          url: baliImg,
          filename: 'bali_coastal_cliff_1797661614047.jpg',
          originalName: 'tebing-uluwatu-senja.jpg',
          mimeType: 'image/jpeg',
          size: 0,
          uploadedAt: now,
          uploadedBy: 'Raka',
          nextcloudStatus: 'unconfigured',
          source: 'starter',
        },
      ],
    },
    {
      id: 'place-canggu',
      cityId: 'city-bali',
      name: 'Kopi Pagi Pantai Batu Bolong',
      notes: 'Singgah sarapan sebelum lanjut jalan ke arah selatan.',
      rating: null,
      visitedDate: null,
      addedBy: 'Nadia',
      createdAt: now,
      updatedAt: now,
      media: [],
    },
    {
      id: 'place-borobudur',
      cityId: 'city-yogyakarta',
      name: 'Sunrise Bukit & Stupa',
      notes: 'Berangkat sebelum subuh supaya masih dapat kabut tipis di lembah.',
      rating: 5,
      visitedDate: null,
      addedBy: 'Dimas',
      createdAt: now,
      updatedAt: now,
      media: [
        {
          id: 'media-jogja-1',
          type: 'image',
          url: yogyakartaImg,
          filename: 'yogyakarta_temple_dawn_1797661614143.jpg',
          originalName: 'yogyakarta-dawn.jpg',
          mimeType: 'image/jpeg',
          size: 0,
          uploadedAt: now,
          uploadedBy: 'Dimas',
          nextcloudStatus: 'unconfigured',
          source: 'starter',
        },
      ],
    },
    {
      id: 'place-prawirotaman',
      cityId: 'city-yogyakarta',
      name: 'Kawasan Prawirotaman',
      notes: 'Jelajah kedai kopi lokal, galeri kecil, dan kuliner malam.',
      rating: 4,
      visitedDate: null,
      addedBy: 'Sinta',
      createdAt: now,
      updatedAt: now,
      media: [],
    },
    {
      id: 'place-padar',
      cityId: 'city-labuan-bajo',
      name: 'Puncak Pulau Padar',
      notes: 'Siapkan sepatu nyaman dan air minum untuk pendakian pagi.',
      rating: 5,
      visitedDate: null,
      addedBy: 'Arif',
      createdAt: now,
      updatedAt: now,
      media: [
        {
          id: 'media-bajo-1',
          type: 'image',
          url: labuanBajoImg,
          filename: 'labuan_bajo_island_1797661614254.jpg',
          originalName: 'pulau-padar-pagi.jpg',
          mimeType: 'image/jpeg',
          size: 0,
          uploadedAt: now,
          uploadedBy: 'Arif',
          nextcloudStatus: 'unconfigured',
          source: 'starter',
        },
      ],
    },
    {
      id: 'place-cikole',
      cityId: 'city-bandung',
      name: 'Paviliun Kopi Hutan Pinus',
      notes: 'Suasana tenang saat hujan ringan, cocok untuk santai bareng teman.',
      rating: 4,
      visitedDate: null,
      addedBy: 'Laras',
      createdAt: now,
      updatedAt: now,
      media: [
        {
          id: 'media-bandung-1',
          type: 'image',
          url: bandungImg,
          filename: 'bandung_pine_cafe_1797661614488.jpg',
          originalName: 'bandung-pinus-kopi.jpg',
          mimeType: 'image/jpeg',
          size: 0,
          uploadedAt: now,
          uploadedBy: 'Laras',
          nextcloudStatus: 'unconfigured',
          source: 'starter',
        },
      ],
    },
  ];

  return { cities, places, updatedAt: now };
}

function normalizeLoadedDatabase(data: TravelDatabase): TravelDatabase {
  return {
    ...data,
    cities: Array.isArray(data.cities) ? data.cities : [],
    places: Array.isArray(data.places)
      ? data.places.map((p) => ({
          ...p,
          media: Array.isArray(p.media)
            ? p.media
                .filter((m) => {
                  // Drop unreachable legacy server-only media URLs when no IndexedDB blob exists
                  return m && typeof m.id === 'string';
                })
                .map((m) => {
                  if (m.source === 'starter' && STARTER_URL_MAP[m.filename]) {
                    return { ...m, url: STARTER_URL_MAP[m.filename] };
                  }
                  const cached = objectUrlCache.get(m.id);
                  if (cached) {
                    return { ...m, url: cached };
                  }
                  return m;
                })
            : [],
        }))
      : [],
  };
}

export function loadLocalDatabase(): TravelDatabase {
  try {
    const raw =
      localStorage.getItem(STORAGE_DATA_KEY) || localStorage.getItem(LEGACY_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as TravelDatabase;
      if (Array.isArray(parsed.cities) && Array.isArray(parsed.places)) {
        const normalized = normalizeLoadedDatabase(parsed);
        // Persist normalized shape under the new key
        if (!localStorage.getItem(STORAGE_DATA_KEY)) {
          saveLocalDatabase(normalized);
        }
        return normalized;
      }
    }
  } catch {
    // ignore corrupted storage
  }
  const seed = createSeedDatabase();
  saveLocalDatabase(seed);
  return seed;
}

export function saveLocalDatabase(data: TravelDatabase): TravelDatabase {
  // Never store ephemeral blob: URLs permanently inside localStorage
  const toPersist: TravelDatabase = {
    ...data,
    updatedAt: new Date().toISOString(),
    places: data.places.map((p) => ({
      ...p,
      media: p.media.map((m) => {
        if (m.source === 'starter') return m;
        return {
          ...m,
          url: m.url.startsWith('blob:') ? `idb://${m.id}` : m.url,
        };
      }),
    })),
  };
  try {
    localStorage.setItem(STORAGE_DATA_KEY, JSON.stringify(toPersist));
  } catch {
    // localStorage may be full or blocked in private browsing
  }
  return { ...data, updatedAt: toPersist.updatedAt };
}

export async function hydrateDatabaseMedia(data: TravelDatabase): Promise<TravelDatabase> {
  let changed = false;
  const nextPlaces: PlaceItem[] = await Promise.all(
    data.places.map(async (place) => {
      if (place.media.length === 0) return place;
      const nextMedia: MediaItem[] = await Promise.all(
        place.media.map(async (m) => {
          if (m.source === 'starter') {
            const bundled = STARTER_URL_MAP[m.filename];
            if (bundled && m.url !== bundled) {
              changed = true;
              return { ...m, url: bundled };
            }
            return m;
          }
          const blobUrl = await getMediaBlobUrl(m.id);
          if (blobUrl && m.url !== blobUrl) {
            changed = true;
            return { ...m, url: blobUrl };
          }
          return m;
        })
      );
      return { ...place, media: nextMedia };
    })
  );
  return changed ? { ...data, places: nextPlaces } : data;
}

function findOrCreateCityInList(
  cities: CityColumn[],
  cityName: string,
  createdBy: string
): { cities: CityColumn[]; city: CityColumn; alreadyExisted: boolean } {
  const normalized = cityName.trim().toLowerCase();
  const existing = cities.find((c) => c.name.trim().toLowerCase() === normalized);
  if (existing) return { cities, city: existing, alreadyExisted: true };

  const baseSlug = slugify(cityName);
  let slug = baseSlug;
  let suffix = 2;
  while (cities.some((c) => c.slug === slug)) {
    slug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }

  const city: CityColumn = {
    id: makeId('city'),
    name: cleanString(cityName, 60),
    slug,
    createdAt: new Date().toISOString(),
    createdBy: cleanString(createdBy, 40) || 'Anonim',
  };
  return { cities: [...cities, city], city, alreadyExisted: false };
}

export function createCityLocal(
  db: TravelDatabase,
  name: string,
  createdBy: string
): { data: TravelDatabase; city: CityColumn; alreadyExisted: boolean } {
  const cleaned = cleanString(name, 60);
  if (!cleaned) throw new Error('Nama kota wajib diisi.');
  const result = findOrCreateCityInList(db.cities, cleaned, createdBy);
  if (result.alreadyExisted) {
    return { data: db, city: result.city, alreadyExisted: true };
  }
  const saved = saveLocalDatabase({ ...db, cities: result.cities });
  return { data: saved, city: result.city, alreadyExisted: false };
}

export function renameCityLocal(
  db: TravelDatabase,
  cityId: string,
  name: string
): TravelDatabase {
  const cleaned = cleanString(name, 60);
  if (!cleaned) throw new Error('Nama kota tidak boleh kosong.');
  const nextCities = db.cities.map((c) => (c.id === cityId ? { ...c, name: cleaned } : c));
  return saveLocalDatabase({ ...db, cities: nextCities });
}

export async function deleteCityLocal(
  db: TravelDatabase,
  cityId: string
): Promise<TravelDatabase> {
  const removedPlaces = db.places.filter((p) => p.cityId === cityId);
  for (const place of removedPlaces) {
    for (const m of place.media) {
      if (m.source !== 'starter') {
        await deleteMediaBlob(m.id);
      }
    }
  }
  return saveLocalDatabase({
    ...db,
    cities: db.cities.filter((c) => c.id !== cityId),
    places: db.places.filter((p) => p.cityId !== cityId),
  });
}

export function createPlaceLocal(
  db: TravelDatabase,
  input: {
    name: string;
    cityId?: string;
    cityName?: string;
    notes: string;
    addedBy: string;
    rating: number | null;
    visitedDate: string | null;
  }
): { data: TravelDatabase; place: PlaceItem; city: CityColumn } {
  const name = cleanString(input.name, 120);
  if (!name) throw new Error('Nama tempat wajib diisi.');
  const addedBy = cleanString(input.addedBy, 40) || 'Anonim';

  let cities = db.cities;
  let city: CityColumn | undefined;
  if (input.cityName && input.cityName.trim()) {
    const res = findOrCreateCityInList(cities, input.cityName.trim(), addedBy);
    cities = res.cities;
    city = res.city;
  } else if (input.cityId) {
    city = cities.find((c) => c.id === input.cityId);
  }
  if (!city) throw new Error('Pilih kota atau masukkan nama kota baru.');

  const now = new Date().toISOString();
  const place: PlaceItem = {
    id: makeId('place'),
    cityId: city.id,
    name,
    notes: cleanString(input.notes, 500),
    rating: parseRating(input.rating),
    visitedDate: parseVisitedDate(input.visitedDate),
    addedBy,
    createdAt: now,
    updatedAt: now,
    media: [],
  };

  const saved = saveLocalDatabase({
    ...db,
    cities,
    places: [...db.places, place],
  });
  return { data: saved, place, city };
}

export function updatePlaceLocal(
  db: TravelDatabase,
  placeId: string,
  patch: {
    name?: string;
    cityId?: string;
    cityName?: string;
    notes?: string;
    addedBy?: string;
    rating?: number | null;
    visitedDate?: string | null;
  }
): TravelDatabase {
  const target = db.places.find((p) => p.id === placeId);
  if (!target) throw new Error('Tempat tidak ditemukan.');

  let cities = db.cities;
  let nextCityId = target.cityId;
  const nextAddedBy =
    patch.addedBy !== undefined ? cleanString(patch.addedBy, 40) || 'Anonim' : target.addedBy;

  if (patch.cityName && patch.cityName.trim()) {
    const res = findOrCreateCityInList(cities, patch.cityName.trim(), nextAddedBy);
    cities = res.cities;
    nextCityId = res.city.id;
  } else if (patch.cityId && cities.some((c) => c.id === patch.cityId)) {
    nextCityId = patch.cityId;
  }

  let nextName = target.name;
  if (patch.name !== undefined) {
    const cleaned = cleanString(patch.name, 120);
    if (!cleaned) throw new Error('Nama tempat tidak boleh kosong.');
    nextName = cleaned;
  }

  const nextPlaces = db.places.map((p) =>
    p.id === placeId
      ? {
          ...p,
          name: nextName,
          cityId: nextCityId,
          notes: patch.notes !== undefined ? cleanString(patch.notes, 500) : p.notes,
          addedBy: nextAddedBy,
          rating: patch.rating !== undefined ? parseRating(patch.rating) : p.rating,
          visitedDate:
            patch.visitedDate !== undefined ? parseVisitedDate(patch.visitedDate) : p.visitedDate,
          updatedAt: new Date().toISOString(),
        }
      : p
  );

  return saveLocalDatabase({ ...db, cities, places: nextPlaces });
}

export async function deletePlaceLocal(
  db: TravelDatabase,
  placeId: string
): Promise<TravelDatabase> {
  const target = db.places.find((p) => p.id === placeId);
  if (target) {
    for (const m of target.media) {
      if (m.source !== 'starter') {
        await deleteMediaBlob(m.id);
      }
    }
  }
  return saveLocalDatabase({
    ...db,
    places: db.places.filter((p) => p.id !== placeId),
  });
}

export async function addMediaToPlaceLocal(
  db: TravelDatabase,
  placeId: string,
  files: FileList | File[],
  uploadedBy: string
): Promise<{ data: TravelDatabase; addedCount: number }> {
  const list = Array.from(files).slice(0, 10);
  if (list.length === 0) return { data: db, addedCount: 0 };

  const place = db.places.find((p) => p.id === placeId);
  if (!place) throw new Error('Tempat tidak ditemukan.');

  const now = new Date().toISOString();
  const safeBy = cleanString(uploadedBy, 40) || 'Anonim';
  const created: MediaItem[] = [];

  for (const file of list) {
    const isImage = ALLOWED_IMAGE_MIMES.has(file.type) || file.type.startsWith('image/');
    const isVideo = ALLOWED_VIDEO_MIMES.has(file.type) || file.type.startsWith('video/');
    if (!isImage && !isVideo) {
      throw new Error(`Tipe file tidak didukung: ${file.name}. Gunakan foto atau video.`);
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      throw new Error(`Ukuran file "${file.name}" melebihi batas 50 MB.`);
    }

    const mediaId = makeId('media');
    const objectUrl = await saveMediaBlob(mediaId, file);
    const mediaType: MediaType = isVideo ? 'video' : 'image';

    created.push({
      id: mediaId,
      type: mediaType,
      url: objectUrl,
      filename: cleanString(file.name, 120) || `${mediaId}.${isVideo ? 'mp4' : 'jpg'}`,
      originalName: cleanString(file.name, 120) || `${mediaId}.${isVideo ? 'mp4' : 'jpg'}`,
      mimeType: file.type || (isVideo ? 'video/mp4' : 'image/jpeg'),
      size: file.size,
      uploadedAt: now,
      uploadedBy: safeBy,
      nextcloudStatus: 'unconfigured',
      source: 'upload',
    });
  }

  const nextPlaces = db.places.map((p) =>
    p.id === placeId
      ? { ...p, media: [...p.media, ...created], updatedAt: now }
      : p
  );

  const saved = saveLocalDatabase({ ...db, places: nextPlaces });
  return { data: saved, addedCount: created.length };
}

export async function deleteMediaFromPlaceLocal(
  db: TravelDatabase,
  placeId: string,
  mediaId: string
): Promise<TravelDatabase> {
  const place = db.places.find((p) => p.id === placeId);
  const media = place?.media.find((m) => m.id === mediaId);
  if (media && media.source !== 'starter') {
    await deleteMediaBlob(media.id);
  }
  const now = new Date().toISOString();
  const nextPlaces = db.places.map((p) =>
    p.id === placeId
      ? { ...p, media: p.media.filter((m) => m.id !== mediaId), updatedAt: now }
      : p
  );
  return saveLocalDatabase({ ...db, places: nextPlaces });
}
