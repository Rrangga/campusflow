# Sprint Plan — CampusFlow

Dikerjakan berurutan oleh Claude Code tanpa jeda konfirmasi. Setiap task punya ID; pakai ID di pesan commit (`feat(tasks): S2-03 sort by due and priority`). Acceptance criteria (AC) harus diverifikasi sebelum task dicentang di `docs/PROGRESS.md`.

Ringkasan:

| Sprint | Tujuan | Hasil yang bisa dicoba |
|---|---|---|
| S0 | Fondasi repo, Docker, DB, frontend lama tersaji | `docker compose up` → halaman legacy terbuka di :3000, `/healthz` ok |
| S1 | Registrasi, login, profil | Daftar akun baru, login, edit profil |
| S2 | Tugas end-to-end | Tambah/edit/hapus/urut/filter tugas, Beranda pakai data nyata |
| S3 | Jadwal, agenda, kalender, asisten, informasi | Semua halaman legacy hidup dengan data user |
| S4 | PWA + notifikasi deadline | Install app, terima push H-1 dan 3 jam |
| S5 | Hardening, ekspor .ics, demo, rilis | Siap deploy ke VPS via Cloudflare Tunnel |

---

## Sprint 0 — Fondasi

| ID | Task | AC |
|---|---|---|
| S0-01 | `git init` (jika belum), `.gitignore`, `package.json` (ESM, scripts sesuai CLAUDE.md), `tsconfig.json` + `tsconfig.build.json`, ESLint flat config, Prettier, `.editorconfig` | `npm run lint` dan `npm run typecheck` jalan tanpa error di repo kosong |
| S0-02 | `src/config/env.ts` (zod) membaca semua variabel `.env.example` | App gagal start dengan pesan yang menyebut nama variabel yang kurang |
| S0-03 | `src/app.ts` + `src/server.ts`: Express 5, `trust proxy`, helmet (CSP dari ARCHITECTURE §8), compression, pino-http (redact cookie/authorization/password), JSON limit 100kb, static `public/`, error handler terpusat, 404 JSON untuk `/api/*`, fallback `index.html` untuk non-API GET | `curl /api/nope` → 404 JSON; `curl /` → HTML |
| S0-04 | Drizzle: `src/db/client.ts`, `schema.ts` (semua tabel ARCHITECTURE §3 sekaligus), `drizzle.config.ts`, migrasi awal di `drizzle/`, `src/db/migrate.ts` | `npm run db:migrate` membuat semua tabel di DB kosong; dijalankan dua kali tetap aman |
| S0-05 | `GET /healthz` | Mengembalikan `{status:'ok',db:'ok'}`; 503 jika DB mati |
| S0-06 | Salin `legacy/` → `public/` dengan struktur `css/`, `js/`; pecah `script.js` menjadi ES modules (perilaku sama dulu, masih localStorage). Self-host font (woff2 dari @fontsource ke `public/fonts/`), hapus link Google Fonts | Tampilan identik dengan legacy; tidak ada request ke domain lain (cek DevTools/HTML grep `googleapis` = 0); tidak ada pelanggaran CSP di console |
| S0-07 | `Dockerfile` multi-stage (deps → build → runtime `node:24-bookworm-slim`, user non-root, `NODE_ENV=production`, `CMD node dist/db/migrate.js && node dist/server.js`), `.dockerignore`, finalisasi `compose.yaml` + `compose.dev.yaml` (lihat DEPLOYMENT) | `docker compose -f compose.yaml -f compose.dev.yaml up -d --build` → app healthy, buka http://localhost:3000 |
| S0-08 | Test infra: `vitest.config.ts`, helper `tests/helpers.ts` (buat app, reset DB test dengan `TRUNCATE ... CASCADE`, factory user + agent supertest yang sudah login). Database `campusflow_test` dibuat oleh `scripts/init-test-db.sql` yang di-mount ke container db dev | `npm test` jalan; contoh test `/healthz` lulus |
| S0-09 | `scripts/smoke.sh` (bash, `set -euo pipefail`, BASE_URL default http://localhost:3000): cek healthz, register user acak, login, CRUD tugas, logout. Awalnya hanya healthz; diperluas tiap sprint | `./scripts/smoke.sh` exit 0 |
| S0-10 | Buat `docs/PROGRESS.md` dan `docs/DECISIONS.md` (format ADR singkat) | Ada |

## Sprint 1 — Akun mahasiswa

| ID | Task | AC |
|---|---|---|
| S1-01 | Modul password (argon2id) + session service (create/validate/rotate/delete, sliding expiry) | Unit test: token mentah tidak tersimpan di DB; sesi kedaluwarsa ditolak |
| S1-02 | `POST /api/auth/register` sesuai API.md + validasi (NIM digit 6–20, email valid lowercase, password 8–128 bukan sama dengan email/NIM) | Test: sukses 201 + cookie; email duplikat beda huruf besar/kecil → 409; NIM duplikat → 409; input kurang → 400 dengan `fields` |
| S1-03 | `POST /api/auth/login` (email atau NIM), dummy verify untuk user tidak ada, `logout`, `me` | Test: login via email dan via NIM; password salah → 401 pesan generik; setelah logout `me` → 401 |
| S1-04 | Middleware `requireAuth`, `originCheck`, rate limiter (ARCHITECTURE §8) | Test: POST tanpa/beda Origin → 403; login ke-6 untuk identifier sama dalam 15 menit → 429 |
| S1-05 | `PATCH /api/me`, `PATCH /api/me/settings`, `POST /api/me/password` (logout sesi lain), `DELETE /api/me` | Test: ganti password → sesi lain invalid, sesi sekarang tetap; hapus akun → data user hilang (cascade) |
| S1-06 | Frontend auth: panel login legacy jadi tab **Masuk/Daftar**, validasi sisi klien + tampilkan `fields` dari server di bawah input, loading state tombol, boot app: `GET /api/auth/me` → tampilkan app atau layar auth. Hapus nilai demo pra-isi dan teks "data tersimpan di browser" | Daftar → langsung masuk Beranda dengan nama sendiri; refresh tetap login; logout kembali ke layar auth |
| S1-07 | Frontend profil: form profil ke API (nama, NIM, prodi, fakultas, universitas, semester); kartu profil menampilkan data nyata; avatar inisial dari nama | Ubah profil → tersimpan setelah refresh; field kosong tampil "—" bukan teks dummy |
| S1-08 | Halaman **Pengaturan** (kerangka): ganti password, hapus akun (modal konfirmasi password) | Bekerja end-to-end |
| S1-09 | Perluas smoke.sh: register + login + me + logout | exit 0 |

## Sprint 2 — Tugas

| ID | Task | AC |
|---|---|---|
| S2-01 | CRUD `/api/tasks` + validasi API.md; `completed_at` otomatis | Test CRUD; input tidak lengkap → 400 dengan pesan Indonesia per kolom (skenario uji proposal) |
| S2-02 | Isolasi data | Test: user B GET/PATCH/DELETE tugas user A → 404, dan list B tidak berisi tugas A |
| S2-03 | Urutan + filter (`status`, `active`, `overdue`, `q`, `from/to`) | Test: tiga tugas deadline berbeda urut naik; dua tugas deadline sama → high sebelum low (aturan proposal Bab 3.3) |
| S2-04 | `cycle-status` + `GET /api/tasks/summary` (skor urgensi `src/lib/priority.ts` dengan unit test tabel kasus) | Unit test skor; summary angka benar |
| S2-05 | Frontend Tugas: modal tambah/edit (tambah field **jam deadline** default 23:59 dan **prioritas**), konfirmasi hapus, filter tab + tab **Terlambat**, pencarian (debounce 250 ms), badge prioritas, pill Smart Deadline pakai jam (`< 3 jam` → "x jam lagi") | Semua skenario uji TESTING.md bagian Tugas lulus manual via browser/curl |
| S2-06 | Beranda nyata: stat cards dari summary, "Smart Deadline & Tugas" = 3 tugas aktif teratas, kartu **Fokus Hari Ini** (skor + alasan), Produktivitas mingguan, salam sesuai jam WIB, tanggal hari ini; hapus semua angka dummy | Akun baru menampilkan empty state yang ramah, bukan angka palsu |
| S2-07 | Bottom navigation mobile (≤780px) + perbaikan layout HP | Di lebar 375px semua halaman bisa dicapai tanpa sidebar |
| S2-08 | Perluas smoke.sh: CRUD tugas | exit 0 |

## Sprint 3 — Jadwal, agenda, kalender, asisten, informasi

| ID | Task | AC |
|---|---|---|
| S3-01 | CRUD `/api/schedule` + `/api/schedule/today` (state done/ongoing/next/later sesuai jam WIB) | Test: validasi end > start; isolasi data; state benar dengan waktu di-mock (`vi.setSystemTime`) |
| S3-02 | CRUD `/api/agendas` | Test CRUD + isolasi |
| S3-03 | `GET /api/calendar?month=` menggabungkan deadline, kelas (diekspansi mingguan), agenda | Test: jadwal Senin muncul di semua Senin bulan itu |
| S3-04 | Frontend: halaman **Jadwal & Kalender** dengan tab Kalender / Jadwal Kuliah / Agenda, modal tambah/edit, warna kelas, legend; klik tanggal menampilkan daftar event hari itu | Bekerja di desktop dan HP |
| S3-05 | Beranda "Jadwal Kuliah Hari Ini" dari `/api/schedule/today`; stat "Jadwal hari ini" nyata; Profil: chip mata kuliah = daftar unik `course` dari jadwal | Tanpa data dummy |
| S3-06 | Asisten berbasis aturan `/api/assistant` (intent: deadline terdekat, tugas minggu ini, terlambat, jadwal hari ini/besok, progres, pengumuman, sapaan, fallback bantuan) + normalisasi teks Indonesia sederhana (lowercase, hapus tanda baca, sinonim: "pr"/"tugas", "kuliah"/"kelas"/"jadwal", "besok", "minggu ini") | Unit test per intent; frontend merender `items` dengan `textContent`; label UI "Asisten berbasis aturan" |
| S3-07 | `/api/information` dari `data.json` (pindahkan data news legacy, tambah flag `sample`) + halaman Informasi memakainya; ikon lonceng di topbar **tidak lagi** mengarah ke Informasi (dipakai di S4) | Badge "Contoh" tampil di setiap kartu |
| S3-08 | Perluas smoke.sh: jadwal + agenda + calendar | exit 0 |

## Sprint 4 — PWA & notifikasi deadline

| ID | Task | AC |
|---|---|---|
| S4-01 | Ikon: `scripts/gen-icons.mjs` (sharp) menghasilkan `icon-192.png`, `icon-512.png`, `maskable-512.png`, `apple-touch-icon.png` (180), `badge-72.png` (monokrom) dari `public/icons/icon.svg` (logo ✦ di kotak gradasi biru seperti `.brand-mark`). Hasil PNG di-commit | File ada dan valid |
| S4-02 | `manifest.webmanifest` (name "CampusFlow", short_name "CampusFlow", start_url "/#dashboard", display standalone, theme `#0b1f45`, background `#f5f7fc`, ikon termasuk maskable) + `<link rel="manifest">`, meta apple-mobile-web-app | Lighthouse/Chrome DevTools "Installable" tanpa error |
| S4-03 | `public/sw.js`: precache app shell (versi cache dari konstanta, hapus cache lama saat activate), strategi network-first untuk navigasi dengan fallback `offline.html`, **tidak** cache `/api/*`; handler `push` + `notificationclick`. Express: `/sw.js` `Cache-Control: no-cache`, `Service-Worker-Allowed: /` | Offline → muncul halaman offline; update versi → SW baru aktif setelah reload |
| S4-04 | Backend push: env VAPID, `scripts/gen-vapid.mjs`, endpoint `/api/push/*` (API.md), service `sendToUser` dengan pembersihan 404/410 | Test (web-push di-mock): subscribe upsert; 410 → subscription terhapus |
| S4-05 | Scheduler (ARCHITECTURE §5): job 5 menit + digest 07:00 + cleanup sesi 03:00, `SCHEDULER_ENABLED`; fungsi inti `runReminderJob(now)` bisa dipanggil langsung di test | Test dengan waktu tetap: tugas due +20 jam → 1 notifikasi 24h; dijalankan ulang → tidak ganda; due diubah → notifikasi baru; tugas done → tidak ada; due +2 jam → hanya 3h; toggle `notify_3h=false` → tidak ada 3h |
| S4-06 | `/api/notifications` + pusat notifikasi frontend: ikon lonceng dengan badge jumlah belum dibaca (poll tiap 60 detik saat tab aktif + saat `visibilitychange`), panel dropdown, klik item → tandai dibaca + buka tugas | Bekerja; badge hilang setelah "Tandai semua dibaca" |
| S4-07 | Frontend `push.js` + bagian **Notifikasi** di Pengaturan: status izin, tombol Aktifkan/Matikan di perangkat ini, toggle 24h/3h/digest, daftar perangkat + hapus, tombol "Kirim notifikasi uji". Deteksi iOS non-standalone → tampilkan panduan "Bagikan → Tambah ke Layar Utama" alih-alih tombol aktifkan. Izin `denied` → panduan membuka pengaturan situs | Di Chrome desktop localhost: aktifkan → klik uji → notifikasi OS muncul; klik notifikasi → app terbuka |
| S4-08 | Banner ajakan (sekali, bisa ditutup) di Beranda: "Aktifkan pengingat deadline" jika belum ada subscription di perangkat ini; prompt install PWA (`beforeinstallprompt`) di Android/desktop | Tidak muncul lagi setelah ditutup (flag localStorage) |
| S4-09 | Debug endpoint (hanya jika env `DEV_ENDPOINTS=true`; default false): `POST /api/dev/run-reminders` menjalankan job sekali | Dipakai di smoke dev |

## Sprint 5 — Hardening & rilis

| ID | Task | AC |
|---|---|---|
| S5-01 | Ekspor `.ics` + feed bertoken (API.md), UI di Pengaturan (unduh, salin URL feed, rotasi/nonaktifkan) | File .ics valid (impor Google Calendar berhasil, atau validasi dengan parser `ics`) |
| S5-02 | `src/db/seed-demo.ts`: akun `demo@campusflow.local` / password dari env `DEMO_PASSWORD`, NIM 1200000001, 8 tugas bervariasi (terlambat, hari ini, besok, minggu depan, selesai), jadwal 5 kelas Senin–Jumat, 2 agenda. Idempoten (hapus & buat ulang data demo saja) | `npm run db:seed:demo` dua kali tanpa error |
| S5-03 | Review keamanan mandiri: CSP tanpa pelanggaran, semua `innerHTML` memakai `esc()`, rate limit aktif, cookie flags, header (`X-Content-Type-Options`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`), tidak ada secret di repo, `npm audit --omit=dev` tanpa high/critical | Catat hasil di `docs/PROGRESS.md` |
| S5-04 | Aksesibilitas & UX: `aria-label` semua tombol ikon, fokus terlihat, modal bisa ditutup Esc dan menjebak fokus, semua form punya `<label for>`, toast `role="status"`, empty state & loading state & error state di setiap halaman | Navigasi keyboard penuh di halaman Tugas |
| S5-05 | `scripts/backup.sh` (pg_dump via `docker compose exec -T db`, gzip, simpan 14 hari di `./backups`) + `scripts/restore.sh` | Backup → restore ke DB kosong → data kembali |
| S5-06 | README.md produk (fitur, cara jalan lokal, cara deploy ringkas yang merujuk DEPLOYMENT.md, akun demo, screenshot opsional) — README legacy GitHub Pages tidak berlaku lagi | Ada |
| S5-07 | Jalankan seluruh `docs/TESTING.md` (otomatis + checklist manual yang bisa dilakukan via curl). Tandai hasil di `docs/TESTING.md` bagian "Hasil" (tanggal, lulus/gagal) | Semua wajib lulus; yang gagal diperbaiki atau dicatat jujur |
| S5-08 | Build image produksi, jalankan `compose.yaml` tanpa override dengan `.env` contoh lokal (tanpa cloudflared: `docker compose up -d app db`), smoke test lulus | exit 0 |
| S5-09 | Ringkasan akhir di `docs/PROGRESS.md`: fitur, keterbatasan, langkah deploy berikutnya untuk pemilik (isi `.env`, token tunnel, `docker compose up -d`) | Ada |

## Backlog (jangan dikerjakan kecuali semua sprint selesai)
- Verifikasi email & reset password via SMTP (`nodemailer`, env SMTP_*), di belakang flag `EMAIL_ENABLED`.
- Halaman statistik belajar (grafik tugas selesai per minggu).
- Import jadwal dari CSV.
- Tugas berulang (mingguan).
- Mode tim/kelompok berbagi tugas.
