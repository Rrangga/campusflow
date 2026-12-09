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
Diisi Claude Code pada S5-07: tabel ID, tanggal, cara uji (otomatis/curl/manual), hasil, catatan.
