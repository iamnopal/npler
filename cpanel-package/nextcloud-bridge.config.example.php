<?php
/**
 * Konfigurasi server-side untuk nextcloud-bridge.php
 * 1. Salin file ini menjadi: nextcloud-bridge.config.php
 * 2. Isi kredensial Nextcloud Anda (JANGAN pernah taruh file ini di GitHub publik).
 */
return [
    // URL root Nextcloud Anda (tanpa slash di akhir)
    'NEXTCLOUD_URL' => 'https://cloud.laraseastudio.co-id.id',

    // Username Nextcloud Anda
    'NEXTCLOUD_USERNAME' => '',

    // App Password dari: Nextcloud > Settings > Security > Devices & sessions
    'NEXTCLOUD_APP_PASSWORD' => '',

    // Folder tujuan penyimpanan foto & video di dalam Nextcloud
    'NEXTCLOUD_BACKUP_PATH' => '/TravelListNplEr',

    // Project ID Firebase Anda (untuk memvalidasi token login Google pengguna)
    'FIREBASE_PROJECT_ID' => 'unified-tendril-glhpf',

    // Daftar origin website yang diizinkan mengakses proxy ini (CORS)
    // Tambahkan URL GitHub Pages Anda di sini
    'ALLOWED_ORIGINS' => [
        'https://laraseastudio.co-id.id',
        'https://travel.laraseastudio.co-id.id',
        // 'https://username-anda.github.io',
    ],

    // Jika true, hanya email yang tercantum di bawah yang boleh upload/hapus
    // Kosongkan [] agar semua akun Google terverifikasi bisa ikut mengunggah
    'ALLOWED_EMAILS' => [],

    // URL publik penuh menuju file nextcloud-bridge.php ini
    // Contoh: https://travel.laraseastudio.co-id.id/nextcloud-bridge.php
    'PUBLIC_BRIDGE_URL' => 'https://travel.laraseastudio.co-id.id/nextcloud-bridge.php',
];
