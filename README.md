# CampusFlow

Asisten akademik untuk mahasiswa. CampusFlow menyimpan tugas, jadwal kuliah, dan agenda, lalu mengingatkan deadline ke perangkat (HP/laptop) sebelum terlambat.

Aplikasi web multi-user. Mahasiswa mendaftar sendiri dan setiap akun hanya melihat datanya sendiri. Aplikasi bisa dipasang sebagai PWA ("Tambah ke Layar Utama") dan di-deploy dengan Docker Compose di VPS di belakang Cloudflare Tunnel.

> Prototype statis lama (GitHub Pages) ada di `legacy/` sebagai referensi desain saja dan tidak lagi dipakai.

## Fitur

- **Akun**: registrasi sendiri (nama, NIM, email, password), masuk dengan email atau NIM. Password disimpan dengan argon2id, sesi memakai cookie httpOnly, dan percobaan login dibatasi.
- **Tugas**: nama, mata kuliah, deadline (tanggal + jam), prioritas, deskripsi, status *Belum / Proses / Selesai* (dan penanda *Terlambat*). Tugas diurutkan menurut deadline terdekat (prioritas jadi pembeda) dan bisa difilter serta dicari.
- **Beranda**: ringkasan jumlah tugas, deadline terdekat, dan jadwal kuliah hari ini dengan status *Berlangsung / Berikutnya / Selesai*.
- **Jadwal kuliah mingguan** dan **agenda** (ujian, presentasi, agenda pribadi).
- **Kalender bulanan**: menggabungkan deadline, kelas mingguan, dan agenda. Bisa diekspor ke `.ics` atau dilanggan lewat **feed kalender privat** (Google Calendar, Apple Calendar, Outlook).
- **Pengingat deadline lewat Web Push**: H-1 (24 jam) dan 3 jam sebelum deadline, plus ringkasan harian opsional. Pengingat tidak dikirim ganda. Lonceng notifikasi di aplikasi menyimpan riwayatnya.
- **Asisten berbasis aturan (bukan AI)**: menjawab pertanyaan seperti "deadline terdekat?", "jadwal hari ini?", atau "tugas prioritas tinggi?" dari data akun sendiri.
- **PWA**: bisa dipasang, cangkang aplikasi tetap terbuka saat offline, tema terang/gelap, dan tampilan mobile (mulai 375 px).
- **Keamanan**: CSP ketat tanpa skrip inline, cek Origin untuk CSRF, rate limit, dan isolasi data per user (data milik user lain → 404). Tidak ada layanan pihak ketiga (CDN, analytics, font eksternal).

## Stack

Node.js 24 + TypeScript, Express 5, PostgreSQL 17 + Drizzle ORM, zod, argon2, web-push (VAPID), node-cron, dan frontend vanilla HTML/CSS/JS (ES modules, tanpa build step). Test memakai vitest + supertest dengan PostgreSQL sungguhan. Deploy dengan Docker Compose (`app`, `db`, `cloudflared`). Detail ada di [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Menjalankan secara lokal

Prasyarat: Docker + Compose v2. Node.js 24 hanya perlu untuk `npm run dev` / `npm test` di host.

```bash
cp .env.example .env
# Isi minimal:
#   POSTGRES_PASSWORD  → openssl rand -hex 24 (samakan juga di DATABASE_URL & DATABASE_URL_TEST)
#   VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY → npm run vapid
#   DEMO_PASSWORD      → password akun demo (opsional)
docker compose -f compose.yaml -f compose.dev.yaml up -d --build
```

Buka <http://localhost:3000>. Override dev otomatis mengatur `APP_ORIGIN=http://localhost:3000`, `COOKIE_SECURE=false`, dan `DEV_ENDPOINTS=true`, lalu membuka port db `127.0.0.1:5432` untuk dipakai dari host.

Mengembangkan dengan hot reload di host (db tetap dari compose):

```bash
npm ci
docker compose -f compose.yaml -f compose.dev.yaml up -d db
docker compose -f compose.yaml -f compose.dev.yaml stop app   # bebaskan port 3000
# di .env untuk host: APP_ORIGIN=http://localhost:3000, COOKIE_SECURE=false, DEV_ENDPOINTS=true
npm run db:migrate
npm run dev
```

### Akun demo

```bash
npm run db:seed:demo                                     # dari host
docker compose exec app node dist/db/seed-demo.js        # atau di dalam container
```

Perintah ini membuat (atau me-reset) akun **`demo@campusflow.local`** / NIM **`1200000001`** dengan password dari `DEMO_PASSWORD` di `.env`. Isinya 8 tugas contoh, 5 kelas mingguan, dan 2 agenda yang tanggalnya relatif terhadap hari ini. Aman dijalankan berulang.

### Perintah

| Perintah | Fungsi |
|---|---|
| `npm run dev` | server dev (`tsx watch`) + log rapi |
| `npm run build` / `npm start` | kompilasi ke `dist/` / jalankan hasil build |
| `npm run db:generate` / `npm run db:migrate` | buat / jalankan migrasi SQL (`drizzle/`) |
| `npm run db:seed:demo` | akun demo + data contoh |
| `npm test` | seluruh test (butuh `DATABASE_URL_TEST`, db compose dev sudah membuat `campusflow_test`) |
| `npm run lint` / `npm run typecheck` / `npm run format` | kualitas kode |
| `npm run vapid` | cetak pasangan VAPID key baru |
| `npm run icons` | buat ulang ikon PWA dari `public/icons/icon.svg` |
| `scripts/smoke.sh` | smoke test end-to-end via curl (`BASE_URL`, default `http://localhost:3000`) |
| `node scripts/scenarios.mjs [URL]` | skenario uji `docs/TESTING.md` T01–T21 via API (butuh `DEV_ENDPOINTS=true` untuk uji pengingat) |
| `scripts/backup.sh` / `scripts/restore.sh <file>` | backup harian & restore DB |

## Deploy (ringkas)

Panduan lengkap: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

1. Buat Cloudflare Tunnel (Zero Trust → Networks → Tunnels), salin **token**, lalu arahkan public hostname ke `http://app:3000`.
2. Di VPS: `git clone`, `cp .env.example .env`, isi `APP_ORIGIN=https://<domain>`, `COOKIE_SECURE=true`, `POSTGRES_PASSWORD`, `VAPID_*`, dan `TUNNEL_TOKEN`, lalu `chmod 600 .env`.
3. `docker compose up -d --build`. Migrasi berjalan otomatis dan tidak ada port yang perlu dibuka di VPS.
4. Pasang backup harian: `0 2 * * * cd /path/campusflow && ./scripts/backup.sh >> backups/backup.log 2>&1`.

Catatan: app hanya boleh 1 replika karena scheduler pengingat berjalan in-process. Jangan mengganti VAPID key setelah ada pengguna. Di iPhone/iPad notifikasi baru berfungsi setelah aplikasi ditambahkan ke Layar Utama (iOS 16.4+).

## Dokumentasi

| Dokumen | Isi |
|---|---|
| [docs/PRD.md](docs/PRD.md) | kebutuhan produk |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | arsitektur, skema data, keamanan |
| [docs/API.md](docs/API.md) | kontrak REST API |
| [docs/TESTING.md](docs/TESTING.md) | strategi test & skenario uji beserta hasilnya |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | deploy, update, backup, operasional |
| [docs/DECISIONS.md](docs/DECISIONS.md) | catatan keputusan (ADR) |
| [docs/PROGRESS.md](docs/PROGRESS.md) | progres per sprint & ringkasan akhir |
