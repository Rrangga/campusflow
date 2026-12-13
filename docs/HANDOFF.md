# Serah terima — 13 Desember 2026

Aturan kerja dan perintah ada di [AGENTS.md](../AGENTS.md); baca itu dulu. Dokumen ini mencatat keadaan terakhir.

## Ringkasnya

Semua task yang diminta sudah selesai (KLS-00 sampai KLS-19) dan berjalan di https://campusflow.nekahost.com. Tidak ada pekerjaan setengah jadi. **Login Google, chat AI, dan email belum aktif**, karena pemilik belum mengisi kredensialnya. Ketiganya baru diuji dengan tiruan.

## Keadaan saat ini

| Hal | Keadaan |
|---|---|
| Branch | `kelas` sudah di-merge ke `main` secara lokal (13 Des 2026) |
| Remote git | Tidak ada. Kode hanya tersimpan di VPS ini |
| Produksi | Menjalankan kode `kelas`; `/healthz` ok |
| Migrasi terakhir | `0004_ai_app_usage` |
| Test | 330 lulus di 31 file, lint dan typecheck bersih (commit `cea4ffd`; sesudahnya hanya dokumen, `smoke.sh`, dan berkas compose dev) |
| Smoke | Dev 108 cek, produksi 86 cek, lulus. Bagian panel peneliti dilewati di produksi |
| Data produksi saat deploy | 97 user, 107 tugas, 22 jadwal; jumlahnya sama sebelum dan sesudah migrasi |
| Cadangan terakhir | `backups/campusflow-20261213-0139.sql.gz`, dibuat sebelum migrasi `0003` dan `0004` |
| Stack dev | Dibiarkan menyala, berisi data contoh |

## Menunggu pemilik

Variabel berikut belum ada di `.env` produksi. Langkah mendapatkannya ada di [SETUP_EKSTERNAL.md](SETUP_EKSTERNAL.md).

| Fitur | Variabel | Selama kosong |
|---|---|---|
| Login Google | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Tombol Google tersembunyi |
| Chat AI | `ANTHROPIC_API_KEY`, atau `AI_FAST_*` dan `AI_DEEP_*` untuk penyedia lain | Asisten berbasis aturan yang dipakai |
| Lupa password | `SMTP_*` | User terkunci hanya bisa ditolong lewat SQL ([DEPLOYMENT.md](DEPLOYMENT.md), "Darurat") |
| Kontak di halaman privasi | `SUPPORT_EMAIL` | Tidak ada alamat kontak |

Keputusan yang masih milik pemilik: membuat remote git privat.

## Langkah berikutnya, berurutan

1. ~~Cadangan otomatis~~ **Selesai**: `scripts/backup-auto.sh` jalan lewat cron 02:00 dan 14:00 (DB + `.env` + kode), simpan 7 hari, log di `backups/backup.log`. Yang tersisa: salinan di luar VPS, butuh tujuan dari pemilik.
2. **Setelah kredensial diisi:** jalankan `docker compose up -d app`, cek `/api/meta`, lalu ikuti uji manual di SETUP_EKSTERNAL.md §5.
3. **Setelah kunci AI ada:** jalankan `npm run ai:eval -- --mode fast` dan `--mode deep`, lalu baca `docs/ai-eval-last.md`. Perintah ini memakai saldo. Mutu jawaban AI belum pernah dinilai.
4. ~~Judul pengingat H-1~~ **Selesai**: "Deadline hari ini" bila tanggal jatuh tempo sama dengan hari ini di zona waktu user, selain itu "Deadline besok" (`reminder24hTitle`).

Rencana revisi berikutnya (lampiran dokumen tugas dan panduan pengerjaan oleh AI) ada di [REVISI.md](REVISI.md); belum ada kodenya, dan beberapa keputusannya menunggu pemilik. Ide lain ada di [SPRINT_KELAS.md](SPRINT_KELAS.md) §14. Jangan dikerjakan sebelum diminta.

## Belum pernah diuji

- Google, penyedia AI mana pun, dan SMTP yang sungguhan.
- Groq atau penyedia berformat OpenAI lain. Dokumentasi Groq yang dibaca memakai `max_completion_tokens`, sedangkan penerimaan `max_tokens` dan `stream_options` tidak disebut. Bila gagal, mulai dari `src/modules/ai/providers/openai-compat.ts`.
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
