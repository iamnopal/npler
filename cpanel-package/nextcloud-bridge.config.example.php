<?php
/**
 * Konfigurasi server-side untuk nextcloud-bridge.php
 * 1. Salin file ini menjadi: nextcloud-bridge.config.php
 * 2. Isi kredensial Nextcloud Anda (JANGAN pernah taruh file ini di GitHub publik).
 */
return [
    // URL root Nextcloud Anda (tanpa slash di akhir)
    'NEXTCLOUD_URL' => 'https://laraseastudio.co-id.id/iamnopal',

    // Username Nextcloud Anda
    'NEXTCLOUD_USERNAME' => '',

    // App Password dari: Nextcloud > Settings > Security > Devices & sessions
    'NEXTCLOUD_APP_PASSWORD' => '',

    // Folder tujuan penyimpanan foto & video di dalam Nextcloud
    'NEXTCLOUD_BACKUP_PATH' => '/TravelListNplEr',

    // Project ID Firebase Anda (untuk memvalidasi token login Google pengguna)
    'FIREBASE_PROJECT_ID' => 'unified-tendril-glhpf',

    // Daftar origin website yang diizinkan mengakses proxy ini (CORS)
    'ALLOWED_ORIGINS' => [
        'https://laraseastudio.co-id.id',
        'https://travel.laraseastudio.co-id.id',
        'https://iamnopal.github.io',
    ],

    // Daftar UID Firebase Admin yang diizinkan upload/hapus meski email belum diverifikasi
    'ALLOWED_ADMIN_UIDS' => [
        'TlhebtexDUeTXZ3M4MNRVKcw8A02',
    ],

    // Jika diisi, hanya email yang tercantum di bawah yang boleh upload/hapus
    // Kosongkan [] agar akun admin UID / akun Google terverifikasi bisa mengunggah
    'ALLOWED_EMAILS' => [],

    // URL publik penuh menuju file nextcloud-bridge.php ini
    'PUBLIC_BRIDGE_URL' => 'https://laraseastudio.co-id.id/travellist/nextcloud-bridge.php',
];
