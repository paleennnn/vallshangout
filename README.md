# VallsHangout

Spin wheel pilih tempat, patungan yang adil (service dan pajak dibagi sesuai pesanan), dan notifikasi
untuk teman-teman nongkrong. Next.js 16, Supabase, PWA (bisa di-install, kalkulator jalan offline,
Web Push), dan semuanya berjalan di tier gratis.

## Fitur

- **Room hangout** (`/h/<kode>`): kehadiran, peserta, dan undi tempat bareng-bareng. Undian diundi di server
  (`do_spin`) supaya semua orang melihat hasil yang sama; peserta boleh veto, host yang menerima.
- **Patungan di room**: tiap teman menandai pesanannya sendiri di HP masing-masing, host atau pembayar
  mengisi angka struk dan memfinalkan, lalu rencana transfer dihitung otomatis dengan status bayar dan
  konfirmasi. Hasilnya bisa disalin sebagai teks WhatsApp.
- **Scan struk**: foto struk dibaca di perangkat dengan Tesseract.js (tidak diunggah), hasilnya ditinjau dan
  dicocokkan dengan total struk sebelum disimpan. Tersedia di tagihan room dan di kalkulator.
- **Kalkulator** (`/calculator`), **roda mandiri** (`/spin`), dan **tempat langganan** (`/places`): semuanya
  tersimpan di perangkat dan jalan offline tanpa Supabase.
- **Notifikasi push**: tagihan baru, tagihan final, dan transfer menunggu konfirmasi. Pengguna juga bisa
  menerima pengumuman dari admin, dengan saklar sendiri.
- **Akun** (`/akun`): ubah nama tampilan (ikut berubah di semua room), hubungkan email supaya akun anonim tidak
  hilang saat ganti HP atau data browser terhapus, dan masuk kembali dengan kode dari email.
- **Halaman admin** (`/admin/push`): kirim siaran notifikasi ke semua pelanggan atau yang lama tidak aktif.

## Jalankan lokal

```bash
npm install
cp .env.example .env.local   # isi sesuai langkah di bawah
npm run dev                  # http://localhost:3000
npm test                     # tes unit dan komponen (vitest)
npm run test:db              # tes SQL (migrasi, RLS, RPC); butuh psql, lihat bagian Pengujian
```

Tanpa `.env.local` pun aplikasi jalan: **kalkulator `/calculator` tidak butuh Supabase**.
Fitur room (`/new`, `/h/<kode>`) menampilkan pesan "Supabase belum dikonfigurasi".

`npm run dev` dan `npm run build` otomatis menjalankan `scripts/ocr-assets.mjs`, yang menyalin aset OCR
(Tesseract) dari `node_modules` ke `public/ocr` (diabaikan git). Jalankan manual dengan `npm run ocr:assets`.

## 1. Supabase

1. Buat project baru di supabase.com.
2. SQL Editor > jalankan **berurutan** semua berkas di `supabase/migrations/`:

   | Migrasi | Isi |
   |---|---|
   | `0001_init.sql` | skema utama, fungsi, trigger, RLS, Realtime |
   | `0002_push_rpc.sql` | `register_push_subscription` (pindah langganan antar akun anonim) |
   | `0003_room_place.sql` | tempat terpilih di room (`place_label`, `place_meta`) |
   | `0004_assignments_rls.sql` | tanda pesanan hanya boleh diubah pemiliknya, teman tanpa akun, atau host |
   | `0005_push_events.sql` | catatan notifikasi terkirim (anti-ganda dan batas frekuensi) |
   | `0006_bill_manage_rls.sql` | hanya host atau pembayar yang mengelola tagihan; bill final tidak bisa dihapus |
   | `0007_push_broadcast.sql` | saklar pengumuman, kampanye siaran, dan fungsi audiens untuk halaman admin |

3. Authentication > Sign In / Providers > aktifkan **Allow anonymous sign-ins**.
4. (Disarankan) Authentication > Attack Protection > aktifkan **CAPTCHA (Turnstile)**, lalu isi
   `NEXT_PUBLIC_TURNSTILE_SITE_KEY`. Tanpa CAPTCHA, siapa pun bisa membuat akun anonim sebanyak-banyaknya.
5. Project Settings > API > salin URL, publishable (atau anon) key, dan secret key ke `.env.local`.
6. **Masuk dengan email** (halaman `/akun`) memakai kode angka, bukan tautan. Di Authentication > Providers,
   pastikan **Email** aktif. Lalu di Authentication > Emails > Templates, ubah template **Change Email Address**
   dan **Magic Link** agar menampilkan kodenya, misalnya:

   ```html
   <p>Kode kamu: <strong>{{ .Token }}</strong></p>
   ```

   Tanpa `{{ .Token }}`, email yang terkirim hanya berisi tautan dan kolom kode di aplikasi tidak bisa dipakai.
   SMTP bawaan Supabase dibatasi beberapa email per jam; untuk pengguna lebih banyak, pasang SMTP sendiri.

> Project Supabase gratis di-pause setelah sekitar seminggu tanpa aktivitas. Siapkan ping terjadwal
> atau buka aplikasinya berkala. Kalkulator tetap jalan karena tidak memakai database.

## 2. Web Push dan halaman admin

```bash
npm run vapid     # hasilnya: Public Key dan Private Key
```

Isi `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (mailto:...), dan
`SUPABASE_SECRET_KEY` (server-only!).

**Notifikasi otomatis** dikirim lewat `/api/push/send` dengan body `{ hangoutId, event, refId }`, bukan teks
bebas. Isi pesan disusun server dari data tagihan atau transfer (dibaca dengan token pengirim, jadi RLS berlaku).
Kejadian yang dikenal: `bill_created`, `bill_finalized`, `transfer_paid`. Tiap kejadian hanya dikirim sekali
dan dibatasi 10 per hangout per menit.

**Siaran admin**: isi `ADMIN_PASSWORD` (minimal 12 karakter, server saja), lalu buka `/admin/push`.
Cookie sesi httpOnly berlaku 8 jam, percobaan masuk dibatasi 10 kegagalan per 15 menit, dan semua permintaan
yang mengubah data diperiksa Origin-nya. Siaran dikirim berkelompok (50 perangkat per permintaan), bisa
dilanjutkan bila terputus, dan ada jeda 24 jam antar siaran supaya pengguna tidak merasa dispam. Pengguna
bisa mematikan pengumuman tanpa kehilangan notifikasi tagihan lewat tombol notifikasi di room.

## 3. Deploy (Vercel)

Import repo, isi variabel di bawah di Project Settings > Environment Variables, lalu deploy. HTTPS wajib
untuk service worker dan push (Vercel sudah menyediakannya). `ADMIN_PASSWORD`, `SUPABASE_SECRET_KEY`, dan
`VAPID_PRIVATE_KEY` jangan pakai awalan `NEXT_PUBLIC_`.

| Variabel | Wajib untuk | Keterangan |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | room | URL project |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (atau `..._ANON_KEY`) | room | kunci publik |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | CAPTCHA | hanya bila CAPTCHA Supabase aktif |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | push | dari `npm run vapid` |
| `SUPABASE_SECRET_KEY` | push, admin | server saja; membaca langganan semua pengguna |
| `ADMIN_PASSWORD` | `/admin/push` | minimal 12 karakter; kosong berarti admin tertutup |
| `NEXT_PUBLIC_QRIS_ASSET_NAME` | donasi | nama berkas QRIS di `public/` |

## Pengujian

- **Unit dan komponen** (`npm test`): logika uang (`src/lib/engine`), parser OCR, lapisan data room, komponen
  (jsdom), route API, dan konsistensi header di `next.config.ts` dan `vercel.json`.
- **SQL** (`npm run test:db`): menerapkan semua migrasi di Postgres biasa dengan kerangka Supabase minimal
  (`supabase/tests/shim.sql`: peran, `auth.uid()`, hak default), lalu menjalankan skenario sebagai pengguna
  berbeda: siapa boleh menandai pesanan, mengelola tagihan, dan memakai fungsi siaran. Butuh `psql` dan
  Postgres yang boleh dibuang databasenya:

  ```bash
  ADMIN_URL=postgres://postgres:postgres@localhost:5432/postgres npm run test:db
  ```

- **CI** (`.github/workflows/ci.yml`): tiap pull request dan push ke `main` menjalankan typecheck, tes, build
  produksi, dan tes SQL di layanan Postgres.

## Menguji PWA

Service worker **mati di `npm run dev`**. Uji di build produksi:

```bash
npm run build && npm start
```

Chrome DevTools > Application > *Service Workers* / *Manifest* > centang **Offline**, muat ulang
`/calculator`. Jalankan juga Lighthouse (kategori PWA).

Catatan iOS: instal lewat Safari > Bagikan > *Tambahkan ke Layar Utama*. Notifikasi push di iOS
hanya bekerja untuk aplikasi yang sudah ter-install (iOS 16.4+), dan sesi login anonim di versi
ter-install biasanya terpisah dari Safari.

## Desain

Arah visual: Warm & Social (krem `#FFF7ED`, charcoal `#292524`, oranye `#F97316`), font Plus Jakarta
Sans (self-host di `public/fonts`, lisensi SIL OFL). Token ada di `src/app/globals.css` (`@theme`).

- Oranye hanya untuk aksi dan pilihan aktif. Teks di atas oranye selalu charcoal (kontras 5,4:1).
- Ikon memakai `lucide-react`. Tidak memakai emoji. Kolom `icon` di database menyimpan nama ikon lucide.
- Animasi landing page ada di `src/components/landing`; mengikuti `prefers-reduced-motion`
  (versi statis tanpa animasi scroll).

## Navigasi dan halaman

- Mobile: bottom nav mengambang (`src/components/BottomNav.tsx`) dengan 5 tujuan: Beranda, Kalkulator, Roda,
  Tempat, Hangout. Item aktif berupa lingkaran krem yang bergeser. Bar ini bersembunyi saat mengetik
  (keyboard layar) dan tidak tampil di layar `md` ke atas; di sana perpindahan halaman lewat header
  (`SiteHeader.tsx`). Daftar tujuan ada di satu tempat: `src/components/nav-items.ts`.
- `/spin`: roda putar mandiri dengan pilihan kustom (maksimal 24 karakter), riwayat, dan "coret dari roda".
  Tersimpan di perangkat, jalan offline. Undian memakai `crypto.getRandomValues` (`src/lib/engine/random.ts`).
- `/places`: daftar tempat langganan dengan kategori, persen service dan pajak, sewa per jam, tautan Maps,
  dan catatan kunjungan. Tersimpan di perangkat (`vh:places:v1`), jalan offline. Dari kartu tempat,
  "Hitung patungan di sini" membuka kalkulator dengan nama acara, service, dan pajak terisi otomatis.
- `/calculator`: patungan mandiri tanpa database, dengan scan struk.
- `/h/<kode>` (room): kehadiran, peserta, undi tempat, dan kartu **Patungan**. Tempat terpilih tersimpan di
  hangout (`place_label`, `place_meta`) dan mengisi service dan pajak saat membuat tagihan.
- `/hangouts`: daftar hangout milikmu, buat baru, dan gabung dengan kode. Akun anonim yang sudah punya hangout
  melihat ajakan untuk mengamankan akunnya (bisa ditutup, muncul lagi setelah 14 hari).
- `/akun`: nama tampilan, hubungkan email, masuk dengan email, dan keluar (tidak diindeks). Ikon akun ada di header.
- `/lab/ocr`: halaman uji OCR (tidak diindeks) untuk melihat teks mentah, baris, dan hasil parse sebuah foto.
- `/admin/push`: siaran notifikasi (tidak diindeks, butuh `ADMIN_PASSWORD`).
- Responsif: halaman sudah dicek tanpa overflow horizontal di lebar 320, 360, dan 390px. Kolom isian
  memakai font 16px di mobile supaya iOS tidak memperbesar layar saat fokus.

## Struktur

```
src/app/
  page.tsx, calculator/, spin/, places/, new/, hangouts/, h/[code]/   halaman
  lab/ocr/, admin/push/, akun/             halaman uji OCR, admin, dan akun (tidak diindeks)
  sw.ts, serwist/[path]/route.ts           service worker (precache + Web Push)
  manifest.ts, ~offline/                   manifest dan halaman fallback offline
  api/push/send/                           notifikasi otomatis (server)
  api/admin/                               login, audiens, siaran, dan pesan uji (server)
src/components/   SupabaseProvider (login anonim lazy), Room, PushToggle, room/, calculator/, admin/, account/, lab/
src/lib/engine/   split.ts, settle.ts, spin.ts (+ tes): logika uang, tanpa dependensi
src/lib/room/     lapisan data room: tagihan, menu, tanda pesanan, finalisasi, transfer
src/lib/ocr/      parser struk, pra-olah foto, adaptor Tesseract
src/lib/admin/    sesi admin, validasi, helper API; src/lib/push/ pengirim Web Push
src/lib/auth/     nama tampilan, hubungkan email, masuk dengan kode (galat Auth dalam bahasa Indonesia)
scripts/          ocr-assets.mjs
supabase/migrations/   0001 sampai 0007
supabase/tests/        shim.sql, run.sh, dan skenario SQL
```

## Catatan

- `npm audit` melaporkan temuan pada dependensi **build** Serwist (zod, glob, minimatch). Dipakai saat
  build untuk menghasilkan service worker, bukan di runtime aplikasi; pantau pembaruan Serwist.
- Pengujian otomatis tidak menjangkau Supabase sungguhan (Auth, Realtime, Turnstile), pengiriman push ke
  perangkat, dan OCR di browser: bagian itu perlu dicoba manual setelah deploy.
- Aset OCR (sekitar 25 MB di `public/ocr`) dikecualikan dari precache service worker dan baru diunduh saat
  fitur scan dipakai.
