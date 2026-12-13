# Testing — CampusFlow

Dua lapis: **test otomatis** (vitest + supertest, DB PostgreSQL `campusflow_test`) dan **skenario uji** yang juga dipakai sebagai bukti pengujian untuk laporan UAS (proposal Bab VI: "menambahkan tugas valid, menolak input tidak lengkap, mengurutkan tenggat, dan mengubah status").

## Aturan test otomatis
- Setiap modul punya file test: `tests/auth.test.ts`, `tests/tasks.test.ts`, `tests/schedule.test.ts`, `tests/agendas.test.ts`, `tests/calendar.test.ts`, `tests/notifications.test.ts`, `tests/scheduler.test.ts`, `tests/assistant.test.ts`, `tests/priority.test.ts`.
- DB di-truncate sebelum setiap file test (bukan setiap test, kecuali perlu). Test berjalan serial (`fileParallelism: false`) karena berbagi DB.
- Google dan Anthropic selalu diganti klien tiruan; tidak ada test yang memanggil jaringan.
- `tests/frontend-imports.test.ts` mencocokkan setiap impor modul frontend dengan ekspornya (tidak ada build step yang melakukannya).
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

## Skenario uji Sprint Admin (TA01–TA12)

| ID | Skenario | Hasil yang diharapkan |
|---|---|---|
| TA01 | Admin kirim tugas ke kelas IF-5A | Semua mahasiswa IF-5A menerima + notifikasi; kelas lain tidak |
| TA02 | Mahasiswa baru kelas IF-5A mendaftar setelahnya | Tugas ikut muncul |
| TA03 | Mahasiswa edit/hapus tugas dari admin | Ditolak; ubah status bisa |
| TA04 | Rekap penugasan | Jumlah selesai sesuai; CSV terunduh |
| TA05 | Mahasiswa akses `#admin` / `/api/admin/*` | Menu tidak ada; API 403 |
| TA06 | Popup setelah 60 detik pemakaian aktif | Muncul tepat setelah jeda; tidak dihitung saat tab tersembunyi |
| TA07 | Isi formulir | Persetujuan wajib; jawaban tersimpan; popup tidak muncul lagi |
| TA08 | Nanti saja / Jangan tampilkan lagi | Sesuai aturan 24 jam / permanen |
| TA09 | Hasil responden | Ringkasan per pertanyaan cocok dengan jawaban yang masuk |
| TA10 | Ekspor CSV biasa & anonim | Terbuka benar di Excel; versi anonim tanpa identitas |
| TA11 | Ubah pertanyaan setelah ada jawaban | Ditolak; Duplikat membuat versi baru yang bisa diedit |
| TA12 | Hapus akun mahasiswa | Jawaban formulir dan tugasnya ikut terhapus |

### Hasil Sprint Admin (2026-12-10)
Diuji terhadap stack dev terpisah (`docker compose -p campusflow-dev -f compose.yaml -f compose.dev.yaml`, image produksi). Cara uji sama seperti di atas (**V** vitest, **A** smoke/API, **UI** Playwright desktop 1366px + HP 375px, **M** manual).

| ID | Cara uji | Hasil | Catatan |
|---|---|---|---|
| TA01 | V, A, UI | Lulus | `assignments.test.ts`: hanya mahasiswa aktif IF-5A (admin & akun nonaktif tidak), 1 notifikasi `assignment_new` per tugas. UI: pratinjau "Akan dikirim ke 1 mahasiswa", mahasiswa kelas lain tidak menerima |
| TA02 | V | Lulus | Registrasi / ubah kelas setelah penugasan → tugas ikut ditambahkan (deadline belum lewat), tanpa duplikat |
| TA03 | V, A, UI | Lulus | PATCH konten & DELETE → 403 `ASSIGNED_TASK_READONLY`; PATCH status 200; tombol edit/hapus tersembunyi, label "Dari Admin · {nama}" |
| TA04 | V, A, UI | Lulus | Mahasiswa menandai selesai → kartu 0/1 menjadi rekap 1/1 (100%); CSV `text/csv` berisi penerima |
| TA05 | V, A, UI | Lulus | Menu Admin tidak tampil; `#admin` → Beranda; semua `/api/admin/*` (termasuk path tak dikenal) → 403 |
| TA06 | UI | Lulus | Diuji dengan jeda 10 detik (minimum) agar cepat; logika sama untuk 60 detik. Popup belum muncul di detik ke-6, muncul setelah jeda; tab tersembunyi tidak menambah hitungan; hitungan bertahan setelah reload |
| TA07 | V, UI | Lulus | Tanpa centang persetujuan → ditolak; wajib kosong → pesan per pertanyaan; terkirim → "Terima kasih", tautan Profil hilang, popup tidak muncul lagi; durasi mengisi tercatat |
| TA08 | V, UI | Lulus | Snooze: tidak eligible 23 jam kemudian, eligible lagi setelah 24 jam (waktu di-mock); dismiss permanen tapi tetap bisa diisi dari Profil; Esc/× = Nanti saja |
| TA09 | V, UI | Lulus | 3 jawaban yang diketahui → persentase, rata-rata skala 3, distribusi, dan daftar teks cocok; hapus jawaban → statistik dihitung ulang |
| TA10 | V, A, UI | Lulus otomatis; **Excel manual belum** | BOM UTF-8, header §5, pilihan ganda `; `, `=1+1` → `'=1+1`, anonim `R001…` tanpa nama/NIM/email, nama file `formulir-{slug}-{YYYYMMDD}.csv`. Membuka file di Microsoft Excel belum dicoba (tidak ada Excel di lingkungan uji) |
| TA11 | V, UI | Lulus | PATCH pertanyaan → 409 `SURVEY_LOCKED`, judul tetap bisa diubah; editor menampilkan pesan kunci + tombol Duplikat; salinan bisa diedit |
| TA12 | V | Lulus | `DELETE /api/me` → jawaban formulir dan tugas penugasan milik mahasiswa itu ikut terhapus (cascade) |

Ringkasan otomatis Sprint Admin: `npm test` **202/202 lulus** (19 file); lint, typecheck, prettier bersih; `scripts/smoke.sh` dengan `SMOKE_ADMIN_*` lulus; Playwright 8 skrip baru (ADM-02, 04, 05, 06, 07, 09, 10, 11) semua lulus.

## Skenario uji Sprint Kelas (TK01–TK22)

Penyedia AI per mode (KLS-19) diuji dengan `fetch` tiruan di `tests/ai-providers.test.ts`; belum ada penyedia sungguhan yang dipanggil.

Diuji 2026-12-12 terhadap stack dev (image produksi) dan server uji lokal. Cara uji sama seperti di atas (**V** vitest, **A** smoke/API, **UI** Playwright di 390 dan 1440).

| ID | Skenario | Hasil yang diharapkan | Cara uji | Hasil | Catatan |
|---|---|---|---|---|---|
| TK01 | Daftar/masuk dengan Google (akun baru) | Masuk, onboarding tampil sekali | V, UI | **Stub saja** | Google asli belum dicoba |
| TK02 | Google dengan email yang sudah terdaftar via password | Akun tertaut; password lama dinonaktifkan jika belum terverifikasi | V | **Stub saja** | Password, sesi, tautan reset, push, dan feed kalender dicabut; alihan membawa pemberitahuan |
| TK03 | Buat kelas tanpa NIM | Diminta mengisi NIM dulu | V, UI | Lulus | 409 `NIM_REQUIRED`; formulir gabung meminta NIM |
| TK04 | Kosma membuat kelas dan membagikan tautan | Tautan `/j/KODE` membuka pratinjau + OG | V, A, UI | Lulus | Pratinjau di WhatsApp belum dilihat |
| TK05 | Mahasiswa belum login membuka tautan → Daftar/Google | Otomatis bergabung setelah masuk | V, A, UI | Lulus | Daftar lewat email (390) dan stub Google (1440) |
| TK06 | Mode approval | Anggota pending; kosma menyetujui; baru bisa melihat isi kelas | V, UI | Lulus |  |
| TK07 | Kosma menunjuk PJ per mata kuliah | PJ melihat tombol posting di mata kuliahnya saja | V, UI | Lulus |  |
| TK08 | Anggota biasa mencoba memposting | 403 | V, A | Lulus |  |
| TK09 | PJ memposting penugasan | Semua anggota menerima tugas + notifikasi + pengingat | V, A, UI | Lulus | Tepat satu notifikasi per anggota |
| TK10 | Anggota baru bergabung setelah penugasan | Ikut menerima tugas yang belum lewat | V, A | Lulus |  |
| TK11 | Anggota mengubah status tugas kelas / mencoba mengedit isinya | Status bisa; isi 403 | V, A, UI | Lulus |  |
| TK12 | Anggota melapor "dosen tidak hadir" | Label "Belum diverifikasi PJ"; PJ dapat notifikasi | V, A, UI | Lulus |  |
| TK13 | PJ memverifikasi | Label "Diverifikasi PJ"; anggota dapat notifikasi | V, A, UI | Lulus |  |
| TK14 | Anggota keluar kelas | Tugas penugasan kelas miliknya hilang; tugas pribadi tetap | V, A | Lulus |  |
| TK15 | Pengguna kelas lain mengakses ID kelas | 404 | V, A | Lulus |  |
| TK16 | Chat AI mode Cepat dan Teliti | Streaming tampil; poin berkurang 1 dan 3 | V, UI | **Stub saja** | Streaming, berhenti di tengah, dan poin diuji dengan klien tiruan |
| TK17 | Kuota habis | Pesan ramah, tidak ada panggilan API | V, UI | Lulus | Klien tiruan tidak terpanggil |
| TK18 | Permintaan di luar lingkup / minta dikerjakan penuh | Ditolak sopan / dibimbing (cek via `ai-eval`) | — | **Belum diuji** | Butuh `npm run ai:eval` dengan kunci asli |
| TK19 | Tanya AI dari detail tugas | Jawaban mengacu ke tugas tersebut | V, UI | **Sebagian** | Konteks tugas terbukti ikut terkirim; mutu jawaban belum dinilai |
| TK20 | AI nonaktif (tanpa kunci) | Menu menampilkan asisten aturan lama; tidak ada error | V, UI | Lulus |  |
| TK21 | Lupa password lewat email | Tautan terkirim (SMTP tiruan di test); tanpa admin yang bisa membuat tautan | V | Lulus (SMTP tiruan) | Email asli belum dikirim |
| TK22 | Peneliti membuka panel | Hanya Formulir; tidak ada akses pengguna/kelas | V, A, UI | Lulus |  |
| TR01 | Ekstraksi PDF, DOCX, teks; PDF kosong/rusak; jenis palsu | Teks terekstrak, email/telepon disamarkan; scan → `empty`, rusak → `failed`, biner palsu → 415 | V | Lulus | `tests/attachments.test.ts` |
| TR02 | Hak akses & batas lampiran (mandiri & kelas) | PJ/kosma unggah/hapus, anggota baca/unduh (403 bila ubah), orang luar 404; batas ukuran & jumlah berlaku | V | Lulus | `tests/attachments.test.ts` |
| TR03 | Konteks AI dokumen + panduan + injeksi + privasi | `<dokumen_tugas>` dan `<panduan_tugas>` (published saja) masuk konteks, tag palsu dibersihkan, identitas disamarkan | V | Lulus | Klien AI tiruan |
| TR04 | Pembuatan panduan AI + kuota 2 poin + simpan/terbit | Tolak tanpa sumber (`GUIDE_NO_SOURCE`), potong 2 poin, draf vs terbit dibedakan | V | Lulus | Klien AI tiruan |
| TR05 | UI lampiran, panduan, dan pemilih `@` di chat | Tampil rapi di 390 & 1440, terang & gelap, tanpa error konsol | UI | Lulus | Diuji di Chromium Playwright (390 & 1440, terang & gelap) |

Ringkasan otomatis: `npm test` **341/341 lulus** (32 file); lint, typecheck, dan build bersih; `scripts/smoke.sh` lulus di container dev; uji browser Playwright 390 & 1440 terang & gelap lulus. Hanya Chromium.

Baris TA01–TA04 di atas menguji penugasan admin yang sudah dihapus di Sprint Kelas, jadi hanya bernilai sebagai riwayat.
