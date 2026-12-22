# AGENTS.md — CampusFlow

Panduan untuk agent yang mengerjakan repo ini. Baca sampai habis sebelum menjalankan perintah apa pun. Status terakhir dan langkah berikutnya: [docs/HANDOFF.md](docs/HANDOFF.md).

CampusFlow adalah asisten akademik mahasiswa: tugas, jadwal, kalender, kelas (kosma dan PJ), pengingat deadline lewat Web Push, dan asisten AI. Alamat produksi: https://campusflow.sangkat.web.id.

## 1. Bahaya: folder ini adalah produksi

Repo ini berada di VPS yang sama dengan aplikasi yang sedang dipakai orang. Ada dua stack Docker:

| | Produksi | Dev |
|---|---|---|
| Proyek | `campusflow` | `campusflow-dev` |
| Image | `campusflow-app:latest` | `campusflow-app:dev` |
| Akses | lewat Cloudflare Tunnel | app `127.0.0.1:3000`, DB `127.0.0.1:5432` |
| Perintah | `docker compose …` | `docker compose -f compose.yaml -f compose.dev.yaml -f compose.devstack.yaml …` |

- **Selalu sertakan ketiga file untuk dev.** Tanpa `compose.devstack.yaml`, perintah dev mengenai container dan image produksi. `CLAUDE.md` dan beberapa dokumen riwayat hanya menyebut dua file; jangan ditiru di mesin ini.
- Jangan menjalankan `docker compose down -v`, `docker system prune`, atau `docker volume rm` di sini.
- Jangan menyentuh container `pikat-*`. Itu proyek lain milik pemilik.
- `.env` adalah konfigurasi produksi. Jangan mencetak isinya, menyalinnya ke chat, atau meng-commit-nya. Jangan mengganti kunci VAPID: semua langganan notifikasi akan mati.
- Jalankan hanya satu replika `app`, karena scheduler pengingat berada di dalam prosesnya.
- Jangan menghapus atau meng-commit `campusflow-redesign.zip` (file pemilik).

## 2. Dokumen

Bila isinya bertentangan, untuk perilaku aplikasi kode yang menang. Catat selisihnya sebagai ADR.

| Dokumen | Isi |
|---|---|
| `docs/HANDOFF.md` | Keadaan terakhir, yang belum beres |
| `CLAUDE.md` | Aturan kerja dan aturan kode dari pemilik; tetap berlaku |
| `docs/DECISIONS.md` | ADR-001 dst., alasan di balik desain |
| `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/API.md` | Produk, struktur dan skema, kontrak API |
| `docs/TESTING.md` | Skenario uji (TK01–TK22 untuk kelas dan AI) |
| `docs/DEPLOYMENT.md`, `docs/SETUP_EKSTERNAL.md` | Operasional; cara mengisi kredensial |
| `docs/PROGRESS.md` | Riwayat pengerjaan per task |

`CLAUDE.md` ditulis sebelum sprint Admin, Redesign, dan Kelas. Bagian "mulai dari Sprint 0", struktur folder, dan "asisten berbasis aturan" di sana sudah usang. `SPRINT_PLAN.md` dan `SPRINT_ADMIN.md` juga riwayat; peran admin lama digantikan kosma dan PJ (ADR-029).

## 3. Perintah

Node 24 tidak ada di PATH bawaan. Jalankan ini di setiap shell baru:

```bash
export PATH=$HOME/.local/opt/node/bin:$PATH
```

| Keperluan | Perintah |
|---|---|
| Semua test | `npm test` (sekitar 3–4 menit; butuh DB dev menyala, memakai database `campusflow_test`) |
| Satu file test | `npx vitest run tests/classes.test.ts` |
| Lint dan tipe | `npm run lint && npm run typecheck` |
| Format | `npx prettier --write src tests public/js scripts` |
| Buat migrasi | ubah `src/db/schema.ts`, lalu `npm run db:generate` |
| Evaluasi AI (berbayar) | `npm run ai:eval -- --mode fast` atau `deep` |

Jangan menjalankan dua `vitest` sekaligus; keduanya memakai DB yang sama. Jangan memakai `npm run format`: ia ikut mengubah berkas yang tidak perlu. CSS dan `public/index.html` sengaja tidak diformat Prettier.

Menyalakan dan memeriksa stack dev:

```bash
DC="docker compose -f compose.yaml -f compose.dev.yaml -f compose.devstack.yaml"
$DC up -d --build
$DC exec -T app node dist/db/seed-demo.js
SMOKE_ADMIN_EMAIL=admin@campusflow.local SMOKE_ADMIN_PASSWORD=demo-uji-lokal bash scripts/smoke.sh
```

Semua akun contoh (`demo@`, `kosma@`, `admin@campusflow.local`) memakai password di `compose.devstack.yaml` dan hanya untuk dev. Jangan menjalankan seed di produksi.

## 4. Peta kode

- `src/app.ts` merakit middleware dan route; `src/server.ts` bootstrap dan scheduler; `src/config/env.ts` validasi env.
- `src/modules/classes/`: **semua hak akses kelas ada di `access.ts`** (`requireMember`, `requireKosma`, `requireCourse`, `requireCourseManager`). `service.ts` menyediakan `lockClass`/`lockUser` untuk operasi yang bisa balapan.
- `src/modules/assignments/service.ts`: menyalin penugasan ke `tasks` milik setiap anggota.
- `src/modules/notifications/`: push, notifikasi dalam aplikasi, scheduler.
- `src/modules/ai/`: penyedia di `providers/`, kuota dan anggaran di `usage.ts`, penyamaran identitas di `context.ts`, instruksi di `prompt.ts`.
- `src/modules/auth/google.ts`: login Google. `google-dev.ts` adalah tiruan untuk dev lokal.
- `public/js/`: ES modules tanpa build. `main.js` adalah hash router, `pages/` halaman, `ui/` komponen bersama.
- `legacy/`: prototype asli, hanya baca.

## 5. Aturan kode

**Backend**
- Setiap query data user dibatasi `user_id` atau keanggotaan kelas. Resource milik orang lain menghasilkan **404**, bukan 403, dan ada test-nya. 403 dipakai untuk anggota kelas yang perannya kurang.
- Validasi dengan zod. Lempar `AppError(status, code, message)`; format error JSON terpusat.
- Waktu disimpan UTC (`timestamptz`). "Hari ini" dihitung dengan zona waktu user.
- Migrasi harus aman di DB berisi data dan jalan otomatis saat container start. Jangan mengubah file migrasi yang sudah ada.
- Pesan untuk user berbahasa Indonesia, nama di kode berbahasa Inggris.
- Dependency baru butuh alasan kuat dan ADR.

**Frontend**
- Data dari user dirender dengan `textContent` atau `esc()`, tidak pernah mentah ke `innerHTML`.
- CSP ketat: tanpa skrip atau style inline, CDN, font luar, atau analytics.
- Impor antarmodul memakai path relatif, karena aset dilayani lewat path berversi (ADR-028).
- Setiap mengubah file statis, naikkan `VERSION` di `public/sw.js`. Modul cangkang baru juga masuk daftar `SHELL`.
- Total CSS paling besar 48 KB. Pakai ulang komponen di `public/js/ui/`.
- Jangan menaruh angka atau nama contoh di UI.

**AI, Google, dan privasi**
- Nama, NIM, dan email user tidak boleh dikirim ke penyedia AI; ada test yang menjaganya. Isi chat tidak masuk log, dan token Google tidak disimpan.
- Aplikasi harus berjalan penuh tanpa kredensial. Fitur terkait disembunyikan lewat flag di `/api/meta`.
- Test tidak boleh memanggil jaringan; Google dan AI memakai tiruan.

## 6. Selesai berarti

1. Test untuk perubahan itu ada; `npm test`, lint, dan typecheck bersih.
2. Perubahan layar dibuka di browser pada lebar 390 dan 1440, terang dan gelap. Test otomatis **tidak** menjalankan halaman; bug halaman kosong pernah lolos karena ini.
3. Dokumen terkait dan `docs/PROGRESS.md` diperbarui, termasuk yang gagal atau belum diuji.
4. Satu task satu commit, Conventional Commits. Tidak ada `.env`, cadangan, atau kredensial di dalamnya.

Untuk uji browser, pakai image `mcr.microsoft.com/playwright:v1.65.2-noble` dengan `--network host`. Playwright bukan dependency proyek.

## 7. Deploy ke produksi

Pemilik tidak bisa membuka localhost, jadi perubahan yang selesai dan teruji langsung dinaikkan tanpa bertanya. **Minta izin dulu** bila perubahan menghapus atau mengubah data yang sudah ada.

```bash
./scripts/backup.sh                                                  # 1. cadangan DB
docker tag campusflow-app:latest campusflow-app:rollback-<keterangan>  # 2. simpan image lama
docker compose up -d --build app                                     # 3. hanya file produksi
curl -s https://campusflow.sangkat.web.id/healthz                  # 4. periksa
docker compose logs --since 5m app
BASE_URL=https://campusflow.sangkat.web.id bash scripts/smoke.sh
```

- Lakukan ini setelah smoke di stack dev lulus. Migrasi yang mengubah data dicoba dulu pada salinan cadangan di DB dev.
- Smoke memakai 2 dari jatah 5 pendaftaran per jam per IP, lalu menghapus akunnya sendiri. Bila berhenti di tengah, akun `smoke-*@example.com` bisa tertinggal.
- Cloudflare mengubah header cache `sw.js` dan menyisipkan skrip analytics yang diblokir CSP. Keduanya wajar.
- Setelah mengubah `.env`, cukup `docker compose up -d app`.

**Rollback tanpa perubahan skema:** `docker tag campusflow-app:rollback-<keterangan> campusflow-app:latest`, lalu `docker compose up -d --no-build app`. Bila skema berubah, DB juga harus dipulihkan dan data sesudah cadangan hilang, jadi minta izin pemilik dulu (`docs/DEPLOYMENT.md` §4–5).

## 8. Bekerja dengan pemilik

- Jawab dalam Bahasa Indonesia, singkat, dengan kata sehari-hari.
- Bekerja otonom. Bertanya hanya bila butuh rahasia, menghapus data, atau keputusan produk.
- Kredensial diisi pemilik sendiri di `.env`. Jangan meminta kunci dikirim lewat chat.
- Laporkan apa adanya. Bedakan yang diuji dengan layanan sungguhan dan yang hanya dengan tiruan.
