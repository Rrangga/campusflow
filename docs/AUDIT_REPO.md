# AUDIT_REPO: audit CampusFlow, 22 Desember 2026

Basis: commit `7f72139` di `main`. Dokumen ini menggantikan `AUDIT_UI.md` (dibuat dari kode 12 Desember).

- `docs/audit-repo/audit-fix.patch`: perbaikan A-01 s.d. A-11. Sudah dicoba di clone bersih `7f72139`: terpasang tanpa konflik, 351 test lulus (346 lama + 5 baru), lint dan typecheck bersih. Tanpa migrasi.
- `docs/audit-repo/sebelum-sesudah.png`: target visual.

## 1. Temuan yang diperbaiki patch

Semua dibuktikan di app yang berjalan, kecuali yang ditandai "dari kode".

| ID | Tingkat | Temuan | Bukti | Perbaikan |
|---|---|---|---|---|
| A-01 | Tinggi | Panel hari di Kalender bertumpuk | Tautan, pill, dan tombol "Atur" menjadi 3 anak grid `.sched` 4 kolom, sehingga teks masuk kolom 52px dan pill ke kolom 3px (`calendar.js:104`) | Satu pembuat baris: `public/js/ui/sched-row.js`. Pill/tombol hanya lewat `side` |
| A-02 | Tinggi | Beranda 834–1099 px: nama mata kuliah satu huruf per baris, halaman meluber 16 px | Audit 834 px | Dua kolom mulai 1100 px |
| A-03 | Tinggi | Jadwal mingguan: kelas yang bentrok saling menutupi | Data bentrok, 834–1440 px | `assignLanes()` membagi lajur; di bawah 1100 px memakai tampilan per hari |
| A-04 | Tinggi | NIM semua anggota terkirim ke PJ, padahal `/privasi` menjanjikan "hanya terlihat oleh kosma dan wakosma" | `GET …/student-attendance` sebagai PJ berisi `nim` (tidak tampil di layar) | `nim` hanya dikirim ke kosma/wakosma |
| A-05 | Tinggi | Mahasiswa bisa menimpa presensi yang sudah dipastikan PJ, termasuk `hadir`; surat dari izin yang disetujui ikut terhapus | `POST …/leave` atas catatan PJ → 201 | Terkunci (409), kecuali masih menunggu, ditolak, atau alpha |
| A-06 | Tinggi | Rekap izin salah: yang belum disetujui dihitung "Izin"; yang ditolak menjadi Alpha tetapi tidak memotong kuota absen | Akun uji dengan 6 ketidakhadiran: `izin 3` padahal ketiganya masih menunggu, `alpha 2` dan hanya 5 yang memotong kuota | Satu fungsi `tally()`; yang menunggu punya angka sendiri |
| A-07 | Tinggi | Ujian baru, libur/pengganti, pengajuan izin, dan hasil izin tidak mengirim pemberitahuan apa pun | Jumlah notifikasi tidak berubah setelah ketiganya dibuat | Anggota diberi tahu soal ujian dan jadwal, pengelola soal pengajuan, mahasiswa soal hasilnya. Wakosma juga menerima laporan kehadiran dosen |
| A-08 | Sedang | Tombol "Atur" pada tanggal UTS atau Quiz membuka form dengan pilihan UAS; menekan Simpan mengubah jenisnya | `calendar.js:95` selalu mengisi `uas`; tanggal UTS dibuka, form terisi UAS. Sesudah perbaikan: UTS | API mengirim `overrideKind` |
| A-09 | Sedang | Mengisi presensi mengosongkan seluruh panel di setiap ketukan; tombol H/I/S/A hanya 28 px tanpa label | `academics.js` `load()` dan `.att-btn` (dari kode) | Tidak ada pengosongan; tombol 44 px, berlabel, kontras benar di mode gelap |
| A-10 | Sedang | Berkas materi disimpan di database tanpa batas per kelas: 120 materi × 5 MB per mata kuliah, dan ikut di setiap cadangan | Dari kode | `CLASS_STORAGE_MAX_MB`, bawaan 300. Berkas lama tidak dihapus |
| A-11 | Rendah | Prioritas tugas hanya titik warna; judul terjepit di HP; "Hapus" di mode gelap berkontras 3,5; bar semester tanpa label; keputusan izin bisa dibalik dari halaman yang basi | Audit axe dan tangkapan layar | Diperbaiki |

Catatan A-06: patch memilih bahwa semua ketidakhadiran memotong kuota, termasuk yang masih menunggu dan yang ditolak. Bila kampus menghitung lain, ubah di `tally()`.

## 2. Tugas

### AR-01 Pasang patch
`git apply --check` lalu `git apply docs/audit-repo/audit-fix.patch`. Bila `HEAD` sudah bergeser dan konflik, terapkan per temuan dengan tangan mengikuti kode terbaru. Baca diff-nya sebelum commit.
AC: `npm test`, lint, typecheck lulus; pisahkan commit UI, presensi/privasi, notifikasi, dan batas berkas bila memungkinkan.

### AR-02 Cek batas berkas sebelum deploy
Di produksi, jalankan query **baca saja** untuk total materi + silabus per kelas (jumlah saja, tanpa nama). Bila ada kelas di atas 300 MB, jangan ubah datanya; laporkan dan sarankan nilai `CLASS_STORAGE_MAX_MB`.

### AR-03 Nomor pertemuan tidak lagi mundur
**Masalah (terbukti):** `predictCourseMeetings` selalu menghitung dari hari ini. Bila kosma lupa menekan "+1 Pertemuan", dengan checkpoint tetap 1 dari 16, pertemuan berikutnya selalu "P2" dan prediksi akhir bergeser: 14 Des → 11 Jan → 8 Feb.

**Perubahan:**
- Migrasi baru yang hanya menambah kolom: `classes.current_meeting_on date null`. Jangan mengisi baris lama.
- `updateClass` mengisi kolom itu dengan tanggal hari ini (WIB) setiap kali `currentMeeting` dikirim. Kelas baru juga mengisinya.
- Prediksi memakai checkpoint efektif per mata kuliah = `currentMeeting` + jumlah pertemuan mata kuliah itu setelah `current_meeting_on` sampai kemarin, tanpa `holiday`, dengan `reschedule` dan ujian ikut dihitung, paling besar `totalMeetings`.
- `null` = perilaku lama, jadi kelas lama berubah hanya setelah kosma menyetel checkpoint sekali.

AC: test dengan jam palsu membuktikan prediksi akhir sama walau dilihat 4 minggu kemudian; libur tetap menggeser; `null` sama seperti sekarang.

### AR-04 Periksa di browser
Jalankan `scripts/ui-audit.mjs` di stack dev untuk demo (PJ), kosma, dan anggota biasa: semua route, termasuk `kelas-detail?id=…` dan `matkul?kelas=…&id=…`, lebar 360, 460, 834, 1100, 1440. Tambahkan di DB **dev** satu mata kuliah bernama panjang yang jamnya bentrok. Lihat sendiri tangkapan layar 390 dan 1440, terang dan gelap.
AC: "Bersih", tanpa galat konsol. Playwright tidak masuk `package.json`.

### AR-05 Rapikan
- Baris ujian di Kalender menulis pertemuan dua kali ("P2/16 · Pertemuan 2/16"); sisakan satu.
- `docs/API.md`: perilaku izin (409 `LEAVE_LOCKED`), `pending` di rekap, `CLASS_STORAGE`, `overrideKind`.
- `docs/HANDOFF.md`: "Remote git: tidak ada" dan "Belum pernah diuji: Google, AI, SMTP" sudah bertentangan dengan tabel di atasnya.
- ADR baru untuk aturan kuota absen, batas berkas, dan `current_meeting_on`. Catat hasil di `docs/PROGRESS.md`.

### AR-06 Deploy
Ikuti AGENTS.md §7: cadangan, tag image rollback, build `app`, `/healthz`, log, smoke. Kolom baru di AR-03 bersifat tambahan, jadi image lama tetap bisa jalan.

## 3. Keputusan pemilik (jangan dikerjakan agent)

1. **Repo ini publik.** Tidak ditemukan kunci atau password di riwayat commit, tetapi `AGENTS.md` dan `docs/HANDOFF.md` memuat domain produksi, cara deploy, susunan server, dan jumlah pengguna. HANDOFF sendiri menyebut yang diinginkan adalah remote **privat**.
2. **Cadangan hanya ada di VPS yang sama**, dan arsipnya berisi `.env` tanpa enkripsi. Bila VPS hilang, semuanya hilang. Perlu tujuan di luar VPS.

## 4. Sudah diperiksa, tidak perlu direvisi

Login Google (state, nonce, PKCE, penautan akun), pemeriksaan origin, batas hak akses anggota biasa dan PJ mata kuliah lain (403/404 benar), unduhan surat izin, kuota dan anggaran AI, penyamaran identitas ke AI. `npm audit` untuk dependency produksi: 0 kerentanan.

Belum diuji: Google, Groq, SMTP, dan push sungguhan; Safari dan Firefox; beban banyak pengguna. Server produksi tidak disentuh dalam audit ini.
