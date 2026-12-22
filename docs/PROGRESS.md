# Progress — CampusFlow

Status per task dari `docs/SPRINT_PLAN.md`. `[x]` = selesai dan acceptance criteria terverifikasi; `[ ]` = belum; `[~]` = sebagian/ditunda (lihat catatan).

## Lingkungan
- Node.js 24 LTS dipasang lokal di `~/.local/opt/node` (host belum punya Node). Jalankan `export PATH=$HOME/.local/opt/node/bin:$PATH` sebelum perintah `npm`.


## Sprint 0 — Fondasi

- [x] **S0-01** git init (jika belum), .gitignore, package.json (ESM, scripts sesuai CLAUDE.md), tsconfig.json + tsconfig.buil…
- [x] **S0-02** src/config/env.ts (zod) membaca semua variabel .env.example
- [x] **S0-03** src/app.ts + src/server.ts: Express 5, trust proxy, helmet (CSP dari ARCHITECTURE §8), compression, pino-http …
- [x] **S0-04** Drizzle: src/db/client.ts, schema.ts (semua tabel ARCHITECTURE §3 sekaligus), drizzle.config.ts, migrasi awal …
- [x] **S0-05** GET /healthz
- [x] **S0-06** Salin legacy/ → public/ dengan struktur css/, js/; pecah script.js menjadi ES modules (perilaku sama dulu, mas…
- [x] **S0-07** Dockerfile multi-stage (deps → build → runtime node:24-bookworm-slim, user non-root, NODE_ENV=production, CMD …
- [x] **S0-08** Test infra: vitest.config.ts, helper tests/helpers.ts (buat app, reset DB test dengan TRUNCATE ... CASCADE, fa…
- [x] **S0-09** scripts/smoke.sh (bash, set -euo pipefail, BASE_URL default http://localhost:3000): cek healthz, register user…
- [x] **S0-10** Buat docs/PROGRESS.md dan docs/DECISIONS.md (format ADR singkat)

### Ringkasan Sprint 0 (2026-12-09)
- **Jadi:** repo TypeScript ESM (lint/typecheck/format), validasi env zod (app berhenti dengan daftar variabel yang kurang), Express 5 (helmet CSP ketat, compression, pino-http dengan redaksi, 404 JSON `/api/*`, fallback `index.html`), skema Drizzle 7 tabel + migrasi awal (idempoten), `/healthz` (503 saat DB mati) dan `/api/meta`, frontend legacy dipecah ke ES modules + font self-host (tidak ada request ke domain lain, tanpa pelanggaran CSP; diverifikasi Playwright, beda piksel < 0,3% dari legacy), Dockerfile multi-stage (non-root, read-only FS, `NODE_ENV=production`), infra test vitest + DB `campusflow_test`, `scripts/smoke.sh`.
- **Verifikasi:** `npm test` 2/2 lulus; `docker compose -f compose.yaml -f compose.dev.yaml up -d --build` → app & db healthy; `./scripts/smoke.sh` exit 0.
- **Ditunda:** tidak ada.
- **Cara mencoba:** `docker compose -f compose.yaml -f compose.dev.yaml up -d --build` lalu buka http://localhost:3000 (masih perilaku prototype/localStorage sampai Sprint 1–2).

## Sprint 1 — Akun mahasiswa

- [x] **S1-01** Modul password (argon2id) + session service (create/validate/rotate/delete, sliding expiry)
- [x] **S1-02** POST /api/auth/register sesuai API.md + validasi (NIM digit 6–20, email valid lowercase, password 8–128 bukan …
- [x] **S1-03** POST /api/auth/login (email atau NIM), dummy verify untuk user tidak ada, logout, me
- [x] **S1-04** Middleware requireAuth, originCheck, rate limiter (ARCHITECTURE §8)
- [x] **S1-05** PATCH /api/me, PATCH /api/me/settings, POST /api/me/password (logout sesi lain), DELETE /api/me
- [x] **S1-06** Frontend auth: panel login legacy jadi tab **Masuk/Daftar**, validasi sisi klien + tampilkan fields dari serve…
- [x] **S1-07** Frontend profil: form profil ke API (nama, NIM, prodi, fakultas, universitas, semester); kartu profil menampil…
- [x] **S1-08** Halaman **Pengaturan** (kerangka): ganti password, hapus akun (modal konfirmasi password)
- [x] **S1-09** Perluas smoke.sh: register + login + me + logout

### Ringkasan Sprint 1 (2026-12-09)
- **Jadi:** password argon2id (m=19 MiB, t=2), sesi token acak di cookie `cf_session` (HttpOnly, SameSite=Lax, Secure via env) dengan hash SHA-256 di DB + sliding expiry 30 hari; `register`/`login` (email atau NIM)/`logout`/`me`; `PATCH /api/me`, `PATCH /api/me/settings`, `POST /api/me/password` (sesi lain dicabut), `DELETE /api/me` (cascade); `originCheck` (CSRF) + body wajib JSON; rate limit (login 10/IP & 5/identifier per 15 menit, register 5/jam/IP, API 300/5 menit) dengan IP dari `CF-Connecting-IP`. Frontend: tab Masuk/Daftar dengan validasi klien + pesan `fields` server, boot via `/api/auth/me`, hash router, profil dan halaman Pengaturan (ganti password, hapus akun dengan modal).
- **Verifikasi:** `npm test` 31/31 lulus; e2e browser (Playwright) 20 cek lulus (daftar → Beranda dengan nama sendiri, refresh tetap login, profil tersimpan, ganti password, logout, login NIM, hapus akun); compose dev build + `smoke.sh` exit 0.
- **Catatan:** S1-03/S1-04 berupa commit test karena kode rute login/middleware ikut di commit S1-02 (router yang sama). S1-06–S1-08 satu commit karena memodifikasi `index.html` yang sama. Halaman Tugas/Beranda/Kalender masih memakai data lokal prototype sampai Sprint 2–3.
- **Cara mencoba:** buka http://localhost:3000 → tab Daftar → isi form → masuk Beranda; Profil & Pengaturan memakai data server.

## Sprint 2 — Tugas

- [x] **S2-01** CRUD /api/tasks + validasi API.md; completed_at otomatis
- [x] **S2-02** Isolasi data
- [x] **S2-03** Urutan + filter (status, active, overdue, q, from/to)
- [x] **S2-04** cycle-status + GET /api/tasks/summary (skor urgensi src/lib/priority.ts dengan unit test tabel kasus)
- [x] **S2-05** Frontend Tugas: modal tambah/edit (tambah field **jam deadline** default 23:59 dan **prioritas**), konfirmasi …
- [x] **S2-06** Beranda nyata: stat cards dari summary, "Smart Deadline & Tugas" = 3 tugas aktif teratas, kartu **Fokus Hari I…
- [x] **S2-07** Bottom navigation mobile (≤780px) + perbaikan layout HP
- [x] **S2-08** Perluas smoke.sh: CRUD tugas

### Ringkasan Sprint 2 (2026-12-09)
- **Jadi:** API tugas lengkap (CRUD, validasi per kolom berbahasa Indonesia, `completed_at` otomatis, isolasi per user → 404, urutan `due_at asc, priority desc, created_at asc`, filter status/active/overdue/q/from/to, `cycle-status`, `summary` dengan skor urgensi dan produktivitas 7 hari). Halaman Tugas memakai API: modal tambah/edit (jam deadline default 23:59 + prioritas), konfirmasi hapus, tab Terlambat, pencarian debounce 250 ms, badge prioritas, pill Smart Deadline berbasis jam, daftar aktif terpisah dari selesai. Beranda nyata (stat, Smart Deadline, Fokus Hari Ini, produktivitas, salam WIB) tanpa angka dummy. Bottom navigation untuk HP.
- **Verifikasi:** `npm test` 65/65 lulus; e2e browser: skenario T05–T10 lulus (26 cek), Beranda 18 cek, tampilan 375px tanpa scroll horizontal di semua halaman (18 cek); compose dev build + `smoke.sh` (CRUD tugas) exit 0.
- **Catatan jujur:** S2-01–S2-04 satu commit (berbagi file service/route/test yang sama). Kalender & Asisten masih memakai data contoh lokal sampai Sprint 3; kartu "Jadwal hari ini" dan "Notifikasi belum dibaca" menampilkan "—" sampai API-nya ada (S3/S4).
- **Cara mencoba:** daftar akun → Tugas → "＋ Tambah Tugas"; kembali ke Beranda untuk melihat Fokus Hari Ini.

## Sprint 3 — Jadwal, agenda, kalender, asisten, informasi

- [x] **S3-01** CRUD /api/schedule + /api/schedule/today (state done/ongoing/next/later sesuai jam WIB)
- [x] **S3-02** CRUD /api/agendas
- [x] **S3-03** GET /api/calendar?month= menggabungkan deadline, kelas (diekspansi mingguan), agenda
- [x] **S3-04** Frontend: halaman **Jadwal & Kalender** dengan tab Kalender / Jadwal Kuliah / Agenda, modal tambah/edit, warna…
- [x] **S3-05** Beranda "Jadwal Kuliah Hari Ini" dari /api/schedule/today; stat "Jadwal hari ini" nyata; Profil: chip mata kul…
- [x] **S3-06** Asisten berbasis aturan /api/assistant (intent: deadline terdekat, tugas minggu ini, terlambat, jadwal hari in…
- [x] **S3-07** /api/information dari data.json (pindahkan data news legacy, tambah flag sample) + halaman Informasi memakainy…
- [x] **S3-08** Perluas smoke.sh: jadwal + agenda + calendar

### Ringkasan Sprint 3 (2026-12-09)
- **Jadi:** API jadwal kuliah mingguan (+ `/schedule/today` dengan state selesai/berlangsung/berikutnya/nanti dalam WIB), agenda (ujian/presentasi/lainnya, jam opsional), kalender bulanan yang menggabungkan deadline, kelas (diekspansi mingguan), dan agenda. Halaman **Jadwal & Kalender** dengan tab Kalender / Jadwal Kuliah / Agenda, warna kelas, legenda, panel hari (klik tanggal), daftar 30 hari ke depan, modal tambah/edit, hapus dengan konfirmasi; `#schedule` membuka tab jadwal. Beranda: "Jadwal Kuliah Hari Ini" dan stat kelas dari API. Profil: chip mata kuliah dari jadwal. **Asisten berbasis aturan** `/api/assistant` (9 intent, normalisasi teks Indonesia, jawaban terstruktur `{text, items}` dirender dengan `textContent`); branding "AI" dihapus (ADR-017). `/api/information` dari `data.json` dengan flag `sample`, badge "Contoh" di setiap kartu (halaman Informasi + Beranda); lonceng tidak lagi ke Informasi. Data lokal legacy (`legacy-store.js`) dihapus.
- **Verifikasi:** `npm test` 110/110 lulus (11 file); e2e browser (Playwright, 1366px & 375px): kalender/jadwal/agenda 18 cek × 2, Beranda+Profil 9 cek, asisten 9 cek × 2 (termasuk judul tugas berisi `<img onerror>` tetap teks), informasi 7 cek × 2, tanpa scroll horizontal dan tanpa error console; compose dev build + `smoke.sh` (kini termasuk jadwal, agenda, kalender, asisten, informasi) exit 0 di container.
- **Catatan jujur:** Kartu "Notifikasi belum dibaca" di Beranda masih "—" dan lonceng hanya menampilkan toast "Belum ada notifikasi." sampai Sprint 4. Data `information/data.json` dibuat di commit S3-06 karena intent pengumuman asisten membutuhkannya. Tab kalender diingat saat kembali ke `#calendar` (disengaja).
- **Cara mencoba:** Jadwal & Kalender → "＋ Jadwal Kuliah" (pilih hari ini) → lihat Beranda; "＋ Agenda" → klik tanggalnya di kalender; Asisten → "Tugas apa saja minggu ini?" / "jadwal besok".

## Sprint 4 — PWA & notifikasi deadline

- [x] **S4-01** Ikon: scripts/gen-icons.mjs (sharp) menghasilkan icon-192.png, icon-512.png, maskable-512.png, apple-touch-ico…
- [x] **S4-02** manifest.webmanifest (name "CampusFlow", short_name "CampusFlow", start_url "/#dashboard", display standalone,…
- [x] **S4-03** public/sw.js: precache app shell (versi cache dari konstanta, hapus cache lama saat activate), strategi networ…
- [x] **S4-04** Backend push: env VAPID, scripts/gen-vapid.mjs, endpoint /api/push/* (API.md), service sendToUser dengan pembe…
- [x] **S4-05** Scheduler (ARCHITECTURE §5): job 5 menit + digest 07:00 + cleanup sesi 03:00, SCHEDULER_ENABLED; fungsi inti r…
- [x] **S4-06** /api/notifications + pusat notifikasi frontend: ikon lonceng dengan badge jumlah belum dibaca (poll tiap 60 de…
- [x] **S4-07** Frontend push.js + bagian **Notifikasi** di Pengaturan: status izin, tombol Aktifkan/Matikan di perangkat ini,…
- [x] **S4-08** Banner ajakan (sekali, bisa ditutup) di Beranda: "Aktifkan pengingat deadline" jika belum ada subscription di …
- [x] **S4-09** Debug endpoint (hanya jika env DEV_ENDPOINTS=true; default false): POST /api/dev/run-reminders menjalankan job…

### Ringkasan Sprint 4 (2026-12-09)
- **Jadi:** Ikon PWA (sharp, dari `icon.svg`), `manifest.webmanifest` (installable tanpa error di Chrome DevTools), `sw.js` (precache app shell berversi, cache lama dihapus saat activate, network-first + `offline.html`, `/api` tidak di-cache, handler `push`/`notificationclick` hanya URL origin sendiri), `/sw.js` dengan `no-cache` + `Service-Worker-Allowed`. Backend push: `/api/push/*` (upsert per endpoint, pindah antar user, maks 10 perangkat, endpoint dibatasi ke push service browser — ADR-018), `sendToUser` (404/410 → hapus; gagal lain 5× → hapus). Scheduler node-cron WIB: pengingat 24h/3h tiap 5 menit dengan dedupe, digest 07:00, pembersihan 03:00 (sesi kedaluwarsa + notifikasi > 90 hari) — ADR-019. `/api/notifications` + lonceng dengan badge, dropdown, tandai dibaca/semua. Pengaturan → Notifikasi: status izin, aktifkan/matikan, toggle 24h/3h/digest, daftar perangkat, kirim uji, panduan iOS & izin diblokir. Banner Beranda (aktifkan pengingat, pasang aplikasi). `POST /api/dev/run-reminders` hanya bila `DEV_ENDPOINTS=true`.
- **Verifikasi:** `npm test` 151/151 lulus (14 file; web-push di-mock; skenario AC S4-05 semuanya ada sebagai test). E2E Playwright: PWA (SW mengontrol halaman, installable, offline → halaman offline, naik versi → cache baru aktif & lama terhapus), lonceng 16 cek × 2 viewport, pengaturan notifikasi (aktif/nonaktif, preferensi tersimpan, hapus perangkat, push via CDP → notifikasi SW tampil dengan judul/tag/badge benar, izin diblokir, iPhone non-standalone → panduan), banner 10 cek × 2. Compose dev build + `smoke.sh` (termasuk header SW, VAPID, job pengingat sekali tanpa duplikasi) exit 0 di container; log container menunjukkan `scheduler aktif`.
- **Catatan jujur:** Pengiriman push **nyata** ke push service (FCM/Mozilla/Apple) dan munculnya notifikasi OS **belum diverifikasi otomatis**: Chromium di Playwright selalu menolak `pushManager.subscribe` ("incognito"/permission), jadi alur aktifkan diuji dengan `PushManager` tiruan dan tampilan notifikasi diuji lewat push CDP langsung ke service worker. Perlu uji manual T13 (Chrome desktop/Android) dan iOS 16.4+ yang sudah "Tambah ke Layar Utama" di HTTPS produksi. Klik notifikasi OS → buka app juga manual (logika `notificationclick` hanya ditinjau kode). Digest dikirim 07:00 WIB untuk semua timezone (ADR-019). Untuk uji izin di Playwright perlu `channel: 'chromium'` (headless shell selalu melaporkan `denied`).
- **Cara mencoba:** Pengaturan → Notifikasi → Aktifkan → Kirim notifikasi uji. Tambah tugas dengan deadline ±2 jam, lalu (dev) `curl -X POST -H "Origin: http://localhost:3000" -b <cookie> http://localhost:3000/api/dev/run-reminders` atau tunggu ≤ 5 menit → lonceng menampilkan "3 jam lagi: …".

## Sprint 5 — Hardening & rilis

- [x] **S5-01** Ekspor .ics + feed bertoken (API.md), UI di Pengaturan (unduh, salin URL feed, rotasi/nonaktifkan)
- [x] **S5-02** src/db/seed-demo.ts: akun demo@campusflow.local / password dari env DEMO_PASSWORD, NIM 1200000001, 8 tugas ber…
- [x] **S5-03** Review keamanan mandiri: CSP tanpa pelanggaran, semua innerHTML memakai esc(), rate limit aktif, cookie flags,…
- [x] **S5-04** Aksesibilitas & UX: aria-label semua tombol ikon, fokus terlihat, modal bisa ditutup Esc dan menjebak fokus, s…
- [x] **S5-05** scripts/backup.sh (pg_dump via docker compose exec -T db, gzip, simpan 14 hari di ./backups) + scripts/restore…
- [x] **S5-06** README.md produk (fitur, cara jalan lokal, cara deploy ringkas yang merujuk DEPLOYMENT.md, akun demo, screensh…
- [x] **S5-07** Jalankan seluruh docs/TESTING.md (otomatis + checklist manual yang bisa dilakukan via curl). Tandai hasil di d…
- [x] **S5-08** Build image produksi, jalankan compose.yaml tanpa override dengan .env contoh lokal (tanpa cloudflared: docker…
- [x] **S5-09** Ringkasan akhir di docs/PROGRESS.md: fitur, keterbatasan, langkah deploy berikutnya untuk pemilik (isi .env, t…

### Ringkasan Sprint 5 (2026-12-09)
- **Jadi:** ekspor `.ics` + feed kalender privat bertoken (hash SHA-256, rotasi/nonaktifkan) dengan UI di Pengaturan; seed akun demo idempoten; review keamanan (1 bug cookie `Secure` ditemukan & diperbaiki); aksesibilitas WCAG AA (kontras, fokus, heading, keyboard penuh); `backup.sh`/`restore.sh` dengan retensi 14 hari; README produk; seluruh skenario `TESTING.md` dijalankan dan dicatat; image produksi diuji tanpa override; `scripts/scenarios.mjs` (T01–T21 level API).
- **Verifikasi akhir sprint:** `npm test` **160/160** (15 file), lint/typecheck/prettier bersih, `docker compose -f compose.yaml -f compose.dev.yaml up -d --build` → app `healthy`, `scripts/smoke.sh` exit 0 (59 cek), `node scripts/scenarios.mjs` 26/26, Playwright 17 skrip / 279 cek lulus, axe 0 pelanggaran serius/kritis, image produksi + smoke exit 0.
- **Ditunda/catatan jujur:** uji push ke perangkat fisik (T13) dan instal PWA di Android/iOS (T19) belum dilakukan — butuh perangkat dan HTTPS produksi. Format Prettier tidak diterapkan ke `public/index.html` (ADR-021).
- **Cara mencoba:** `npm run db:seed:demo` lalu masuk sebagai `demo@campusflow.local` (password = `DEMO_PASSWORD`); Pengaturan → Kalender (.ics) → Buat URL feed; `./scripts/backup.sh` lalu `./scripts/restore.sh backups/<file> --yes`.

### Hasil review keamanan S5-03 (2026-12-09)
| Pemeriksaan | Cara | Hasil |
|---|---|---|
| CSP tanpa pelanggaran | Playwright: semua halaman + tab kalender, modal, dropdown lonceng, asisten, tema gelap, `offline.html`; dengar event `securitypolicyviolation` + console | **0 pelanggaran**, 0 request ke pihak ketiga |
| CSP ketat | Header: `default-src 'self'`, tanpa `unsafe-inline`/`unsafe-eval`, `script-src-attr 'none'`, `frame-ancestors 'none'`, `object-src 'none'`; produksi + `upgrade-insecure-requests` | OK (test `auth.test.ts`) |
| `innerHTML` | Audit manual 40 pemakaian di `public/js`: data user selalu lewat `esc()`; helper `emptyHTML/errorHTML/loadingHTML` meng-escape argumen; sisanya konstanta/angka/enum. Asisten & notifikasi OS memakai `textContent` | OK (uji XSS `<img onerror>` di tugas/asisten/lonceng tidak dieksekusi) |
| Rate limit | Header `RateLimit`/`RateLimit-Policy` ada; test 429 untuk login, registrasi, push test | OK |
| Cookie | `cf_session`: `HttpOnly; SameSite=Lax; Path=/`, `Secure` bila `COOKIE_SECURE=true` | OK — ditemukan & diperbaiki: flag `Secure` sebelumnya membaca env global, bukan env instance app (commit `fix(auth)`) |
| Header | `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-Frame-Options`, COOP/CORP, HSTS (produksi), tanpa `X-Powered-By` | OK |
| CSRF | POST/PATCH/DELETE dengan Origin asing → 403; body non-JSON → 415 | OK (curl + test) |
| Secret di repo | `git ls-files` hanya `.env.example`; nilai `POSTGRES_PASSWORD`, `VAPID_PRIVATE_KEY`, `DEMO_PASSWORD` dari `.env` tidak ada di file ter-track; tidak ada private key di histori | OK |
| `npm audit --omit=dev` | | **0 kerentanan** |
| `npm audit` (termasuk dev) | 4 moderate: `esbuild` lama via `drizzle-kit` → `@esbuild-kit/*` (dev server esbuild; tidak dipakai di runtime/image) | Diterima; "fix" yang ditawarkan adalah downgrade major drizzle-kit 0.18. Dicatat. |
| SSRF push | Endpoint subscription dibatasi ke push service browser (ADR-018) | OK |
| Token feed .ics | Disimpan sebagai hash SHA-256 (ADR-020) | OK |

### Hasil aksesibilitas S5-04 (2026-12-09)
- **axe-core 4 (WCAG 2 A/AA + best practice)** di semua halaman, modal tugas, dan dropdown lonceng: sebelum perbaikan 150+ node `color-contrast` (serius) dari palet legacy (`--muted #77839a` 3,8:1, eyebrow, badge, hari di luar bulan berbasis `opacity`). Setelah perbaikan: **0 pelanggaran serius/kritis**. Sisa 1 temuan *minor*: `role="tabpanel"` pada `<form>` di layar masuk (diterima).
- Perbaikan: warna teks sekunder/badge/pill digelapkan (semua ≥ 4,5:1, dihitung), hari luar bulan & agenda lampau tidak lagi memakai `opacity`, indikator fokus input diperjelas (ring 35%), `:focus-within` untuk input chat, urutan heading (h1 → h2) di Pengaturan, Agenda, dan kartu Informasi.
- **Navigasi keyboard penuh di halaman Tugas** (Playwright, 18 cek): Tab ke "Tambah Tugas" dengan ring fokus terlihat → Enter membuka modal dengan fokus di judul → fokus terjebak di modal → Enter menyimpan → fokus kembali ke pemicu; filter dengan Enter/Space (`aria-pressed`); tombol ubah status/edit/hapus punya `aria-label` deskriptif; Esc menutup modal dan mengembalikan fokus; hapus lewat dialog konfirmasi dengan keyboard; navigasi sidebar dengan keyboard.
- Sudah ada sebelumnya dan diverifikasi: semua input punya `<label for>` (atau label tersembunyi), tombol ikon ber-`aria-label`, toast `role="status"`, state kosong/memuat/galat (dengan "Coba lagi") di Beranda, Tugas, Kalender, Jadwal, Agenda, Informasi, Lonceng, Perangkat, Asisten.


### Hasil backup/restore S5-05 (2026-12-09)
- `COMPOSE_FILES="compose.yaml compose.dev.yaml" ./scripts/backup.sh` → `backups/campusflow-20261209-0941.sql.gz` (17 KB, izin `600`, folder `700`).
- Restore ke DB kosong `campusflow_restore_check` (`RESTORE_DB=... ./scripts/restore.sh <file> --yes`): jumlah baris users/tasks/class_schedules/agendas/notifications/migrasi = `51/45/8/2/23/1` di sumber dan tujuan, hash MD5 seluruh baris tugas identik. Restore kedua kali ke DB yang sama juga berhasil (dump `--clean --if-exists`).
- Retensi: file berumur 20 hari terhapus, file 3 hari tetap. Tanpa argumen / jawaban selain `ya` → batal, exit 1. `shellcheck` bersih untuk kedua script.

### Hasil image produksi S5-08 (2026-12-09)
- `.env` contoh lokal dari `.env.example` (password DB acak, VAPID baru, `APP_ORIGIN=http://localhost:3000`, `COOKIE_SECURE=true`, `DEV_ENDPOINTS=false`, `TUNNEL_TOKEN` kosong) → `docker compose -p campusflow-prodcheck up -d --build app db` **tanpa override** (project terpisah, volume baru). App `healthy`, migrasi otomatis, log "scheduler aktif".
- Karena `compose.yaml` tidak mem-publish port, smoke dijalankan dari namespace jaringan container app: **`scripts/smoke.sh` exit 0** (uji job pengingat dilewati otomatis: `/api/dev/*` → 404).
- Ditemukan & diperbaiki: fallback `python3` di `smoke.sh` (bila `jq` tidak ada) mencetak boolean sebagai `True` sehingga cek `sample` gagal; kini `true`.
- Diverifikasi di produksi: cookie `HttpOnly; Secure; SameSite=Lax`, HSTS, CSP ketat, tanpa `X-Powered-By`; container user `node` (uid 1000), root filesystem read-only, `no-new-privileges`, `init`; `pino-pretty` tidak ada di image; ukuran image 381 MB. Stack uji dihapus (`down -v`) setelahnya; `.env` dev dikembalikan.

## Ringkasan akhir (S5-09, 2026-12-09)

Semua task Sprint 0–5 di `docs/SPRINT_PLAN.md` selesai (`[x]`), tanpa task berstatus sebagian. Backlog belum dikerjakan (sesuai rencana).

### Fitur yang tersedia
- Registrasi mandiri & login (email atau NIM), argon2id, sesi cookie httpOnly (hash SHA-256 di DB, sliding expiry), ganti password (sesi lain dicabut), edit profil, hapus akun (cascade), rate limit login/registrasi/API.
- Tugas: CRUD, deadline tanggal+jam (timestamptz, logika "hari ini" WIB), prioritas, status Belum/Proses/Selesai, filter (termasuk Terlambat), cari, urut deadline → prioritas → dibuat; Beranda dengan ringkasan, deadline terdekat, fokus top-3, produktivitas mingguan.
- Jadwal kuliah mingguan (status Berlangsung/Berikutnya/Selesai), agenda (ujian/presentasi/lainnya), kalender bulanan gabungan, ekspor `.ics` & feed kalender privat.
- Pengingat deadline Web Push H-1 & 3 jam (scheduler node-cron WIB, dedupe, toggle per user), ringkasan pagi 07.00 opsional, lonceng notifikasi in-app, kelola perangkat, kirim uji, panduan iOS (Tambah ke Layar Utama) dan izin diblokir.
- Asisten berbasis aturan (deadline terdekat, minggu ini, terlambat, jadwal hari ini/besok, progres, pengumuman); halaman Informasi berisi **data contoh** berlabel "Contoh".
- PWA installable, offline fallback, tema terang/gelap, responsif 375 px, aksesibilitas WCAG AA.
- Operasional: Docker Compose (`app` read-only non-root, `db` di network internal, `cloudflared`), migrasi otomatis saat start, healthcheck, backup/restore, smoke test, skenario uji.

### Keterbatasan yang diketahui
1. **Push ke perangkat nyata belum diuji** (T13) dan instal PWA di HP (T19) belum dicoba — wajib dicoba manual setelah deploy HTTPS. iOS hanya bisa menerima push setelah "Tambah ke Layar Utama" (iOS 16.4+).
2. **Tidak ada verifikasi email** (ADR-008; ada di Backlog). Lupa password sudah ada sejak 2026-12-12 (ADR-027).
3. **Timezone semua user = `Asia/Jakarta`**: kolom `timezone` ada di DB tetapi belum bisa diubah lewat UI/API; ringkasan pagi dikirim 07.00 WIB (ADR-019).
4. **Informasi kampus masih data contoh** statis (`src/modules/information/data.json`, `sample: true`), belum tersambung ke sumber resmi.
5. **App hanya 1 replika** karena scheduler in-process (ADR-005); jangan `--scale app=2`.
6. `npm audit` dev: 4 moderate di `esbuild` lama via `drizzle-kit` (tidak ada di image produksi). Runtime: 0 kerentanan.
7. a11y minor: `role="tabpanel"` pada `<form>` layar masuk (axe "minor", diterima).
8. `cloudflared:latest` di `compose.yaml` — pin ke versi tertentu setelah deploy pertama.
9. Backup tersimpan di VPS yang sama; salinan ke luar VPS menjadi tanggung jawab pemilik.
10. Uji usability dengan responden (TESTING.md) bukan pekerjaan Claude Code dan belum dilakukan.

### Langkah deploy berikutnya untuk pemilik
Rincian di `docs/DEPLOYMENT.md`.
1. **Cloudflare:** Zero Trust → Networks → Tunnels → Create (Cloudflared) → salin **token**; Public Hostname `campusflow.<domain>` → `HTTP` `app:3000`; aktifkan *Always Use HTTPS*.
2. **VPS:** pasang Docker + Compose v2, `git clone` repo, `cp .env.example .env`, lalu isi:
   - `APP_ORIGIN=https://campusflow.<domain>` (persis, tanpa `/` di akhir), `COOKIE_SECURE=true`, `DEV_ENDPOINTS=false`
   - `POSTGRES_PASSWORD` = `openssl rand -hex 24` (samakan di `DATABASE_URL` bila dipakai)
   - `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY` = `npm run vapid` atau `docker run --rm node:24-bookworm-slim npx -y web-push generate-vapid-keys`; `VAPID_SUBJECT=mailto:<email admin>` — **jangan diganti setelah ada user**
   - `TUNNEL_TOKEN` = token dari langkah 1; `DEMO_PASSWORD` bila ingin akun demo
   - `chmod 600 .env`
3. `docker compose up -d --build` → `docker compose ps` (app & db `healthy`, cloudflared `running`) → `docker compose logs app` berisi "migrasi selesai", "scheduler aktif", "listening on 3000".
4. Uji: `BASE_URL=https://campusflow.<domain> ./scripts/smoke.sh`, lalu daftar akun di HP → Pengaturan → Aktifkan notifikasi → Kirim notifikasi uji (T13), dan pasang PWA (T19). Catat hasilnya di `docs/TESTING.md`.
5. Opsional: `docker compose exec app node dist/db/seed-demo.js` untuk akun demo presentasi.
6. Backup harian: `crontab -e` → `0 2 * * * cd /path/campusflow && ./scripts/backup.sh >> backups/backup.log 2>&1`, dan salin `backups/` ke luar VPS.
7. Setelah stabil: pin image `cloudflared` ke versi tertentu; set `REGISTRATION_OPEN=false` bila pendaftaran ingin ditutup.

## Sprint Admin — Penugasan & formulir responden (`docs/SPRINT_ADMIN.md`)

- [x] **ADM-00** Baca kode; rencana pemetaan ke struktur repo
- [x] **ADM-01** Migrasi + schema Drizzle; `ADMIN_EMAILS` di `.env.example` + validasi env
- [x] **ADM-02** Role & akun: bootstrap `ADMIN_EMAILS`, CLI `user:role`, `requireAdmin`, blokir akun nonaktif, field Kelas, `role`/`classGroup` di respons
- [x] **ADM-03** Penugasan backend: preview, CRUD, fan-out, `syncAssignmentsForUser`, notifikasi `assignment_new`, ekspor CSV rekap
- [x] **ADM-04** Tugas dari admin read-only (API + UI label "Dari Admin · {nama}")
- [x] **ADM-05** Kerangka dashboard admin `#admin` (Ringkasan/Penugasan/Formulir/Pengguna), menu hanya untuk admin
- [x] **ADM-06** Tab Penugasan (daftar, buat dengan pemilih target + pratinjau, edit, hapus, rekap + CSV)
- [x] **ADM-07** Tab Pengguna (cari/filter, jadikan/cabut admin, nonaktifkan/aktifkan)
- [x] **ADM-08** Formulir backend (endpoint mahasiswa + admin, validasi, satu aktif, kunci, duplikat)
- [x] **ADM-09** Pembuat formulir + pratinjau
- [x] **ADM-10** Popup formulir mahasiswa (`survey-prompt.js`) + akses ulang dari Profil
- [x] **ADM-11** Hasil responden (statistik, ringkasan, tabel, detail, hapus, ekspor CSV biasa/anonim)
- [x] **ADM-12** Seed demo admin + smoke + dokumen

### Ringkasan Sprint Admin (2026-12-10)

**Yang jadi**
- Peran `student`/`admin` lewat `ADMIN_EMAILS` (diterapkan saat start & saat email itu mendaftar) atau `npm run user:role -- <email> admin|student`. Ada `requireAdmin` di server untuk seluruh `/api/admin/*`, akun bisa dinonaktifkan (sesi dihapus, login 403 `ACCOUNT_DISABLED`), dan field **Kelas** di daftar & profil.
- **Penugasan:** target semua / kelas / prodi / mahasiswa terpilih, dengan pratinjau jumlah penerima, fan-out dalam satu transaksi, notifikasi "Tugas baru dari Admin" (in-app + push setelah commit), dan mahasiswa baru yang cocok ikut menerima. Tugas berlabel "Dari Admin · {nama}" dan read-only kecuali status. Tersedia rekap progres + ekspor CSV, edit konten (status mahasiswa tetap), dan hapus.
- **Dashboard Admin** `#admin`: tab Ringkasan, Penugasan, Formulir, Pengguna; menu hanya untuk admin, dan non-admin dialihkan ke Beranda.
- **Pengguna:** cari, filter kelas/prodi/peran, jadikan/cabut admin, nonaktifkan/aktifkan dengan konfirmasi, dengan aturan diri sendiri & admin terakhir.
- **Formulir responden internal:** builder untuk 5 tipe pertanyaan dengan urutan, wajib/opsional, opsi, dan label skala, plus pratinjau yang sama persis dengan tampilan mahasiswa. Hanya satu formulir aktif. Pertanyaan terkunci setelah ada jawaban (judul dll. tetap bisa diubah); untuk versi baru ada Duplikat.
- **Popup mahasiswa** setelah 60 detik pemakaian aktif (tab tersembunyi tidak dihitung, hitungan bertahan saat reload) dengan pilihan Isi sekarang / Nanti saja (24 jam) / Jangan tampilkan lagi. Bisa diisi ulang dari Profil → "Formulir responden".
- **Hasil responden:** kartu statistik (tampil, mengisi, menolak, tingkat respons, rata-rata lama mengisi), ringkasan per pertanyaan (bar CSS, rata-rata skala, daftar teks), tabel jawaban (cari, paginasi, detail, hapus), serta ekspor CSV biasa & anonim (BOM, RFC 4180, cegah CSV injection).
- **Seed demo:** `admin@campusflow.local` / NIM `1200000000`, akun demo mahasiswa di kelas IF-5A, 1 penugasan contoh ke IF-5A, dan 1 formulir contoh nonaktif dengan 5 pertanyaan §8.
- `scripts/smoke.sh` kini juga menguji alur admin bila `SMOKE_ADMIN_EMAIL`/`SMOKE_ADMIN_PASSWORD` diisi. Mahasiswa smoke memakai kelas unik dan formulir uji berjeda 3600 detik, lalu formulir yang sebelumnya aktif dipulihkan, sehingga aman dijalankan di produksi.
- Dokumen diperbarui: README, PRD (§2, §3.9), API, TESTING (TA01–TA12 + hasil), DECISIONS (ADR-022 s.d. ADR-024).

**Verifikasi**
- `npm test`: 202/202 lulus (19 file). Lint, typecheck, dan `prettier --check .` bersih.
- `docker compose -p campusflow-dev -f compose.yaml -f compose.dev.yaml up -d --build`: app healthy. `node dist/db/seed-demo.js` di container berhasil dan idempoten. `scripts/smoke.sh` sebagai admin demo: exit 0 (86 cek).
- Playwright (desktop 1366px + HP 375px): ADM-02 16, ADM-04 20, ADM-05 37, ADM-06 75, ADM-07 52, ADM-09 75, ADM-10 35, ADM-11 22 cek, semuanya lulus, tanpa error konsol dan tanpa scroll horizontal di 375px.

**Belum / ditunda**
- Ekspor XLSX (opsional di §1) tidak dibuat; hanya CSV.
- TA10 "terbuka benar di Excel" belum dicoba di Microsoft Excel. BOM UTF-8 dan quoting RFC 4180 sudah diverifikasi otomatis.
- TA06 diuji otomatis dengan jeda 10 detik (minimum) agar cepat. Jeda 60 detik memakai logika yang sama, tapi belum dicoba manual di HP.
- Produksi (`campusflow` di VPS ini) **belum** diperbarui ke versi Sprint Admin. Deploy dilakukan pemilik: isi `ADMIN_EMAILS` di `.env`, lalu `docker compose up -d --build` (migrasi `0001` berjalan otomatis dan sudah diuji pada salinan data lama).
- `DEMO_PASSWORD` di `.env` produksi saat ini 6 karakter, sedangkan seed demo butuh minimal 8. Ganti dulu sebelum menjalankan seed.

**Cara mencoba**
1. `npm run db:seed:demo` (atau `docker compose exec app node dist/db/seed-demo.js`).
2. Masuk sebagai `admin@campusflow.local` → menu **Admin** → Penugasan: lihat contoh IF-5A. Formulir: aktifkan "Survei Pengelolaan Waktu Belajar Mahasiswa".
3. Masuk sebagai `demo@campusflow.local` → tugas "Dari Admin" ada di daftar. Setelah ±60 detik pemakaian aktif, popup formulir muncul.
4. Kembali ke admin → Formulir → **Hasil**: lihat ringkasan dan ekspor CSV.

### Rencana ADM-00 (pemetaan dokumen → repo)
- **Lingkungan:** folder repo ini sekarang juga deployment produksi (`campusflow` + tunnel). Pengembangan & test memakai stack terpisah `docker compose -p campusflow-dev -f compose.yaml -f compose.dev.yaml` (volume sendiri, port 127.0.0.1:3000/5432) dengan image `campusflow-app:dev` agar image produksi `campusflow-app:latest` tidak tertimpa. Produksi tidak disentuh; deploy dilakukan pemilik.
- **DB (`src/db/schema.ts`, migrasi `drizzle/0001_*`):** enum `user_role`, `assignment_target`, `survey_prompt_status`; kolom `users.role/class_group/is_active` (repo belum punya kelas di tingkat user — `class_schedules.class_name` per jadwal, tidak setara); `tasks.assignment_id` + unique `(assignment_id, user_id)`; tabel `assignments`, `assignment_targets`, `surveys` (partial unique index `is_active`), `survey_responses`, `survey_prompts`; nilai enum `notification_kind` `assignment_new`.
- **Env (`src/config/env.ts`):** `ADMIN_EMAILS` opsional → daftar email lowercase.
- **Auth/akun:** `requireAdmin` di `src/middleware/auth.ts`; akun nonaktif ditolak di `authenticate` (403 `ACCOUNT_DISABLED`) dan `validateSession` (sesi dihapus); `registerSchema`/`profileSchema` + `classGroup`; `toPublicUser` + `role`, `classGroup`; CLI `src/db/user-role.ts` (`npm run user:role`, di container `node dist/db/user-role.js`); bootstrap `ADMIN_EMAILS` di `server.ts`.
- **Modul baru:** `src/modules/assignments/{schemas,service,routes}.ts` (admin + `syncAssignmentsForUser`), `src/modules/surveys/{schemas,service,routes,export}.ts` (endpoint mahasiswa `/api/survey/*` + admin `/api/admin/surveys/*`), `src/modules/admin/{routes,service}.ts` (stats, options, users). Router admin dipasang di `app.ts` dengan `requireAuth` + `requireAdmin` untuk seluruh `/admin`.
- **Tugas:** `src/modules/tasks/service.ts` — `TaskDto.assignment`, aturan read-only (`ASSIGNED_TASK_READONLY`), nama admin pembuat diambil sekali per daftar.
- **Notifikasi:** `assignment_new` memakai `notifications` + fungsi kirim push yang sudah ada di scheduler (diekspor sebagai `deliverNotifications`); push dikirim setelah commit.
- **CSV:** `csv-stringify` (dependency baru, dicatat di DECISIONS), BOM + anti CSV-injection di helper bersama `src/lib/csv.ts`.
- **Frontend:** halaman `#admin` (`public/js/pages/admin/*.js`, section `#page-admin` di `index.html`), menu Admin di sidebar & bottom-nav ber-`hidden` kecuali `role=admin`; router mengalihkan non-admin dari `#admin` ke Beranda; `public/js/survey-prompt.js` (popup) + modal formulir; field Kelas di daftar & profil; label "Dari Admin" di `tasks-ui.js`. Semua render data user lewat `esc()`/`textContent`, tanpa inline style/script (CSP).
- **Test:** `tests/admin.test.ts`, `tests/assignments.test.ts`, `tests/surveys.test.ts`; `resetDb` ditambah tabel baru.

## Sprint Redesign — Rekonstruksi UI/UX (`docs/REDESIGN.md`)

- [x] **RD-00** Audit frontend + rencana pemetaan
- [x] **RD-01** Font self-host, `tokens.css`, `base.css`, `theme-init.js`
- [x] **RD-02** `sprite.svg` + `icon()`; ganti simbol unicode/emoji (sprite + helper di commit RD-02; penggantian simbol ikut penulisan ulang tiap layar RD-04..RD-10, AC grep diverifikasi di RD-11)
- [x] **RD-03** `components.css` + `public/js/ui/*` + `public/dev/components.html`
- [x] **RD-04** `layout.css`: sidebar, topbar, bottom bar, FAB, grid
- [x] **RD-05** Masuk/Daftar
- [x] **RD-06** Beranda
- [x] **RD-07** Tugas
- [x] **RD-08** Kalender + Jadwal
- [x] **RD-09** Pengingat + Profil & Pengaturan
- [x] **RD-10** Asisten/Informasi, popup formulir, Admin
- [x] **RD-11** Bersih-bersih, budget, Lighthouse, CSP, kontras
- [x] **RD-12** QA visual (screenshot 390/1440, terang/gelap)

### Rencana RD-00 (audit → pemetaan)

**Audit frontend lama (2026-12-11)**
- CSS: satu file `public/css/style.css` 70,7 KB (+ `offline.css` 1,5 KB). Gaya lama memakai gradient, glow, kartu stat berwarna, banner chatbot, dan bayangan di kartu biasa, semuanya dilarang §1.3.
- Font: DM Sans 400–800 + Plus Jakarta Sans 600–800, total 8 file / 108 KB. Diganti Inter variable (48 KB) + Plus Jakarta Sans 600/700 (24 KB), total 72 KB.
- Ikon: simbol unicode/emoji tersebar di `index.html` dan JS (✦ ▤ ◷ ♙ ☾ ⌂ ▦ ♧ ⛨ ↗ ✎ × ↻ ⇩ ➤ 👋 🎉 dll.). Diganti satu sprite Lucide.
- `index.html` 48,8 KB: semua halaman dan modal statis. Struktur halaman berbasis `section.page` + hash router (`router.js`), sudah baik dan dipertahankan.
- JS: 33 modul ES. Pola yang dipertahankan: `api.js`, `forms.js` (error per field), `router.js`, `state.js`, `utils.js` (waktu/tz, `esc`, bus event), `push.js`, `survey-form.js`/`survey-prompt.js`, modul per halaman di `pages/` dan `pages/admin/`.
- Tidak ada inline script/style; lebar dinamis di-set lewat `el.style` dari JS (aman untuk CSP).

**Pemetaan**
- **CSS** → `tokens.css` (§2 persis), `base.css`, `components.css`, `layout.css`, `pages.css`. `style.css` dihapus di akhir migrasi (RD-11). Target total ≤ 35 KB.
- **Tema** → `public/js/theme-init.js` (skrip klasik sinkron di `<head>`, `cf_theme` = `light|dark|system`). Toggle lama `cf_dark` dimigrasi sekali.
- **Komponen JS** → `public/js/ui/`: `icon.js` (`icon(name)`), `overlay.js` (pengganti `modal.js`: modal/drawer/sheet, focus trap, Esc), `confirm.js`, `task-row.js` (pengganti `tasks-ui.js`: `taskRow()`, `pill()`, `deadline` info), `feedback.js` (empty/skeleton/error), `menu.js` (dropdown ellipsis). `toast()` tetap di `utils.js` (dipakai di banyak modul).
- **Navigasi** (§5.1): sidebar Beranda, Tugas, Kalender, Jadwal, Pengingat (+ grup Admin); bottom bar Beranda, Tugas, Kalender, Jadwal, Profil. Rute: `#dashboard`, `#tasks`, `#calendar`, `#schedule` (kini halaman sendiri, bukan tab), `#notifications` (halaman penuh di HP; dropdown dari lonceng di desktop), `#profile` (gabungan Profil & Pengaturan; `#settings` dialihkan ke sini), `#assistant`, `#information` (dibuka dari Profil → Lainnya), `#admin`.
- **Agenda** (dulu tab sendiri di Kalender) → panel hari terpilih + daftar agenda mendatang di halaman Kalender, dengan aksi ubah/hapus lewat menu.
- **Beranda** → salam + tanggal, Fokus hari ini (dari `/tasks/summary.focus`), kartu stat + ring (`summary`), Jadwal hari ini (`/schedule/today`), Deadline minggu ini (`/tasks?status=active`, dikelompokkan per hari), banner pengingat. Panel pengumuman, akses cepat, dan banner asisten dihapus.
- **Tugas** → filter segmented Aktif/Terlambat/Selesai/Semua (memakai `status=active|overdue|done|all` yang sudah ada di API), grup Terlambat/Hari ini/Besok/Minggu ini/Nanti, urutan di sisi klien, form di drawer/sheet, detail di drawer/sheet.
- **Dev** → `public/dev/components.html` dilayani hanya bila `DEV_ENDPOINTS=true` (penjaga kecil di `app.ts` + test).
- **API** tidak diubah.
- **Lingkungan uji**: DB dari stack dev terpisah (`-p campusflow-dev`), server di host (`tsx`) dengan `DEV_ENDPOINTS=true`. Playwright & Lighthouse dijalankan dari image Docker `mcr.microsoft.com/playwright` (`--network host`), bukan dependency proyek.

### Ringkasan Sprint Redesign (2026-12-12)

**Jadi:** semua layar (masuk/daftar, Beranda, Tugas, Kalender, Jadwal, Pengingat, Profil, Asisten, Informasi, popup formulir, Admin) memakai token dan komponen baru, tema terang/gelap/ikut sistem. `style.css` lama dihapus, simbol unicode/emoji diganti sprite, ikon PWA dan warna manifest ikut palet burgundy. API, skema DB, dan `src/modules` tidak diubah.

**Verifikasi (dijalankan 2026-12-12)**
- `npm test`: 19 file, 205 test lulus. `lint`, `typecheck`, Prettier bersih. `scripts/smoke.sh` lulus terhadap container dev; bagian admin dilewati karena `SMOKE_ADMIN_*` kosong.
- axe (WCAG A/AA) di 22 layar × 390/1440 × terang/gelap: 0 pelanggaran, termasuk kontras. Tidak ada scroll horizontal di kedua lebar itu.
- Console: tidak ada pelanggaran CSP; satu-satunya error adalah 401 dari `/api/auth/me` saat belum masuk (memang begitu alurnya).
- Screenshot: 88 gambar di `docs/design/screens/{layar}-{390|1440}-{light|dark}.jpg`, berisi data contoh dari DB dev.

**Budget**

| | Batas | Hasil |
|---|---|---|
| CSS total (termasuk `offline.css`, tanpa minify) | 35 KB | 35.766 B = 34,9 KiB (pas di bawah 35 KiB; lebih dari 35.000 B) |
| Font | 160 KB | 72.688 B |

**Lighthouse**

| Halaman | Mobile, throttling bawaan | Mobile, CPU 2× | Desktop |
|---|---|---|---|
| Masuk | 93 | 100 | 100 |
| Beranda | **75** | 94 | 86 |
| Tugas | **75** | 95 | 100 |
| Kalender | **70** | **85** | 98 |
| Profil | **74** | 97 | 100 |

Accessibility 100 di semua halaman; Best Practices 100 (Masuk 96 karena 401 di atas).

**Target Performance mobile ≥ 90 belum tercapai untuk halaman dalam dengan setelan bawaan.** Mesin uji lambat (benchmarkIndex ±700–900, 2 core dipakai bersama), jadi pengukuran diulang dengan CPU 2× sebagai perkiraan; angka itu bukan pengganti skor resmi, dan Kalender tetap di bawah 90. Sebelum perbaikan RD-11 skornya 54–77. Pengukuran dilakukan sebelum perubahan kecil terakhir (ikon, atribut ARIA, grid statistik) dan belum diulang. Ukur ulang di perangkat/URL asli setelah deploy.

**Keterbatasan**
- Isian tanggal/jam memakai kontrol bawaan browser, jadi formatnya ikut bahasa browser (bisa tampil "11:59 PM").
- Teks yang dibuat server (jawaban asisten, isi notifikasi) masih menulis "23:59", bukan "23.59", karena backend tidak diubah.
- Bug backend lama: pengingat H-1 selalu berjudul "Deadline besok", juga untuk tugas yang jatuh tempo hari ini (mis. dibuat < 24 jam sebelum tenggat). Lihat `src/modules/notifications/scheduler.ts`.
- Pada satu putaran screenshot, detail tugas (390, gelap) tidak tampil. Tidak terulang dalam 140 percobaan klik berikutnya; penyebabnya tidak diketahui.
- Push belum diuji di HP sungguhan setelah redesign, dan tidak ada pengujian di Safari/Firefox (hanya Chromium).
- Branch `redesign` belum di-merge dan produksi belum di-deploy.

**Cara mencoba:** `docker compose -p campusflow-dev -f compose.yaml -f compose.dev.yaml up -d --build`, buka http://localhost:3000. Folder ini juga dipakai produksi: perintah itu membangun ulang tag `campusflow-app:latest` (container produksi tidak berubah sampai di-`up` lagi).

### Layar masuk baru & lupa password (2026-12-12)
- **Jadi:** layar masuk/daftar dengan jam orbit dan transisi antar-tab; lupa password lewat tautan admin atau email (ADR-027).
- **Verifikasi:** `npm test` 20 file, 214 test lulus (termasuk kirim email ke SMTP tiruan); alur penuh di browser pada 1440 dan 390; axe 0 pelanggaran di empat tampilan × 4 ukuran × 2 tema; smoke lulus.
- **Belum:** pengiriman lewat SMTP sungguhan (belum ada kredensial); Lighthouse belum diukur ulang.

## Sprint Kelas (docs/SPRINT_KELAS.md)

Dikerjakan di branch `kelas` (bercabang dari `redesign`), satu task satu commit.

- [x] **KLS-00** Baca kode, rencana pemetaan, branch `kelas`
- [x] **KLS-01** Migrasi `0003_kelas`, skema, env baru, flag `/api/meta`
- [x] **KLS-02** Pembersihan admin lama
- [x] **KLS-03** Login Google (backend), password/NIM opsional, onboarding, `/privasi` & `/ketentuan`
- [x] **KLS-04** Frontend: tombol Google, onboarding, pengaturan akun
- [x] **KLS-05** Kelas (backend)
- [x] **KLS-06** Mata kuliah, pertemuan, PJ, jadwal gabungan
- [x] **KLS-07** Posting info & penugasan
- [x] **KLS-08** Kehadiran dosen
- [x] **KLS-09** `GET /j/:code`
- [x] **KLS-10** Frontend Kelas
- [x] **KLS-11** Frontend Mata kuliah
- [x] **KLS-12** Integrasi Tugas, Beranda, Jadwal/Kalender, Pengingat
- [x] **KLS-13** AI backend
- [x] **KLS-14** AI frontend
- [x] **KLS-15** Seed demo, smoke, scenarios
- [x] **KLS-16** Konfigurasi & DEPLOYMENT
- [x] **KLS-17** QA
- [x] **KLS-18** Dokumentasi
- [x] **KLS-19** Penyedia AI per mode (`docs/PATCH_AI_PROVIDER.md`)

### Rencana pemetaan (KLS-00)

Titik awal: `npm test` 215/215 lulus, CSS 37.259 B.

**Dipakai ulang**
- Fan-out penugasan `src/modules/assignments/service.ts` (satu `INSERT … SELECT`, dedupe, push setelah commit): target mahasiswa diganti menjadi anggota aktif `class_members`. Kontrak admin (target all/kelas/prodi/pilih, pratinjau, rekap per nama, CSV) dihapus.
- Notifikasi: tabel dan `deliverNotifications` yang ada. Insert + push latar belakang yang tadinya khusus penugasan menjadi helper bersama untuk posting, kehadiran, dan permintaan gabung.
- `listSchedule()` menjadi satu-satunya sumber jadwal gabungan (pribadi + pertemuan kelas), sehingga Jadwal, Beranda, Kalender, dan Asisten ikut tanpa logika ganda.
- Lupa password (`password_resets`, `reset.ts`) tanpa tautan admin.
- Frontend: `overlay.js`, `confirm.js`, `menu.js`, `feedback.js`, `task-row.js`, `data.js`, form `.field`, `.set-row`, `.seg`, `.pill`, `.alert`.

**Baru di backend**
- `src/modules/classes/`: `access.ts` (keanggotaan dan hak, satu tempat), `schemas.ts`, `service.ts` (kelas + anggota), `courses.ts`, `posts.ts`, `attendance.ts`, `invite.ts` (`/j/:code`), `routes.ts`.
- `src/modules/auth/google.ts`; `src/modules/ai/` (`prompt`, `context`, `pricing`, `usage`, `service`, `routes`); `src/modules/system/legal.ts`.

**Baru di frontend**
- Halaman `kelas`, `kelas-detail`, `matkul`, `join`, `onboarding` di `public/js/pages/`; halaman `assistant` menjadi chat AI dengan asisten aturan sebagai cadangan.

**Pengujian**: stack dev terpisah (`-p campusflow-dev`); produksi di folder yang sama tidak disentuh.

### Hasil QA (KLS-17, 2026-12-12)

- **Bug serius yang ditemukan dan diperbaiki:** sejak commit KLS-12, halaman Kelas (daftar dan detail) tidak bisa dibuka karena satu impor JavaScript menunjuk file yang salah. Tes dan smoke waktu itu tetap hijau karena tidak menyentuh modul frontend. Ringkasan KLS-12 s.d. KLS-16 berarti terlalu optimis soal halaman ini. Sekarang `tests/frontend-imports.test.ts` mencocokkan semua impor frontend dengan ekspornya, dan galat pemuatan halaman tampil di konsol.
- **Perbaikan lain:** kelas bisa kehilangan kosma bila calon kosma keluar tepat saat perannya dipindahkan (tes merah lalu hijau); ikon di tombol "Tambah mata kuliah" tidak terlihat di tema terang; urutan heading halaman Informasi.
- **axe, konsol, CSP, overflow:** 0 temuan di 21 tampilan × 390/1440 × terang/gelap, ditambah alur login Google (stub), onboarding, gabung kelas, kelas, mata kuliah, dan chat. Hanya Chromium.
- **CSS:** 41,5 KB (batas 48 KB).
- **Screenshot:** `docs/design/screens/`; gambar layar admin yang sudah dihapus ikut dibuang. Layar tersebut memakai data contoh dan stub Google/AI.
- **Tinjauan kode** dilakukan oleh penulisnya sendiri, bukan peninjau terpisah.

### Ringkasan Sprint Kelas (2026-12-12)

**Jadi dan teruji otomatis** (302 test, smoke 108 cek di container, alur browser di Chromium): kelas dengan kosma, tautan dan kode gabung, persetujuan anggota, mata kuliah dan jadwal gabungan, PJ, info, penugasan ke semua anggota, kehadiran dosen, panel peneliti, onboarding, halaman privasi dan ketentuan, kuota dan anggaran AI, serta mode tanpa kredensial. Hasil per skenario: `docs/TESTING.md` TK01–TK22.

**Hanya diuji dengan tiruan** (belum ada kredensial). Uji manual untuk pemilik setelah mengikuti `docs/SETUP_EKSTERNAL.md`:

| Fitur | Yang perlu dicoba |
|---|---|
| Login Google | 1) Akun baru → layar perkenalan muncul. 2) Email yang dulu daftar dengan password → akun yang sama, muncul pemberitahuan password dinonaktifkan. 3) Batalkan di layar Google → kembali ke Masuk dengan pesan |
| Chat AI | 1) Satu pertanyaan Cepat dan satu Teliti → teks mengalir, sisa poin 30 → 29 → 26. 2) Tanya AI dari detail tugas. 3) Cek biaya di Claude Console. 4) `npm run ai:eval`, lalu baca `docs/ai-eval-last.md` |
| Email | Lupa password → email masuk (cek spam) → tautan bisa dipakai sekali |
| Pratinjau tautan | Kirim `/j/KODE` ke WhatsApp |

**Tidak dijalankan:** `ai-eval`, karena `ANTHROPIC_API_KEY` tidak ada. Mutu jawaban AI dan kepatuhannya pada aturan "membimbing, bukan mengerjakan" belum diketahui.

**Keterbatasan**
- Produksi di-deploy 2026-12-13 (lihat bagian Deploy di bawah).
- Tanpa SMTP, user yang lupa password hanya bisa ditolong lewat SQL.
- Belum dicoba di Safari, Firefox, atau HP sungguhan. Lighthouse tidak diukur ulang.
- Uji browser tidak termasuk `npm test`, jadi galat di dalam halaman hanya ketahuan bila dijalankan manual.
- Isian tanggal/jam mengikuti bahasa browser. Nama orang lain yang diketik di chat tetap terkirim ke Anthropic.
- Branch `kelas` belum di-merge dan ikut membawa commit branch `redesign`.

**Keputusan:** ADR-029 sampai ADR-033.

**Cara mencoba:** stack dev di http://localhost:3000 (hanya dari mesin ini), akun `kosma@campusflow.local` atau `demo@campusflow.local`.

### KLS-19 Penyedia AI per mode (2026-12-13)
- **Jadi:** Cepat dan Teliti bisa memakai Anthropic atau penyedia berformat OpenAI, jatah harian aplikasi untuk penyedia gratis, pengalihan opsional, pengungkapan otomatis di `/privasi`, dan `ai:eval -- --mode fast|deep`. Migrasi `0004_ai_app_usage` hanya menambah tabel.
- **Belum:** tidak ada penyedia sungguhan yang dipanggil karena belum ada kunci. `ai-eval` tetap belum dijalankan.

### Deploy produksi (2026-12-13)
- Branch `kelas` berjalan di https://campusflow.nekahost.com. Migrasi `0003` dan `0004` dicoba dulu pada salinan cadangan. Jumlah user (97), tugas (107), dan jadwal (22) sama sebelum dan sesudah; tidak ada penugasan admin lama yang terhapus karena memang tidak ada.
- Smoke produksi lulus (bagian peneliti dilewati). Login Google, AI, dan email belum aktif karena `.env` belum berisi kredensialnya.
- Cadangan: `backups/campusflow-20261213-0139.sql.gz`. Image lama: `campusflow-app:pre-kelas`.
- `smoke.sh` kini menerima header `sw.js` yang diubah Cloudflare. Cloudflare juga menyisipkan skrip analytics yang diblokir CSP; tidak mengganggu, dan bisa dimatikan di Cloudflare (Web Analytics).

## 13 Des 2026 — cadangan otomatis dan judul H-1
- `scripts/backup-auto.sh` + cron `0 2,14 * * *`: dump DB, arsip `.env`/compose/kode, retensi 7 hari. Dites sekali manual; belum menunggu jalan cron sungguhan.
- Judul pengingat H-1 dinamis ("hari ini" vs "besok", zona waktu user). Test 332 lulus, lint dan typecheck bersih.
- `kelas` di-merge ke `main` (lokal).

## 13 Des 2026 — Revisi lampiran dokumen tugas & panduan AI (REV-01..08, ADR-035)
- Migrasi `0005_task_attachments`: tabel `task_attachments` (`bytea` + `extracted_text`) dan `task_guides` (`draft`/`published`).
- Ekstraksi PDF (`unpdf`), DOCX (`fflate`), dan teks biasa dengan deteksi magic bytes, penyamaran email/telepon, serta batas ukuran/jumlah/kuota via env (`ATTACH_MAX_*`).
- Konteks AI memuat `<dokumen_tugas>` dan `<panduan_tugas>` (hanya `published` untuk kelas) dengan sanitasi tag injeksi dan penyamaran identitas user; `prompt.ts` juga melarang LaTeX sesuai temuan `ai-eval-last.md`.
- Pembuatan draf panduan AI terstruktur 7 bagian (2 poin kuota) yang ditinjau sebelum disimpan/diterbitkan.
- UI bersama `public/js/ui/task-docs.js` dipasang di Detail Tugas (mandiri & anggota kelas) dan halaman Mata kuliah (penugasan PJ/kosma); pemilih `@` ditambahkan di `public/js/pages/chat.js`; `sw.js` diperbarui ke `2026.12.13-rev1`.
- Halaman `/privasi`, `DECISIONS.md` (ADR-035), `API.md`, `ARCHITECTURE.md`, `PRD.md`, `TESTING.md`, `REVISI.md`, dan `HANDOFF.md` diperbarui.
- `tests/test-env.ts` diperbaiki agar mengosongkan `AI_FAST_*` dan `AI_DEEP_*` sehingga test tidak memanggil Groq sungguhan.

## 13 Des 2026 — Sprint Kelas v2 (REV-01..07, ADR-036)
- Migrasi `0006_sprint_kelas_v2`: peran `wakosma`, avatar + nomor WhatsApp profil, periode semester + checkpoint + logo kelas, mode Online/Offline + link Google Meet + maks absen + silabus PDF + bobot nilai 100%, serta tabel `course_materials`, `course_exams`, dan `student_attendance`.
- Badge peran (`Kosma`, `Wakosma`, `PJ <Matkul>`), avatar & tombol WhatsApp (`wa.me`) di daftar anggota & PJ, dan privasi WA di `redactIdentity`.
- Panel akademik di halaman Mata kuliah (`public/js/pages/classes/academics.js`): Silabus PDF + bobot 100%, info UTS/UAS/Quiz, arsip materi per pertemuan 1..N, rekap presensi + pengajuan izin/sakit dengan bukti surat & verifikasi PJ.
- Logo kelas di kartu & header kelas; `scripts/gen-icons.mjs` dan `public/index.html` disiapkan memakai `logo-buatan.jpeg` (fallback `icon.svg` sampai file `logo-buatan.jpeg` ditaruh di VPS).
- `sw.js` diperbarui ke `2026.12.13-v2`; total CSS 44,1 KB (≤ 48 KB); `tests/sprint-kelas-v2.test.ts` ditambahkan.

## 13 Des 2026 — Audit kode, perbaikan keamanan/performa/bug, Kalender Cerdas, dan Logo Aplikasi
- Kalender cerdas (`0007_calendar_overrides`): prediksi pertemuan terakhir berhenti sesuai checkpoint & akhir semester; override PJ (`holiday`, `uts`, `uas`, `quiz`, `reschedule`) menggeser pertemuan saat libur dan menampilkan evaluasi di kalender.
- **Audit keamanan (IDOR):** `GET /api/users/:id/avatar` dibatasi hanya untuk pemilik sendiri atau teman sekelas aktif (lainnya 404); `PUT /api/me/avatar` dilindungi rate limiter `attachUpload`.
- **Audit performa (TOAST/bytea):** proyeksi kolom `userSelect`, `classSelect`, `courseSelect` menghilangkan pembacaan `avatar_content`, `logo_content`, dan `syllabus_content` pada query rutin (auth/session, daftar kelas/matkul, kalender).
- **Audit logika & UI:** `createCourse` ikut memvalidasi bobot 100%; notifikasi permintaan gabung dikirim ke `kosma` dan `wakosma`; `submitLeaveRequest` mereset bukti surat lama dan `attachLeaveProof` menolak ubah setelah diverifikasi (409); perbaikan bug timezone UTC di `openExamForm`, tombol hapus override langsung dari Kalender, perbaikan posisi caret `@` di `chat.js`, serta pembaruan `/privasi`, `API.md`, dan `HANDOFF.md`.
- Logo kustom `logo-buatan.jpeg` di-generate ke seluruh aset ikon (`npm run icons`) dan dipasang sebagai favicon & logo navbar/login.

## 15 Des 2026 — Ganti domain produksi ke `campusflow.reezakim.my.id`
- `APP_ORIGIN` di `.env` produksi diganti dari `https://campusflow.nekahost.com` ke `https://campusflow.reezakim.my.id`, lalu container `app` di-restart (`docker compose up -d app`).
- Referensi domain di `AGENTS.md`, `docs/HANDOFF.md`, dan `docs/SETUP_EKSTERNAL.md` diperbarui. DNS/Cloudflare Tunnel dan Google OAuth redirect URI perlu diperbarui pemilik di dashboard masing-masing.

## 22 Des 2026 — AUDIT_REPO AR-01..AR-06
- **AR-01** `docs/audit-repo/audit-fix.patch` terpasang tanpa konflik di `7f72139`, dibaca sebelum commit. Dua commit: UI (A-01..A-03, A-08, A-09, A-11) dan kelas (A-04..A-07, A-10). Bagian presensi, notifikasi, dan batas berkas bercampur di `academics.ts`/`routes.ts`, jadi tidak dipisah lebih jauh.
- **AR-02** Query baca-saja di produksi: 3 kelas, total materi + silabus 0 MB (DB 15 MB). `CLASS_STORAGE_MAX_MB` dibiarkan bawaan 300.
- **AR-03** Migrasi `0008_class_current_meeting_on` (hanya `ADD COLUMN`, nullable). Prediksi memakai checkpoint efektif (ADR-039). `tests/checkpoint-pertemuan.test.ts` dengan jam palsu: prediksi akhir sama setelah 4 minggu, libur lampau dan mendatang tetap menggeser, `null` = perilaku lama.
- **AR-04** `scripts/ui-audit.mjs` di stack dev untuk `demo` (PJ), `kosma`, dan `budi` (anggota), 12 route termasuk `kelas-detail` dan `matkul`, lebar 360/460/834/1100/1440, dengan mata kuliah bernama panjang yang bentrok di DB dev. Temuan pertama: Kalender @360 meluber 1px (label bulan `min-width` 9,5em); diperbaiki. Hasil akhir: **Bersih** (180 kombinasi), konsol dan HTTP tanpa galat (skrip pemeriksa di luar repo). Tangkapan 390 dan 1440, terang dan gelap, dilihat langsung: panel hari Kalender, Beranda dua kolom, jadwal bentrok berlajur, tombol presensi 44 px berlabel dan panel tidak dikosongkan saat ditekan.
- **AR-05** Baris ujian Kalender tidak lagi menulis "Pertemuan 2/16" setelah "P2/16" (juga `P2` ganda untuk ujian dari daftar evaluasi). `docs/API.md`, ADR-037 (kuota absen), ADR-038 (batas berkas), ADR-039 (`current_meeting_on`), dan `docs/HANDOFF.md` (remote git, status uji Google/Groq/SMTP) diperbarui.
- **Test**: 354 lulus di 35 file (346 lama + 5 dari patch + 3 AR-03); lint, typecheck, prettier bersih. Smoke dev lulus.
- **AR-06 Deploy** ke https://campusflow.reezakim.my.id: cadangan `backups/campusflow-20261222-1624.sql.gz`, image lama `campusflow-app:rollback-pre-audit-20261222`. Migrasi `0008` jalan saat start; jumlah data sama sebelum dan sesudah (141 user, 128 tugas, 24 jadwal, 3 kelas, 3 presensi, 442 notifikasi); `current_meeting_on` ketiga kelas lama tetap `null`. `/healthz` ok, log tanpa error, `sw.js` publik `2026.12.22-audit-2`, smoke produksi 86 cek lulus.
- **Belum diuji**: push sungguhan untuk pemberitahuan kelas baru (A-07), Safari/Firefox, beban banyak pengguna.
- **Domain**: pemilik memilih `campusflow.sangkat.web.id`. Zona `sangkat.web.id` sudah di Cloudflare tetapi belum ada record/Public Hostname `campusflow`, jadi `APP_ORIGIN` produksi belum diganti (situs lama tetap jalan). Setelah hostname aktif: ganti `APP_ORIGIN`, `docker compose up -d app`, perbarui AGENTS/HANDOFF/SETUP_EKSTERNAL, dan tambahkan redirect URI Google.
- **Keputusan pemilik** (AUDIT_REPO §3, tidak dikerjakan): repo GitHub publik; cadangan hanya di VPS dan arsipnya berisi `.env` tanpa enkripsi.

## 22 Des 2026 — Ganti domain produksi ke `campusflow.sangkat.web.id`
- Pemilik menambahkan Public Hostname tunnel dan redirect URI Google. `APP_ORIGIN` di `.env` produksi diganti (cadangan `.env.bak-*`), lalu `docker compose up -d app`.
- Diverifikasi: `/healthz` ok, `GET /api/auth/google/start` mengirim `redirect_uri=https://campusflow.sangkat.web.id/api/auth/google/callback` dan Google menerimanya (halaman pilih akun, bukan `redirect_uri_mismatch`), smoke produksi 86 cek lulus. Login Google sampai selesai belum dicoba dengan akun sungguhan.
- Domain lama `campusflow.reezakim.my.id` tidak lagi menjawab. Referensi domain di `AGENTS.md`, `docs/HANDOFF.md`, `docs/SETUP_EKSTERNAL.md` diperbarui.
