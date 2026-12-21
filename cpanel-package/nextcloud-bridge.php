<?php
/**
 * Travel List Npl&Er — Nextcloud Media Bridge (PHP 7.4+ / 8.x)
 * Proxy aman di hosting cPanel agar foto & video dari web (GitHub Pages / AI Studio)
 * tersimpan langsung ke Nextcloud WebDAV tanpa membocorkan password ke browser.
 *
 * Endpoints:
 *   POST   ?action=upload          (Authorization: Bearer <Firebase ID Token>, multipart file)
 *   GET    ?action=file&path=...   (Streaming foto/video dengan dukungan Range untuk video)
 *   DELETE ?action=delete&path=... (Authorization: Bearer <Firebase ID Token>)
 */

declare(strict_types=1);

$CONFIG_FILE = __DIR__ . DIRECTORY_SEPARATOR . 'nextcloud-bridge.config.php';
if (!is_file($CONFIG_FILE)) {
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'File nextcloud-bridge.config.php belum dibuat.']);
    exit;
}

$CFG = require $CONFIG_FILE;

// ---------------------------------------------------------------------------
// CORS Handling
// ---------------------------------------------------------------------------
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowedOrigins = is_array($CFG['ALLOWED_ORIGINS'] ?? null) ? $CFG['ALLOWED_ORIGINS'] : [];
if ($origin !== '' && in_array($origin, $allowedOrigins, true)) {
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Vary: Origin');
    header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
    header('Access-Control-Allow-Headers: Authorization, Content-Type, Range');
    header('Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges');
}

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

header('X-Content-Type-Options: nosniff');

function bridge_json($data, int $status = 200): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

// ---------------------------------------------------------------------------
// Config & Path Safety
// ---------------------------------------------------------------------------
$ncBaseUrl = rtrim(trim((string) ($CFG['NEXTCLOUD_URL'] ?? '')), '/');
$ncUser    = trim((string) ($CFG['NEXTCLOUD_USERNAME'] ?? ''));
$ncPass    = trim((string) ($CFG['NEXTCLOUD_APP_PASSWORD'] ?? ''));
$ncRoot    = '/' . trim(str_replace('..', '', (string) ($CFG['NEXTCLOUD_BACKUP_PATH'] ?? '/TravelListNplEr')), '/');
$fbProjId  = trim((string) ($CFG['FIREBASE_PROJECT_ID'] ?? ''));
$publicUrl = rtrim(trim((string) ($CFG['PUBLIC_BRIDGE_URL'] ?? '')), '/');

if ($ncBaseUrl === '' || $ncUser === '' || $ncPass === '') {
    bridge_json(['error' => 'Kredensial Nextcloud belum diisi di nextcloud-bridge.config.php.'], 500);
}

function nc_url(string $baseUrl, string $user, string $remotePath): string {
    $segs = array_filter(explode('/', $remotePath), fn($s) => $s !== '');
    $enc = implode('/', array_map('rawurlencode', $segs));
    return $baseUrl . '/remote.php/dav/files/' . rawurlencode($user) . '/' . $enc;
}

function is_valid_backup_subpath(string $root, string $path): bool {
    if ($path === '' || strpos($path, '..') !== false || strpos($path, "\0") !== false) {
        return false;
    }
    $norm = '/' . trim($path, '/');
    return strpos($norm, $root . '/') === 0;
}

function slug_safe(string $val, string $fallback): string {
    $s = strtolower(trim($val));
    $s = preg_replace('/[^a-z0-9_-]+/', '-', $s) ?? '';
    $s = trim($s, '-');
    return $s !== '' ? substr($s, 0, 60) : $fallback;
}

// ---------------------------------------------------------------------------
// Firebase ID Token Verification (RS256 via Google Public X.509 Certs)
// ---------------------------------------------------------------------------
function b64url_decode_str(string $input): string {
    $rem = strlen($input) % 4;
    if ($rem > 0) $input .= str_repeat('=', 4 - $rem);
    $decoded = base64_decode(strtr($input, '-_', '+/'), true);
    return $decoded === false ? '' : $decoded;
}

function verify_firebase_bearer(string $projectId, array $allowedEmails, array $allowedAdminUids = []): array {
    if ($projectId === '') {
        bridge_json(['error' => 'FIREBASE_PROJECT_ID belum diatur.'], 500);
    }
    $authHeader = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if ($authHeader === '' && function_exists('getallheaders')) {
        $headers = getallheaders();
        if (is_array($headers)) {
            foreach ($headers as $k => $v) {
                if (strtolower((string) $k) === 'authorization') {
                    $authHeader = (string) $v;
                    break;
                }
            }
        }
    }
    if (!preg_match('/^Bearer\s+(.+)$/i', trim($authHeader), $m)) {
        bridge_json(['error' => 'Token autentikasi Firebase wajib disertakan.'], 401);
    }
    $jwt = trim($m[1]);
    $parts = explode('.', $jwt);
    if (count($parts) !== 3) {
        bridge_json(['error' => 'Format token tidak valid.'], 401);
    }

    $header  = json_decode(b64url_decode_str($parts[0]), true);
    $payload = json_decode(b64url_decode_str($parts[1]), true);
    $sig     = b64url_decode_str($parts[2]);

    if (!is_array($header) || !is_array($payload) || $sig === '') {
        bridge_json(['error' => 'Isi token tidak valid.'], 401);
    }
    if (($header['alg'] ?? '') !== 'RS256' || empty($header['kid'])) {
        bridge_json(['error' => 'Algoritma token tidak didukung.'], 401);
    }

    // Cache Google certs locally in /tmp for 1 hour
    $cacheFile = sys_get_temp_dir() . '/fb_certs_npler.json';
    $certs = null;
    if (is_file($cacheFile) && (time() - filemtime($cacheFile)) < 3600) {
        $certs = json_decode((string) file_get_contents($cacheFile), true);
    }
    if (!is_array($certs) || !isset($certs[$header['kid']])) {
        $ch = curl_init('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10]);
        $rawCerts = curl_exec($ch);
        curl_close($ch);
        $certs = is_string($rawCerts) ? json_decode($rawCerts, true) : null;
        if (is_array($certs)) {
            @file_put_contents($cacheFile, json_encode($certs));
        }
    }

    if (!is_array($certs) || empty($certs[$header['kid']])) {
        bridge_json(['error' => 'Kunci verifikasi Firebase tidak ditemukan.'], 401);
    }

    $signedData = $parts[0] . '.' . $parts[1];
    $ok = openssl_verify($signedData, $sig, $certs[$header['kid']], OPENSSL_ALGO_SHA256);
    if ($ok !== 1) {
        bridge_json(['error' => 'Tanda tangan token tidak sah.'], 401);
    }

    $now = time();
    $expectedIss = 'https://securetoken.google.com/' . $projectId;
    if (($payload['aud'] ?? '') !== $projectId
        || ($payload['iss'] ?? '') !== $expectedIss
        || empty($payload['sub'])
        || ($payload['exp'] ?? 0) < $now
        || ($payload['iat'] ?? ($now + 60)) > ($now + 60)) {
        bridge_json(['error' => 'Token sudah kedaluwarsa atau bukan milik proyek ini.'], 401);
    }
    $uid = (string) ($payload['sub'] ?? '');
    $isAllowedAdminUid = in_array($uid, $allowedAdminUids, true);
    if (!$isAllowedAdminUid && ($payload['email_verified'] ?? false) !== true) {
        bridge_json(['error' => 'Akun harus terverifikasi emailnya atau terdaftar di ALLOWED_ADMIN_UIDS.'], 403);
    }

    $email = strtolower((string) ($payload['email'] ?? ''));
    if (!$isAllowedAdminUid && count($allowedEmails) > 0) {
        $normAllowed = array_map('strtolower', $allowedEmails);
        if (!in_array($email, $normAllowed, true)) {
            bridge_json(['error' => 'Akun ini tidak diizinkan mengunggah ke Nextcloud.'], 403);
        }
    }

    return $payload;
}

function nc_mkcol_recursive(string $baseUrl, string $user, string $pass, string $dirPath): void {
    $segs = array_filter(explode('/', $dirPath), fn($s) => $s !== '');
    $curr = '';
    foreach ($segs as $seg) {
        $curr .= '/' . $seg;
        $ch = curl_init(nc_url($baseUrl, $user, $curr));
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST  => 'MKCOL',
            CURLOPT_USERPWD        => $user . ':' . $pass,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 15,
        ]);
        curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err  = curl_error($ch);
        curl_close($ch);
        if ($err !== '') {
            throw new RuntimeException('Koneksi Nextcloud gagal: ' . $err);
        }
        if ($code >= 400 && $code !== 405) {
            throw new RuntimeException("Gagal membuat folder Nextcloud (HTTP $code).");
        }
    }
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------
$action = strtolower((string) ($_GET['action'] ?? ''));
$method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));

// 1. Health ping
if ($action === 'status' && $method === 'GET') {
    bridge_json([
        'ok' => true,
        'configured' => true,
        'backupPath' => $ncRoot,
    ]);
}

// 2. Upload photo/video to Nextcloud WebDAV
if ($action === 'upload' && $method === 'POST') {
    $allowedEmails = is_array($CFG['ALLOWED_EMAILS'] ?? null) ? $CFG['ALLOWED_EMAILS'] : [];
    $allowedAdminUids = is_array($CFG['ALLOWED_ADMIN_UIDS'] ?? null) ? $CFG['ALLOWED_ADMIN_UIDS'] : [];
    verify_firebase_bearer($fbProjId, $allowedEmails, $allowedAdminUids);

    if (!isset($_FILES['file']) || !is_array($_FILES['file'])) {
        bridge_json(['error' => 'File tidak ditemukan.'], 400);
    }
    $f = $_FILES['file'];
    if (($f['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        bridge_json(['error' => 'Gagal menerima unggahan file.'], 400);
    }

    $size = (int) ($f['size'] ?? 0);
    if ($size <= 0 || $size > 50 * 1024 * 1024) {
        bridge_json(['error' => 'Ukuran file harus antara 1 byte hingga 50 MB.'], 400);
    }

    $tmpPath = (string) ($f['tmp_name'] ?? '');
    $finfo = function_exists('finfo_open') ? finfo_open(FILEINFO_MIME_TYPE) : false;
    $detectedMime = $finfo ? (string) finfo_file($finfo, $tmpPath) : (string) ($f['type'] ?? 'application/octet-stream');
    if ($finfo) finfo_close($finfo);

    $allowedExts = [
        'image/jpeg'      => 'jpg',
        'image/png'       => 'png',
        'image/webp'      => 'webp',
        'image/gif'       => 'gif',
        'image/avif'      => 'avif',
        'image/heic'      => 'heic',
        'video/mp4'       => 'mp4',
        'video/webm'      => 'webm',
        'video/quicktime' => 'mov',
        'video/x-m4v'     => 'm4v',
    ];

    if (!isset($allowedExts[$detectedMime])) {
        bridge_json(['error' => "Tipe file tidak didukung ($detectedMime)."], 400);
    }

    $citySlug = slug_safe((string) ($_POST['citySlug'] ?? 'kota'), 'kota');
    $mediaId  = slug_safe((string) ($_POST['mediaId'] ?? ''), 'media-' . bin2hex(random_bytes(5)));
    $ext      = $allowedExts[$detectedMime];
    $filename = $mediaId . '.' . $ext;
    $remoteDir  = $ncRoot . '/' . $citySlug;
    $remotePath = $remoteDir . '/' . $filename;

    try {
        nc_mkcol_recursive($ncBaseUrl, $ncUser, $ncPass, $remoteDir);
        $fh = fopen($tmpPath, 'rb');
        if (!$fh) {
            throw new RuntimeException('File sementara tidak dapat dibaca.');
        }
        $ch = curl_init(nc_url($ncBaseUrl, $ncUser, $remotePath));
        curl_setopt_array($ch, [
            CURLOPT_PUT            => true,
            CURLOPT_INFILE         => $fh,
            CURLOPT_INFILESIZE     => $size,
            CURLOPT_USERPWD        => $ncUser . ':' . $ncPass,
            CURLOPT_HTTPHEADER     => ['Content-Type: ' . $detectedMime],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 120,
        ]);
        curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err  = curl_error($ch);
        curl_close($ch);
        fclose($fh);

        if ($err !== '') {
            throw new RuntimeException('Upload ke Nextcloud gagal: ' . $err);
        }
        if ($code !== 200 && $code !== 201 && $code !== 204) {
            throw new RuntimeException("Upload ke Nextcloud ditolak (HTTP $code).");
        }
    } catch (Throwable $e) {
        bridge_json(['error' => $e->getMessage()], 502);
    }

    $viewUrl = $publicUrl . '?action=file&path=' . rawurlencode($remotePath);
    bridge_json([
        'ok' => true,
        'url' => $viewUrl,
        'nextcloudPath' => $remotePath,
        'filename' => $filename,
        'mimeType' => $detectedMime,
        'size' => $size,
    ], 201);
}

// 3. Stream media from Nextcloud (supports Range requests for video playback)
if ($action === 'file' && $method === 'GET') {
    $path = (string) ($_GET['path'] ?? '');
    if (!is_valid_backup_subpath($ncRoot, $path)) {
        http_response_code(400);
        exit('Path media tidak valid.');
    }

    $ch = curl_init(nc_url($ncBaseUrl, $ncUser, $path));
    $reqHeaders = [];
    if (!empty($_SERVER['HTTP_RANGE'])) {
        $reqHeaders[] = 'Range: ' . $_SERVER['HTTP_RANGE'];
    }

    curl_setopt_array($ch, [
        CURLOPT_USERPWD        => $ncUser . ':' . $ncPass,
        CURLOPT_HTTPHEADER     => $reqHeaders,
        CURLOPT_RETURNTRANSFER => false,
        CURLOPT_HEADER         => false,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_TIMEOUT        => 120,
        CURLOPT_HEADERFUNCTION => function ($ch, $headerLine) {
            $len = strlen($headerLine);
            if (preg_match('/^HTTP\/\S+\s+(\d+)/i', $headerLine, $m)) {
                http_response_code((int) $m[1]);
            } elseif (stripos($headerLine, 'Content-Type:') === 0
                || stripos($headerLine, 'Content-Length:') === 0
                || stripos($headerLine, 'Content-Range:') === 0
                || stripos($headerLine, 'Accept-Ranges:') === 0
                || stripos($headerLine, 'ETag:') === 0) {
                header(trim($headerLine));
            }
            return $len;
        },
    ]);

    header('Cache-Control: public, max-age=604800');
    curl_exec($ch);
    curl_close($ch);
    exit;
}

// 4. Delete media file from Nextcloud
if ($action === 'delete' && $method === 'DELETE') {
    $allowedEmails = is_array($CFG['ALLOWED_EMAILS'] ?? null) ? $CFG['ALLOWED_EMAILS'] : [];
    $allowedAdminUids = is_array($CFG['ALLOWED_ADMIN_UIDS'] ?? null) ? $CFG['ALLOWED_ADMIN_UIDS'] : [];
    verify_firebase_bearer($fbProjId, $allowedEmails, $allowedAdminUids);

    $path = (string) ($_GET['path'] ?? '');
    if (!is_valid_backup_subpath($ncRoot, $path)) {
        bridge_json(['error' => 'Path media tidak valid.'], 400);
    }

    $ch = curl_init(nc_url($ncBaseUrl, $ncUser, $path));
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST  => 'DELETE',
        CURLOPT_USERPWD        => $ncUser . ':' . $ncPass,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 20,
    ]);
    curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($code >= 400 && $code !== 404) {
        bridge_json(['error' => "Gagal menghapus file di Nextcloud (HTTP $code)."], 502);
    }

    bridge_json(['ok' => true]);
}

bridge_json(['error' => 'Action tidak dikenali.'], 404);
