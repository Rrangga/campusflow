# Arsitektur — CampusFlow

## 1. Gambaran

```
[Browser / PWA] ──HTTPS──> [Cloudflare Edge] ══tunnel══> [cloudflared] ──http──> [app:3000 Express] ──> [db:5432 PostgreSQL]
       ▲                                                                              │
       └───────── Web Push (FCM / Mozilla / APNs) <───── web-push + node-cron ────────┘
```

- Satu container `app` melayani **frontend statis** (`public/`) dan **REST API** (`/api/*`) dari origin yang sama. Tidak ada CORS.
- `cloudflared` membuka koneksi keluar ke Cloudflare; VPS tidak perlu membuka port 80/443. Cloudflare menangani HTTPS, jadi tidak ada reverse proxy lain.
- `db` hanya bisa diakses di network internal compose.

## 2. Dependency yang diizinkan

Runtime: `express`, `helmet`, `compression`, `cookie-parser`, `express-rate-limit`, `pino`, `pino-http`, `zod`, `drizzle-orm`, `pg`, `argon2`, `web-push`, `node-cron`, `ics`, `nodemailer`, `csv-stringify`, `google-auth-library`, `@anthropic-ai/sdk`.
Dev: `typescript`, `tsx`, `@types/*`, `drizzle-kit`, `vitest`, `supertest`, `eslint`, `typescript-eslint`, `prettier`, `pino-pretty`, `sharp` (hanya untuk script ikon), `@fontsource/dm-sans`, `@fontsource/plus-jakarta-sans` (hanya untuk menyalin file woff2 ke `public/fonts/`).

Pakai versi stabil terbaru saat instalasi. Jika API library berbeda dari dokumen ini, ikuti dokumentasi resmi library dan catat di DECISIONS.

## 3. Skema database (Drizzle, PostgreSQL)

Semua `id` = `uuid` default `gen_random_uuid()`. Semua tabel punya `created_at timestamptz default now()`; tabel yang bisa diubah punya `updated_at`.

### users
| kolom | tipe | catatan |
|---|---|---|
| id | uuid pk | |
| name | varchar(100) not null | |
| nim | varchar(20) unique, boleh null | wajib baru saat membuat/bergabung ke kelas; hanya digit, 6–20 karakter |
| email | varchar(254) not null unique | disimpan lowercase + trim |
| password_hash | text, boleh null | argon2id; null = akun Google tanpa password |
| email_verified_at, onboarded_at | timestamptz | email terbukti (Google) / layar perkenalan selesai |
| role | enum ('student','admin') | `admin` = peneliti |
| is_active | boolean | |
| study_program | varchar(100) | default null |
| faculty | varchar(100) | |
| university | varchar(150) | |
| semester | smallint | 1–14 |
| timezone | varchar(64) not null default 'Asia/Jakarta' | |
| notify_24h | boolean not null default true | |
| notify_3h | boolean not null default true | |
| notify_daily_digest | boolean not null default true | |
| ics_token | varchar(64) unique | token feed .ics; null = feed nonaktif |
| created_at, updated_at | timestamptz | |

### sessions
| kolom | tipe | catatan |
|---|---|---|
| id | varchar(64) pk | **SHA-256 hex dari token cookie**, token mentah tidak pernah disimpan |
| user_id | uuid fk → users on delete cascade | index |
| expires_at | timestamptz not null | 30 hari, sliding (diperpanjang jika sisa < 15 hari) |
| user_agent | varchar(300) | |
| created_at, last_seen_at | timestamptz | |

### tasks
| kolom | tipe | catatan |
|---|---|---|
| id | uuid pk | |
| user_id | uuid fk cascade | |
| title | varchar(120) not null | |
| course | varchar(80) not null | |
| description | varchar(1000) | |
| due_at | timestamptz not null | |
| priority | enum `task_priority` ('low','medium','high') default 'medium' | |
| status | enum `task_status` ('todo','doing','done') default 'todo' | |
| completed_at | timestamptz | diisi saat status → done, null saat keluar dari done |
| created_at, updated_at | | |
Index: `(user_id, status, due_at)`; index parsial `(due_at) where status <> 'done'` untuk scheduler.

### class_schedules (jadwal kuliah mingguan)
`id, user_id fk cascade, course varchar(80) not null, day_of_week smallint not null (1=Senin … 7=Minggu), start_time time not null, end_time time not null (> start_time), room varchar(60), lecturer varchar(100), class_name varchar(30), color varchar(7) default '#3fb8c9'`. Index `(user_id, day_of_week)`.

### agendas
`id, user_id fk cascade, title varchar(120) not null, type enum agenda_type ('exam','presentation','other') default 'other', date date not null, time time null, notes varchar(500)`. Index `(user_id, date)`.

### push_subscriptions
`id, user_id fk cascade, endpoint text not null unique, p256dh text not null, auth text not null, user_agent varchar(300), created_at, last_success_at timestamptz, failure_count int default 0`.

### notifications (in-app + log pengiriman)
| kolom | tipe | catatan |
|---|---|---|
| id | uuid pk | |
| user_id | uuid fk cascade | |
| task_id | uuid fk → tasks **on delete set null** | |
| kind | enum ('reminder_24h','reminder_3h','daily_digest','test') | |
| due_at_snapshot | timestamptz | deadline saat notifikasi dibuat |
| dedupe_key | varchar(120) not null unique | lihat §5 |
| title | varchar(120), body varchar(300), url varchar(200) | |
| push_sent_count | int default 0 | jumlah perangkat yang sukses |
| read_at | timestamptz | |
| created_at | | |

### Kelas (migrasi `0003_kelas`)
- `classes`: identitas kelas, `join_code` (8 karakter, unik), `join_mode` ('open','approval'), `join_open`, `created_by`.
- `class_members` (pk `class_id, user_id`): `role` ('kosma','member'), `status` ('active','pending'). Indeks unik parsial menjamin satu kosma per kelas.
- `class_courses` dan `class_course_meetings`: mata kuliah dan pertemuan mingguannya. `course_pjs`: PJ per mata kuliah.
- `course_posts`: `kind` ('info','assignment'), `links` jsonb, `pinned`, `assignment_id`.
- `assignments`: satu baris per penugasan kelas (`class_id, course_id, post_id`). Salinannya per anggota ada di `tasks.assignment_id`, unik per `(assignment_id, user_id)`.
- `attendance_reports` (unik per `course_id, meeting_date`) dan `attendance_confirmations`.

### Identitas & AI
- `user_identities`: `provider`, `provider_user_id` (klaim `sub`). Token Google tidak disimpan.
- `ai_conversations`, `ai_messages`: isi percakapan, terhapus bersama akun.
- `ai_app_usage` (pk `provider_key, day`): jumlah permintaan ke penyedia gratis.
- `ai_usage` (pk `user_id, day`): poin, token, dan biaya (mikro-USD) per hari WIB.

Tabel lain: `password_resets`, `surveys`, `survey_responses`, `survey_prompts`. `assignment_targets` peninggalan Sprint Admin dan tidak dipakai lagi.

## 4. Autentikasi & sesi

- Registrasi → validasi zod → cek unik email/NIM (pesan generik untuk konflik: "Email atau NIM sudah terdaftar") → `argon2.hash(password, { type: argon2id })` → buat user → langsung buat sesi (auto-login).
- Login: identifier berisi `@` → cari email, selain itu → NIM. Jika user tidak ada, tetap jalankan `argon2.verify` terhadap hash dummy (mencegah timing user-enumeration). Pesan gagal selalu "Email/NIM atau password salah".
- Token sesi: `crypto.randomBytes(32).toString('base64url')`, cookie `cf_session`: `HttpOnly; SameSite=Lax; Path=/; Secure` (jika `COOKIE_SECURE=true`); `Max-Age` 30 hari.
- Middleware `requireAuth`: hash token → cari sesi valid → `req.user`. Update `last_seen_at` paling sering 1x per 5 menit.
- Ganti password: hapus semua sesi user kecuali sesi saat ini.
- Pembersihan sesi kedaluwarsa: cron harian 03:00.
- Login Google (`src/modules/auth/google.ts`): redirect penuh, Authorization Code + PKCE, tanpa skrip Google di frontend. `state`, `nonce`, verifier, dan tujuan disimpan di cookie `cf_oauth` bertanda tangan HMAC selama 10 menit.
- Penautan ke akun lama berdasarkan email. Bila email akun lama belum pernah terbukti, password, sesi, tautan reset, perangkat push, dan feed kalendernya dicabut, karena akun itu bisa saja dibuat orang lain.

## 4a. Kelas
- Semua pemeriksaan hak ada di `src/modules/classes/access.ts`: `requireMember` (404), `requireKosma` (403), `requireCourse`, `requireCourseManager` (PJ/kosma).
- Penugasan: satu transaksi berisi posting, `assignments`, dan `INSERT … SELECT` ke `tasks` semua anggota aktif. Push dikirim setelah commit. Anggota yang baru masuk menerima penugasan yang belum lewat.
- Jadwal kelas tidak disalin; `listSchedule()` menggabungkannya dengan jadwal pribadi saat dibaca, sehingga Beranda, Jadwal, Kalender, dan kedua asisten ikut.
- Gabung, setujui, keluar, dan pindah kosma mengunci baris `classes`.

## 4b. Asisten AI
- `src/modules/ai/`: `routes` (SSE) → `service` (alur) → `usage` (poin dan anggaran), `context` (data mahasiswa), `prompt` (aturan tetap, di-cache), `pricing`, `config` (penyedia tiap mode dari env), `providers/` (`anthropic`, `openai-compat`, `stub`).
- Mode Cepat (`AI_FAST_*`) dan Teliti (`AI_DEEP_*`) masing-masing punya penyedia dan model. Penyedia `FREE=true` berbiaya 0 dan dibatasi `ai_app_usage` (permintaan per hari seluruh aplikasi). `AI_FALLBACK_TO_DEEP` mengulang sekali ke Teliti bila Cepat penuh. Poin diambil secara atomik sebelum panggilan dan dikembalikan bila gagal total. Anggaran bulanan berlaku untuk seluruh aplikasi, hanya pada penyedia berbayar.
- Yang dikirim: pertanyaan, maksimal 10 pesan terakhir, mata kuliah, tugas aktif, dan instruksi tugas yang ditanyakan. Nama, NIM, dan email pemilik akun disamarkan; email siapa pun di konteks juga. Nama orang lain yang diketik di pesan tidak terdeteksi.
- Log tidak memuat isi percakapan.

## 5. Notifikasi & scheduler

Scheduler `node-cron` di `src/modules/notifications/scheduler.ts`, timezone `Asia/Jakarta`, **hanya jalan jika `SCHEDULER_ENABLED=true`** (false di test).

**Job reminder — setiap 5 menit** (`*/5 * * * *`), satu query untuk semua user:
- `reminder_24h`: tugas `status <> 'done'` dengan `now >= due_at - 24h` dan `now < due_at - 3h`, user `notify_24h = true`.
- `reminder_3h`: `now >= due_at - 3h` dan `now < due_at`, user `notify_3h = true`.
- `dedupe_key = '{kind}:{task_id}:{due_at epoch}'`. Insert notifikasi dengan `ON CONFLICT (dedupe_key) DO NOTHING RETURNING *`; hanya baris yang benar-benar ter-insert yang dikirim push. Ini sekaligus membuat perubahan deadline otomatis menjadwalkan ulang.
- Tugas yang dibuat ketika sudah di dalam jendela 3 jam tidak mendapat 24h (jendela 24h sudah lewat).

**Job daily digest — 07:00 WIB** (`0 7 * * *`): untuk user dengan `notify_daily_digest = true` yang punya tugas belum selesai dengan deadline hari ini/besok. `dedupe_key = 'daily_digest:{user_id}:{YYYY-MM-DD}'`.

**Pengiriman** (`sendToUser(userId, payload)`): kirim ke semua `push_subscriptions` user secara paralel (`Promise.allSettled`), TTL 6 jam, `urgency: 'high'` untuk reminder_3h. Status 404/410 → hapus subscription. Error lain → `failure_count++`, hapus jika ≥ 5. Sukses → `last_success_at = now`, `failure_count = 0`.

**Payload** (JSON, ≤ 2 KB): `{ "title": "Deadline besok: Laporan Praktikum Jaringan", "body": "Jaringan Komputer · Kamis 10 Des, 23:59", "url": "/#tasks?focus=<taskId>", "tag": "task-<taskId>", "notificationId": "<id>" }`.

Format judul: 24h → "Deadline besok: {title}"; 3h → "3 jam lagi: {title}"; digest → "Hari ini: {n} tugas, besok: {m} tugas".

**Service worker** (`public/sw.js`): handle `push` → `showNotification(title, { body, tag, icon: '/icons/icon-192.png', badge: '/icons/badge-72.png', data: { url } })`; `notificationclick` → fokus tab yang ada atau `clients.openWindow(url)`.

**VAPID**: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (mailto: atau URL app) dari env. Public key disediakan ke frontend via `GET /api/push/vapid-public-key`.

## 6. Skor urgensi (Fokus Hari Ini)

Di `src/lib/priority.ts`, fungsi murni + unit test:
```
hoursLeft = (due_at - now) / 3600000
timeScore = hoursLeft <= 0 ? 100 : hoursLeft <= 24 ? 80 : hoursLeft <= 72 ? 60 : hoursLeft <= 168 ? 35 : 10
priorityScore = { high: 30, medium: 15, low: 0 }
statusBonus = status === 'doing' ? 5 : 0
score = timeScore + priorityScore + statusBonus   (tugas done tidak dihitung)
```
Ambil 3 skor tertinggi, tie-break `due_at` asc. Tampilkan alasan singkat ("Deadline < 24 jam · Prioritas tinggi").

Urutan daftar tugas standar tetap mengikuti proposal: `due_at asc, priority desc (high>medium>low), created_at asc`.

## 7. Frontend

- `public/index.html` diturunkan dari `legacy/index.html`, dipecah menjadi:
  - `public/css/*.css` (`tokens`, `base`, `components`, `layout`, `pages`; total maks. 48 KB).
  - `public/js/api.js` (wrapper `fetch` dengan `credentials: 'same-origin'`, JSON, penanganan 401 → kembali ke layar login, error → toast).
  - `public/js/state.js`, `public/js/router.js` (hash router: `#dashboard`, `#tasks`, `#calendar`, `#schedule`, `#assistant`, `#information`, `#profile`, `#kelas`, `#kelas-detail`, `#matkul`, `#admin`; `#join/KODE` dan `#onboarding` tampil di luar layar utama), `public/js/pages/*.js` per halaman, `public/js/push.js`, `public/js/utils.js` (`esc`, format tanggal `id-ID`, `Asia/Jakarta`).
- Layar auth: tab **Masuk** / **Daftar** di panel kanan login legacy. Hapus nilai demo pra-isi.
- Halaman baru: **Jadwal Kuliah** (bisa sebagai tab di halaman Jadwal & Kalender) dan **Pengaturan** (notifikasi, perangkat, ganti password, ekspor kalender, hapus akun).
- Mobile: bottom nav 5 item (Beranda, Tugas, Kelas, Kalender, Profil); Jadwal berada di bawah Kalender, Asisten di ikon topbar, Informasi di Profil.
- Modul halaman Kelas, Mata kuliah, Asisten AI, dan Peneliti dimuat saat dibuka. `tests/frontend-imports.test.ts` memeriksa semua impor antar-modul.
- Mode gelap tetap (preferensi di `localStorage`, ini satu-satunya pemakaian localStorage selain flag UI).
- Font: DM Sans & Plus Jakarta Sans di-host sendiri (`public/fonts/*.woff2`, `@font-face` di CSS).

## 8. Keamanan

- `helmet` dengan CSP: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`. Konsekuensi: **tidak boleh ada `<script>` inline, handler `onclick=""`, atau atribut `style=""`** di HTML maupun string `innerHTML`. Untuk nilai dinamis (mis. lebar progress bar) set lewat CSSOM setelah render: `el.style.width = '67%'` (diizinkan CSP). Warna jadwal: pakai CSS custom property via `el.style.setProperty('--c', color)`.
- **CSRF**: cookie `SameSite=Lax` + middleware `originCheck` untuk metode non-GET di `/api`: header `Origin` (atau `Referer`) harus sama dengan `APP_ORIGIN`; body wajib `application/json` (kecuali `POST */attachments` yang menerima `application/octet-stream` untuk unggah dokumen).
- Rate limit (key = `CF-Connecting-IP` || `req.ip`): login 10/15 menit per IP dan 5/15 menit per identifier; register 5/jam per IP; API umum 300/5 menit per user/IP; push test 5/jam per user; login Google 20/10 menit per IP; unggah lampiran 20/jam per user; buat panduan AI 5/10 menit per user; gabung kelas, pratinjau kode, dan chat AI dibatasi per menit (`src/middleware/rate-limit.ts`).
- Validasi semua input dengan zod; batas ukuran body JSON 100 KB; batas unggah lampiran diatur `ATTACH_MAX_MB` (default 5 MB) dengan validasi magic bytes (`unpdf` untuk PDF, `fflate` untuk DOCX, UTF-8 untuk teks) dan disimpan di PostgreSQL (`task_attachments`, `task_guides`, ADR-035).
- Password: min 8, maks 128 karakter; tolak jika sama dengan email/NIM.
- Error 500 tidak membocorkan stack ke klien; log dengan pino (tanpa password, token, cookie: gunakan `redact`).
- Container berjalan sebagai user non-root; filesystem image read-only kecuali `/tmp`.

## 9. Konfigurasi (env)

Lihat `.env.example`. Divalidasi di `src/config/env.ts`; app gagal start bila wajib kosong.

## 10. Observabilitas

- `GET /healthz` → `{ status: 'ok', db: 'ok', version }` (cek `select 1`), dipakai healthcheck compose.
- Log JSON pino ke stdout (dibaca via `docker compose logs`).
