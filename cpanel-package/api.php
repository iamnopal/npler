<?php
/**
 * Larasea Travel List — Backend API untuk Hosting cPanel (PHP 7.4+ / 8.x)
 * Menyimpan data kolaboratif ke data/travel-data.json,
 * menyimpan foto & video ke data/uploads/,
 * dan mencadangkan media ke Nextcloud melalui WebDAV.
 */

declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

$ROOT_DIR    = __DIR__;
$DATA_DIR    = $ROOT_DIR . DIRECTORY_SEPARATOR . 'data';
$UPLOADS_DIR = $DATA_DIR . DIRECTORY_SEPARATOR . 'uploads';
$DB_FILE     = $DATA_DIR . DIRECTORY_SEPARATOR . 'travel-data.json';
$CONFIG_FILE = $ROOT_DIR . DIRECTORY_SEPARATOR . 'config.php';

if (!is_dir($UPLOADS_DIR)) {
    @mkdir($UPLOADS_DIR, 0755, true);
}

// ---------------------------------------------------------------------------
// Load server-side config (config.php or environment variables)
// ---------------------------------------------------------------------------
function load_app_config(string $configFile): array {
    $cfg = [
        'NEXTCLOUD_URL'          => getenv('NEXTCLOUD_URL') ?: '',
        'NEXTCLOUD_USERNAME'     => getenv('NEXTCLOUD_USERNAME') ?: '',
        'NEXTCLOUD_APP_PASSWORD' => getenv('NEXTCLOUD_APP_PASSWORD') ?: '',
        'NEXTCLOUD_BACKUP_PATH'  => getenv('NEXTCLOUD_BACKUP_PATH') ?: '/LaraseaTravelBackup',
    ];
    if (is_file($configFile)) {
        $loaded = require $configFile;
        if (is_array($loaded)) {
            foreach ($cfg as $k => $v) {
                if (!empty($loaded[$k]) && is_string($loaded[$k])) {
                    $cfg[$k] = trim($loaded[$k]);
                }
            }
        }
    }
    return $cfg;
}

$APP_CONFIG = load_app_config($CONFIG_FILE);

// ---------------------------------------------------------------------------
// Helpers & Security
// ---------------------------------------------------------------------------
function send_json($payload, int $status = 200): void {
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function read_json_body(): array {
    $raw = file_get_contents('php://input');
    if (!$raw) return [];
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function clean_str($val, int $maxLen): string {
    if (!is_string($val)) return '';
    $s = trim($val);
    return function_exists('mb_substr') ? mb_substr($s, 0, $maxLen, 'UTF-8') : substr($s, 0, $maxLen);
}

function slugify(string $text): string {
    $s = strtolower($text);
    $s = preg_replace('/[^a-z0-9]+/', '-', $s) ?? 'kota';
    $s = trim($s, '-');
    return substr($s !== '' ? $s : 'kota', 0, 60);
}

function parse_rating($val): ?int {
    if ($val === null || $val === '' || $val === 'null') return null;
    if (!is_numeric($val)) return null;
    $r = (int) round((float) $val);
    return ($r >= 1 && $r <= 5) ? $r : null;
}

function parse_visited_date($val): ?string {
    if ($val === null || $val === '' || $val === 'null' || !is_string($val)) return null;
    $s = trim($val);
    if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $s, $m)) return null;
    if (!checkdate((int) $m[2], (int) $m[3], (int) $m[1])) return null;
    return $s;
}

function is_safe_filename(string $name): bool {
    return (bool) preg_match('/^[a-zA-Z0-9._-]+$/', $name) && strpos($name, '..') === false;
}

function resolve_contained(string $baseDir, string $filename): ?string {
    if (!is_safe_filename($filename)) return null;
    $realBase = realpath($baseDir);
    if ($realBase === false) return null;
    $candidate = $realBase . DIRECTORY_SEPARATOR . basename($filename);
    $realTarget = realpath($candidate);
    if ($realTarget === false) return null;
    if (strpos($realTarget, $realBase . DIRECTORY_SEPARATOR) !== 0) return null;
    return $realTarget;
}

function is_public_url(string $url): bool {
    $parts = parse_url($url);
    if (!$parts || empty($parts['scheme']) || empty($parts['host'])) return false;
    $scheme = strtolower($parts['scheme']);
    if ($scheme !== 'https' && $scheme !== 'http') return false;

    $host = strtolower(trim($parts['host'], '[]'));
    if ($host === 'localhost' || substr($host, -6) === '.local' || substr($host, -9) === '.internal') {
        return false;
    }

    if (filter_var($host, FILTER_VALIDATE_IP)) {
        return filter_var(
            $host,
            FILTER_VALIDATE_IP,
            FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE
        ) !== false;
    }

    $resolved = gethostbynamel($host);
    if (!$resolved || count($resolved) === 0) return false;
    foreach ($resolved as $ip) {
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) {
            return false;
        }
    }
    return true;
}

function get_nextcloud_config(array $appConfig): array {
    $url  = trim($appConfig['NEXTCLOUD_URL'] ?? '');
    $user = trim($appConfig['NEXTCLOUD_USERNAME'] ?? '');
    $pass = trim($appConfig['NEXTCLOUD_APP_PASSWORD'] ?? '');
    $path = trim($appConfig['NEXTCLOUD_BACKUP_PATH'] ?? '/LaraseaTravelBackup');

    if ($url === '' || $user === '' || $pass === '') {
        return ['config' => null, 'error' => null];
    }
    if (!is_public_url($url)) {
        return ['config' => null, 'error' => 'NEXTCLOUD_URL harus berupa domain publik http:// atau https:// yang valid.'];
    }

    $segs = array_filter(explode('/', $path), fn($s) => $s !== '' && $s !== '.' && $s !== '..');
    $cleanSegs = array_map(fn($s) => preg_replace('/[^a-zA-Z0-9._ -]/', '', trim($s)), $segs);
    $cleanSegs = array_filter($cleanSegs, fn($s) => $s !== '');
    $normPath = '/' . implode('/', $cleanSegs);
    if ($normPath === '/') $normPath = '/LaraseaTravelBackup';

    return [
        'config' => [
            'baseUrl'     => rtrim($url, '/'),
            'username'    => $user,
            'appPassword' => $pass,
            'backupPath'  => $normPath,
        ],
        'error' => null,
    ];
}

function nc_dav_url(array $cfg, string $remoteRelPath): string {
    $user = rawurlencode($cfg['username']);
    $segs = array_filter(explode('/', $remoteRelPath), fn($s) => $s !== '');
    $enc = implode('/', array_map('rawurlencode', $segs));
    return $cfg['baseUrl'] . '/remote.php/dav/files/' . $user . '/' . $enc;
}

function nc_ensure_dir(array $cfg, string $folderRelPath): void {
    $segs = array_filter(explode('/', $folderRelPath), fn($s) => $s !== '');
    $curr = '';
    foreach ($segs as $seg) {
        $curr .= '/' . $seg;
        $ch = curl_init(nc_dav_url($cfg, $curr));
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST  => 'MKCOL',
            CURLOPT_USERPWD        => $cfg['username'] . ':' . $cfg['appPassword'],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 12,
        ]);
        curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err  = curl_error($ch);
        curl_close($ch);
        if ($err !== '') {
            throw new RuntimeException('Koneksi Nextcloud gagal: ' . $err);
        }
        if ($code >= 400 && $code !== 405) {
            throw new RuntimeException("Gagal membuat folder Nextcloud ($code)");
        }
    }
}

function nc_upload_file(array $cfg, string $localPath, string $citySlug, string $filename, string $mimeType): string {
    $remoteDir = rtrim($cfg['backupPath'], '/') . '/' . $citySlug;
    nc_ensure_dir($cfg, $remoteDir);
    $remotePath = $remoteDir . '/' . $filename;
    $fh = fopen($localPath, 'rb');
    if (!$fh) {
        throw new RuntimeException('File lokal tidak dapat dibaca.');
    }
    $size = filesize($localPath) ?: 0;
    $ch = curl_init(nc_dav_url($cfg, $remotePath));
    curl_setopt_array($ch, [
        CURLOPT_PUT            => true,
        CURLOPT_INFILE         => $fh,
        CURLOPT_INFILESIZE     => $size,
        CURLOPT_USERPWD        => $cfg['username'] . ':' . $cfg['appPassword'],
        CURLOPT_HTTPHEADER     => ['Content-Type: ' . ($mimeType ?: 'application/octet-stream')],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 60,
    ]);
    curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err  = curl_error($ch);
    curl_close($ch);
    fclose($fh);

    if ($err !== '') {
        throw new RuntimeException('Upload Nextcloud gagal: ' . $err);
    }
    if ($code !== 200 && $code !== 201 && $code !== 204) {
        throw new RuntimeException("Upload Nextcloud ditolak ($code)");
    }
    return $remotePath;
}

function resolve_starter_path(string $rootDir, string $url): ?string {
    $base = basename(parse_url($url, PHP_URL_PATH) ?: '');
    if ($base === '') return null;
    $dir = $rootDir . DIRECTORY_SEPARATOR . 'src' . DIRECTORY_SEPARATOR . 'assets' . DIRECTORY_SEPARATOR . 'images';
    return resolve_contained($dir, $base);
}

// ---------------------------------------------------------------------------
// Database helpers (JSON file with flock)
// ---------------------------------------------------------------------------
function create_seed_db(array $appConfig): array {
    $now = gmdate('c');
    $nc = get_nextcloud_config($appConfig);
    $status = $nc['config'] ? 'pending' : 'unconfigured';

    return [
        'cities' => [
            ['id' => 'city-bali', 'name' => 'Bali', 'slug' => 'bali', 'createdAt' => $now, 'createdBy' => 'Tim Larasea'],
            ['id' => 'city-yogyakarta', 'name' => 'Yogyakarta', 'slug' => 'yogyakarta', 'createdAt' => $now, 'createdBy' => 'Tim Larasea'],
            ['id' => 'city-labuan-bajo', 'name' => 'Labuan Bajo', 'slug' => 'labuan-bajo', 'createdAt' => $now, 'createdBy' => 'Tim Larasea'],
            ['id' => 'city-bandung', 'name' => 'Bandung', 'slug' => 'bandung', 'createdAt' => $now, 'createdBy' => 'Tim Larasea'],
        ],
        'places' => [
            [
                'id' => 'place-uluwatu',
                'cityId' => 'city-bali',
                'name' => 'Tebing Uluwatu',
                'notes' => 'Waktu terbaik datang pukul 16.30 untuk cahaya senja di atas tebing karang.',
                'rating' => 5,
                'addedBy' => 'Raka',
                'createdAt' => $now,
                'updatedAt' => $now,
                'media' => [[
                    'id' => 'media-bali-1',
                    'type' => 'image',
                    'url' => '/src/assets/images/bali_coastal_cliff_1797661614047.jpg',
                    'filename' => 'bali_coastal_cliff_1797661614047.jpg',
                    'originalName' => 'tebing-uluwatu-senja.jpg',
                    'mimeType' => 'image/jpeg',
                    'size' => 0,
                    'uploadedAt' => $now,
                    'uploadedBy' => 'Raka',
                    'nextcloudStatus' => $status,
                    'source' => 'starter',
                ]],
            ],
            [
                'id' => 'place-canggu',
                'cityId' => 'city-bali',
                'name' => 'Kopi Pagi Pantai Batu Bolong',
                'notes' => 'Singgah sarapan sebelum lanjut jalan ke arah selatan.',
                'rating' => null,
                'addedBy' => 'Nadia',
                'createdAt' => $now,
                'updatedAt' => $now,
                'media' => [],
            ],
            [
                'id' => 'place-borobudur',
                'cityId' => 'city-yogyakarta',
                'name' => 'Sunrise Bukit & Stupa',
                'notes' => 'Berangkat sebelum subuh supaya masih dapat kabut tipis di lembah.',
                'rating' => 5,
                'addedBy' => 'Dimas',
                'createdAt' => $now,
                'updatedAt' => $now,
                'media' => [[
                    'id' => 'media-jogja-1',
                    'type' => 'image',
                    'url' => '/src/assets/images/yogyakarta_temple_dawn_1797661614143.jpg',
                    'filename' => 'yogyakarta_temple_dawn_1797661614143.jpg',
                    'originalName' => 'yogyakarta-dawn.jpg',
                    'mimeType' => 'image/jpeg',
                    'size' => 0,
                    'uploadedAt' => $now,
                    'uploadedBy' => 'Dimas',
                    'nextcloudStatus' => $status,
                    'source' => 'starter',
                ]],
            ],
            [
                'id' => 'place-prawirotaman',
                'cityId' => 'city-yogyakarta',
                'name' => 'Kawasan Prawirotaman',
                'notes' => 'Jelajah kedai kopi lokal, galeri kecil, dan kuliner malam.',
                'rating' => 4,
                'addedBy' => 'Sinta',
                'createdAt' => $now,
                'updatedAt' => $now,
                'media' => [],
            ],
            [
                'id' => 'place-padar',
                'cityId' => 'city-labuan-bajo',
                'name' => 'Puncak Pulau Padar',
                'notes' => 'Siapkan sepatu nyaman dan air minum untuk pendakian pagi.',
                'rating' => 5,
                'addedBy' => 'Arif',
                'createdAt' => $now,
                'updatedAt' => $now,
                'media' => [[
                    'id' => 'media-bajo-1',
                    'type' => 'image',
                    'url' => '/src/assets/images/labuan_bajo_island_1797661614254.jpg',
                    'filename' => 'labuan_bajo_island_1797661614254.jpg',
                    'originalName' => 'pulau-padar-pagi.jpg',
                    'mimeType' => 'image/jpeg',
                    'size' => 0,
                    'uploadedAt' => $now,
                    'uploadedBy' => 'Arif',
                    'nextcloudStatus' => $status,
                    'source' => 'starter',
                ]],
            ],
            [
                'id' => 'place-cikole',
                'cityId' => 'city-bandung',
                'name' => 'Paviliun Kopi Hutan Pinus',
                'notes' => 'Suasana tenang saat hujan ringan, cocok untuk santai bareng teman.',
                'rating' => 4,
                'addedBy' => 'Laras',
                'createdAt' => $now,
                'updatedAt' => $now,
                'media' => [[
                    'id' => 'media-bandung-1',
                    'type' => 'image',
                    'url' => '/src/assets/images/bandung_pine_cafe_1797661614488.jpg',
                    'filename' => 'bandung_pine_cafe_1797661614488.jpg',
                    'originalName' => 'bandung-pinus-kopi.jpg',
                    'mimeType' => 'image/jpeg',
                    'size' => 0,
                    'uploadedAt' => $now,
                    'uploadedBy' => 'Laras',
                    'nextcloudStatus' => $status,
                    'source' => 'starter',
                ]],
            ],
        ],
        'updatedAt' => $now,
    ];
}

function load_db(string $dbFile, array $appConfig): array {
    if (!is_file($dbFile)) {
        $seed = create_seed_db($appConfig);
        save_db($dbFile, $seed);
        return $seed;
    }
    $fp = fopen($dbFile, 'rb');
    if (!$fp) return create_seed_db($appConfig);
    flock($fp, LOCK_SH);
    $content = stream_get_contents($fp);
    flock($fp, LOCK_UN);
    fclose($fp);

    $parsed = json_decode($content ?: '', true);
    if (!is_array($parsed) || !isset($parsed['cities']) || !isset($parsed['places'])) {
        $seed = create_seed_db($appConfig);
        save_db($dbFile, $seed);
        return $seed;
    }
    return $parsed;
}

function save_db(string $dbFile, array &$data): void {
    $data['updatedAt'] = gmdate('c');
    $json = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $tmp = $dbFile . '.' . getmypid() . '.tmp';
    file_put_contents($tmp, $json, LOCK_EX);
    rename($tmp, $dbFile);
}

function find_or_create_city(array &$db, string $cityName, string $createdBy): array {
    $norm = strtolower(trim($cityName));
    foreach ($db['cities'] as $c) {
        if (strtolower(trim($c['name'])) === $norm) {
            return [$c, true];
        }
    }
    $baseSlug = slugify($cityName);
    $slug = $baseSlug;
    $suffix = 2;
    $existingSlugs = array_column($db['cities'], 'slug');
    while (in_array($slug, $existingSlugs, true)) {
        $slug = $baseSlug . '-' . $suffix;
        $suffix++;
    }
    $city = [
        'id' => 'city-' . bin2hex(random_bytes(4)),
        'name' => clean_str($cityName, 60),
        'slug' => $slug,
        'createdAt' => gmdate('c'),
        'createdBy' => clean_str($createdBy, 40) ?: 'Anonim',
    ];
    $db['cities'][] = $city;
    return [$city, false];
}

function build_nc_status(array $db, array $appConfig): array {
    $nc = get_nextcloud_config($appConfig);
    $cfg = $nc['config'];
    $total = $backed = $pending = $failed = $unconf = 0;

    foreach ($db['places'] as $p) {
        foreach ($p['media'] ?? [] as $m) {
            $total++;
            $st = $m['nextcloudStatus'] ?? 'unconfigured';
            if ($st === 'backed_up') $backed++;
            elseif ($st === 'pending') $pending++;
            elseif ($st === 'failed') $failed++;
            else $unconf++;
        }
    }

    $urlHost = null;
    $userMasked = null;
    if ($cfg) {
        $parsed = parse_url($cfg['baseUrl']);
        $urlHost = $parsed['host'] ?? null;
        $u = $cfg['username'];
        $userMasked = strlen($u) <= 2 ? substr($u, 0, 1) . '*' : substr($u, 0, 2) . str_repeat('*', min(strlen($u) - 2, 6));
    }

    return [
        'configured'        => (bool) $cfg,
        'configError'       => $nc['error'],
        'urlHost'           => $urlHost,
        'usernameMasked'    => $userMasked,
        'backupPath'        => $cfg ? $cfg['backupPath'] : ($appConfig['NEXTCLOUD_BACKUP_PATH'] ?: '/LaraseaTravelBackup'),
        'totalMedia'        => $total,
        'backedUpCount'     => $backed,
        'pendingCount'      => $pending,
        'failedCount'       => $failed,
        'unconfiguredCount' => $unconf,
    ];
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$reqUri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$route  = preg_replace('#^/api#', '', $reqUri);
if (isset($_GET['route']) && is_string($_GET['route'])) {
    $route = '/' . ltrim($_GET['route'], '/');
}
$route = '/' . trim($route, '/');

$db = load_db($DB_FILE, $APP_CONFIG);

// GET /api/health
if ($method === 'GET' && $route === '/health') {
    send_json(['ok' => true, 'runtime' => 'php']);
}

// GET /api/data
if ($method === 'GET' && $route === '/data') {
    send_json($db);
}

// GET /api/media/:filename
if ($method === 'GET' && preg_match('#^/media/([a-zA-Z0-9._-]+)$#', $route, $m)) {
    $resolved = resolve_contained($UPLOADS_DIR, $m[1]);
    if (!$resolved || !is_file($resolved)) {
        send_json(['error' => 'Media tidak ditemukan.'], 404);
    }
    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    $mime = $finfo ? (finfo_file($finfo, $resolved) ?: 'application/octet-stream') : 'application/octet-stream';
    if ($finfo) finfo_close($finfo);
    header('Content-Type: ' . $mime);
    header('Cache-Control: public, max-age=86400');
    header('Content-Length: ' . filesize($resolved));
    readfile($resolved);
    exit;
}

// POST /api/cities
if ($method === 'POST' && $route === '/cities') {
    $body = read_json_body();
    $name = clean_str($body['name'] ?? '', 60);
    $createdBy = clean_str($body['createdBy'] ?? '', 40) ?: 'Anonim';
    if ($name === '') send_json(['error' => 'Nama kota wajib diisi.'], 400);

    [$city, $existed] = find_or_create_city($db, $name, $createdBy);
    if (!$existed) save_db($DB_FILE, $db);
    send_json(['city' => $city, 'alreadyExisted' => $existed, 'data' => $db], $existed ? 200 : 201);
}

// PATCH /api/cities/:id
if ($method === 'PATCH' && preg_match('#^/cities/([a-zA-Z0-9_-]+)$#', $route, $m)) {
    $body = read_json_body();
    $name = clean_str($body['name'] ?? '', 60);
    if ($name === '') send_json(['error' => 'Nama kota tidak boleh kosong.'], 400);

    foreach ($db['cities'] as &$c) {
        if ($c['id'] === $m[1]) {
            $c['name'] = $name;
            save_db($DB_FILE, $db);
            send_json(['city' => $c, 'data' => $db]);
        }
    }
    send_json(['error' => 'Kota tidak ditemukan.'], 404);
}

// DELETE /api/cities/:id
if ($method === 'DELETE' && preg_match('#^/cities/([a-zA-Z0-9_-]+)$#', $route, $m)) {
    $cityId = $m[1];
    $found = false;
    $db['cities'] = array_values(array_filter($db['cities'], function ($c) use ($cityId, &$found) {
        if ($c['id'] === $cityId) { $found = true; return false; }
        return true;
    }));
    if (!$found) send_json(['error' => 'Kota tidak ditemukan.'], 404);

    $keptPlaces = [];
    foreach ($db['places'] as $p) {
        if ($p['cityId'] === $cityId) {
            foreach ($p['media'] ?? [] as $media) {
                if (($media['source'] ?? 'upload') !== 'starter') {
                    $disk = resolve_contained($UPLOADS_DIR, $media['filename'] ?? '');
                    if ($disk && is_file($disk)) @unlink($disk);
                }
            }
        } else {
            $keptPlaces[] = $p;
        }
    }
    $db['places'] = $keptPlaces;
    save_db($DB_FILE, $db);
    send_json(['ok' => true, 'data' => $db]);
}

// POST /api/places
if ($method === 'POST' && $route === '/places') {
    $body = read_json_body();
    $name = clean_str($body['name'] ?? '', 120);
    $notes = clean_str($body['notes'] ?? '', 500);
    $addedBy = clean_str($body['addedBy'] ?? '', 40) ?: 'Anonim';
    $rating = parse_rating($body['rating'] ?? null);
    $visitedDate = parse_visited_date($body['visitedDate'] ?? null);
    $cityName = clean_str($body['cityName'] ?? '', 60);
    $cityId = clean_str($body['cityId'] ?? '', 80);

    if ($name === '') send_json(['error' => 'Nama tempat wajib diisi.'], 400);

    $city = null;
    if ($cityName !== '') {
        [$city] = find_or_create_city($db, $cityName, $addedBy);
    } elseif ($cityId !== '') {
        foreach ($db['cities'] as $c) {
            if ($c['id'] === $cityId) { $city = $c; break; }
        }
    }
    if (!$city) send_json(['error' => 'Pilih kota atau masukkan nama kota baru.'], 400);

    $now = gmdate('c');
    $place = [
        'id' => 'place-' . bin2hex(random_bytes(4)),
        'cityId' => $city['id'],
        'name' => $name,
        'notes' => $notes,
        'rating' => $rating,
        'visitedDate' => $visitedDate,
        'addedBy' => $addedBy,
        'createdAt' => $now,
        'updatedAt' => $now,
        'media' => [],
    ];
    $db['places'][] = $place;
    save_db($DB_FILE, $db);
    send_json(['place' => $place, 'city' => $city, 'data' => $db], 201);
}

// PATCH /api/places/:id
if ($method === 'PATCH' && preg_match('#^/places/([a-zA-Z0-9_-]+)$#', $route, $m)) {
    $body = read_json_body();
    foreach ($db['places'] as &$p) {
        if ($p['id'] !== $m[1]) continue;

        if (array_key_exists('name', $body)) {
            $nextName = clean_str($body['name'], 120);
            if ($nextName === '') send_json(['error' => 'Nama tempat tidak boleh kosong.'], 400);
            $p['name'] = $nextName;
        }
        if (array_key_exists('notes', $body)) {
            $p['notes'] = clean_str($body['notes'], 500);
        }
        if (array_key_exists('addedBy', $body)) {
            $p['addedBy'] = clean_str($body['addedBy'], 40) ?: 'Anonim';
        }
        if (array_key_exists('rating', $body)) {
            $p['rating'] = parse_rating($body['rating']);
        }
        if (array_key_exists('visitedDate', $body)) {
            $p['visitedDate'] = parse_visited_date($body['visitedDate']);
        }
        $nextCityName = clean_str($body['cityName'] ?? '', 60);
        $nextCityId   = clean_str($body['cityId'] ?? '', 80);
        if ($nextCityName !== '') {
            [$city] = find_or_create_city($db, $nextCityName, $p['addedBy']);
            $p['cityId'] = $city['id'];
        } elseif ($nextCityId !== '') {
            foreach ($db['cities'] as $c) {
                if ($c['id'] === $nextCityId) { $p['cityId'] = $c['id']; break; }
            }
        }
        $p['updatedAt'] = gmdate('c');
        save_db($DB_FILE, $db);
        send_json(['place' => $p, 'data' => $db]);
    }
    send_json(['error' => 'Tempat tidak ditemukan.'], 404);
}

// DELETE /api/places/:id
if ($method === 'DELETE' && preg_match('#^/places/([a-zA-Z0-9_-]+)$#', $route, $m)) {
    $found = false;
    $kept = [];
    foreach ($db['places'] as $p) {
        if ($p['id'] === $m[1]) {
            $found = true;
            foreach ($p['media'] ?? [] as $media) {
                if (($media['source'] ?? 'upload') !== 'starter') {
                    $disk = resolve_contained($UPLOADS_DIR, $media['filename'] ?? '');
                    if ($disk && is_file($disk)) @unlink($disk);
                }
            }
        } else {
            $kept[] = $p;
        }
    }
    if (!$found) send_json(['error' => 'Tempat tidak ditemukan.'], 404);
    $db['places'] = $kept;
    save_db($DB_FILE, $db);
    send_json(['ok' => true, 'data' => $db]);
}

// POST /api/places/:id/media
if ($method === 'POST' && preg_match('#^/places/([a-zA-Z0-9_-]+)/media$#', $route, $m)) {
    $placeIndex = -1;
    foreach ($db['places'] as $i => $p) {
        if ($p['id'] === $m[1]) { $placeIndex = $i; break; }
    }
    if ($placeIndex === -1) send_json(['error' => 'Tempat tidak ditemukan.'], 404);

    if (empty($_FILES['files'])) {
        send_json(['error' => 'Tidak ada file foto atau video yang dipilih.'], 400);
    }

    $allowedMime = [
        'image/jpeg'      => ['ext' => '.jpg',  'type' => 'image'],
        'image/png'       => ['ext' => '.png',  'type' => 'image'],
        'image/webp'      => ['ext' => '.webp', 'type' => 'image'],
        'image/gif'       => ['ext' => '.gif',  'type' => 'image'],
        'image/avif'      => ['ext' => '.avif', 'type' => 'image'],
        'video/mp4'       => ['ext' => '.mp4',  'type' => 'video'],
        'video/webm'      => ['ext' => '.webm', 'type' => 'video'],
        'video/quicktime' => ['ext' => '.mov',  'type' => 'video'],
        'video/x-m4v'     => ['ext' => '.m4v',  'type' => 'video'],
    ];

    $filesField = $_FILES['files'];
    $count = is_array($filesField['name']) ? count($filesField['name']) : 1;
    $uploadedBy = clean_str($_POST['uploadedBy'] ?? '', 40) ?: 'Anonim';

    $nc = get_nextcloud_config($APP_CONFIG);
    $cfg = $nc['config'];

    $citySlug = 'umum';
    foreach ($db['cities'] as $c) {
        if ($c['id'] === $db['places'][$placeIndex]['cityId']) {
            $citySlug = $c['slug'];
            break;
        }
    }

    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    $created = [];
    $now = gmdate('c');

    for ($i = 0; $i < min($count, 10); $i++) {
        $origName = is_array($filesField['name']) ? $filesField['name'][$i] : $filesField['name'];
        $tmpName  = is_array($filesField['tmp_name']) ? $filesField['tmp_name'][$i] : $filesField['tmp_name'];
        $errCode  = is_array($filesField['error']) ? $filesField['error'][$i] : $filesField['error'];
        $size     = is_array($filesField['size']) ? $filesField['size'][$i] : $filesField['size'];

        if ($errCode !== UPLOAD_ERR_OK || !is_uploaded_file($tmpName)) continue;
        if ($size > 50 * 1024 * 1024) continue;

        $mime = $finfo ? (finfo_file($finfo, $tmpName) ?: '') : '';
        if (!isset($allowedMime[$mime])) continue;

        $meta = $allowedMime[$mime];
        $filename = time() . '-' . bin2hex(random_bytes(4)) . $meta['ext'];
        $dest = $UPLOADS_DIR . DIRECTORY_SEPARATOR . $filename;

        if (!move_uploaded_file($tmpName, $dest)) continue;

        $ncStatus = $cfg ? 'pending' : 'unconfigured';
        $ncPath = null;
        $ncErr = null;
        $backedUpAt = null;

        if ($cfg && function_exists('curl_init')) {
            try {
                $ncPath = nc_upload_file($cfg, $dest, $citySlug, $filename, $mime);
                $ncStatus = 'backed_up';
                $backedUpAt = gmdate('c');
            } catch (Throwable $e) {
                $ncStatus = 'failed';
                $ncErr = $e->getMessage();
            }
        }

        $item = [
            'id' => 'media-' . bin2hex(random_bytes(4)),
            'type' => $meta['type'],
            'url' => '/api/media/' . $filename,
            'filename' => $filename,
            'originalName' => clean_str(basename($origName), 120) ?: $filename,
            'mimeType' => $mime,
            'size' => (int) $size,
            'uploadedAt' => $now,
            'uploadedBy' => $uploadedBy,
            'nextcloudStatus' => $ncStatus,
            'source' => 'upload',
        ];
        if ($ncPath) $item['nextcloudPath'] = $ncPath;
        if ($ncErr) $item['nextcloudError'] = $ncErr;
        if ($backedUpAt) $item['backedUpAt'] = $backedUpAt;

        $db['places'][$placeIndex]['media'][] = $item;
        $created[] = $item;
    }
    if ($finfo) finfo_close($finfo);

    if (count($created) === 0) {
        send_json(['error' => 'Format file tidak didukung atau ukuran melebihi batas server PHP.'], 400);
    }

    $db['places'][$placeIndex]['updatedAt'] = $now;
    save_db($DB_FILE, $db);
    send_json(['media' => $created, 'data' => $db], 201);
}

// DELETE /api/places/:id/media/:mediaId
if ($method === 'DELETE' && preg_match('#^/places/([a-zA-Z0-9_-]+)/media/([a-zA-Z0-9_-]+)$#', $route, $m)) {
    foreach ($db['places'] as &$p) {
        if ($p['id'] !== $m[1]) continue;
        $kept = [];
        $found = false;
        foreach ($p['media'] ?? [] as $media) {
            if ($media['id'] === $m[2]) {
                $found = true;
                if (($media['source'] ?? 'upload') !== 'starter') {
                    $disk = resolve_contained($UPLOADS_DIR, $media['filename'] ?? '');
                    if ($disk && is_file($disk)) @unlink($disk);
                }
            } else {
                $kept[] = $media;
            }
        }
        if (!$found) send_json(['error' => 'Media tidak ditemukan.'], 404);
        $p['media'] = $kept;
        $p['updatedAt'] = gmdate('c');
        save_db($DB_FILE, $db);
        send_json(['ok' => true, 'data' => $db]);
    }
    send_json(['error' => 'Tempat tidak ditemukan.'], 404);
}

// GET /api/nextcloud/status
if ($method === 'GET' && $route === '/nextcloud/status') {
    send_json(build_nc_status($db, $APP_CONFIG));
}

// POST /api/nextcloud/test
if ($method === 'POST' && $route === '/nextcloud/test') {
    $nc = get_nextcloud_config($APP_CONFIG);
    $cfg = $nc['config'];
    if (!$cfg) {
        send_json([
            'ok' => false,
            'error' => $nc['error'] ?: 'Nextcloud belum dikonfigurasi di config.php. Buka install.php atau edit config.php di cPanel.',
        ], 400);
    }
    if (!function_exists('curl_init')) {
        send_json(['ok' => false, 'error' => 'Ekstensi PHP cURL belum aktif di hosting cPanel Anda.'], 500);
    }
    try {
        $ch = curl_init(nc_dav_url($cfg, ''));
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST  => 'PROPFIND',
            CURLOPT_USERPWD        => $cfg['username'] . ':' . $cfg['appPassword'],
            CURLOPT_HTTPHEADER     => ['Depth: 0'],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 12,
        ]);
        curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err  = curl_error($ch);
        curl_close($ch);

        if ($err !== '') send_json(['ok' => false, 'error' => $err], 502);
        if (($code >= 200 && $code < 300) || $code === 207) {
            nc_ensure_dir($cfg, $cfg['backupPath']);
            send_json(['ok' => true, 'message' => 'Terhubung ke Nextcloud (' . $cfg['backupPath'] . '). Folder backup siap digunakan.']);
        }
        send_json(['ok' => false, 'error' => "Nextcloud merespons dengan status $code. Periksa username & App Password."], 502);
    } catch (Throwable $e) {
        send_json(['ok' => false, 'error' => $e->getMessage()], 502);
    }
}

// POST /api/nextcloud/sync
if ($method === 'POST' && $route === '/nextcloud/sync') {
    $nc = get_nextcloud_config($APP_CONFIG);
    $cfg = $nc['config'];
    if (!$cfg) {
        send_json([
            'ok' => false,
            'error' => $nc['error'] ?: 'Nextcloud belum dikonfigurasi di config.php.',
            'status' => build_nc_status($db, $APP_CONFIG),
        ], 400);
    }

    $synced = 0;
    $failed = 0;
    $citySlugMap = [];
    foreach ($db['cities'] as $c) {
        $citySlugMap[$c['id']] = $c['slug'];
    }

    foreach ($db['places'] as &$p) {
        $citySlug = $citySlugMap[$p['cityId']] ?? 'umum';
        foreach ($p['media'] as &$media) {
            if (($media['nextcloudStatus'] ?? '') === 'backed_up') continue;
            $disk = (($media['source'] ?? 'upload') === 'starter')
                ? resolve_starter_path($ROOT_DIR, $media['url'] ?? '')
                : resolve_contained($UPLOADS_DIR, $media['filename'] ?? '');
            if (!$disk || !is_file($disk)) {
                $media['nextcloudStatus'] = 'failed';
                $media['nextcloudError'] = 'File lokal tidak ditemukan.';
                $failed++;
                continue;
            }
            try {
                $remotePath = nc_upload_file($cfg, $disk, $citySlug, $media['filename'], $media['mimeType'] ?? 'application/octet-stream');
                $media['nextcloudStatus'] = 'backed_up';
                $media['nextcloudPath'] = $remotePath;
                unset($media['nextcloudError']);
                $media['backedUpAt'] = gmdate('c');
                $synced++;
            } catch (Throwable $e) {
                $media['nextcloudStatus'] = 'failed';
                $media['nextcloudError'] = $e->getMessage();
                $failed++;
            }
        }
    }

    save_db($DB_FILE, $db);
    send_json([
        'ok' => true,
        'synced' => $synced,
        'failed' => $failed,
        'status' => build_nc_status($db, $APP_CONFIG),
        'data' => $db,
    ]);
}

send_json(['error' => 'Endpoint tidak ditemukan.'], 404);
