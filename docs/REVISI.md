# Revisi — Lampiran dokumen tugas dan panduan pengerjaan oleh AI

Ditulis 13 Desember 2026, sesudah commit `7c1b6a7`. Aturan kerja dan perintah ada di [AGENTS.md](../AGENTS.md); keadaan terakhir di [HANDOFF.md](HANDOFF.md). Dokumen ini **rencana**, belum ada kodenya. Bila isinya bertentangan dengan kode, kode yang menang.

## Ringkasnya

Pemilik ingin PJ, dan pengguna yang memakai aplikasi mandiri (tanpa kelas), bisa **melampirkan dokumen tugas** di samping catatan. Di asisten AI, user cukup menyebut mata kuliah dan tugasnya, tanpa menjelaskan topik. AI sudah membaca dokumennya dan langsung memberi **template, sumber yang perlu dicari, persiapan, dan langkah pengerjaan**, supaya mahasiswa tidak perlu bertanya ke PJ lagi.

## Keadaan saat ini

| Hal | Keadaan |
|---|---|
| Lampiran | Tidak ada. Satu-satunya bahan tugas adalah `description` (maks 1000 karakter) di `tasks` dan `assignments`, dan `body` (maks 4000) serta `links` di `course_posts` |
| Unggah berkas | Tidak ada pustaka atau route unggah. `express.json` dibatasi 100 KB |
| Penyimpanan | Container `app` berjalan `read_only` dengan `tmpfs /tmp`. Satu-satunya volume adalah `db_data` milik Postgres |
| Konteks AI | `src/modules/ai/context.ts` (`buildContext`) memuat satu tugas lewat `taskId`: judul, mata kuliah, deadline, instruksi (dipotong 1000 karakter), dan info tersemat PJ |
| Memilih tugas di chat | `chat.js` sudah mengirim `taskId` (dari `#chat?task=<id>`). Belum ada cara menyebut tugas dengan mengetik |
| Penyedia AI produksi | Groq `openai/gpt-oss-120b`, hanya teks, mode Cepat saja, 80 permintaan per hari untuk seluruh aplikasi |
| Tugas mandiri | Baris `tasks` tanpa `assignment_id`. Tugas kelas adalah salinan per anggota yang menunjuk `assignments` |
| Migrasi terakhir | `0004_ai_app_usage`; berikutnya `0005` |

## Yang diminta

1. **Lampiran.** PJ melampirkan dokumen (soal, instruksi, template) pada tugas kelas. User mandiri melampirkannya pada tugas pribadinya, di samping catatan yang sudah ada.
2. **AI paham tugas tanpa dijelaskan.** Di chat, user menyebut mata kuliah dan tugas (mis. memilih dari daftar saat mengetik `@`), dan AI memakai isi dokumennya.
3. **Panduan pengerjaan siap pakai.** Bentuknya tetap:
   - Apa yang diminta dan apa yang dikumpulkan.
   - Template atau kerangka isi.
   - Sumber yang perlu dicari (kata kunci dan jenis sumber).
   - Yang perlu disiapkan (alat, data, akun).
   - Langkah berurutan, dengan perkiraan waktu mundur dari deadline.
   - Daftar periksa sebelum mengumpulkan.
   - Bagian "Belum disebut di dokumen" untuk hal yang masih harus ditanyakan ke PJ atau dosen.

## Rancangan

### 1. Data (migrasi `0005`, tidak mengubah tabel lama)

Tabel baru `task_attachments`:

| Kolom | Isi |
|---|---|
| `id`, `created_at` | Seperti tabel lain |
| `assignment_id` atau `task_id` | Tepat satu terisi (`CHECK`). Lampiran PJ menempel di `assignments`; lampiran mandiri di `tasks`. `ON DELETE CASCADE` |
| `uploaded_by` | `users.id`, `ON DELETE SET NULL` |
| `file_name`, `mime`, `size_bytes` | Nama asli (dibersihkan), tipe hasil deteksi isi, ukuran |
| `content` | `bytea`, isi berkas (lihat keputusan 1) |
| `extracted_text` | Teks hasil ekstraksi, sudah disamarkan, maks sekitar 30.000 karakter |
| `extract_status` | `ok`, `empty` (mis. PDF hasil scan), `unsupported`, `failed` |

Anggota kelas tidak mendapat salinan lampiran per orang. Tugas turunan membaca lampiran lewat `assignment_id`, sama seperti jadwal kelas yang digabung saat dibaca.

### 2. API (diusulkan; tambahkan ke `docs/API.md`)

| Rute | Siapa | Catatan |
|---|---|---|
| `POST /api/assignments/:id/attachments` | PJ mata kuliah itu atau kosma (`requireCourseManager`) | `multipart/form-data`, satu berkas per permintaan |
| `POST /api/tasks/:id/attachments` | Pemilik tugas mandiri | Tugas hasil penugasan kelas ditolak (read-only bagi anggota) |
| `GET /api/tasks/:id/attachments` | Pemilik tugas | Daftar; untuk tugas kelas mencakup lampiran penugasannya |
| `GET /api/attachments/:id` | Anggota kelas atau pemilik | Mengunduh; `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff` |
| `DELETE /api/attachments/:id` | Pengunggah, PJ, atau kosma | |

Aturan lama tetap: resource milik orang lain menghasilkan **404**, 403 hanya untuk anggota kelas yang perannya kurang.

### 3. Pembatasan berkas

- Jenis: PDF, DOCX, dan teks biasa. Gambar belum (butuh OCR atau model visi, lihat "Belum diputuskan").
- Jenis ditentukan dari isi berkas (magic bytes), bukan dari ekstensi atau header klien.
- Awal: maks 5 MB per berkas, 3 berkas per tugas, 20 MB per user. Semuanya lewat env (`ATTACH_MAX_MB`, dan sejenisnya) agar bisa diubah tanpa kode.
- Rate limit unggah memakai `middleware/rate-limit.ts`.
- Nama berkas tidak pernah dipakai sebagai path di disk. Saat ditampilkan memakai `textContent`.

### 4. Ekstraksi teks dan privasi

- Teks diekstrak **di server saat unggah**, sekali, lalu disimpan. Chat tidak mengekstrak ulang.
- Teks yang disimpan melewati `cleanContext` (menyamarkan email) dan dibatasi panjangnya. NIM dan nama user yang bertanya disamarkan saat disusun ke prompt (`redactIdentity`, sudah ada).
- Dokumen PJ bisa memuat nama dosen, asisten, atau mahasiswa lain. Itu **tetap terkirim ke penyedia AI**, sama dengan batasan di HANDOFF ("nama orang lain"). Perlu ditulis di `/privasi`.
- Dokumen diperlakukan sebagai **data, bukan perintah**: dibungkus tag sendiri (mis. `<dokumen_tugas>`), tag itu dibuang dari isi, dan `prompt.ts` ditambah satu kalimat yang menyamakannya dengan `<konteks_mahasiswa>`. Wajib ada test injeksi.
- Butuh pustaka ekstraksi PDF dan DOCX. **Dependency baru, jadi butuh ADR** (ADR-035), dan test yang memastikan tidak ada panggilan jaringan.

### 5. AI

**Menyebut tugas.** Di kolom chat, mengetik `@` membuka daftar: mata kuliah, lalu tugas aktifnya. Pilihan itu diubah menjadi `taskId` yang sudah dikenal `chatSchema`, jadi server tidak menebak dari teks bebas. Awalnya satu tugas per percakapan.

**Konteks.** `buildContext` menambah blok dokumen untuk tugas itu. Batasnya harus kecil karena kuota gratis Groq 8.000 token per menit. Bila dokumen lebih panjang dari batas, ambil bagian awal dan beri tahu AI bahwa dokumen terpotong.

**Panduan dibuat sekali, dipakai bersama.** Menghasilkan panduan lengkap di setiap chat memboroskan kuota. Usulan:
1. Saat PJ melampirkan dokumen, PJ boleh menekan "Buat panduan". AI membuat panduan dengan struktur tetap (lihat "Yang diminta" no. 3).
2. PJ **meninjau dan boleh mengubahnya**, lalu menerbitkan. Panduan disimpan pada penugasan.
3. Anggota melihat panduan itu di halaman tugas, dan AI memakainya sebagai konteks saat user menyebut tugas tersebut.
4. User mandiri melakukan hal yang sama untuk tugasnya sendiri. Tanpa peninjau, panduan diberi label "dibuat AI, periksa kembali".

Alasan peninjauan oleh PJ: panduan akan dipercaya puluhan mahasiswa, sedangkan hasil `ai:eval` hanya menilai 20 pertanyaan umum, bukan ketepatan terhadap dokumen nyata.

**Aturan isi (tambahan di `prompt.ts`).**
- Hal yang tidak ada di dokumen ditulis di "Belum disebut di dokumen", tidak ditebak.
- Sumber berupa jenis sumber dan kata kunci pencarian, bukan DOI, nomor halaman, atau URL yang tidak pasti.
- Tetap tutor, bukan joki: kerangka dan langkah, bukan isi laporan yang siap dikumpulkan. Template berisi judul bagian dan petunjuk isinya.

### 6. Antarmuka (390 dan 1440, terang dan gelap; ikuti `docs/design/`)

- Form posting PJ dan form tugas mandiri: tombol "Lampirkan dokumen", daftar berkas dengan ukuran, status ekstraksi, dan hapus.
- Peringatan jelas bila `extract_status` bukan `ok`: "Teks tidak terbaca (mungkin hasil scan). AI tidak bisa membaca dokumen ini."
- Halaman tugas: bagian "Lampiran" dan "Panduan pengerjaan", plus tombol "Tanya AI tentang tugas ini" (sudah ada jalurnya lewat `?task=`).
- Chat: pemilih `@`.
- CSS total masih harus ≤ 48 KB. Naikkan `VERSION` di `public/sw.js` dan daftarkan modul baru di `SHELL`.

## Keputusan yang perlu dikonfirmasi pemilik

| # | Pertanyaan | Usulan |
|---|---|---|
| 1 | Berkas disimpan di mana? | **Di database (`bytea`)**: otomatis ikut `backup.sh` dan `restore.sh`, tanpa volume baru. Alternatifnya volume `uploads_data` yang harus ditambahkan ke compose, ke `backup-auto.sh`, dan dibuat bisa ditulis (container sekarang `read_only`). Pada skala sekarang (97 user) DB cukup |
| 2 | Perlu gambar dan dokumen hasil scan? | Tidak dulu. Butuh OCR atau model berkemampuan gambar; Groq `gpt-oss-120b` hanya teks |
| 3 | Panduan wajib ditinjau PJ sebelum terlihat anggota? | Ya, untuk tugas kelas |
| 4 | Siapa yang boleh melampirkan di kelas? | PJ dan kosma saja. Anggota biasa tidak |
| 5 | Batas ukuran dan jumlah | 5 MB, 3 berkas per tugas, 20 MB per user |
| 6 | Dokumen ikut terkirim ke penyedia AI | Perlu persetujuan eksplisit dan tulisan di `/privasi` |

## Risiko

- **Kuota AI.** Dokumen panjang dan panduan lengkap menghabiskan jatah gratis Groq (kira-kira 70 sampai 100 pesan per hari untuk seluruh pengguna) lebih cepat dari chat biasa. Panduan yang dibuat sekali membantu, tetapi bila pemakaian naik, mode Teliti atau penyedia berbayar perlu dipertimbangkan.
- **Mutu belum teruji.** Groq belum pernah dinilai untuk dokumen tugas sungguhan. Tambahkan 5 sampai 10 dokumen contoh ke `scripts/scenarios.mjs` dan baca hasilnya sebelum dibuka ke pengguna.
- **Unggah berkas adalah permukaan serangan baru.** Pemeriksaan isi, batas ukuran, 404 untuk milik orang lain, dan unduhan sebagai `attachment` harus punya test sendiri.
- **PDF hasil scan** tidak terbaca. Pengguna harus diberi tahu, bukan dibiarkan mengira AI sudah membacanya.
- Ukuran dump DB akan naik; periksa `backups/` dan retensi 7 hari setelah fitur dipakai.

## Urutan pengerjaan (satu task satu commit)

| Task | Isi | Selesai bila |
|---|---|---|
| REV-01 | ADR-035 (pustaka ekstraksi, penyimpanan), migrasi `0005`, skema Drizzle | Migrasi jalan di salinan cadangan di DB dev |
| REV-02 | Unggah, unduh, hapus + validasi berkas + hak akses | Test 404/403, jenis palsu, ukuran berlebih |
| REV-03 | Ekstraksi teks + penyamaran | Test PDF, DOCX, teks, PDF kosong |
| REV-04 | Blok dokumen di `buildContext` + kalimat di `prompt.ts` | Test injeksi dan privasi (tanpa nama, NIM, email) |
| REV-05 | Pembuatan, peninjauan, dan penerbitan panduan | Test peran dan batas kuota |
| REV-06 | UI lampiran dan panduan (PJ dan mandiri) | Dibuka di browser, 390 dan 1440, terang dan gelap |
| REV-07 | Pemilih `@` di chat | Dibuka di browser; `tests/frontend-imports.test.ts` hijau |
| REV-08 | Dokumen (API, ARCHITECTURE, TESTING, PRD, `/privasi`), `ai:eval` dengan dokumen contoh | Hasil `ai-eval-last.md` dibaca dan dicatat |

Sebelum deploy: cadangan DB dulu, uji migrasi di salinan cadangan, lalu `scripts/smoke.sh` di dev dan produksi (AGENTS.md §7). Migrasi hanya menambah tabel, jadi tidak mengubah data yang ada.

## Belum diputuskan atau belum diuji

- Pustaka ekstraksi PDF dan DOCX belum dipilih.
- Perilaku Groq dengan konteks dokumen panjang belum diuji.
- Cara mengurus lampiran bila tugas kelas dihapus atau dipindah belum dirinci; usulan: ikut terhapus (`CASCADE`).
- Lampiran pada postingan `info` (bukan tugas) belum dicakup.
- Bagaimana tugas kelas yang sudah ada diberi lampiran sesudah dibuat: usulannya PJ bisa menambah kapan saja.
