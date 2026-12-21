import type { User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  CityColumn,
  MediaItem,
  MediaType,
  NextcloudBackupStatus,
  PlaceItem,
  TravelDatabase,
} from '../types';
import { OperationType, db, handleFirestoreError } from './firebase';
import { STARTER_URL_MAP, createSeedDatabase } from './localStore';

// Blueprint-synced constraints (mirrors firebase-blueprint.json & firestore.rules)
export const MAX_CITY_NAME = 60;
export const MAX_CITY_SLUG = 60;
export const MAX_PLACE_NAME = 120;
export const MAX_NOTES = 500;
export const MAX_AUTHOR = 40;
export const MAX_FILENAME = 160;
export const MAX_MIME = 100;
export const MAX_URL = 1000;
export const MAX_NC_PATH = 300;
export const MAX_MEDIA_BYTES = 50 * 1024 * 1024;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const CITIES_COLLECTION = 'cities';
const PLACES_COLLECTION = 'places';
const MEDIA_COLLECTION = 'media';

interface RawCityDoc {
  name?: unknown;
  slug?: unknown;
  createdBy?: unknown;
  createdByUid?: unknown;
  isPublic?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

interface RawPlaceDoc {
  cityId?: unknown;
  name?: unknown;
  notes?: unknown;
  rating?: unknown;
  visitedDate?: unknown;
  addedBy?: unknown;
  createdByUid?: unknown;
  isPublic?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

interface RawMediaDoc {
  placeId?: unknown;
  cityId?: unknown;
  type?: unknown;
  url?: unknown;
  filename?: unknown;
  originalName?: unknown;
  mimeType?: unknown;
  size?: unknown;
  uploadedBy?: unknown;
  createdByUid?: unknown;
  nextcloudStatus?: unknown;
  nextcloudPath?: unknown;
  source?: unknown;
  isPublic?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function cleanString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function slugifyCity(input: string): string {
  const base = input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_CITY_SLUG);
  return base || 'kota';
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
  if (!DATE_PATTERN.test(trimmed)) return null;
  const [y, m, d] = trimmed.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return trimmed;
}

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string' && val) return val;
  return new Date(0).toISOString();
}

function resolveMediaUrl(rawUrl: string, filename: string, source: 'upload' | 'starter'): string {
  if (source === 'starter' && STARTER_URL_MAP[filename]) {
    return STARTER_URL_MAP[filename];
  }
  if (/^https?:\/\/[^\s]+$/i.test(rawUrl)) return rawUrl;
  return rawUrl;
}

function parseCityDoc(id: string, raw: RawCityDoc): CityColumn {
  return {
    id,
    name: cleanString(raw.name, MAX_CITY_NAME) || 'Kota',
    slug: cleanString(raw.slug, MAX_CITY_SLUG) || slugifyCity(String(raw.name || 'kota')),
    createdAt: toIsoString(raw.createdAt),
    createdBy: cleanString(raw.createdBy, MAX_AUTHOR) || 'Anonim',
  };
}

function parseMediaDoc(id: string, raw: RawMediaDoc): MediaItem & { placeId: string; cityId: string } {
  const source: 'upload' | 'starter' = raw.source === 'starter' ? 'starter' : 'upload';
  const filename = cleanString(raw.filename, MAX_FILENAME) || id;
  const rawUrl = cleanString(raw.url, MAX_URL) || filename;
  const type: MediaType = raw.type === 'video' ? 'video' : 'image';
  const ncStatusRaw = raw.nextcloudStatus;
  const nextcloudStatus: NextcloudBackupStatus =
    ncStatusRaw === 'backed_up' ||
    ncStatusRaw === 'pending' ||
    ncStatusRaw === 'failed' ||
    ncStatusRaw === 'unconfigured'
      ? ncStatusRaw
      : 'unconfigured';

  return {
    id,
    placeId: cleanString(raw.placeId, 128),
    cityId: cleanString(raw.cityId, 128),
    type,
    url: resolveMediaUrl(rawUrl, filename, source),
    filename,
    originalName: cleanString(raw.originalName, MAX_FILENAME) || filename,
    mimeType: cleanString(raw.mimeType, MAX_MIME) || (type === 'video' ? 'video/mp4' : 'image/jpeg'),
    size: typeof raw.size === 'number' && Number.isFinite(raw.size) ? Math.max(0, Math.round(raw.size)) : 0,
    uploadedAt: toIsoString(raw.createdAt),
    uploadedBy: cleanString(raw.uploadedBy, MAX_AUTHOR) || 'Anonim',
    nextcloudStatus,
    nextcloudPath: cleanString(raw.nextcloudPath, MAX_NC_PATH) || undefined,
    source,
  };
}

function parsePlaceDoc(id: string, raw: RawPlaceDoc): PlaceItem {
  return {
    id,
    cityId: cleanString(raw.cityId, 128),
    name: cleanString(raw.name, MAX_PLACE_NAME) || 'Tempat',
    notes: cleanString(raw.notes, MAX_NOTES),
    rating: parseRating(raw.rating),
    visitedDate: parseVisitedDate(raw.visitedDate),
    addedBy: cleanString(raw.addedBy, MAX_AUTHOR) || 'Anonim',
    createdAt: toIsoString(raw.createdAt),
    updatedAt: toIsoString(raw.updatedAt),
    media: [],
  };
}

export function subscribeTravelDatabase(
  onData: (database: TravelDatabase, loadedFlags: { citiesLoaded: boolean; placesLoaded: boolean; mediaLoaded: boolean }) => void,
  onError: (err: unknown) => void
): () => void {
  let cities: CityColumn[] = [];
  let rawPlaces: PlaceItem[] = [];
  let mediaRows: Array<MediaItem & { placeId: string; cityId: string }> = [];
  let citiesLoaded = false;
  let placesLoaded = false;
  let mediaLoaded = false;

  const emit = () => {
    const mediaByPlace = new Map<string, MediaItem[]>();
    for (const m of mediaRows) {
      const { placeId, cityId: _cid, ...item } = m;
      const list = mediaByPlace.get(placeId);
      if (list) list.push(item);
      else mediaByPlace.set(placeId, [item]);
    }
    const sortedCities = [...cities].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const places: PlaceItem[] = [...rawPlaces]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((p) => ({
        ...p,
        media: [...(mediaByPlace.get(p.id) || [])].sort((a, b) =>
          a.uploadedAt.localeCompare(b.uploadedAt)
        ),
      }));

    onData(
      {
        cities: sortedCities,
        places,
        updatedAt: new Date().toISOString(),
      },
      { citiesLoaded, placesLoaded, mediaLoaded }
    );
  };

  const unsubs: Unsubscribe[] = [];

  const citiesQuery = query(
    collection(db, CITIES_COLLECTION),
    where('isPublic', '==', true),
    limit(100)
  );
  unsubs.push(
    onSnapshot(
      citiesQuery,
      (snap) => {
        cities = snap.docs.map((d) => parseCityDoc(d.id, d.data() as RawCityDoc));
        citiesLoaded = true;
        emit();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, CITIES_COLLECTION);
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    )
  );

  const placesQuery = query(
    collection(db, PLACES_COLLECTION),
    where('isPublic', '==', true),
    limit(300)
  );
  unsubs.push(
    onSnapshot(
      placesQuery,
      (snap) => {
        rawPlaces = snap.docs.map((d) => parsePlaceDoc(d.id, d.data() as RawPlaceDoc));
        placesLoaded = true;
        emit();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, PLACES_COLLECTION);
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    )
  );

  const mediaQuery = query(
    collection(db, MEDIA_COLLECTION),
    where('isPublic', '==', true),
    limit(600)
  );
  unsubs.push(
    onSnapshot(
      mediaQuery,
      (snap) => {
        mediaRows = snap.docs.map((d) => parseMediaDoc(d.id, d.data() as RawMediaDoc));
        mediaLoaded = true;
        emit();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, MEDIA_COLLECTION);
        } catch (wrapped) {
          onError(wrapped);
        }
      }
    )
  );

  return () => {
    for (const u of unsubs) u();
  };
}

function buildUniqueSlug(existingCities: CityColumn[], cityName: string): string {
  const base = slugifyCity(cityName);
  let slug = base;
  let suffix = 2;
  while (existingCities.some((c) => c.slug === slug)) {
    const suffixStr = `-${suffix}`;
    slug = `${base.slice(0, MAX_CITY_SLUG - suffixStr.length)}${suffixStr}`;
    suffix += 1;
  }
  return slug;
}

export async function createCityFirestore(
  user: User,
  existingCities: CityColumn[],
  name: string,
  createdBy: string
): Promise<{ city: CityColumn; alreadyExisted: boolean }> {
  const cleaned = cleanString(name, MAX_CITY_NAME);
  if (!cleaned) throw new Error('Nama kota wajib diisi.');

  const dup = existingCities.find((c) => c.name.trim().toLowerCase() === cleaned.toLowerCase());
  if (dup) return { city: dup, alreadyExisted: true };

  const id = makeId('city');
  const slug = buildUniqueSlug(existingCities, cleaned);
  const author = cleanString(createdBy, MAX_AUTHOR) || cleanString(user.displayName, MAX_AUTHOR) || 'Anonim';

  try {
    await setDoc(doc(db, CITIES_COLLECTION, id), {
      name: cleaned,
      slug,
      createdBy: author,
      createdByUid: user.uid,
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `${CITIES_COLLECTION}/${id}`);
  }

  return {
    city: {
      id,
      name: cleaned,
      slug,
      createdBy: author,
      createdAt: new Date().toISOString(),
    },
    alreadyExisted: false,
  };
}

export async function renameCityFirestore(cityId: string, name: string): Promise<void> {
  const cleaned = cleanString(name, MAX_CITY_NAME);
  if (!cleaned) throw new Error('Nama kota tidak boleh kosong.');
  const path = `${CITIES_COLLECTION}/${cityId}`;
  try {
    await updateDoc(doc(db, CITIES_COLLECTION, cityId), {
      name: cleaned,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteCityFirestore(
  currentDb: TravelDatabase,
  cityId: string
): Promise<{ deletedNextcloudPaths: string[] }> {
  const cityPlaces = currentDb.places.filter((p) => p.cityId === cityId);
  const deletedNextcloudPaths: string[] = [];

  try {
    const batch = writeBatch(db);
    for (const place of cityPlaces) {
      for (const m of place.media) {
        if (m.nextcloudPath) deletedNextcloudPaths.push(m.nextcloudPath);
        batch.delete(doc(db, MEDIA_COLLECTION, m.id));
      }
      batch.delete(doc(db, PLACES_COLLECTION, place.id));
    }
    batch.delete(doc(db, CITIES_COLLECTION, cityId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${CITIES_COLLECTION}/${cityId}`);
  }

  return { deletedNextcloudPaths };
}

export async function createPlaceFirestore(
  user: User,
  existingCities: CityColumn[],
  input: {
    name: string;
    cityId?: string;
    cityName?: string;
    notes: string;
    addedBy: string;
    rating: number | null;
    visitedDate: string | null;
  }
): Promise<{ placeId: string; city: CityColumn }> {
  const cleanedName = cleanString(input.name, MAX_PLACE_NAME);
  if (!cleanedName) throw new Error('Nama tempat wajib diisi.');
  const author =
    cleanString(input.addedBy, MAX_AUTHOR) || cleanString(user.displayName, MAX_AUTHOR) || 'Anonim';

  let city: CityColumn | undefined;
  if (input.cityName && input.cityName.trim()) {
    const createdCity = await createCityFirestore(user, existingCities, input.cityName.trim(), author);
    city = createdCity.city;
  } else if (input.cityId) {
    city = existingCities.find((c) => c.id === input.cityId);
  }
  if (!city) throw new Error('Pilih kota atau masukkan nama kota baru.');

  const placeId = makeId('place');
  const path = `${PLACES_COLLECTION}/${placeId}`;
  try {
    await setDoc(doc(db, PLACES_COLLECTION, placeId), {
      cityId: city.id,
      name: cleanedName,
      notes: cleanString(input.notes, MAX_NOTES),
      rating: parseRating(input.rating),
      visitedDate: parseVisitedDate(input.visitedDate),
      addedBy: author,
      createdByUid: user.uid,
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  return { placeId, city };
}

export async function updatePlaceRatingFirestore(placeId: string, rating: number | null): Promise<void> {
  const path = `${PLACES_COLLECTION}/${placeId}`;
  try {
    await updateDoc(doc(db, PLACES_COLLECTION, placeId), {
      rating: parseRating(rating),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updatePlaceVisitedDateFirestore(
  placeId: string,
  visitedDate: string | null
): Promise<void> {
  const path = `${PLACES_COLLECTION}/${placeId}`;
  try {
    await updateDoc(doc(db, PLACES_COLLECTION, placeId), {
      visitedDate: parseVisitedDate(visitedDate),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updatePlaceDetailsFirestore(
  user: User,
  existingCities: CityColumn[],
  placeId: string,
  payload: {
    name: string;
    cityId?: string;
    cityName?: string;
    notes: string;
    addedBy: string;
    rating: number | null;
    visitedDate: string | null;
  }
): Promise<void> {
  const cleanedName = cleanString(payload.name, MAX_PLACE_NAME);
  if (!cleanedName) throw new Error('Nama tempat tidak boleh kosong.');
  const author =
    cleanString(payload.addedBy, MAX_AUTHOR) || cleanString(user.displayName, MAX_AUTHOR) || 'Anonim';

  let targetCityId = payload.cityId;
  if (payload.cityName && payload.cityName.trim()) {
    const res = await createCityFirestore(user, existingCities, payload.cityName.trim(), author);
    targetCityId = res.city.id;
  }
  if (!targetCityId) throw new Error('Kota tujuan wajib dipilih.');

  const path = `${PLACES_COLLECTION}/${placeId}`;
  try {
    await updateDoc(doc(db, PLACES_COLLECTION, placeId), {
      cityId: targetCityId,
      name: cleanedName,
      notes: cleanString(payload.notes, MAX_NOTES),
      addedBy: author,
      rating: parseRating(payload.rating),
      visitedDate: parseVisitedDate(payload.visitedDate),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deletePlaceFirestore(
  currentDb: TravelDatabase,
  placeId: string
): Promise<{ deletedNextcloudPaths: string[] }> {
  const place = currentDb.places.find((p) => p.id === placeId);
  const deletedNextcloudPaths: string[] = [];

  try {
    const batch = writeBatch(db);
    if (place) {
      for (const m of place.media) {
        if (m.nextcloudPath) deletedNextcloudPaths.push(m.nextcloudPath);
        batch.delete(doc(db, MEDIA_COLLECTION, m.id));
      }
    }
    batch.delete(doc(db, PLACES_COLLECTION, placeId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${PLACES_COLLECTION}/${placeId}`);
  }

  return { deletedNextcloudPaths };
}

export async function createMediaRecordFirestore(
  user: User,
  input: {
    id?: string;
    placeId: string;
    cityId: string;
    type: MediaType;
    url: string;
    filename: string;
    originalName: string;
    mimeType: string;
    size: number;
    uploadedBy: string;
    nextcloudStatus: NextcloudBackupStatus;
    nextcloudPath: string;
    source: 'upload' | 'starter';
  }
): Promise<string> {
  const id = input.id || makeId('media');
  const path = `${MEDIA_COLLECTION}/${id}`;
  const safeUrl = cleanString(input.url, MAX_URL);
  const safeAuthor =
    cleanString(input.uploadedBy, MAX_AUTHOR) || cleanString(user.displayName, MAX_AUTHOR) || 'Anonim';

  try {
    await setDoc(doc(db, MEDIA_COLLECTION, id), {
      placeId: input.placeId,
      cityId: input.cityId,
      type: input.type,
      url: safeUrl,
      filename: cleanString(input.filename, MAX_FILENAME) || id,
      originalName: cleanString(input.originalName, MAX_FILENAME) || id,
      mimeType: cleanString(input.mimeType, MAX_MIME) || 'image/jpeg',
      size: Math.min(MAX_MEDIA_BYTES, Math.max(0, Math.round(input.size))),
      uploadedBy: safeAuthor,
      createdByUid: user.uid,
      nextcloudStatus: input.nextcloudStatus,
      nextcloudPath: cleanString(input.nextcloudPath, MAX_NC_PATH),
      source: input.source,
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
  return id;
}

export async function deleteMediaRecordFirestore(mediaId: string): Promise<void> {
  const path = `${MEDIA_COLLECTION}/${mediaId}`;
  try {
    await deleteDoc(doc(db, MEDIA_COLLECTION, mediaId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export function generateMediaId(): string {
  return makeId('media');
}

// Explicit user-triggered seed (never auto-runs on mount or empty snapshot)
export async function seedStarterDataToFirestore(user: User): Promise<void> {
  const seed = createSeedDatabase();
  const batch = writeBatch(db);

  for (const city of seed.cities) {
    batch.set(doc(db, CITIES_COLLECTION, city.id), {
      name: cleanString(city.name, MAX_CITY_NAME),
      slug: cleanString(city.slug, MAX_CITY_SLUG),
      createdBy: cleanString(city.createdBy, MAX_AUTHOR) || 'Tim Npl&Er',
      createdByUid: user.uid,
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  for (const place of seed.places) {
    batch.set(doc(db, PLACES_COLLECTION, place.id), {
      cityId: place.cityId,
      name: cleanString(place.name, MAX_PLACE_NAME),
      notes: cleanString(place.notes, MAX_NOTES),
      rating: parseRating(place.rating),
      visitedDate: parseVisitedDate(place.visitedDate),
      addedBy: cleanString(place.addedBy, MAX_AUTHOR) || 'Tim Npl&Er',
      createdByUid: user.uid,
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const m of place.media) {
      batch.set(doc(db, MEDIA_COLLECTION, m.id), {
        placeId: place.id,
        cityId: place.cityId,
        type: m.type,
        url: m.filename, // Store starter filename; client resolves bundled Vite asset
        filename: cleanString(m.filename, MAX_FILENAME),
        originalName: cleanString(m.originalName, MAX_FILENAME),
        mimeType: cleanString(m.mimeType, MAX_MIME),
        size: 0,
        uploadedBy: cleanString(m.uploadedBy, MAX_AUTHOR) || 'Tim Npl&Er',
        createdByUid: user.uid,
        nextcloudStatus: 'unconfigured',
        nextcloudPath: '',
        source: 'starter',
        isPublic: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'seed_starter');
  }
}
