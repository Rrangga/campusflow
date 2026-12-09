# Testing — CampusFlow

Dua lapis: **test otomatis** (vitest + supertest, DB PostgreSQL `campusflow_test`) dan **skenario uji** yang juga dipakai sebagai bukti pengujian untuk laporan UAS (proposal Bab VI: "menambahkan tugas valid, menolak input tidak lengkap, mengurutkan tenggat, dan mengubah status").

## Aturan test otomatis
- Setiap modul punya file test: `tests/auth.test.ts`, `tests/tasks.test.ts`, `tests/schedule.test.ts`, `tests/agendas.test.ts`, `tests/calendar.test.ts`, `tests/notifications.test.ts`, `tests/scheduler.test.ts`, `tests/assistant.test.ts`, `tests/priority.test.ts`.
- DB di-truncate sebelum setiap file test (bukan setiap test, kecuali perlu). Test berjalan serial (`fileParallelism: false`) karena berbagi DB.
- `web-push` di-mock (`vi.mock('web-push')`). Waktu di-mock dengan `vi.useFakeTimers()` / parameter `now` eksplisit.
- Setiap endpoint ber-resource wajib punya test isolasi antar user.

## Skenario uji fungsional (wajib lulus)

| ID | Skenario | Langkah | Hasil yang diharapkan | Ref |
|---|---|---|---|---|
| T01 | Registrasi valid | Isi nama, NIM, email, password 8+ | Akun dibuat, langsung masuk Beranda | A01 |
| T02 | Registrasi duplikat | Daftar lagi dengan email sama (huruf besar) | Ditolak "Email atau NIM sudah terdaftar" | A01 |
| T03 | Login NIM | Login memakai NIM + password | Berhasil | A02 |
| T04 | Login salah berulang | 6x password salah | Percobaan ke-6 diblokir sementara | A07 |
| T05 | Tambah tugas valid | Isi semua kolom wajib | Tugas tampil di daftar dan Beranda | F01 |
| T06 | Tolak input tidak lengkap | Kosongkan nama tugas / mata kuliah / tanggal | Muncul pesan di kolom terkait, tugas tidak tersimpan | F01 |
| T07 | Urut tenggat | Buat tugas deadline 10, 5, 7 Des | Urutan 5, 7, 10 | F02 |
| T08 | Prioritas sebagai pembeda | Dua tugas deadline sama, prioritas rendah & tinggi | Tinggi tampil lebih dulu | F02 |
| T09 | Ubah status | Klik ubah status sampai Selesai | Status berubah, tugas berpindah ke filter Selesai dengan penanda ✓ | F03, F04 |
| T10 | Isolasi data | Login user B | Tidak melihat tugas user A; akses langsung ID tugas A → tidak ditemukan | NFR privasi |
| T11 | Jadwal hari ini | Tambah kelas hari ini 1 jam dari sekarang | Muncul di Beranda dengan status "Berikutnya" | J02 |
| T12 | Kalender | Buka bulan berjalan | Deadline, kelas mingguan, dan agenda tampil di tanggal yang benar | J04 |
| T13 | Aktifkan notifikasi | Pengaturan → Aktifkan → Kirim uji | Notifikasi muncul di perangkat | N01, N05 |
| T14 | Pengingat H-1 | Tugas deadline ±20 jam lagi; jalankan job | 1 notifikasi "Deadline besok"; job ulang tidak menggandakan | N02, N07 |
| T15 | Pengingat 3 jam | Tugas deadline ±2 jam lagi; jalankan job | 1 notifikasi "3 jam lagi" | N02 |
| T16 | Ubah deadline | Ubah deadline tugas T14 ke +20 jam dari sekarang lagi | Pengingat baru terkirim | N07 |
| T17 | Tugas selesai tidak diingatkan | Tandai selesai sebelum jendela | Tidak ada notifikasi | N02 |
| T18 | Pusat notifikasi | Buka lonceng | Notifikasi T14–T15 ada, badge berkurang setelah dibaca | N04 |
| T19 | Install PWA | Chrome/Android: Install; iOS: Tambah ke Layar Utama | App terbuka standalone | 3.5 |
| T20 | Offline | Matikan jaringan, buka app | Halaman offline tampil, bukan error browser | 3.5 |
| T21 | Hapus akun | Pengaturan → Hapus akun + password | Logout; login lagi gagal; data hilang | A06 |
| T22 | Tampilan HP | Lebar 375px | Semua halaman terjangkau via bottom nav, tidak ada scroll horizontal | NFR |

## Uji usability (untuk laporan, dilakukan kelompok dengan responden)
Minta 3–5 mahasiswa menyelesaikan tanpa arahan: daftar akun, tambah 3 tugas, ubah status satu tugas, aktifkan notifikasi, temukan deadline terdekat. Catat waktu dan kendala. (Bukan pekerjaan Claude Code.)

## Hasil
Diisi Claude Code pada S5-07, **2026-12-09**, terhadap container hasil `docker compose -f compose.yaml -f compose.dev.yaml up -d --build` (image produksi, `DEV_ENDPOINTS=true`).

### Ringkasan otomatis
| Pemeriksaan | Hasil |
|---|---|
| `npm test` (vitest + supertest, DB `campusflow_test`) | **160/160 lulus**, 15 file |
| `npm run lint` / `npm run typecheck` / `prettier --check .` | bersih |
| `scripts/smoke.sh` (curl, container) | lulus |
| `scripts/backup.sh` → `scripts/restore.sh` ke DB kosong | data identik (lihat PROGRESS S5-05) |
| `node scripts/scenarios.mjs` (skenario T01–T21 level API, container) | **26/26 cek lulus** |
| Playwright (Chromium, desktop 1366px + HP 375px; skrip uji di luar repo karena Playwright bukan dependency proyek) | 17 skrip, 279 cek, semua lulus (rincian per ID di bawah) |
| axe-core (WCAG 2 A/AA) semua halaman | 0 pelanggaran serius/kritis |

Cara uji: **V** = vitest (`tests/*.test.ts`), **A** = `scripts/scenarios.mjs` / `scripts/smoke.sh` via HTTP, **UI** = Playwright di browser sungguhan, **M** = manual di perangkat fisik.

| ID | Tanggal | Cara uji | Hasil | Catatan |
|---|---|---|---|---|
| T01 | 2026-12-09 | V, A, UI | Lulus | 201 + cookie sesi, langsung ke Beranda (`auth.test.ts`, UI registrasi) |
| T02 | 2026-12-09 | V, A | Lulus | Email huruf besar → 409 "Email atau NIM sudah terdaftar" |
| T03 | 2026-12-09 | V, A, UI | Lulus | Login NIM dan email |
| T04 | 2026-12-09 | V, A | Lulus | 5× 401 lalu ke-6 → 429 "Terlalu banyak percobaan…"; password benar pun ditahan sementara (15 menit) |
| T05 | 2026-12-09 | V, A, UI | Lulus | Tampil di daftar Tugas dan ringkasan Beranda |
| T06 | 2026-12-09 | V, A, UI | Lulus | Pesan per kolom: "Nama tugas wajib diisi", "Mata kuliah wajib diisi", "Tanggal deadline wajib diisi"; tidak tersimpan |
| T07 | 2026-12-09 | V, A, UI | Lulus | 10, 5, 7 Des → 5, 7, 10 |
| T08 | 2026-12-09 | V, A, UI | Lulus | Deadline sama: Tinggi sebelum Rendah |
| T09 | 2026-12-09 | V, A, UI | Lulus | Belum → Proses → Selesai, pindah ke filter Selesai dengan penanda ✓ |
| T10 | 2026-12-09 | V, A | Lulus | User B: daftar kosong; GET/PATCH/cycle/DELETE tugas A → 404 (juga jadwal, agenda, notifikasi, perangkat) |
| T11 | 2026-12-09 | V, A, UI | Lulus | Kelas +1 jam → state `next`, label "Berikutnya" di Beranda; semua state diuji dengan waktu di-mock |
| T12 | 2026-12-09 | V, A, UI | Lulus | Deadline 23:59 WIB tetap di tanggal lokal, kelas Senin di semua Senin, agenda di tanggalnya |
| T13 | 2026-12-09 | V, UI (sebagian) | Lulus otomatis; **manual belum** | Otomatis: API subscribe/test dengan `web-push` di-mock; UI Aktifkan/Kirim uji dengan PushManager di-stub; tampilan notifikasi dari service worker diuji lewat CDP `deliverPushMessage`. **Pengiriman sungguhan lewat push service (FCM/Mozilla/Apple) ke perangkat fisik tidak bisa diuji otomatis** — headless Chromium menolak `pushManager.subscribe`. Perlu dicoba manual setelah deploy (HTTPS) di Android/desktop dan iOS 16.4+ (setelah Tambah ke Layar Utama). |
| T14 | 2026-12-09 | V, A | Lulus | Deadline +20 jam → 1 "Deadline besok"; job ulang `created=0` |
| T15 | 2026-12-09 | V, A | Lulus | Deadline +2 jam → 1 "3 jam lagi", tidak ada "Deadline besok" |
| T16 | 2026-12-09 | V, A | Lulus | Deadline diubah → pengingat baru (dedupe per nilai deadline) |
| T17 | 2026-12-09 | V, A | Lulus | Tugas selesai tidak diingatkan |
| T18 | 2026-12-09 | V, A, UI | Lulus | Badge 3 → 2 setelah klik (membuka tugas), "Tandai semua dibaca" → badge hilang; judul di-escape |
| T19 | 2026-12-09 | UI (sebagian) | Lulus otomatis; **manual belum** | Chrome: manifest tanpa error, `getInstallabilityErrors` kosong, SW mengontrol halaman. Instal sungguhan di Android dan "Tambah ke Layar Utama" di iOS belum dicoba (butuh perangkat + HTTPS). |
| T20 | 2026-12-09 | UI | Lulus | Offline → halaman "Kamu sedang offline" dari cache SW (bukan error browser); online lagi → app |
| T21 | 2026-12-09 | V, A, UI | Lulus | Password salah → 400; benar → 204, sesi 401, login lagi 401, data terhapus (cascade) |
| T22 | 2026-12-09 | UI | Lulus | 375px: semua halaman lewat bottom nav (Informasi & Pengaturan via Profil), `scrollWidth ≤ 375`, modal muat |

Uji usability dengan responden bukan pekerjaan Claude Code dan belum dilakukan.

