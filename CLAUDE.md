# CLAUDE.md — CampusFlow

Kamu (Claude Code) adalah engineer tunggal proyek ini. Tugasmu: mengubah prototype statis di `legacy/` menjadi aplikasi web multi-user yang siap dipakai, di-deploy dengan Docker Compose di VPS dan diekspos lewat Cloudflare Tunnel. Kerjakan semua sprint di `docs/SPRINT_PLAN.md` secara berurutan sampai selesai.

## Mode kerja (wajib)

1. **Otonom.** Jangan berhenti untuk minta konfirmasi di antara task atau sprint. Ambil keputusan sendiri berdasarkan dokumen ini, catat di `docs/DECISIONS.md`, lalu lanjut. Berhenti hanya kalau benar-benar terblokir (mis. butuh secret yang tidak bisa dibuat sendiri), dan tulis blokernya di `docs/PROGRESS.md`.
2. **Urutan sumber kebenaran:** `CLAUDE.md` > `docs/SPRINT_PLAN.md` > `docs/ARCHITECTURE.md` > `docs/API.md` > `docs/PRD.md` > `legacy/`. Jika dokumen saling bertentangan, ikuti yang lebih tinggi dan catat di `DECISIONS.md`.
3. **Satu task = satu commit** dengan Conventional Commits (`feat(tasks): ...`, `fix(auth): ...`, `chore: ...`). Jangan commit file `.env`, data, atau kredensial.
4. **Definition of Done per task:** kode jadi, test terkait lulus, `npm run lint` dan `npm run typecheck` bersih, acceptance criteria di SPRINT_PLAN terpenuhi dan diverifikasi (test otomatis atau perintah `curl`/smoke yang benar-benar dijalankan). Centang task di `docs/PROGRESS.md`.
5. **Akhir sprint:** jalankan `npm test`, `docker compose -f compose.yaml -f compose.dev.yaml up -d --build`, lalu `scripts/smoke.sh`. Tulis ringkasan sprint (apa yang jadi, yang ditunda, cara mencoba) di `docs/PROGRESS.md`.
6. **Jangan bohong soal status.** Jika test gagal atau fitur ditunda, tulis apa adanya di `PROGRESS.md`.
7. Jangan menambah dependency di luar daftar di `docs/ARCHITECTURE.md` tanpa alasan kuat; jika menambah, catat di `DECISIONS.md`.

## Ringkasan produk

CampusFlow = asisten akademik mahasiswa: catat tugas (nama, mata kuliah, deadline tanggal+jam, prioritas, status), lihat urutan tenggat, jadwal kuliah mingguan, kalender, dan **pengingat deadline ke perangkat** (Web Push) H-1 dan 3 jam sebelum deadline. Mahasiswa **registrasi sendiri**. Detail di `docs/PRD.md`.

## Stack (sudah diputuskan, jangan diganti)

- Runtime: **Node.js 24 LTS**, **TypeScript** (ESM, `"type": "module"`), dev via `tsx`, build via `tsc` ke `dist/`.
- Server: **Express 5**, `helmet`, `compression`, `express-rate-limit`, `cookie-parser`, `pino` + `pino-http`.
- Validasi: **zod** (dipakai juga untuk validasi env).
- DB: **PostgreSQL 17** + **Drizzle ORM** (`drizzle-orm`, driver `pg`) + `drizzle-kit` untuk migrasi SQL yang di-commit.
- Auth: password **argon2id** (`argon2`), sesi buatan sendiri (token acak di cookie httpOnly, hash SHA-256 di tabel `sessions`). Tidak memakai JWT, Passport, atau layanan auth pihak ketiga.
- Notifikasi: **Web Push** (`web-push`, VAPID) + **node-cron** (scheduler in-process, timezone `Asia/Jakarta`).
- Frontend: **vanilla HTML/CSS/JS (ES modules), tanpa build step**, diturunkan dari `legacy/`. PWA: `manifest.webmanifest` + `sw.js`.
- Test: **vitest** + **supertest**, DB test PostgreSQL sungguhan (service `db` di compose dev, database `campusflow_test`).
- Lint/format: ESLint (flat config, typescript-eslint) + Prettier.
- Deploy: Docker Compose (`app`, `db`, `cloudflared`). **Tidak ada Nginx/Caddy**: Cloudflare Tunnel yang menjadi reverse proxy dan terminasi HTTPS.

## Struktur repo target

```
.
├── CLAUDE.md
├── compose.yaml            # produksi: app + db + cloudflared
├── compose.dev.yaml        # override dev: port 3000 terbuka, db port 5432 lokal, tanpa cloudflared
├── Dockerfile
├── .env.example
├── drizzle.config.ts
├── package.json / tsconfig.json / eslint.config.js / vitest.config.ts
├── docs/                   # PRD, ARCHITECTURE, API, SPRINT_PLAN, TESTING, DEPLOYMENT, DECISIONS, PROGRESS
├── legacy/                 # prototype asli (read-only, referensi desain; jangan diubah)
├── scripts/                # smoke.sh, backup.sh, gen-vapid.mjs, gen-icons.mjs
├── public/                 # frontend yang dilayani Express (index.html, css/, js/, icons/, fonts/, sw.js, manifest)
├── drizzle/                # migrasi SQL hasil drizzle-kit (di-commit)
└── src/
    ├── server.ts           # bootstrap: load env, buat app, start scheduler, listen
    ├── app.ts              # createApp(): middleware + routes (dipakai juga oleh test)
    ├── config/env.ts       # zod schema env
    ├── db/{client.ts,schema.ts,seed-demo.ts}
    ├── middleware/{auth.ts,error.ts,origin-check.ts,rate-limit.ts}
    ├── modules/
    │   ├── auth/           # routes, service, password, session
    │   ├── users/
    │   ├── tasks/
    │   ├── schedule/       # jadwal kuliah mingguan
    │   ├── agenda/         # ujian / agenda pribadi
    │   ├── notifications/  # push subscriptions, in-app notifications, scheduler
    │   ├── assistant/      # asisten berbasis aturan
    │   └── calendar/       # ekspor .ics
    └── lib/{time.ts,errors.ts,priority.ts}
tests/                      # *.test.ts per modul
```

## Perintah standar (harus ada di package.json)

| Perintah | Fungsi |
|---|---|
| `npm run dev` | `tsx watch src/server.ts` |
| `npm run build` | `tsc -p tsconfig.build.json` |
| `npm start` | `node dist/server.js` |
| `npm run db:generate` | `drizzle-kit generate` |
| `npm run db:migrate` | jalankan migrasi (script `src/db/migrate.ts` memakai `drizzle-orm/node-postgres/migrator`) |
| `npm run db:seed:demo` | buat akun demo + data contoh |
| `npm test` | vitest run (memakai `DATABASE_URL_TEST`) |
| `npm run lint` / `npm run typecheck` / `npm run format` | kualitas kode |
| `npm run vapid` | cetak pasangan VAPID key baru |

## Aturan kode

- Semua handler async; error dilempar sebagai `AppError(status, code, message)` dan ditangani middleware error terpusat. Format error JSON: `{ "error": { "code": "VALIDATION_ERROR", "message": "...", "fields": { "title": "Wajib diisi" } } }`.
- **Isolasi data per user wajib**: setiap query tugas/jadwal/agenda/notifikasi memakai `where user_id = req.user.id`. Akses resource milik user lain mengembalikan **404** (bukan 403). Ada test untuk ini di setiap modul.
- Waktu disimpan sebagai `timestamptz` (UTC). Tampilan dan logika "hari ini" memakai timezone user (default `Asia/Jakarta`).
- Pesan untuk user dalam **Bahasa Indonesia**. Nama variabel/kode dalam bahasa Inggris.
- Frontend: render data user dengan `textContent` atau fungsi `esc()`; jangan memasukkan input user mentah ke `innerHTML`.
- Jangan ada data dummy hardcoded di UI produksi (nama "Dimas", "2 kelas", "8/12", dsb). Semua angka berasal dari API. Contoh data hanya lewat `db:seed:demo`.
- Konfigurasi hanya dari env (lihat `.env.example`); aplikasi gagal start dengan pesan jelas jika env wajib kosong.
- Jangan menambahkan layanan pihak ketiga runtime (CDN, analytics, Google Fonts, Firebase, OneSignal). Font di-host sendiri di `public/fonts/`.

## Hal yang sering salah (baca sebelum mulai)

- App berada di belakang Cloudflare Tunnel: set `app.set('trust proxy', 1)`; IP klien untuk rate limit diambil dari header `CF-Connecting-IP` (fallback `req.ip`). Cookie `Secure` dikendalikan env `COOKIE_SECURE` (true di produksi, false di dev http://localhost).
- Service worker harus dilayani dari root (`/sw.js`) dengan header `Cache-Control: no-cache` agar update terdeteksi.
- Web Push di iOS hanya jalan jika PWA sudah "Add to Home Screen" (iOS 16.4+). UI harus mendeteksi ini dan menampilkan panduan, bukan error.
- Subscription push yang mengembalikan 404/410 dari push service harus dihapus dari DB.
- Scheduler berjalan di proses `app` (single instance). Jangan scale `app` > 1 replika tanpa memindahkan scheduler; catat di DECISIONS.
- Container selalu `NODE_ENV=production` (dev dependency seperti `pino-pretty` tidak ada di image). `pino-pretty` hanya dipakai lewat pipe di `npm run dev`. Fitur khusus dev memakai flag `DEV_ENDPOINTS`, bukan `NODE_ENV`.
- Migrasi dijalankan otomatis saat container `app` start (`node dist/db/migrate.js && node dist/server.js`).

## Mulai dari mana

Baca `docs/SPRINT_PLAN.md`, buat `docs/PROGRESS.md` dari daftar task di sana (jika belum ada), lalu mulai Sprint 0.
