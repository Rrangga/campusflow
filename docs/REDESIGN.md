# Sprint Redesign — Rekonstruksi UI/UX CampusFlow

> Taruh file ini di `docs/REDESIGN.md` dan folder `design/` di `docs/design/`. Ini sprint **frontend saja** di atas aplikasi yang sudah jalan. Backend dan API **tidak diubah**, kecuali ada bug yang menghalangi UI (catat di `docs/DECISIONS.md`).

## 0. Sumber desain

| File | Isi |
|---|---|
| `docs/design/01-tokens.png` | Palet terang & gelap, tipografi, ukuran & ritme |
| `docs/design/02-controls-navigation.png` | Ikon, tombol, isian (7 state), navigasi sidebar & bottom bar |
| `docs/design/03a-patterns-task-rows.png` | Pill deadline, baris tugas (biasa & "Dari Admin", desktop & mobile) |
| `docs/design/03b-patterns-schedule-feedback.png` | Baris jadwal, item notifikasi, stat, progress ring, chip/checkbox/radio/switch, empty/error/success, menu, dialog, skala 1–5, pagination, tabel |
| `docs/design/design-system.pdf` | Sumber asli dari Figma (fallback) |

**Lihat gambar-gambar itu sebelum menulis CSS.** Desain di Figma hanya mencakup sistem desain dan komponen. Layar-layar disusun dari komponen tersebut mengikuti §5. Kalau ada yang tidak tercakup, ikuti semangat desainnya: tenang, seperti buku catatan, flat, dengan garis tipis.

## 1. Prinsip (wajib)

1. **Efisien.** Tanpa framework, tanpa build step, tanpa dependency frontend baru. Tulis CSS dan JS seringkas mungkin, berbasis token dan komponen yang dipakai ulang. Kalau ada kode lama yang bisa dihapus, hapus.
2. **Budget:**
   - CSS total ≤ 35 KB (belum di-minify).
   - Font total ≤ 160 KB, terdiri dari Inter variable dan Plus Jakarta Sans 600/700, subset latin, woff2.
   - Tidak ada gambar raster di UI kecuali ikon PWA.
   - Ikon memakai satu SVG sprite.
   - Lighthouse mobile: Performance ≥ 90, Accessibility ≥ 95, Best Practices ≥ 95.
3. **Anti AI-slop:**
   - Dilarang: gradient, glassmorphism, glow, emoji sebagai ikon, kartu statistik warna-warni, banner chatbot, bayangan di kartu biasa.
   - Bayangan hanya dipakai untuk overlay (modal, dropdown, toast, sheet).
   - Hierarki dibangun lewat tipografi, jarak, dan garis 1px.
4. **Burgundy ≈ 10% layar**, hanya untuk tombol utama, item navigasi aktif, link, ring fokus, dan angka kunci.
5. **Mobile-first**, dengan breakpoint 834 dan 1440. Area sentuh ≥ 44px. Tidak ada scroll horizontal di lebar 360px.
6. **Aksesibilitas:**
   - Kontras minimal AA di kedua tema.
   - Fokus terlihat (2px, offset 2px).
   - Semua tombol ikon punya `aria-label`, semua input punya `<label>`.
   - Modal dan sheet menjebak fokus dan bisa ditutup dengan Esc.
   - Hormati `prefers-reduced-motion`.
7. **CSP tetap berlaku**: tanpa inline script, tanpa atribut `style=""`, tanpa `onclick=""`.
8. **Copy** dalam Bahasa Indonesia yang ramah dan singkat (sapaan "kamu"). Jam ditulis "23.59", tanggal "Kam, 10 Des". Huruf kapital hanya di awal kalimat; label tidak ditulis UPPERCASE.

## 2. Token (salin persis ke `public/css/tokens.css`)

```css
:root{
  --bg:#FBF7F1;--surface:#FFFFFF;--surface-2:#FAF2F0;--line:#E9E1D6;--line-strong:#D9CDBE;
  --text:#241A17;--text-2:#5E524C;--meta:#8E827A;--meta-strong:#71645D;--accent:#5A1C27;
  --btn-pressed:#3D121A;--btn:#5A1C27;--btn-hover:#73283A;--rose:#F4E4E2;--selected:#F0DFCB;--on-btn:#FBF7F1;
  --late:#B3412F;--today:#A86A12;--soon:#8A6A1F;--safe:#3F6B4A;--info:#3A5A78;
  --late-bg:#FBE9E4;--today-bg:#FBF0DC;--soon-bg:#F7F0DD;--safe-bg:#E7F0E6;--info-bg:#E6EEF5;
  --danger:#B3412F;--danger-hover:#9A3526;
  --font-head:"Plus Jakarta Sans",system-ui,sans-serif;--font-ui:"Inter",system-ui,sans-serif;
  --s1:4px;--s2:8px;--s3:12px;--s4:16px;--s5:20px;--s6:24px;--s8:32px;--s12:48px;
  --r:8px;--r-lg:12px;--r-pill:999px;
  --shadow-overlay:0 12px 32px rgba(36,26,23,.14),0 2px 6px rgba(36,26,23,.06);
  --ease:cubic-bezier(.2,.7,.2,1);--dur:160ms;
  --sidebar:248px;--content:1120px;--tap:44px;
}
[data-theme="dark"]{
  --bg:#1A1214;--surface:#231A1C;--surface-2:#2C2124;--line:#3A2D30;--line-strong:#5C484F;
  --text:#F3E9DD;--text-2:#BFAFA3;--meta:#AD9E95;--meta-strong:#BFAFA3;--accent:#E7B9B3;
  --btn-pressed:#602131;--btn:#7A2A3A;--btn-hover:#903748;--rose:#422B33;--selected:#3A2A2C;--on-btn:#F3E9DD;
  --late:#FFAA98;--today:#F3C77E;--soon:#E6CF8E;--safe:#A9D4A8;--info:#ACCAE7;
  --late-bg:#452923;--today-bg:#392B1B;--soon-bg:#382F1E;--safe-bg:#27382A;--info-bg:#253443;
  --danger:#C24A37;--danger-hover:#D35A46;
  --shadow-overlay:0 12px 32px rgba(0,0,0,.45);
}
```
Tema dipilih lewat `Terang / Gelap / Ikuti sistem`:
- Simpan pilihan di `localStorage` (`cf_theme`).
- Set `data-theme` di `<html>` lewat skrip kecil di file `public/js/theme-init.js`, dimuat **sinkron di `<head>`** agar tidak terjadi flash.
- "Ikuti sistem" memakai `matchMedia('(prefers-color-scheme: dark)')`.
-

**Tipografi** (desktop/mobile): Display 32/26, H1 24/22, H2 18/17, H3 15, Body 15 (line-height 1.55), Small 13, Caption 12. Judul memakai `--font-head` 600–700, UI memakai `--font-ui` 400/500/600. Gunakan `font-variant-numeric: tabular-nums` untuk jam, tanggal, angka, dan pill. Ukuran minimum 12px; isi utama di HP minimal 14px.

## 3. Struktur file frontend (target)

```
public/css/tokens.css        # §2
public/css/base.css          # reset ringkas, font-face, tipografi, util (.sr-only, .stack, .row, .muted, .num)
public/css/components.css    # §4
public/css/layout.css        # shell: sidebar, topbar, bottom bar, grid halaman, breakpoint
public/css/pages.css         # sedikit aturan spesifik halaman (sekecil mungkin)
public/icons/sprite.svg      # §4.1
public/js/ui/*.js            # helper komponen: modal/sheet, toast, menu, confirm, skeleton, pill deadline, task-row, icon()
```
- Hapus `public/css/style.css` lama setelah migrasi. Tidak boleh ada CSS mati; cek dengan grep selector yang tidak dipakai.
- Template HTML dibuat lewat fungsi kecil yang dipakai ulang (mis. `taskRow(task)`, `pill(task)`, `icon(name)`), tidak diduplikasi per halaman.
- Semua data user dimasukkan lewat `esc()` atau `textContent`.

## 4. Komponen (cocokkan dengan gambar `02` dan `03`)

### 4.1 Ikon
- Buat sprite dari ikon **Lucide** (lisensi ISC; cantumkan lisensinya di `public/icons/LICENSE-lucide.txt`).
- Ikon yang dipakai: `house, list, calendar, clock, user, bell, search, plus, chevron-right, chevron-left, chevron-down, arrow-right, ellipsis, lock, eye, eye-off, check, x, loader, triangle-alert, book, moon, sun, log-in, log-out, settings, shield, file-down, trash-2, pencil, grip-vertical, circle, circle-check`, ditambah simbol `star4` (bintang 4 sudut berisi, dari logo).
- Ketebalan garis 1.5, ukuran 20px (16px untuk ikon sebaris), warna `currentColor`.
- Cara pakai: `<svg class="i" aria-hidden="true"><use href="/icons/sprite.svg#bell"/></svg>`.

### 4.2 Tombol
| Varian | Default | Hover | Pressed | Focus | Disabled | Loading | Error |
|---|---|---|---|---|---|---|---|
| Primary | `--btn` fill, teks `--on-btn` | `--btn-hover` | `--btn-pressed` | ring 2px `--btn-hover` offset 2px | bg `--rose`, teks `--meta` | spinner + "Memuat…" | outline `--danger`, bg `--late-bg` |
| Secondary | `--surface`, border `--line-strong` | bg `--rose` | bg `--selected` | ring | sama dengan disabled | spinner | sama |
| Ghost | transparan | bg `--rose` | bg `--selected` | ring | | | |
| Destructive | `--danger` | `--danger-hover` | lebih gelap | ring | | | |
| Icon button | 44×44, ikon 20 | bg `--rose` | | ring | | | |

Tinggi 40px (44px di HP), radius `--r`, padding 0 16px, berat 600 ukuran 14px, transisi `background var(--dur) var(--ease)`.

### 4.3 Isian
- Label di atas (13px, 600). Tinggi input 44px, radius `--r`, border `--line`, bg `--surface`.
- Hover: border `--line-strong`. Focus: border `--accent` + ring. Disabled: bg `--surface-2`. Loading: spinner di kanan. Error: border dan teks `--danger` dengan pesan "Periksa isian ini." (atau pesan dari server).
- Teks bantuan 12px `--meta`.
- Varian: text, password (tombol mata), textarea, select (chevron), date (ikon kalender), time (ikon jam), search (ikon kaca pembesar di kiri). Pakai input native (`type=date/time`) dengan gaya di atas, tanpa library date picker.

### 4.4 Pilihan
- Chip/filter dan checkbox, radio, serta switch tampil dalam "kartu pilihan" persis seperti `03b`: kartu ber-border dengan state default/hover (`--rose`)/terpilih (`--selected` + titik burgundy)/fokus (border burgundy 2px)/nonaktif/memuat/galat (border `--danger`, bg `--late-bg`).
- Segmented control memakai pola yang sama dalam satu baris.
- Skala 1–5: lima tombol sama lebar; yang terpilih memakai `--selected`; label ujung di bawah.

### 4.5 Pill deadline
Bentuk pill dengan teks 12px/600 dan angka tabular:
| Kondisi | Teks | Warna |
|---|---|---|
| Lewat deadline | "Terlambat N hari" | `--late` di atas `--late-bg` |
| Hari ini | "Hari ini 23.59" atau "3 jam lagi" jika < 6 jam | `--today` / `--today-bg` |
| Besok | "Besok" | `--soon` / `--soon-bg` |
| ≤ 3 hari | "N hari lagi" | `--soon` / `--soon-bg` |
| ≥ 7 hari | "Minggu depan" atau tanggal | `--safe` / `--safe-bg` |
| Status selesai | "Selesai" | `--meta` / `--surface-2` |

### 4.6 Baris tugas (paling penting, lihat `03a`)
- Susunan: lingkaran status di kiri (44px area sentuh; klik untuk siklus status; saat done jadi `circle-check` hijau `--safe`), lalu judul 15/500, lalu meta "Mata Kuliah · Kam, 10 Des · 23.59" 13px `--meta`.
- Di kanan: pill, titik prioritas 6px (Tinggi `--accent`, Sedang `--today`, Rendah `--meta`), lalu menu `ellipsis`.
- Baris dipisah garis 1px `--line`, **tanpa kartu per baris**. Hover desktop: bg `--surface-2`.
- Selesai: judul abu `--meta`, tanpa coret jika mengganggu keterbacaan (ikuti gambar: abu saja).
- Varian **Dari Admin**: baris tambahan "Dari Admin · {nama}" 12px/600 warna `--accent`; ikon `lock` menggantikan `ellipsis`; menu hanya berisi aksi status.
- Mobile (< 834): judul boleh 2 baris; pill dan titik prioritas pindah ke kanan atas; meta membungkus.

### 4.7 Lainnya (lihat `03b`)
- **Baris jadwal**: kolom jam "08.00 / 09.40" (tabular), garis kiri 3px berwarna kelas, nama mata kuliah, "Gedung B · R.301 · Bu Rina", lalu tag state: Berlangsung (`--safe`), Berikutnya (`--info`), Selesai (`--meta`). Kelas yang sedang berlangsung diberi bg `--surface-2`.
- **Item notifikasi**: titik belum dibaca, judul 14/600, isi 13 `--text-2`, waktu relatif 12 `--meta`. Yang belum dibaca diberi bg `--surface-2`.
- **Stat**: satu kartu berisi beberapa angka besar (Display, warna sesuai makna: Terlambat `--late`, Jatuh tempo `--accent`) dengan pemisah vertikal 1px. Di sebelahnya progress ring (SVG stroke `--accent`, track `--line`) dan bar linear dengan teks "5 dari 8 selesai".
- **Feedback**:
  - Empty state: kartu dengan `star4` kecil, judul, satu kalimat, dan satu tombol.
  - Loading: skeleton bar memakai `--line` dengan shimmer halus yang mati jika `prefers-reduced-motion`.
  - Error inline: bg `--late-bg`.
  - Sukses: bg `--safe-bg`.
- **Toast**: `role="status"`; posisi bawah tengah di HP, kiri bawah di desktop; hilang setelah 3 detik.
- **Menu dropdown**: lebar 220px, bayangan overlay. **Dialog konfirmasi**: tombol destruktif di kanan. **Pagination**: "Sebelumnya 1 2 3 Berikutnya". **Tabel**: header 12px/600 `--meta`, baris 44px, angka rata kanan.
- **Modal / sheet**: di desktop berupa modal 480–560px atau drawer kanan 440px (untuk form tugas); di HP berupa bottom sheet dengan handle, tinggi otomatis sampai penuh. Radius `--r-lg`. Animasi 160ms (fade + translate 8px).

## 5. Shell & layar

### 5.1 Shell (lihat Navigasi di `02`)
- **Desktop ≥ 834**: sidebar `--sidebar` berisi wordmark "CampusFlow" dengan `star4` burgundy, grup navigasi (Beranda, Tugas, Kalender, Jadwal, Pengingat), grup **Admin** (hanya untuk admin), dan di bawah ada user (avatar inisial dengan bg `--selected`, nama, menu Keluar). Item aktif memakai bg `--selected`, teks dan ikon `--text` 600. Topbar berisi judul halaman (H1), pencarian tugas global (desktop), lonceng dengan badge, dan avatar.
- **Mobile < 834**: topbar berisi judul halaman dan lonceng. Bottom bar berisi 5 item (Beranda, Tugas, Kalender, Jadwal, Profil) dengan ikon di atas label 12px; yang aktif ditandai pil `--selected` di belakang ikon+label (seperti gambar). Pengingat ada di lonceng, Admin di Profil. Tombol "+" mengambang 56px `--btn` hanya di Beranda dan Tugas, berada di atas bottom bar dan memperhitungkan `env(safe-area-inset-bottom)`.
- Lebar konten maksimal `--content`, padding 16 (HP), 24 (tablet), 32 (desktop).

### 5.2 Layar
Semua layar harus punya state **loading (skeleton), kosong, dan error**.

1. **Masuk / Daftar**:
   - Desktop: panel kiri 45% berwarna `--btn` (burgundy) berisi wordmark krem, judul "Tugas kuliah, rapi di satu tempat.", subjudul "Catat, urutkan, dan dapat pengingat sebelum deadline.", serta satu garis orbit (SVG elips stroke krem, opacity .12). Panel kanan berisi kartu form 400px dengan segmented "Masuk | Daftar".
   - Mobile: tanpa panel kiri.
   - Error per field, banner rate limit, dan tombol dengan state memuat.
2. **Beranda**, berurutan:
   - Salam "Selamat siang, Nadia" + tanggal.
   - **Fokus hari ini** (penanda `star4`, 3 baris tugas dengan alasan).
   - Kartu stat + ring.
   - **Jadwal hari ini**.
   - **Deadline minggu ini** dikelompokkan per hari.
   - Banner inline "Aktifkan pengingat deadline di perangkat ini" (bg `--selected`, tombol Aktifkan / Nanti).
   - Desktop memakai 2 kolom (2/3 untuk Fokus + Deadline, 1/3 untuk Stat + Jadwal).
3. **Tugas**:
   - Pencarian, filter segmented "Aktif · Terlambat · Selesai · Semua" dengan jumlah, dan urutan.
   - Daftar dikelompokkan: Terlambat, Hari ini, Besok, Minggu ini, Nanti.
   - Form tambah/ubah ditampilkan sebagai drawer (desktop) atau sheet (HP) berisi field: nama, mata kuliah (dengan chip saran dari mata kuliah yang sudah ada), tanggal + pukul (default 23.59), prioritas (segmented), status, catatan.
   - Detail tugas ditampilkan di drawer/sheet: stepper status Belum → Proses → Selesai, info pengingat, dan catatan read-only untuk tugas Admin.
4. **Kalender**:
   - Desktop: grid bulan (Sen…Min) dengan maksimal 2 label per hari (garis kiri berwarna: deadline `--accent`, kelas `--info`, agenda `--today`) dan "+N". Hari ini diberi outline `--accent`. Di kanan ada panel agenda hari terpilih.
   - HP: bulan ringkas dengan titik penanda, ditambah daftar agenda.
5. **Jadwal**:
   - Desktop: kolom per hari (Sen–Sab) dengan sumbu jam 07.00–18.00; blok kelas memakai tint warna kelas.
   - HP: chip hari + baris jadwal.
   - Form kelas dengan 6 swatch warna yang kalem: `#5A1C27, #3A5A78, #3F6B4A, #A86A12, #71645D, #8A4F6B`.
6. **Pengingat (notifikasi)**: dropdown 360px dari lonceng di desktop, halaman penuh di HP. Ada tombol "Tandai semua dibaca".
7. **Profil & Pengaturan**:
   - Header profil, lalu form.
   - Grup daftar ber-switch: Pengingat (H-1, 3 jam, ringkasan 07.00), Perangkat terdaftar, "Kirim notifikasi uji", Tampilan (Terang/Gelap/Ikuti sistem), Kalender (.ics), Akun (Ganti password, Keluar, Hapus akun di paling bawah, destruktif).
   - Kartu panduan iOS.
8. **Asisten / Informasi** (jika masih ada): sesuaikan ke komponen baru. Asisten berupa daftar tanya-jawab sederhana, bukan banner chatbot.
9. **Popup formulir responden** (jika fitur admin sudah ada):
   - Tampil sebagai modal 560px di desktop, sheet di HP.
   - Undangan "Bantu kami 2 menit?" + "5 pertanyaan · ±2 menit", kotak persetujuan, tombol "Isi sekarang" (aktif setelah dicentang) / "Nanti saja" / link "Jangan tampilkan lagi".
   - Pertanyaan ditampilkan satu per layar di HP dan sebagai scroll di desktop, dengan progress "Pertanyaan 2 dari 5", lalu layar terima kasih.
10. **Admin** (jika ada): tampilannya padat dan tenang.
    - Ringkasan berisi stat dan penugasan terbaru.
    - Tabel penugasan memakai bar progres bertumpuk Belum/Proses/Selesai.
    - Form "Kirim ke" memakai segmented, dengan baris pratinjau "Akan dikirim ke 32 mahasiswa di kelas IF-5A".
    - Detail penugasan ditampilkan sebagai tabel.
    - Editor formulir: kolom kiri berisi builder pertanyaan, kolom kanan pratinjau mobile (desktop).
    - **Hasil responden**:
      - Kartu stat.
      - Tab "Ringkasan | Per responden".
      - Bar horizontal per opsi diurutkan dari jumlah terbanyak.
      - Rata-rata skala "3,8 dari 5" beserta distribusinya.
      - Tabel responden dengan panel detail.
      - Grup tombol "Ekspor CSV" / "Ekspor CSV (anonim)".
    - Grafik cukup memakai div + CSS, tanpa library chart.
    - Di HP, tabel berubah menjadi kartu bertumpuk.

## 6. Task

| ID | Task | AC |
|---|---|---|
| RD-00 | Lihat semua gambar di `docs/design/`, audit frontend sekarang (file, halaman, komponen, CSS mati), tulis rencana pemetaan singkat di `docs/PROGRESS.md` bagian "Redesign" | Rencana tercatat |
| RD-01 | Font self-host (Inter variable + Plus Jakarta Sans 600/700, subset latin, `font-display: swap`, preload 2 file utama), `tokens.css`, `base.css`, `theme-init.js` (tanpa flash) | Teks memakai kedua font; ganti tema tanpa flash; font ≤ 160 KB |
| RD-02 | `sprite.svg` + helper `icon()`; ganti semua simbol unicode/emoji lama dengan ikon | Grep simbol lama (✦ ▤ ◷ ♙ ☾ ↗ dll.) di `public/` = 0, kecuali di dalam sprite |
| RD-03 | `components.css` + `public/js/ui/*`: tombol, isian, pilihan, pill, baris tugas, baris jadwal, notifikasi, stat/ring/bar, feedback, toast, menu, dialog, modal/drawer/sheet (focus trap, Esc), tabel, pagination | Buat halaman `public/dev/components.html` (hanya disajikan bila `DEV_ENDPOINTS=true`) yang menampilkan semua komponen dan state seperti gambar `02`/`03`, di tema terang & gelap |
| RD-04 | `layout.css`: sidebar, topbar, bottom bar, FAB, grid; navigasi admin bersyarat | Benar di 360, 390, 834, 1440; tidak ada scroll horizontal |
| RD-05 | Masuk/Daftar | Sesuai §5.2-1; semua state error dari API tampil per field |
| RD-06 | Beranda | Sesuai §5.2-2; akun baru menampilkan empty state, bukan angka 0 berderet |
| RD-07 | Tugas (daftar, grup, filter, form drawer/sheet, detail, hapus) | Semua fitur lama tetap jalan; tugas Admin read-only tampil benar |
| RD-08 | Kalender + Jadwal | Sesuai §5.2-4/5 |
| RD-09 | Pengingat + Profil & Pengaturan (+ kartu iOS, pilihan tema) | Sesuai §5.2-6/7; aktifkan push dan kirim uji tetap jalan |
| RD-10 | Asisten/Informasi (jika ada), popup formulir, dan seluruh layar Admin (jika ada) | Sesuai §5.2-8/9/10 |
| RD-11 | Bersih-bersih: hapus CSS/JS lama yang tidak dipakai, cek budget §1, jalankan audit Lighthouse (`npx lighthouse http://localhost:3000 --preset=desktop` dan mobile, atau Chrome DevTools jika tersedia), cek CSP console bersih, cek kontras kedua tema | Angka budget dan skor Lighthouse dicatat di `docs/PROGRESS.md`; yang belum memenuhi diperbaiki atau dicatat jujur |
| RD-12 | QA visual: ambil screenshot setiap layar di 390 dan 1440, tema terang dan gelap, dengan Playwright (`npx playwright` sebagai alat sementara, **bukan** dependency proyek, simpan di `docs/design/screens/`). Bandingkan dengan gambar desain, perbaiki selisih yang mencolok | Screenshot ada; `npm test` dan `scripts/smoke.sh` tetap lulus |

## 7. Definition of Done sprint
- Semua layar memakai komponen baru; tidak ada sisa gaya legacy.
- Budget dan skor di §1 tercapai, atau ditulis jujur jika belum.
- Test backend dan smoke tetap lulus.
- `docs/PROGRESS.md` berisi ringkasan, screenshot, dan daftar keterbatasan.
