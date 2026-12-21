import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import net from 'net';
import multer from 'multer';
import { WebSocketServer, WebSocket } from 'ws';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_FILE = path.resolve(DATA_DIR, 'travel-data.json');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
type MediaType = 'image' | 'video';
type NextcloudBackupStatus = 'backed_up' | 'pending' | 'failed' | 'unconfigured';

interface MediaItem {
  id: string;
  type: MediaType;
  url: string;
  filename: string;
  originalName: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  uploadedBy: string;
  nextcloudStatus: NextcloudBackupStatus;
  nextcloudPath?: string;
  nextcloudError?: string;
  backedUpAt?: string;
  source?: 'upload' | 'starter';
}

interface PlaceItem {
  id: string;
  cityId: string;
  name: string;
  notes: string;
  rating: number | null;
  visitedDate?: string | null;
  addedBy: string;
  createdAt: string;
  updatedAt: string;
  media: MediaItem[];
}

interface CityColumn {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  createdBy: string;
}

interface TravelDatabase {
  cities: CityColumn[];
  places: PlaceItem[];
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Helpers & Security Validation
// ---------------------------------------------------------------------------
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
  if (value === null || value === undefined || value === '' || value === 'null') {
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  const rounded = Math.round(num);
  if (rounded < 1 || rounded > 5) return null;
  return rounded;
}

function parseVisitedDate(value: unknown): string | null {
  if (value === null || value === undefined || value === '' || value === 'null') {
    return null;
  }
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

function isSafeFilename(name: string): boolean {
  return /^[a-zA-Z0-9._-]+$/.test(name) && !name.includes('..');
}

function resolveContainedPath(baseDir: string, filename: string): string | null {
  if (!isSafeFilename(filename)) return null;
  const resolved = path.resolve(baseDir, filename);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    h === 'localhost' ||
    h === 'localhost.localdomain' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === 'metadata.google.internal'
  ) {
    return true;
  }

  const ipVersion = net.isIP(h);
  if (ipVersion === 4) {
    const parts = h.split('.').map(Number);
    if (parts.length !== 4) return true;
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (ipVersion === 6) {
    if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) {
      return true;
    }
    if (h.startsWith('::ffff:')) {
      return isPrivateOrLocalHostname(h.slice(7));
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Nextcloud WebDAV Backup Configuration
// ---------------------------------------------------------------------------
interface NextcloudConfig {
  baseUrl: string;
  username: string;
  appPassword: string;
  backupPath: string;
}

function getNextcloudConfig(): { config: NextcloudConfig | null; error?: string } {
  const rawUrl = (process.env.NEXTCLOUD_URL || '').trim();
  const username = (process.env.NEXTCLOUD_USERNAME || '').trim();
  const appPassword = (process.env.NEXTCLOUD_APP_PASSWORD || '').trim();
  const rawPath = (process.env.NEXTCLOUD_BACKUP_PATH || '/LaraseaTravelBackup').trim();

  if (!rawUrl || !username || !appPassword) {
    return { config: null };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { config: null, error: 'NEXTCLOUD_URL tidak valid.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { config: null, error: 'NEXTCLOUD_URL harus menggunakan https:// atau http://.' };
  }

  if (isPrivateOrLocalHostname(parsed.hostname)) {
    return {
      config: null,
      error: 'Host Nextcloud harus berupa domain publik atau IP eksternal yang valid.',
    };
  }

  const normalizedPath =
    '/' +
    rawPath
      .split('/')
      .map((seg) => seg.trim())
      .filter((seg) => seg && seg !== '.' && seg !== '..')
      .map((seg) => seg.replace(/[^a-zA-Z0-9._ -]/g, ''))
      .join('/');

  return {
    config: {
      baseUrl: parsed.origin + parsed.pathname.replace(/\/+$/, ''),
      username,
      appPassword,
      backupPath: normalizedPath === '/' ? '/LaraseaTravelBackup' : normalizedPath,
    },
  };
}

function buildAuthHeader(cfg: NextcloudConfig): string {
  const encoded = Buffer.from(`${cfg.username}:${cfg.appPassword}`, 'utf8').toString('base64');
  return `Basic ${encoded}`;
}

function buildDavFileUrl(cfg: NextcloudConfig, remoteRelPath: string): string {
  const encodedUser = encodeURIComponent(cfg.username);
  const encodedSegs = remoteRelPath
    .split('/')
    .filter(Boolean)
    .map((s) => encodeURIComponent(s))
    .join('/');
  return `${cfg.baseUrl}/remote.php/dav/files/${encodedUser}/${encodedSegs}`;
}

async function ensureNextcloudDir(cfg: NextcloudConfig, folderRelPath: string): Promise<void> {
  const segments = folderRelPath.split('/').filter(Boolean);
  let current = '';
  const auth = buildAuthHeader(cfg);

  for (const seg of segments) {
    current += `/${seg}`;
    const targetUrl = buildDavFileUrl(cfg, current);
    const resp = await fetch(targetUrl, {
      method: 'MKCOL',
      headers: { Authorization: auth },
      signal: AbortSignal.timeout(10000),
    });
    // 201 = created, 405 = already exists, 301/302 = already exists
    if (!resp.ok && resp.status !== 405 && resp.status !== 301 && resp.status !== 302) {
      throw new Error(`Gagal membuat folder Nextcloud (${resp.status})`);
    }
  }
}

async function uploadFileToNextcloud(
  cfg: NextcloudConfig,
  localPath: string,
  citySlug: string,
  filename: string,
  mimeType: string
): Promise<string> {
  const remoteDir = `${cfg.backupPath}/${citySlug}`.replace(/\/+/g, '/');
  await ensureNextcloudDir(cfg, remoteDir);

  const remotePath = `${remoteDir}/${filename}`;
  const targetUrl = buildDavFileUrl(cfg, remotePath);
  const buffer = await fs.promises.readFile(localPath);

  const resp = await fetch(targetUrl, {
    method: 'PUT',
    headers: {
      Authorization: buildAuthHeader(cfg),
      'Content-Type': mimeType || 'application/octet-stream',
      'Content-Length': String(buffer.byteLength),
    },
    body: buffer,
    signal: AbortSignal.timeout(30000),
  });

  if (!resp.ok && resp.status !== 201 && resp.status !== 204) {
    throw new Error(`Upload Nextcloud ditolak (${resp.status})`);
  }

  return remotePath;
}

function resolveMediaDiskPath(item: MediaItem): string | null {
  if (item.source === 'starter') {
    const base = item.url.split('/').pop() || '';
    const candidateDist = resolveContainedPath(path.resolve(ROOT_DIR, 'dist/src/assets/images'), base);
    if (candidateDist && fs.existsSync(candidateDist)) return candidateDist;
    const candidateSrc = resolveContainedPath(path.resolve(ROOT_DIR, 'src/assets/images'), base);
    if (candidateSrc && fs.existsSync(candidateSrc)) return candidateSrc;
    return null;
  }
  return resolveContainedPath(UPLOADS_DIR, item.filename);
}

// ---------------------------------------------------------------------------
// Persistent JSON Store (atomic write)
// ---------------------------------------------------------------------------
function createSeedDatabase(): TravelDatabase {
  const now = new Date().toISOString();
  const hasNc = Boolean(getNextcloudConfig().config);
  const defaultNcStatus: NextcloudBackupStatus = hasNc ? 'pending' : 'unconfigured';

  const cities: CityColumn[] = [
    { id: 'city-bali', name: 'Bali', slug: 'bali', createdAt: now, createdBy: 'Tim Larasea' },
    {
      id: 'city-yogyakarta',
      name: 'Yogyakarta',
      slug: 'yogyakarta',
      createdAt: now,
      createdBy: 'Tim Larasea',
    },
    {
      id: 'city-labuan-bajo',
      name: 'Labuan Bajo',
      slug: 'labuan-bajo',
      createdAt: now,
      createdBy: 'Tim Larasea',
    },
    {
      id: 'city-bandung',
      name: 'Bandung',
      slug: 'bandung',
      createdAt: now,
      createdBy: 'Tim Larasea',
    },
  ];

  const places: PlaceItem[] = [
    {
      id: 'place-uluwatu',
      cityId: 'city-bali',
      name: 'Tebing Uluwatu',
      notes: 'Waktu terbaik datang pukul 16.30 untuk cahaya senja di atas tebing karang.',
      rating: 5,
      addedBy: 'Raka',
      createdAt: now,
      updatedAt: now,
      media: [
        {
          id: 'media-bali-1',
          type: 'image',
          url: '/src/assets/images/bali_coastal_cliff_1797661614047.jpg',
          filename: 'bali_coastal_cliff_1797661614047.jpg',
          originalName: 'tebing-uluwatu-senja.jpg',
          mimeType: 'image/jpeg',
          size: 0,
          uploadedAt: now,
          uploadedBy: 'Raka',
          nextcloudStatus: defaultNcStatus,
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
      addedBy: 'Dimas',
      createdAt: now,
      updatedAt: now,
      media: [
        {
          id: 'media-jogja-1',
          type: 'image',
          url: '/src/assets/images/yogyakarta_temple_dawn_1797661614143.jpg',
          filename: 'yogyakarta_temple_dawn_1797661614143.jpg',
          originalName: 'yogyakarta-dawn.jpg',
          mimeType: 'image/jpeg',
          size: 0,
          uploadedAt: now,
          uploadedBy: 'Dimas',
          nextcloudStatus: defaultNcStatus,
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
      addedBy: 'Arif',
      createdAt: now,
      updatedAt: now,
      media: [
        {
          id: 'media-bajo-1',
          type: 'image',
          url: '/src/assets/images/labuan_bajo_island_1797661614254.jpg',
          filename: 'labuan_bajo_island_1797661614254.jpg',
          originalName: 'pulau-padar-pagi.jpg',
          mimeType: 'image/jpeg',
          size: 0,
          uploadedAt: now,
          uploadedBy: 'Arif',
          nextcloudStatus: defaultNcStatus,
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
      addedBy: 'Laras',
      createdAt: now,
      updatedAt: now,
      media: [
        {
          id: 'media-bandung-1',
          type: 'image',
          url: '/src/assets/images/bandung_pine_cafe_1797661614488.jpg',
          filename: 'bandung_pine_cafe_1797661614488.jpg',
          originalName: 'bandung-pinus-kopi.jpg',
          mimeType: 'image/jpeg',
          size: 0,
          uploadedAt: now,
          uploadedBy: 'Laras',
          nextcloudStatus: defaultNcStatus,
          source: 'starter',
        },
      ],
    },
  ];

  return { cities, places, updatedAt: now };
}

function loadDatabase(): TravelDatabase {
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      const parsed = JSON.parse(raw) as TravelDatabase;
      if (Array.isArray(parsed.cities) && Array.isArray(parsed.places)) {
        return parsed;
      }
    }
  } catch (err) {
    console.error('Gagal membaca database lokal, menggunakan data awal:', err);
  }
  const seed = createSeedDatabase();
  saveDatabase(seed);
  return seed;
}

function saveDatabase(data: TravelDatabase): void {
  data.updatedAt = new Date().toISOString();
  const tmpFile = `${DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

let db: TravelDatabase = loadDatabase();

// ---------------------------------------------------------------------------
// Multer Upload Configuration (Images & Videos)
// ---------------------------------------------------------------------------
const ALLOWED_MIME_MAP: Record<string, { ext: string; type: MediaType }> = {
  'image/jpeg': { ext: '.jpg', type: 'image' },
  'image/png': { ext: '.png', type: 'image' },
  'image/webp': { ext: '.webp', type: 'image' },
  'image/gif': { ext: '.gif', type: 'image' },
  'image/avif': { ext: '.avif', type: 'image' },
  'image/heic': { ext: '.heic', type: 'image' },
  'video/mp4': { ext: '.mp4', type: 'video' },
  'video/webm': { ext: '.webm', type: 'video' },
  'video/quicktime': { ext: '.mov', type: 'video' },
  'video/x-m4v': { ext: '.m4v', type: 'video' },
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const allowed = ALLOWED_MIME_MAP[file.mimetype];
    const ext = allowed ? allowed.ext : '.bin';
    const unique = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;
    cb(null, unique);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50 MB per file
    files: 10,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_MAP[file.mimetype]) {
      cb(new Error(`Tipe file tidak didukung: ${file.mimetype}. Gunakan foto atau video standar.`));
      return;
    }
    cb(null, true);
  },
});

// ---------------------------------------------------------------------------
// Express + WebSocket Real-Time Server
// ---------------------------------------------------------------------------
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcastUpdate(): void {
  const payload = JSON.stringify({ type: 'data:updated', data: db });
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'data:init', data: db }));
});

function buildNextcloudStatus() {
  const { config, error } = getNextcloudConfig();
  let totalMedia = 0;
  let backedUpCount = 0;
  let pendingCount = 0;
  let failedCount = 0;
  let unconfiguredCount = 0;

  for (const place of db.places) {
    for (const m of place.media) {
      totalMedia += 1;
      if (m.nextcloudStatus === 'backed_up') backedUpCount += 1;
      else if (m.nextcloudStatus === 'pending') pendingCount += 1;
      else if (m.nextcloudStatus === 'failed') failedCount += 1;
      else unconfiguredCount += 1;
    }
  }

  let urlHost: string | null = null;
  let usernameMasked: string | null = null;
  if (config) {
    try {
      urlHost = new URL(config.baseUrl).host;
    } catch {
      urlHost = null;
    }
    const u = config.username;
    usernameMasked = u.length <= 2 ? `${u[0] || '*'}*` : `${u.slice(0, 2)}${'*'.repeat(Math.min(u.length - 2, 6))}`;
  }

  return {
    configured: Boolean(config),
    configError: error || null,
    urlHost,
    usernameMasked,
    backupPath: config ? config.backupPath : (process.env.NEXTCLOUD_BACKUP_PATH || '/LaraseaTravelBackup'),
    totalMedia,
    backedUpCount,
    pendingCount,
    failedCount,
    unconfiguredCount,
  };
}

// Helper: find or create a city column
function findOrCreateCity(cityName: string, createdBy: string): CityColumn {
  const normalized = cityName.trim().toLowerCase();
  const existing = db.cities.find((c) => c.name.trim().toLowerCase() === normalized);
  if (existing) return existing;

  const baseSlug = slugify(cityName);
  let slug = baseSlug;
  let suffix = 2;
  while (db.cities.some((c) => c.slug === slug)) {
    slug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }

  const city: CityColumn = {
    id: `city-${crypto.randomUUID().slice(0, 8)}`,
    name: cleanString(cityName, 60),
    slug,
    createdAt: new Date().toISOString(),
    createdBy: cleanString(createdBy, 40) || 'Anonim',
  };
  db.cities.push(city);
  return city;
}

// Background Nextcloud backup for newly uploaded items
async function backupMediaItemInBackground(placeId: string, mediaId: string): Promise<void> {
  const { config, error } = getNextcloudConfig();
  const place = db.places.find((p) => p.id === placeId);
  const media = place?.media.find((m) => m.id === mediaId);
  if (!place || !media) return;

  if (!config) {
    media.nextcloudStatus = error ? 'failed' : 'unconfigured';
    media.nextcloudError = error;
    saveDatabase(db);
    broadcastUpdate();
    return;
  }

  const city = db.cities.find((c) => c.id === place.cityId);
  const citySlug = city ? city.slug : 'umum';
  const localPath = resolveMediaDiskPath(media);
  if (!localPath || !fs.existsSync(localPath)) {
    media.nextcloudStatus = 'failed';
    media.nextcloudError = 'File lokal tidak ditemukan.';
    saveDatabase(db);
    broadcastUpdate();
    return;
  }

  try {
    const remotePath = await uploadFileToNextcloud(
      config,
      localPath,
      citySlug,
      media.filename,
      media.mimeType
    );
    media.nextcloudStatus = 'backed_up';
    media.nextcloudPath = remotePath;
    media.nextcloudError = undefined;
    media.backedUpAt = new Date().toISOString();
  } catch (err) {
    media.nextcloudStatus = 'failed';
    media.nextcloudError = err instanceof Error ? err.message : 'Gagal backup ke Nextcloud.';
  }

  saveDatabase(db);
  broadcastUpdate();
}

// ---------------------------------------------------------------------------
// API Routes
// ---------------------------------------------------------------------------
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/download/cpanel-zip', (_req, res) => {
  const zipPath = path.resolve(ROOT_DIR, 'public/downloads/larasea-travel-cpanel.zip');
  if (!fs.existsSync(zipPath)) {
    res.status(404).json({ error: 'Paket ZIP cPanel belum tersedia.' });
    return;
  }
  res.download(zipPath, 'larasea-travel-cpanel.zip');
});

app.get('/api/data', (_req, res) => {
  res.json(db);
});

// Serve uploaded media safely with path confinement
app.get('/api/media/:filename', (req, res) => {
  const filename = String(req.params.filename || '');
  const resolved = resolveContainedPath(UPLOADS_DIR, filename);
  if (!resolved || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Media tidak ditemukan.' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(resolved);
});

// Cities
app.post('/api/cities', (req, res) => {
  const name = cleanString(req.body?.name, 60);
  const createdBy = cleanString(req.body?.createdBy, 40) || 'Anonim';
  if (!name) {
    res.status(400).json({ error: 'Nama kota wajib diisi.' });
    return;
  }
  const existing = db.cities.find((c) => c.name.trim().toLowerCase() === name.toLowerCase());
  if (existing) {
    res.status(200).json({ city: existing, alreadyExisted: true, data: db });
    return;
  }
  const city = findOrCreateCity(name, createdBy);
  saveDatabase(db);
  broadcastUpdate();
  res.status(201).json({ city, data: db });
});

app.patch('/api/cities/:id', (req, res) => {
  const city = db.cities.find((c) => c.id === req.params.id);
  if (!city) {
    res.status(404).json({ error: 'Kota tidak ditemukan.' });
    return;
  }
  const name = cleanString(req.body?.name, 60);
  if (!name) {
    res.status(400).json({ error: 'Nama kota tidak boleh kosong.' });
    return;
  }
  city.name = name;
  saveDatabase(db);
  broadcastUpdate();
  res.json({ city, data: db });
});

app.delete('/api/cities/:id', (req, res) => {
  const idx = db.cities.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Kota tidak ditemukan.' });
    return;
  }
  const cityId = db.cities[idx].id;
  // Clean up local uploaded media files belonging to places in this city
  const removedPlaces = db.places.filter((p) => p.cityId === cityId);
  for (const place of removedPlaces) {
    for (const m of place.media) {
      if (m.source !== 'starter') {
        const diskPath = resolveContainedPath(UPLOADS_DIR, m.filename);
        if (diskPath && fs.existsSync(diskPath)) {
          fs.unlinkSync(diskPath);
        }
      }
    }
  }
  db.places = db.places.filter((p) => p.cityId !== cityId);
  db.cities.splice(idx, 1);
  saveDatabase(db);
  broadcastUpdate();
  res.json({ ok: true, data: db });
});

// Places
app.post('/api/places', (req, res) => {
  const name = cleanString(req.body?.name, 120);
  const notes = cleanString(req.body?.notes, 500);
  const addedBy = cleanString(req.body?.addedBy, 40) || 'Anonim';
  const rating = parseRating(req.body?.rating);
  const visitedDate = parseVisitedDate(req.body?.visitedDate);
  const rawCityId = cleanString(req.body?.cityId, 80);
  const rawCityName = cleanString(req.body?.cityName, 60);

  if (!name) {
    res.status(400).json({ error: 'Nama tempat wajib diisi.' });
    return;
  }

  let city: CityColumn | undefined;
  if (rawCityName) {
    city = findOrCreateCity(rawCityName, addedBy);
  } else if (rawCityId) {
    city = db.cities.find((c) => c.id === rawCityId);
  }

  if (!city) {
    res.status(400).json({ error: 'Pilih kota atau masukkan nama kota baru.' });
    return;
  }

  const now = new Date().toISOString();
  const place: PlaceItem = {
    id: `place-${crypto.randomUUID().slice(0, 8)}`,
    cityId: city.id,
    name,
    notes,
    rating,
    visitedDate,
    addedBy,
    createdAt: now,
    updatedAt: now,
    media: [],
  };

  db.places.push(place);
  saveDatabase(db);
  broadcastUpdate();
  res.status(201).json({ place, city, data: db });
});

app.patch('/api/places/:id', (req, res) => {
  const place = db.places.find((p) => p.id === req.params.id);
  if (!place) {
    res.status(404).json({ error: 'Tempat tidak ditemukan.' });
    return;
  }

  if (req.body?.name !== undefined) {
    const nextName = cleanString(req.body.name, 120);
    if (!nextName) {
      res.status(400).json({ error: 'Nama tempat tidak boleh kosong.' });
      return;
    }
    place.name = nextName;
  }

  if (req.body?.notes !== undefined) {
    place.notes = cleanString(req.body.notes, 500);
  }

  if (req.body?.addedBy !== undefined) {
    const nextBy = cleanString(req.body.addedBy, 40);
    place.addedBy = nextBy || 'Anonim';
  }

  if (req.body?.rating !== undefined) {
    place.rating = parseRating(req.body.rating);
  }

  if (req.body?.visitedDate !== undefined) {
    place.visitedDate = parseVisitedDate(req.body.visitedDate);
  }

  const nextCityName = cleanString(req.body?.cityName, 60);
  const nextCityId = cleanString(req.body?.cityId, 80);
  if (nextCityName) {
    const city = findOrCreateCity(nextCityName, place.addedBy);
    place.cityId = city.id;
  } else if (nextCityId && db.cities.some((c) => c.id === nextCityId)) {
    place.cityId = nextCityId;
  }

  place.updatedAt = new Date().toISOString();
  saveDatabase(db);
  broadcastUpdate();
  res.json({ place, data: db });
});

app.delete('/api/places/:id', (req, res) => {
  const idx = db.places.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Tempat tidak ditemukan.' });
    return;
  }
  const [removed] = db.places.splice(idx, 1);
  for (const m of removed.media) {
    if (m.source !== 'starter') {
      const diskPath = resolveContainedPath(UPLOADS_DIR, m.filename);
      if (diskPath && fs.existsSync(diskPath)) {
        fs.unlinkSync(diskPath);
      }
    }
  }
  saveDatabase(db);
  broadcastUpdate();
  res.json({ ok: true, data: db });
});

// Media upload (photos & videos) + automatic Nextcloud backup
app.post('/api/places/:id/media', (req, res) => {
  upload.array('files', 10)(req, res, (err) => {
    if (err) {
      res.status(400).json({ error: err.message || 'Gagal mengunggah media.' });
      return;
    }

    const place = db.places.find((p) => p.id === req.params.id);
    const uploadedFiles = (req.files as Express.Multer.File[]) || [];

    if (!place) {
      for (const f of uploadedFiles) {
        const p = resolveContainedPath(UPLOADS_DIR, f.filename);
        if (p && fs.existsSync(p)) fs.unlinkSync(p);
      }
      res.status(404).json({ error: 'Tempat tidak ditemukan.' });
      return;
    }

    if (uploadedFiles.length === 0) {
      res.status(400).json({ error: 'Tidak ada file foto atau video yang dipilih.' });
      return;
    }

    const uploadedBy = cleanString(req.body?.uploadedBy, 40) || 'Anonim';
    const { config } = getNextcloudConfig();
    const initialStatus: NextcloudBackupStatus = config ? 'pending' : 'unconfigured';
    const now = new Date().toISOString();
    const created: MediaItem[] = [];

    for (const file of uploadedFiles) {
      const meta = ALLOWED_MIME_MAP[file.mimetype];
      const item: MediaItem = {
        id: `media-${crypto.randomUUID().slice(0, 8)}`,
        type: meta ? meta.type : 'image',
        url: `/api/media/${file.filename}`,
        filename: file.filename,
        originalName: cleanString(file.originalname, 120) || file.filename,
        mimeType: file.mimetype,
        size: file.size,
        uploadedAt: now,
        uploadedBy,
        nextcloudStatus: initialStatus,
        source: 'upload',
      };
      place.media.push(item);
      created.push(item);
    }

    place.updatedAt = now;
    saveDatabase(db);
    broadcastUpdate();

    // Trigger asynchronous real WebDAV backup for each uploaded file
    for (const item of created) {
      void backupMediaItemInBackground(place.id, item.id);
    }

    res.status(201).json({ media: created, data: db });
  });
});

app.delete('/api/places/:id/media/:mediaId', (req, res) => {
  const place = db.places.find((p) => p.id === req.params.id);
  if (!place) {
    res.status(404).json({ error: 'Tempat tidak ditemukan.' });
    return;
  }
  const idx = place.media.findIndex((m) => m.id === req.params.mediaId);
  if (idx === -1) {
    res.status(404).json({ error: 'Media tidak ditemukan.' });
    return;
  }
  const [removed] = place.media.splice(idx, 1);
  if (removed.source !== 'starter') {
    const diskPath = resolveContainedPath(UPLOADS_DIR, removed.filename);
    if (diskPath && fs.existsSync(diskPath)) {
      fs.unlinkSync(diskPath);
    }
  }
  place.updatedAt = new Date().toISOString();
  saveDatabase(db);
  broadcastUpdate();
  res.json({ ok: true, data: db });
});

// Nextcloud Backup Status / Test / Sync
app.get('/api/nextcloud/status', (_req, res) => {
  res.json(buildNextcloudStatus());
});

app.post('/api/nextcloud/test', async (_req, res) => {
  const { config, error } = getNextcloudConfig();
  if (!config) {
    res.status(400).json({
      ok: false,
      error:
        error ||
        'Nextcloud belum dikonfigurasi di environment server (NEXTCLOUD_URL, NEXTCLOUD_USERNAME, NEXTCLOUD_APP_PASSWORD).',
    });
    return;
  }

  try {
    const rootUrl = buildDavFileUrl(config, '');
    const resp = await fetch(rootUrl, {
      method: 'PROPFIND',
      headers: {
        Authorization: buildAuthHeader(config),
        Depth: '0',
      },
      signal: AbortSignal.timeout(10000),
    });

    if (resp.ok || resp.status === 207) {
      await ensureNextcloudDir(config, config.backupPath);
      res.json({
        ok: true,
        message: `Terhubung ke Nextcloud (${config.backupPath}). Folder backup siap digunakan.`,
      });
      return;
    }

    res.status(502).json({
      ok: false,
      error: `Server Nextcloud merespons dengan status ${resp.status}. Periksa username dan App Password.`,
    });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi server Nextcloud.',
    });
  }
});

app.post('/api/nextcloud/sync', async (_req, res) => {
  const { config, error } = getNextcloudConfig();
  if (!config) {
    res.status(400).json({
      ok: false,
      error:
        error ||
        'Nextcloud belum dikonfigurasi di environment server (NEXTCLOUD_URL, NEXTCLOUD_USERNAME, NEXTCLOUD_APP_PASSWORD).',
      status: buildNextcloudStatus(),
    });
    return;
  }

  let synced = 0;
  let failed = 0;

  for (const place of db.places) {
    const city = db.cities.find((c) => c.id === place.cityId);
    const citySlug = city ? city.slug : 'umum';
    for (const media of place.media) {
      if (media.nextcloudStatus === 'backed_up') continue;
      const diskPath = resolveMediaDiskPath(media);
      if (!diskPath || !fs.existsSync(diskPath)) {
        media.nextcloudStatus = 'failed';
        media.nextcloudError = 'File sumber tidak tersedia di disk server.';
        failed += 1;
        continue;
      }
      try {
        const remotePath = await uploadFileToNextcloud(
          config,
          diskPath,
          citySlug,
          media.filename,
          media.mimeType
        );
        media.nextcloudStatus = 'backed_up';
        media.nextcloudPath = remotePath;
        media.nextcloudError = undefined;
        media.backedUpAt = new Date().toISOString();
        synced += 1;
      } catch (err) {
        media.nextcloudStatus = 'failed';
        media.nextcloudError = err instanceof Error ? err.message : 'Gagal upload WebDAV.';
        failed += 1;
      }
    }
  }

  saveDatabase(db);
  broadcastUpdate();
  res.json({
    ok: true,
    synced,
    failed,
    status: buildNextcloudStatus(),
    data: db,
  });
});

// JSON error fallback for API
app.use('/api', (err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('API Error:', err);
  res.status(500).json({ error: 'Terjadi kesalahan pada server.' });
});

// ---------------------------------------------------------------------------
// Mount Vite in dev, static dist/ in production
// ---------------------------------------------------------------------------
async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Larasea Travel List running on http://localhost:${PORT}`);
  });
}

void startServer();
