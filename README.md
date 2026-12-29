# SIGMA R-2 — Sistem Integrasi Guru Matematika Rayon 2

Aplikasi web progresif (**PWA**) bergaya Modern SaaS berbasis **Multi-Page Application (MPA)** yang berjalan **100% gratis** menggunakan **GitHub Pages** (frontend), **Google Apps Script** (API backend), **Google Sheets** (database privat), dan **Google Drive** (penyimpanan berkas & foto).

Aplikasi mendukung instalasi layar utama (**mode `standalone`** — *status bar* perangkat tetap tampil) di **Android, iPhone/iOS Safari, dan PC/Laptop**, serta dilengkapi tata naskah dinas cetak resmi (`.pdf` & `.docx`), ekspor spreadsheet (`.xlsx`/`.csv`), kamera presensi `9:16` ber-watermark, dan sinkronisasi delta cerdas.

---

## Modul Aplikasi

| Halaman | Modul | Ringkasan Fungsi |
| :--- | :--- | :--- |
| `./index.html` | **Beranda** | Hero sambutan WIB, info kegiatan & *countdown* 3 status, navigasi modul utama, status koneksi & PWA. |
| `./portal.html` | **Portal SIGMA** | Layanan seluruh guru: ringkasan kas & kehadiran, Papan Informasi, Kotak Saran, Dokumen, Keuangan, Kehadiran & Leaderboard Top 5. |
| `./pengaturan.html` | **Pengaturan Terpusat** | Khusus Ketua: aktivasi sistem, kredensial modul, hak akses pengurus, kegiatan & uji GPS, identitas/kop/TTD, log, backup/restore & reset aman. |
| `./sekretaris.html` | **Administrasi Sekretaris** | Surat (penomoran otomatis Surat Keluar + *Document Scanner*), Notulensi, Pesan/Moderasi, Data Guru & Dokumen. |
| `./bendahara.html` | **Dompet Bendahara** | Catatan kas, Mode Kegiatan Berlangsung, Buku Kas multi-bulan, manajemen kode 4 digit Portal, Struk `.png` & Rekap Keuangan. |
| `./pustaka.html` | **Ruang Pustaka** | Pengelolaan & unggah Perangkat Ajar dan Bank Soal (`≤ 3 MB` atau Link Google Drive). |
| `./kehadiran.html` | **Jejak Kehadiran** | Presensi GPS + Kamera Live `9:16` ber-watermark, Galeri foto (unduh satuan & batch ZIP), serta Rekap Kehadiran. |

---

## Peringatan Keamanan Repositori Publik (WAJIB DIBACA)

Karena GitHub Pages gratis berjalan pada repositori **Public**, seluruh isi repositori ini dapat dilihat oleh siapa saja di internet. Patuhi aturan berikut:

1. **DILARANG** mengunggah file backend `*.gs`, `appsscript.json`, folder `backend-gas/`, `.clasp.json`, atau `.env*` ke repositori ini.
2. **DILARANG** mengunggah file cadangan database (`*backup*.json`, `*snapshot*.json`), password/PIN akses modul, kunci HMAC, atau data pribadi/NIP/nomor WhatsApp guru ke repositori ini.
3. File **Google Sheets** database wajib tetap berstatus **Private (Hanya Pemilik)** dan judul header baris ke-1 tidak boleh diubah/dihapus secara manual.
4. Folder Google Drive `Aset_Sistem` dan `Backup_Private` wajib tetap **Private** (otomatis diatur oleh backend).

---

## Panduan Setup Cepat

### 1. Database Google Sheets & Backend GAS (Privat)
1. Buat Google Sheets baru, atur **File → Settings**:
   - **Locale:** `United States`
   - **Time zone:** `(GMT+07:00) Jakarta`
2. Buka **Extensions → Apps Script**.
3. Aktifkan tampilan manifes di **Project Settings → Show "appsscript.json" manifest file in editor**.
4. Masukkan `appsscript.json` serta 7 file backend (`01_Config.gs` s.d. `07_Repo_Arsip.gs`) **hanya di Editor Apps Script**.
5. Jalankan fungsi `initSystem()` satu kali untuk membentuk 12 tab database, 7 subfolder Google Drive, dan konfigurasi awal `PropertiesService`.
6. Pilih **Deploy → New deployment → Web app**:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone` *(bukan "Anyone with Google account")*
7. Salin URL Web App yang **berakhiran `/exec`** *(bukan `/dev`)*. Uji dengan membukanya di tab browser hingga tampil JSON `"status": "READY"`.

### 2. Frontend GitHub Pages (Publik)
1. Unggah seluruh file frontend (HTML, CSS, JS, `manifest.json`, `sw.js`, `.gitignore`, `README.md`) ke repositori GitHub Public dengan mempertahankan struktur folder.
2. Buka `js/core.js`, ganti nilai `GAS_URL` dari placeholder bawaan menjadi URL `/exec` Anda.
3. Buka file lokal `tools/generate-icons.html` di browser komputer, unduh keempat ikon PNG (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`), lalu letakkan di folder `assets/icons/`.
4. Aktifkan GitHub Pages di **Settings → Pages → Deploy from a branch (`main` / `root`)**.
5. Buka alamat HTTPS GitHub Pages Anda, masuk ke menu **Pengaturan**, login dengan kredensial awal Ketua yang dikonfigurasi di backend privat, ganti password, atur 4 kredensial modul lainnya, lalu klik **Aktifkan Sistem**.

---

## Pemeliharaan Rutin

- **Memperbarui Kode Backend GAS Tanpa Mengubah URL:** Buka Editor Apps Script → **Deploy → Manage deployments → Edit (ikon pensil) → Version: New version → Deploy**.
- **Memperbarui Frontend PWA:** Pastikan nilai `APP_CLIENT_VERSION` di `js/core.js` dan `APP_VERSION` di `sw.js` dinaikkan secara identik agar banner pembaruan tampil otomatis di perangkat pengguna.
- **Backup Bulanan:** Ketua dapat mengunduh snapshot 11 tab operasional dari menu **Pengaturan → Akses & Keamanan → Backup Snapshot** dan menyimpannya secara lokal/privat (jangan pernah diunggah ke GitHub).
- **Pemulihan Akses Ketua:** Jika Ketua lupa password, buka Editor Apps Script privat pada file `01_Config.gs` lalu jalankan fungsi `resetKetuaAccessToDefault()` (sistem tetap aktif bagi pengguna lain; Ketua wajib mengganti password saat login berikutnya).