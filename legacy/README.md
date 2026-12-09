# CampusFlow AI

Prototype website pengelolaan informasi akademik mahasiswa berdasarkan proposal revisi UTS.

## Cara menjalankan
1. Ekstrak file ZIP.
2. Buka folder `CampusFlow-AI`.
3. Klik dua kali `index.html` atau buka melalui browser.
4. Login menggunakan nama dan NIM demo (sudah terisi otomatis).

## Fitur prototype
- Login demo dan profil mahasiswa.
- Dashboard ringkasan akademik.
- AI Assistant simulasi berbasis data contoh.
- Tambah, cari, filter, ubah status, dan hapus tugas.
- Indikator Smart Deadline.
- Kalender akademik bulanan dan agenda.
- Pusat informasi dengan kategori dan tautan sumber contoh.
- Mode gelap/terang.
- Penyimpanan data tugas dan profil menggunakan localStorage browser.
- Tampilan responsif untuk HP dan laptop.

## Hosting gratis di GitHub Pages
1. Buat repository baru di GitHub, misalnya `campusflow-ai`.
2. Upload seluruh isi folder ini (pastikan `index.html` berada di root repository).
3. Buka **Settings → Pages**.
4. Pada **Build and deployment**, pilih **Deploy from a branch**.
5. Pilih branch `main` dan folder `/(root)`, lalu klik **Save**.
6. Tunggu proses selesai. Website akan tersedia pada alamat `https://USERNAME.github.io/campusflow-ai/`.

## Catatan penting
Ini adalah prototype front-end statis. Data awal merupakan data contoh, bukan data resmi kampus. AI Assistant masih berupa simulasi jawaban berdasarkan contoh data, belum terhubung ke model AI/API. Integrasi portal kampus, LMS, email, WhatsApp, notifikasi push, autentikasi aman, dan database bersama memerlukan backend serta izin/API resmi. Data localStorage hanya tersimpan pada browser dan perangkat yang digunakan.
