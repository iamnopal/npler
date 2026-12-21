<?php
/**
 * Installer 1-Klik Larasea Travel List untuk cPanel
 * Buka https://travel.laraseastudio.co-id.id/install.php setelah Extract ZIP.
 * Setelah selesai dipasang, installer otomatis mengunci dirinya sendiri.
 */

declare(strict_types=1);

$ROOT_DIR    = __DIR__;
$DATA_DIR    = $ROOT_DIR . DIRECTORY_SEPARATOR . 'data';
$UPLOADS_DIR = $DATA_DIR . DIRECTORY_SEPARATOR . 'uploads';
$LOCK_FILE   = $DATA_DIR . DIRECTORY_SEPARATOR . '.installed';
$CONFIG_FILE = $ROOT_DIR . DIRECTORY_SEPARATOR . 'config.php';

if (!is_dir($UPLOADS_DIR)) {
    @mkdir($UPLOADS_DIR, 0755, true);
}

$isLocked = is_file($LOCK_FILE) || is_file($CONFIG_FILE);

// Self-delete action after setup
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'delete_self' && $isLocked) {
    @unlink(__FILE__);
    header('Location: /');
    exit;
}

$phpOk    = version_compare(PHP_VERSION, '7.4.0', '>=');
$curlOk   = function_exists('curl_init');
$finfoOk  = function_exists('finfo_open');
$dataOk   = is_dir($UPLOADS_DIR) && is_writable($UPLOADS_DIR);
$allReady = $phpOk && $curlOk && $finfoOk && $dataOk;

$error = '';
$done  = false;

if (!$isLocked && $_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['action']) && $_POST['action'] === 'install') {
    if (!$allReady) {
        $error = 'Beberapa syarat server belum terpenuhi. Periksa checklist di bawah.';
    } else {
        $ncUrl  = trim((string) ($_POST['nc_url'] ?? ''));
        $ncUser = trim((string) ($_POST['nc_user'] ?? ''));
        $ncPass = trim((string) ($_POST['nc_pass'] ?? ''));
        $ncPath = trim((string) ($_POST['nc_path'] ?? '/LaraseaTravelBackup'));
        if ($ncPath === '') $ncPath = '/LaraseaTravelBackup';

        if ($ncUrl !== '') {
            $parsed = parse_url($ncUrl);
            $scheme = strtolower($parsed['scheme'] ?? '');
            $host = strtolower(trim($parsed['host'] ?? '', '[]'));
            $validPublic = ($scheme === 'https' || $scheme === 'http') && $host !== '' && $host !== 'localhost' && substr($host, -6) !== '.local';
            if ($validPublic && filter_var($host, FILTER_VALIDATE_IP)) {
                $validPublic = filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) !== false;
            }
            if (!$validPublic) {
                $error = 'URL Nextcloud harus menggunakan domain publik http:// atau https:// yang valid.';
            }
        }

        if ($error === '') {
            $export = "<?php\nreturn " . var_export([
                'NEXTCLOUD_URL'          => $ncUrl,
                'NEXTCLOUD_USERNAME'     => $ncUser,
                'NEXTCLOUD_APP_PASSWORD' => $ncPass,
                'NEXTCLOUD_BACKUP_PATH'  => $ncPath,
            ], true) . ";\n";

            if (@file_put_contents($CONFIG_FILE, $export, LOCK_EX) === false) {
                $error = 'Gagal menulis config.php. Pastikan izin folder subdomain adalah 755.';
            } else {
                @chmod($CONFIG_FILE, 0600);
                @file_put_contents($LOCK_FILE, gmdate('c'), LOCK_EX);
                $isLocked = true;
                $done = true;
            }
        }
    }
}

function h(string $s): string {
    return htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
}
?>
<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Installer — Larasea Travel List</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #f8f9fa; color: #111827; padding: 32px 16px; }
    .card { max-width: 560px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 28px; box-shadow: 0 1px 3px rgba(15,23,42,.04); }
    h1 { font-size: 22px; margin: 0 0 6px; }
    p.sub { font-size: 13px; color: #526071; margin: 0 0 20px; line-height: 1.5; }
    .checks { list-style: none; padding: 0; margin: 0 0 20px; border-top: 1px solid #f1f5f9; }
    .checks li { display: flex; justify-content: space-between; font-size: 13px; padding: 10px 0; border-bottom: 1px solid #f1f5f9; }
    .ok { color: #047857; font-weight: 600; }
    .bad { color: #b91c1c; font-weight: 600; }
    label { display: block; font-size: 12px; font-weight: 600; margin: 12px 0 5px; color: #334155; }
    input { width: 100%; box-sizing: border-box; height: 40px; padding: 0 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 13px; }
    input:focus { outline: none; border-color: #0f4c5c; }
    .hint { font-size: 11px; color: #64748b; margin-top: 4px; }
    .btn { display: inline-flex; align-items: center; justify-content: center; width: 100%; height: 42px; margin-top: 18px; border: 0; border-radius: 8px; background: #0f4c5c; color: #fff; font-size: 14px; font-weight: 600; cursor: pointer; text-decoration: none; }
    .btn:hover { background: #0b3b47; }
    .btn-secondary { background: #f1f5f9; color: #1e293b; }
    .btn-secondary:hover { background: #e2e8f0; }
    .alert { padding: 10px 12px; border-radius: 8px; font-size: 13px; margin-bottom: 14px; }
    .alert-err { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
    .alert-ok { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Installer Larasea Travel List</h1>
    <p class="sub">Pengaturan awal otomatis untuk subdomain cPanel <strong>travel.laraseastudio.co-id.id</strong>.</p>

    <?php if ($error !== ''): ?>
      <div class="alert alert-err"><?= h($error) ?></div>
    <?php endif; ?>

    <?php if ($done || $isLocked): ?>
      <div class="alert alert-ok">
        Aplikasi sudah siap digunakan dan installer telah dikunci agar aman.
      </div>
      <a class="btn" href="/">Buka Larasea Travel List</a>
      <form method="post">
        <input type="hidden" name="action" value="delete_self" />
        <button type="submit" class="btn btn-secondary">Hapus file install.php &amp; Buka Aplikasi</button>
      </form>
    <?php else: ?>
      <ul class="checks">
        <li><span>PHP <?= h(PHP_VERSION) ?> (minimal 7.4)</span><span class="<?= $phpOk ? 'ok' : 'bad' ?>"><?= $phpOk ? 'Siap' : 'Perlu upgrade' ?></span></li>
        <li><span>Ekstensi cURL (untuk Nextcloud)</span><span class="<?= $curlOk ? 'ok' : 'bad' ?>"><?= $curlOk ? 'Aktif' : 'Belum aktif' ?></span></li>
        <li><span>Ekstensi Fileinfo (validasi upload)</span><span class="<?= $finfoOk ? 'ok' : 'bad' ?>"><?= $finfoOk ? 'Aktif' : 'Belum aktif' ?></span></li>
        <li><span>Folder data/ &amp; uploads/ bisa ditulis</span><span class="<?= $dataOk ? 'ok' : 'bad' ?>"><?= $dataOk ? 'Siap' : 'Set chmod 755' ?></span></li>
      </ul>

      <form method="post">
        <input type="hidden" name="action" value="install" />
        <p class="hint" style="margin-bottom:8px;">
          Backup Nextcloud bersifat opsional saat instalasi—bisa dikosongkan dulu dan diisi nanti lewat File Manager cPanel pada file <code>config.php</code>.
        </p>

        <label for="nc_url">URL Nextcloud (opsional)</label>
        <input id="nc_url" name="nc_url" type="url" placeholder="https://cloud.laraseastudio.co-id.id" />

        <label for="nc_user">Username Nextcloud (opsional)</label>
        <input id="nc_user" name="nc_user" type="text" placeholder="nama_user_nextcloud" />

        <label for="nc_pass">App Password Nextcloud (opsional)</label>
        <input id="nc_pass" name="nc_pass" type="password" placeholder="Buat di Nextcloud → Settings → Security" />

        <label for="nc_path">Folder Backup Nextcloud</label>
        <input id="nc_path" name="nc_path" type="text" value="/LaraseaTravelBackup" />

        <button type="submit" class="btn" <?= $allReady ? '' : 'disabled' ?>>Selesaikan Instalasi</button>
      </form>
    <?php endif; ?>
  </div>
</body>
</html>
