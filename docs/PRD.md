# PRD — CampusFlow

## 1. Latar dan tujuan

Berdasarkan proposal UTS Computational Thinking "Kesulitan Mahasiswa dalam Mengatur Waktu Belajar dan Menyelesaikan Tugas Kuliah". Masalah inti: tugas tercatat di banyak tempat, tenggat terlewat, sulit menentukan prioritas, kemajuan sulit dipantau.

Tujuan produk: satu tempat untuk mencatat tugas, melihat urutan tenggat, memantau status, mengatur jadwal kuliah, dan **diingatkan sebelum deadline** di perangkat sendiri.

Prototype statis di `legacy/` adalah acuan desain visual dan alur. Produk final mempertahankan tampilan tersebut (warna, layout, tipografi, mode gelap) tetapi semua data nyata, per user, tersimpan di server.

## 2. Pengguna

- **Mahasiswa** (satu-satunya peran). Mendaftar sendiri, hanya melihat datanya sendiri.
- Tidak ada peran admin/dosen pada rilis ini.

## 3. Ruang lingkup rilis (MVP + fitur yang diminta)

### 3.1 Akun
| ID | Kebutuhan | Prioritas |
|---|---|---|
| A01 | Registrasi mandiri: nama lengkap, NIM, email, password (min 8 karakter), program studi (opsional), semester (opsional) | Wajib |
| A02 | Login dengan email **atau** NIM + password | Wajib |
| A03 | Logout (sesi dihapus di server) | Wajib |
| A04 | Lihat & ubah profil (nama, NIM, prodi, fakultas, universitas, semester) | Wajib |
| A05 | Ganti password (wajib password lama; sesi lain di-logout) | Wajib |
| A06 | Hapus akun beserta seluruh data (konfirmasi dengan password) | Wajib (privasi, sesuai Bab 2.3 proposal) |
| A07 | Pembatasan percobaan login dan registrasi | Wajib |
| A08 | Verifikasi email / reset password via email | **Ditunda** (butuh SMTP pihak ketiga; lihat DECISIONS) |

### 3.2 Tugas (inti proposal F01–F04)
| ID | Kebutuhan | Kriteria penerimaan |
|---|---|---|
| F01 | Tambah tugas: nama (wajib, ≤120), mata kuliah (wajib, ≤80), deskripsi (opsional, ≤1000), deadline tanggal (wajib) + jam (default 23:59), prioritas rendah/sedang/tinggi (default sedang), status | Tugas valid tampil di daftar; input tidak lengkap ditolak dengan pesan per kolom |
| F02 | Urutan default: tugas aktif diurutkan **deadline terdekat dulu**, jika deadline sama **prioritas lebih tinggi dulu**, lalu waktu dibuat | Sesuai aturan Bab 3.3 proposal |
| F03 | Ubah status (Belum → Proses → Selesai, atau pilih langsung) | Status tersimpan; `completed_at` terisi saat selesai |
| F04 | Daftar aktif terpisah dari tugas selesai; tugas selesai diberi penanda | Filter Semua/Belum/Proses/Selesai/Terlambat |
| F05 | Edit dan hapus tugas (hapus dengan konfirmasi) | — |
| F06 | Cari tugas (judul/mata kuliah) | — |
| F07 | Indikator Smart Deadline: Terlambat / Hari ini / ≤3 hari / Aman / Selesai (logika dari legacy, ditambah jam) | — |
| F08 | **Fokus Hari Ini**: 3 tugas dengan skor urgensi tertinggi (lihat ARCHITECTURE §Skor urgensi) | Ditampilkan di Beranda |

### 3.3 Jadwal & kalender
| ID | Kebutuhan |
|---|---|
| J01 | CRUD jadwal kuliah mingguan: mata kuliah, hari, jam mulai–selesai, ruang, dosen, kelas, warna |
| J02 | Beranda menampilkan jadwal hari ini dengan status Selesai / Berlangsung / Berikutnya |
| J03 | CRUD agenda pribadi (ujian, presentasi, lainnya) dengan tanggal dan jam opsional |
| J04 | Kalender bulanan menampilkan deadline tugas, jadwal kuliah (berulang mingguan), dan agenda; panel "Agenda Terdekat" |
| J05 | Ekspor deadline + agenda ke file `.ics` (impor ke Google/Apple Calendar) dan URL feed `.ics` pribadi bertoken |

### 3.4 Notifikasi deadline
| ID | Kebutuhan |
|---|---|
| N01 | User mengaktifkan notifikasi perangkat (izin browser → Web Push subscription), bisa di beberapa perangkat |
| N02 | Pengingat otomatis **H-1 (24 jam)** dan **3 jam** sebelum deadline untuk tugas yang belum selesai |
| N03 | Ringkasan pagi pukul 07:00 WIB: jumlah tugas dengan deadline hari ini dan besok (bisa dimatikan) |
| N04 | Pusat notifikasi in-app (ikon lonceng): daftar notifikasi, penanda belum dibaca, tandai dibaca. Berfungsi juga untuk perangkat tanpa push (mis. iPhone yang belum install PWA) |
| N05 | Pengaturan: toggle H-1, 3 jam, ringkasan pagi; tombol "Kirim notifikasi uji"; daftar perangkat terdaftar + hapus |
| N06 | Klik notifikasi membuka aplikasi di halaman tugas terkait |
| N07 | Tidak ada notifikasi ganda untuk tugas+jenis+deadline yang sama; jika deadline diubah, pengingat dijadwalkan ulang |

### 3.5 PWA
- Bisa di-install (Android/desktop: prompt install; iOS: panduan "Bagikan → Tambah ke Layar Utama").
- Halaman tetap terbuka offline dengan pesan "Kamu sedang offline" (app shell di-cache); data tidak di-cache untuk offline edit.

### 3.6 Asisten (CampusFlow Assistant)
- Tetap ada sebagai fitur, tetapi **berbasis aturan** atas data user sendiri (bukan LLM, tanpa API pihak ketiga). Intent: deadline terdekat, tugas minggu ini, tugas terlambat, jadwal hari ini/besok, ringkasan progres, ringkas pengumuman, bantuan. Disclaimer jujur: "Asisten berbasis aturan".

### 3.7 Informasi
- Halaman Pusat Informasi tetap ada dengan data contoh statis (berlabel "Contoh") dari file JSON di server. Tidak ada scraping portal kampus.

### 3.8 Beranda
- Statistik nyata: tugas aktif, deadline terdekat, jumlah kelas hari ini, notifikasi belum dibaca.
- Produktivitas: tugas selesai 7 hari terakhir dibanding tugas yang deadline-nya dalam 7 hari terakhir + selesai.
- Salam sesuai jam (pagi/siang/sore/malam) dan tanggal hari ini.

## 4. Kebutuhan nonfungsional
- **Responsif**: HP (≥360px) dan laptop. Di HP ada **bottom navigation** (legacy menyembunyikan sidebar tanpa pengganti; ini harus diperbaiki).
- **Kinerja**: daftar tugas < 300 ms di server untuk 500 tugas; aset statis dikompresi dan di-cache.
- **Privasi**: data minimum; hanya pemilik yang bisa melihat data; hapus akun menghapus semua data; tidak ada analytics/tracker.
- **Keamanan**: lihat ARCHITECTURE §Keamanan.
- **Aksesibilitas**: label pada setiap input, kontras cukup, fokus keyboard terlihat, tombol ikon punya `aria-label`.

## 5. Di luar cakupan
Integrasi SIAKAD/LMS, login SSO kampus, WhatsApp/email reminder, aplikasi native, kolaborasi tugas kelompok, LLM sungguhan.

## 6. Catatan untuk laporan UAS (bukan pekerjaan kode)
Proposal Bab 1.3 menyebut "tidak membahas notifikasi melalui layanan pihak ketiga". Web Push memakai push service bawaan browser (FCM untuk Chrome, Mozilla autopush, Apple Push untuk Safari) sebagai jalur pengiriman, dengan payload terenkripsi end-to-end dan tanpa akun/SDK pihak ketiga. Disarankan kelompok merevisi kalimat batasan menjadi: "Notifikasi memakai standar Web Push bawaan browser, tanpa layanan notifikasi berbayar atau SDK pihak ketiga."
