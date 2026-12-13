# Deployment — CampusFlow (Docker Compose + Cloudflare Tunnel)

## Arsitektur deploy
```
Internet ─HTTPS─> Cloudflare ══ tunnel (koneksi keluar dari VPS) ══> cloudflared ──> app:3000 ──> db:5432
```
- Tidak ada port yang dibuka di VPS untuk aplikasi (cukup SSH). Tidak perlu Nginx/Caddy/Certbot.
- Network `internal` (app ↔ db) tidak punya akses internet; `edge` (app ↔ cloudflared) bisa keluar (app perlu keluar untuk Web Push, login Google, API Anthropic, dan SMTP).

## Prasyarat
- VPS Linux dengan Docker Engine + plugin Compose v2.
- Domain yang DNS-nya dikelola di Cloudflare.
- Minimal 1 vCPU / 1 GB RAM (cukup untuk ratusan pengguna).

## 1. Buat tunnel di Cloudflare
1. Cloudflare dashboard → **Zero Trust → Networks → Tunnels → Create a tunnel** → tipe **Cloudflared**.
2. Beri nama `campusflow`. Pada langkah instalasi, pilih **Docker** dan salin **token** saja (string panjang setelah `--token`).
3. Tab **Public Hostname** → tambah: subdomain `campusflow`, domain kamu, **Service** `HTTP` → `app:3000`.
4. (Disarankan) SSL/TLS → Edge Certificates → **Always Use HTTPS** = on.

## 2. Siapkan server
```bash
git clone <repo> campusflow && cd campusflow
cp .env.example .env
openssl rand -hex 24          # → POSTGRES_PASSWORD (juga ganti di DATABASE_URL jika dipakai)
docker run --rm node:24-bookworm-slim npx -y web-push generate-vapid-keys   # → VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY
nano .env                     # isi APP_ORIGIN=https://campusflow.<domain>, COOKIE_SECURE=true, TUNNEL_TOKEN, VAPID_*, DEMO_PASSWORD
chmod 600 .env
```

## 3. Jalankan
```bash
docker compose up -d --build
docker compose ps                     # app & db: healthy, cloudflared: running
docker compose logs -f app            # migrasi + "listening on 3000"
docker compose exec app node dist/db/seed-demo.js   # opsional: akun & kelas demo (DEMO_PASSWORD minimal 8 karakter)
```
Buka `https://campusflow.<domain>` → daftar akun → Pengaturan → Aktifkan notifikasi → Kirim notifikasi uji.

## 4. Update versi
```bash
git pull && docker compose up -d --build
```
Migrasi berjalan otomatis saat app start. Setelah update frontend, user cukup reload; service worker baru aktif otomatis.

### Naik ke versi "Sprint Kelas" (migrasi `0003_kelas`)
Migrasi ini mengubah data lama, jadi **cadangkan dulu**:
```bash
./scripts/backup.sh
docker compose up -d --build
docker compose logs app | grep -i migrasi
```
- Penugasan buatan admin dihapus; salinannya di daftar tiap mahasiswa **tetap ada sebagai tugas pribadi** yang bisa diubah dan dihapus.
- Role admin kini hanya peneliti (formulir responden). Tidak ada lagi admin yang mengelola pengguna, penugasan, atau tautan reset.
- Setiap kelas dibuat dan diurus kosmanya sendiri. Isian "kelas" lama di profil tidak membuat kelas otomatis.
- Membatalkan versi berarti memulihkan cadangan: hentikan app, `./scripts/restore.sh backups/<file>`, lalu jalankan kode versi lama. Data baru sesudah cadangan hilang.

### Fitur yang butuh kredensial
Semua opsional dan dibaca dari `.env` (`env_file` di `compose.yaml` meneruskan seluruh isinya ke container `app`). Cara mendapatkan kuncinya ada di [SETUP_EKSTERNAL.md](SETUP_EKSTERNAL.md). Setelah mengubah `.env`: `docker compose up -d app`.

| Fitur | Variabel | Bila kosong |
|---|---|---|
| Login Google | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Tombol Google tidak tampil |
| Asisten AI | `ANTHROPIC_API_KEY`, atau `AI_FAST_*` / `AI_DEEP_*` untuk penyedia lain | Asisten berbasis aturan yang tampil |
| Lupa password | `EMAIL_ENABLED=true`, `SMTP_*`, `MAIL_FROM` | Halaman lupa password mengarahkan ke login Google |
| Kontak di `/privasi` dan `/ketentuan` | `SUPPORT_EMAIL` | Kontak tidak dicantumkan |

Cek hasilnya: `curl -s https://campusflow.<domain>/api/meta` memuat `googleLogin`, `ai`, dan `emailEnabled`.

- **Google**: redirect URI harus persis `APP_ORIGIN` + `/api/auth/google/callback`. Mengganti client secret membatalkan login yang sedang berjalan (paling lama 10 menit), bukan sesi yang sudah masuk.
- **Anthropic**: pagar biaya terkuat adalah saldo prabayar tanpa auto-reload. `AI_MONTHLY_BUDGET_USD` pagar tambahan; log mencatat peringatan di 80%. Setelah mengganti model atau prompt, jalankan `npm run ai:eval -- --mode fast` dari folder repo (butuh Node 24 dan `npm ci`; memanggil API sungguhan, biayanya kecil) lalu baca `docs/ai-eval-last.md`.
- **SMTP**: Gmail memakai App Password, bukan password akun. Aktifkan sebelum dibuka ke banyak orang, karena tidak ada lagi admin yang bisa membuat tautan reset.
- Jawaban AI dialirkan (SSE). Cloudflare Tunnel meneruskannya tanpa pengaturan tambahan; jangan memasang aturan cache atau transformasi untuk `/api/*`.

### Darurat: akun terkunci tanpa email
Hanya bila SMTP dan Google sama-sama tidak bisa dipakai, pemilik server dapat mengganti password lewat SQL. Pastikan dulu yang meminta memang pemilik akun.
```bash
# 1. Buat hash password sementara
docker compose exec app node -e "import('argon2').then(a=>a.default.hash(process.argv[1],{type:a.default.argon2id})).then(console.log)" 'password-sementara'
# 2. Pasang hash itu dan keluarkan semua sesi akun tersebut
docker compose exec db sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB"'
#    update users set password_hash = '<hash>' where email = 'nama@contoh.com';
#    delete from sessions where user_id = (select id from users where email = 'nama@contoh.com');
```
Minta pemilik akun langsung menggantinya di Profil.

## 5. Backup & restore
```bash
./scripts/backup.sh                  # → backups/campusflow-YYYYmmdd-HHMM.sql.gz, simpan 14 hari
crontab -e                            # 0 2 * * * cd /path/campusflow && ./scripts/backup.sh >> backups/backup.log 2>&1
./scripts/restore.sh backups/<file>.sql.gz
```
- `backup.sh` membaca `POSTGRES_USER`/`POSTGRES_DB` dari `.env`, menulis ke file sementara lalu memvalidasi (`gzip -t` + header dump) sebelum diganti nama, sehingga backup gagal tidak meninggalkan file setengah jadi. Folder `backups/` dibuat dengan izin `700`, file `600`.
- `restore.sh` meminta konfirmasi (ketik `ya`, atau beri argumen `--yes` untuk otomasi), lalu menjalankan dump dalam satu transaksi (`--single-transaction`, `ON_ERROR_STOP`): jika gagal, DB tidak berubah. Dump memakai `--clean --if-exists`, jadi aman di-restore ke DB kosong maupun DB yang sudah berisi. Hentikan app dulu: `docker compose stop app && ./scripts/restore.sh ... && docker compose start app`.
- Variabel opsional: `COMPOSE_FILES` (default `compose.yaml`; dev: `"compose.yaml compose.dev.yaml"`), `BACKUP_DIR`, `RETENTION_DAYS` (default 14), `RESTORE_DB` (restore ke DB lain untuk uji, mis. `createdb campusflow_restore_check` dulu).

Salin folder `backups/` ke luar VPS secara berkala (mis. `rclone` ke cloud storage).

## 6. Operasional
| Kebutuhan | Perintah |
|---|---|
| Lihat log | `docker compose logs -f app` |
| Masuk DB | `docker compose exec db psql -U $POSTGRES_USER $POSTGRES_DB` |
| Tutup pendaftaran | set `REGISTRATION_OPEN=false` di `.env` → `docker compose up -d` |
| Restart | `docker compose restart app` |
| Smoke test produksi | dari mana saja: `BASE_URL=https://campusflow.<domain> ./scripts/smoke.sh` (lewati uji job bila `DEV_ENDPOINTS=false`; membuat lalu menghapus 2 akun dan 1 kelas uji, jadi memakai 2 dari 5 kuota registrasi/jam per IP; chat AI tidak dipanggil) |
| Smoke test di VPS tanpa tunnel | app tidak mem-publish port; jalankan dari namespace jaringan app: `docker run --rm --network container:campusflow-app-1 -v "$PWD/scripts:/s:ro" debian:stable-slim sh -c 'apt-get -qq update && apt-get -qq install -y curl python3 >/dev/null && bash /s/smoke.sh'` |

## 7. Catatan penting
- **Jangan ganti VAPID key** setelah ada user: semua subscription lama menjadi tidak valid dan user harus mengaktifkan notifikasi ulang.
- **`APP_ORIGIN` harus persis** sama dengan URL publik (skema + host), karena dipakai untuk cek Origin (CSRF) dan URL feed kalender.
- **iPhone/iPad**: notifikasi hanya jalan setelah situs di-"Tambah ke Layar Utama" lalu dibuka dari ikon itu (iOS 16.4+).
- App hanya boleh 1 replika (scheduler in-process; lihat ADR-005).
- Cloudflare bisa meng-cache aset statis; `sw.js` dan `index.html` dikirim dengan `Cache-Control: no-cache` agar update terbaca.

## 8. Uji lokal tanpa tunnel
```bash
cp .env.example .env   # isi minimal POSTGRES_PASSWORD, VAPID_*; DATABASE_URL ke localhost
docker compose -f compose.yaml -f compose.dev.yaml -f compose.devstack.yaml up -d --build
open http://localhost:3000
```
Web Push juga berfungsi di `http://localhost` (dianggap secure context oleh browser).
