# Serah terima — 13 Desember 2026

Aturan kerja dan perintah ada di [AGENTS.md](../AGENTS.md); baca itu dulu. Dokumen ini mencatat keadaan terakhir.

## Ringkasnya

Semua task Sprint Kelas (KLS-00 sampai KLS-19), Revisi Lampiran & Panduan AI (REV-01..08), Sprint Kelas v2 (Wakosma, Profil Avatar/WA, Cropper 1:1, Semester/Checkpoint, Mode Online/GMeet, Materi, Silabus/Ujian, Presensi/Izin, Logo), dan Kalender Cerdas sudah selesai dan berjalan di https://campusflow.sangkat.web.id. **Login Google, AI mode Cepat (Groq gratis), dan email SMTP lupa password semuanya sudah aktif di produksi.**

## Keadaan saat ini

| Hal | Keadaan |
|---|---|
| Branch | `kelas` sudah di-merge ke `main` secara lokal (13 Des 2026) |
| Remote git | `origin` = https://github.com/Rrangga/campusflow (**publik**, lihat AUDIT_REPO §3). Push dilakukan pemilik dari terminalnya |
| Produksi | Menjalankan kode `kelas`; `/healthz` ok |
| Migrasi terakhir | `0007_calendar_overrides` |
| Test | 346 lulus di 33 file, lint, typecheck, dan build bersih |
| Smoke | Dev 108 cek, produksi 86 cek, lulus. Bagian panel peneliti dilewati di produksi |
| Data produksi saat deploy | 97 user, 107 tugas, 22 jadwal; jumlahnya sama sebelum dan sesudah migrasi |
| Cadangan terakhir | `backups/campusflow-20261213-0139.sql.gz`, dibuat sebelum migrasi `0003` dan `0004` |
| Stack dev | Dibiarkan menyala, berisi data contoh |

## Menunggu pemilik

Variabel berikut belum ada di `.env` produksi. Langkah mendapatkannya ada di [SETUP_EKSTERNAL.md](SETUP_EKSTERNAL.md).

| Fitur | Variabel | Status saat ini |
|---|---|---|
| Login Google | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | **Aktif** di produksi |
| Chat AI (Cepat) | `AI_FAST_*` (Groq `openai/gpt-oss-120b`, gratis, 80 req/hari) | **Aktif** di produksi (`ai:eval` 20/20 lulus) |
| Chat AI (Teliti) | `ANTHROPIC_API_KEY` atau `AI_DEEP_*` | Belum diisi (hanya mode Cepat yang tampil) |
| Lupa password | `EMAIL_ENABLED=true`, `SMTP_*`, `MAIL_FROM` | **Aktif** di produksi |
| Kontak di halaman privasi | `SUPPORT_EMAIL` | Opsional |

Keputusan yang masih milik pemilik: menjadikan remote git privat (saat ini publik) dan tujuan cadangan di luar VPS (AUDIT_REPO §3).

## Langkah berikutnya, berurutan

1. ~~Cadangan otomatis~~ **Selesai**: `scripts/backup-auto.sh` jalan lewat cron 02:00 dan 14:00 (DB + `.env` + kode), simpan 7 hari, log di `backups/backup.log`. Yang tersisa: salinan di luar VPS, butuh tujuan dari pemilik.
2. **Setelah kredensial diisi:** jalankan `docker compose up -d app`, cek `/api/meta`, lalu ikuti uji manual di SETUP_EKSTERNAL.md §5.
3. **Setelah kunci AI ada:** jalankan `npm run ai:eval -- --mode fast` dan `--mode deep`, lalu baca `docs/ai-eval-last.md`. Perintah ini memakai saldo. Mutu jawaban AI belum pernah dinilai.
4. ~~Judul pengingat H-1~~ **Selesai**: "Deadline hari ini" bila tanggal jatuh tempo sama dengan hari ini di zona waktu user, selain itu "Deadline besok" (`reminder24hTitle`).

Rencana revisi lampiran dokumen tugas dan panduan pengerjaan oleh AI di [REVISI.md](REVISI.md) (REV-01 sampai REV-08, ADR-035) sudah selesai diimplementasikan. Ide lain ada di [SPRINT_KELAS.md](SPRINT_KELAS.md) §14. Jangan dikerjakan sebelum diminta.

## Belum pernah diuji

- Login Google dan SMTP sudah aktif di produksi, tetapi tidak ada catatan uji manual menyeluruh (SETUP_EKSTERNAL §5) oleh agent; test otomatis hanya memakai tiruan.
- Groq sudah dipanggil sungguhan lewat `npm run ai:eval -- --mode fast` (20/20 lulus, `docs/ai-eval-last.md`); mode Teliti dan penyedia lain belum.
- Push notifikasi dari kelas (ujian, libur, izin; audit A-07) baru diuji dengan tiruan.
- Pratinjau tautan undangan di WhatsApp dan push di HP sungguhan.
- Safari dan Firefox. Uji browser hanya di Chromium.
- Lighthouse setelah Sprint Kelas.

Kode Sprint Kelas hanya ditinjau oleh penulisnya sendiri.

## Keterbatasan yang diketahui

- Kosma yang menghilang tanpa memindahkan perannya hanya bisa diganti lewat DB.
- Nama orang lain yang diketik user di chat tetap terkirim ke penyedia AI. Hanya identitas user sendiri yang disamarkan.
- `DEMO_PASSWORD` di `.env` produksi hanya 6 karakter, kurang dari minimal 8 yang diminta seed. Tidak berpengaruh, karena seed tidak dijalankan di produksi.

## Rollback

Image `campusflow-app:pre-kelas` adalah versi sebelum Sprint Kelas. Versi itu tidak cocok dengan skema sekarang, jadi DB harus ikut dipulihkan dari cadangan di atas. **Semua data setelah 13 Desember 01.39 akan hilang**; minta izin pemilik dulu. Untuk masalah kecil, perbaiki maju lebih aman.

## Pelajaran yang mahal

- Semua test pernah hijau padahal halaman Kelas tidak bisa dibuka, karena satu impor JavaScript salah. `tests/frontend-imports.test.ts` sekarang menjaga impor, tetapi isi halaman tetap harus dilihat di browser.
- Operasi peran dan keanggotaan bisa balapan. Pakai `lockClass` dan periksa ulang di dalam transaksi.
