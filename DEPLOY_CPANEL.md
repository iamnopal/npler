# Panduan Deploy Subdomain cPanel — `travel.laraseastudio.co-id.id`

Aplikasi **Larasea Travel List** dirancang sebagai web full-stack Node.js + Express + React yang siap dipasang pada subdomain milik domain utama `https://laraseastudio.co-id.id/` menggunakan **cPanel**.

---

## 1. Buat Subdomain di cPanel

1. Login ke **cPanel** hosting `laraseastudio.co-id.id`.
2. Buka menu **Domains** (atau **Subdomains** pada versi cPanel lama).
3. Klik **Create A New Domain**.
4. Isi Domain: `travel.laraseastudio.co-id.id`.
5. Pastikan **Share document root** dimatikan. Biarkan cPanel membuat folder khusus, misalnya: `travel.laraseastudio.co-id.id`.
6. Klik **Submit**.
7. Tunggu propagasi DNS (biasanya otomatis jika DNS dikelola di cPanel). Jika menggunakan Cloudflare/DNS eksternal, tambahkan **A Record** `travel` mengarah ke IP server hosting.

---

## 2. Aktifkan SSL Gratis (HTTPS)

1. Di cPanel, buka **SSL/TLS Status**.
2. Centang `travel.laraseastudio.co-id.id` lalu klik **Run AutoSSL**.
3. Pastikan subdomain sudah bisa dibuka dengan `https://travel.laraseastudio.co-id.id/`.

---

## 3. Siapkan Folder Aplikasi Node.js di cPanel

1. Buka menu **Setup Node.js App** di cPanel.
2. Klik **Create Application**.
3. Isi konfigurasi berikut:
   - **Node.js version**: pilih **20.x** atau **22.x** (LTS).
   - **Application mode**: `Production`.
   - **Application root**: `travel.laraseastudio.co-id.id` (atau folder aplikasi di luar `public_html`).
   - **Application URL**: pilih `travel.laraseastudio.co-id.id`.
   - **Application startup file**: `server.js` (hasil compile dari `server.ts`, lihat langkah 4).
4. Tambahkan **Environment variables** pada panel Node.js App (atau melalui file `.env` di folder aplikasi):
   ```env
   NODE_ENV=production
   APP_URL=https://travel.laraseastudio.co-id.id
   NEXTCLOUD_URL=https://cloud.laraseastudio.co-id.id
   NEXTCLOUD_USERNAME=nama_user_nextcloud
   NEXTCLOUD_APP_PASSWORD=app_password_dari_nextcloud
   NEXTCLOUD_BACKUP_PATH=/LaraseaTravelBackup
   ```
   > **Catatan Keamanan Nextcloud**: Buat *App Password* khusus di Nextcloud melalui **Settings → Security → Devices & sessions → Create new app password**. Jangan gunakan password login utama Anda.

---

## 4. Build & Upload File

Di komputer lokal:

```bash
npm install
npm run build
npx esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=server.js
```

Upload file/folder berikut ke folder aplikasi di cPanel via **File Manager** atau **FTP/SFTP**:
- `dist/` (hasil `npm run build` termasuk foto starter)
- `server.js`
- `package.json` & `package-lock.json`
- Folder kosong `data/` (pastikan permission **755**) untuk menyimpan database JSON & file upload.

Kemudian di panel **Setup Node.js App** cPanel:
1. Klik **Run NPM Install**.
2. Klik **Restart**.

---

## 5. Pastikan Backup Nextcloud Berjalan

Setelah aplikasi hidup di `https://travel.laraseastudio.co-id.id/`:
1. Buka menu **Backup Nextcloud** di bilah navigasi atas.
2. Klik **Tes Koneksi Nextcloud**.
3. Jika berhasil, setiap foto atau video baru yang diunggah ke tempat mana pun akan otomatis tersimpan di folder lokal server **dan** dicadangkan ke Nextcloud sesuai struktur:
   ```
   /LaraseaTravelBackup/
     ├── bali/
     ├── yogyakarta/
     ├── labuan-bajo/
     └── <nama-kota>/
   ```
4. Klik **Sinkronkan Semua Media** kapan saja untuk mencoba ulang file yang sempat tertunda atau gagal.

---

## 6. Pemeliharaan & Backup Data

Seluruh data daftar tempat dan metadata kota tersimpan secara permanen di `data/travel-data.json`, sedangkan salinan media lokal berada di `data/uploads/`. Anda dapat melakukan backup rutin folder `data/` langsung dari **cPanel → File Manager** atau mengandalkan backup otomatis **Nextcloud** untuk foto dan video.
