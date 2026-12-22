# Keputusan Arsitektur (ADR ringkas)

Format: `## ADR-NNN Judul` → Konteks, Keputusan, Konsekuensi. Claude Code menambahkan ADR baru di bawah saat mengambil keputusan yang tidak tertulis di dokumen lain.

## ADR-001 Self-hosted, tanpa BaaS
- **Konteks:** Hosting di VPS sendiri dengan Docker. Supabase/Firebase menambah ketergantungan pihak ketiga dan bertentangan dengan semangat batasan proposal.
- **Keputusan:** PostgreSQL di container + backend Express sendiri.
- **Konsekuensi:** Auth, backup, dan migrasi dikelola sendiri (sudah ada di sprint plan).

## ADR-002 Cloudflare Tunnel sebagai satu-satunya ingress
- **Konteks:** Reverse proxy (Nginx/Caddy) biasanya dipakai untuk TLS, routing hostname, dan menyembunyikan port app. Cloudflare Tunnel sudah melakukan ketiganya di edge.
- **Keputusan:** Tidak ada Nginx/Caddy. `cloudflared` di compose meneruskan `campusflow.<domain>` ke `http://app:3000`. Port VPS 80/443 tidak dibuka.
- **Konsekuensi:** App harus `trust proxy` dan membaca IP dari `CF-Connecting-IP`. Kompresi dan cache statis ditangani Express + Cloudflare. Jika kelak butuh banyak app, cukup tambah public hostname di tunnel yang sama.

## ADR-003 Sesi cookie buatan sendiri, bukan JWT
- **Keputusan:** Token acak di cookie httpOnly, hash di tabel `sessions`.
- **Konsekuensi:** Logout dan "keluar dari semua perangkat" benar-benar mencabut akses; satu query DB per request (murah).

## ADR-004 Web Push standar untuk notifikasi
- **Konteks:** Proposal Bab 1.3 mengecualikan notifikasi via layanan pihak ketiga. Pengguna tetap membutuhkan pengingat ke perangkat.
- **Keputusan:** Web Push (VAPID) tanpa SDK/akun pihak ketiga. Push service bawaan browser hanya menjadi jalur pengiriman terenkripsi. Ditambah pusat notifikasi in-app sebagai cadangan.
- **Konsekuensi:** iOS hanya menerima push bila PWA di-install (16.4+). Kelompok disarankan merevisi kalimat batasan masalah (lihat PRD §6).

## ADR-005 Scheduler in-process
- **Keputusan:** `node-cron` di container `app`, idempoten via `dedupe_key` unik.
- **Konsekuensi:** App harus 1 replika. Jika di-scale, pindahkan scheduler ke service `worker` terpisah dengan `SCHEDULER_ENABLED=true` hanya di sana.

## ADR-006 Frontend vanilla tanpa build step
- **Keputusan:** Pertahankan HTML/CSS/JS legacy, dipecah ke ES modules.
- **Konsekuensi:** Desain legacy tetap utuh, image kecil, tidak ada toolchain frontend. Disiplin `esc()`/`textContent` wajib karena tidak ada auto-escaping framework.

## ADR-007 Asisten berbasis aturan
- **Keputusan:** Tidak memakai LLM/API eksternal. Intent matching atas data user sendiri.
- **Konsekuensi:** Jujur di UI ("berbasis aturan"); sesuai batasan privasi dan tanpa biaya API.

## ADR-008 Verifikasi email ditunda
- **Keputusan:** Registrasi tanpa verifikasi email pada rilis ini; ada rate limit dan flag `REGISTRATION_OPEN` untuk menutup pendaftaran.
- **Konsekuensi:** Lupa password belum bisa self-service; pemilik bisa reset manual via SQL/CLI (`npm run user:reset-password -- <email>` boleh ditambahkan di S5 jika waktu cukup).

## ADR-009 TypeScript dipin ke 6.0.x
- **Konteks:** `typescript@latest` saat instalasi adalah 7.x (compiler native), sedangkan `typescript-eslint` 8.x hanya mendukung `typescript >=4.8.4 <6.1.0`.
- **Keputusan:** Pakai `typescript ~6.0.3` agar lint bertipe tetap didukung.
- **Konsekuensi:** Naikkan ke TS 7 setelah typescript-eslint mendukungnya.

## ADR-010 Dev dependency tambahan: `@eslint/js`, `globals`
- **Konteks:** ESLint flat config butuh preset `@eslint/js` (recommended) dan definisi global browser/node/service worker untuk memeriksa `public/js` dan `public/sw.js`.
- **Keputusan:** Tambah keduanya sebagai devDependency (bagian ekosistem ESLint, tidak masuk image produksi).
- **Konsekuensi:** Tidak ada dampak runtime.

## ADR-011 Install script npm diblokir; modul native memakai prebuild
- **Konteks:** npm 11 tidak menjalankan install script (argon2, esbuild) kecuali di-approve. `argon2`, `sharp`, dan `esbuild` membawa binary prebuild untuk linux-x64 glibc sehingga tetap berfungsi.
- **Keputusan:** Tidak meng-approve install script; image Docker memakai `node:24-bookworm-slim` (glibc) agar prebuild cocok.
- **Konsekuensi:** Jika kelak memakai image Alpine/arm, perlu verifikasi ulang prebuild argon2.

## ADR-012 Verifikasi UI dengan Playwright di container (di luar repo)
- **Konteks:** Host tidak punya browser; acceptance criteria frontend (CSP tanpa pelanggaran, tanpa request domain lain, tampilan) perlu dicek di browser sungguhan.
- **Keputusan:** Pakai image resmi `mcr.microsoft.com/playwright` sebagai alat verifikasi sekali jalan (`--network host`). Bukan dependency proyek; script verifikasi tidak di-commit.
- **Konsekuensi:** Tidak menambah dependency di `package.json`. Uji manual yang butuh perangkat fisik (push di HP, install PWA di iOS) tetap dicatat sebagai manual.

## ADR-013 Rate limiter bisa dikonfigurasi per instance app
- **Konteks:** Test membuat banyak akun dari IP yang sama; limit registrasi 5/jam akan menggagalkan test lain.
- **Keputusan:** `createApp` menerima konfigurasi rate limit (default sesuai ARCHITECTURE §8). Helper test menaikkan limit registrasi kecuali pada test rate limit itu sendiri. Store memori (cukup untuk 1 replika, lihat ADR-005).
- **Konsekuensi:** Produksi selalu memakai nilai default.

## ADR-014 Limit registrasi dilonggarkan saat `DEV_ENDPOINTS=true`
- **Konteks:** `scripts/smoke.sh` membuat akun baru setiap kali dijalankan (lalu menghapusnya). Limit registrasi 5/jam per IP membuat smoke gagal bila dijalankan berulang di dev.
- **Keputusan:** Jika `DEV_ENDPOINTS=true` (hanya dev, default false), limit registrasi menjadi 200/jam per IP. Produksi tetap 5/jam.
- **Konsekuensi:** Di produksi, smoke test hanya bisa dijalankan ≤ 5 kali per jam dari IP yang sama.

## ADR-015 Definisi "Produktivitas mingguan" dan `nextDeadline`
- **Konteks:** PRD §3.8: "tugas selesai 7 hari terakhir dibanding tugas yang deadline-nya dalam 7 hari terakhir + selesai".
- **Keputusan:** `weekly.completed` = tugas `done` dengan `completed_at` ≥ now−7 hari. `weekly.total` = tugas dengan `due_at` di [now−7 hari, now] **atau** yang selesai dalam 7 hari terakhir (gabungan, tanpa dobel). `nextDeadline` = tugas belum selesai dengan `due_at` ≥ now paling awal (tugas terlambat dihitung terpisah di `overdue`).
- **Konsekuensi:** Akun baru / tanpa tugas dalam jendela itu menampilkan empty state, bukan 0/0 palsu.

## ADR-016 Filter `from`/`to` tugas
- **Keputusan:** Nilai `YYYY-MM-DD` ditafsirkan sebagai hari lokal timezone user (`to` inklusif sampai akhir hari). Nilai ISO datetime dipakai apa adanya. Parameter `id` yang bukan UUID → 404.

## ADR-017 Asisten berbasis aturan dan penamaan tanpa "AI"
- **Konteks:** PRD §3.6 mewajibkan asisten berbasis aturan (bukan LLM) dengan disclaimer jujur. Legacy memakai nama "CampusFlow AI" / "AI Assistant" / "AI Prototype".
- **Keputusan:** Brand menjadi "CampusFlow", menu "Asisten", label "Asisten berbasis aturan". Intent dideteksi dengan normalisasi (lowercase, hapus tanda baca/diakritik, frasa → token: "minggu/pekan ini", "hari ini/sekarang", "sudah lewat"; sinonim: pr/laporan→tugas, kuliah/kelas/matkul→jadwal, telat→terlambat, info/berita/beasiswa→pengumuman) lalu aturan berurutan: terlambat → jadwal (besok/hari ini) → tugas minggu ini → progres → deadline terdekat → pengumuman → besok → bantuan → sapaan → fallback bantuan. Respons berupa `{ text, items[] }` (title/detail/badge/link) tanpa HTML; frontend merender dengan `textContent`.
- **"Minggu ini"** = dari sekarang sampai akhir hari Minggu (minggu ISO Senin–Minggu) di timezone user.
- **Konsekuensi:** Data `information/data.json` dibuat di S3-06 karena intent pengumuman membutuhkannya; endpoint `/api/information` menyusul di S3-07.

## ADR-018 Subscription push: allowlist endpoint, batas perangkat, bentuk respons
- **Konteks:** `POST /api/push/subscriptions` menerima URL endpoint dari klien; server lalu mengirim request ke URL itu (risiko SSRF ke jaringan internal). API.md menulis respons list sebagai array.
- **Keputusan:** Endpoint wajib `https` tanpa port khusus dengan host (atau subdomain) dari push service browser yang dikenal: `fcm.googleapis.com`, `push.services.mozilla.com`, `notify.windows.com`, `push.apple.com`. Maksimal 10 perangkat per user (yang paling lama dihapus). Daftar dibungkus `{ subscriptions: [...] }` agar konsisten dengan endpoint list lain (`{ tasks }`, `{ schedule }`, `{ agendas }`); endpoint tidak pernah dikembalikan ke klien. `POST /api/push/test` juga mencatat notifikasi `kind = 'test'`.
- **Konsekuensi:** Browser dengan push service lain (jarang) mendapat 400 "Endpoint push tidak didukung"; cukup menambah suffix di `PUSH_HOST_SUFFIXES`.

## ADR-019 Detail scheduler notifikasi
- **Konteks:** ARCHITECTURE §5 menetapkan jendela, dedupe, dan jadwal job; beberapa detail belum ditentukan.
- **Keputusan:**
  - Jendela memakai batas `(now+3h, now+24h]` untuk 24h dan `(now, now+3h]` untuk 3h (tepat 24 jam/3 jam sebelum deadline sudah masuk jendela). `dedupe_key` memakai epoch detik `due_at`.
  - Notifikasi in-app tetap dibuat walau user belum punya perangkat push (`push_sent_count = 0`), agar lonceng tetap berguna.
  - Digest 07:00 WIB untuk semua user (cron memakai `Asia/Jakarta`); "hari ini/besok" dihitung dengan timezone user. Isi: 3 judul pertama + "+n lainnya".
  - Job pembersihan 03:00 WIB juga menghapus notifikasi berumur > 90 hari (data minimum, PRD §4 Privasi).
  - Pengiriman push dari job dibatasi 5 paralel; kegagalan satu user tidak menghentikan job. Job memakai `noOverlap` node-cron.
- **Konsekuensi:** User di luar WIB menerima digest pukul 07:00 WIB (dicatat; cukup untuk target pengguna).

## ADR-020 Feed .ics: token di-hash, URL hanya ditampilkan sekali
- **Konteks:** API.md: `POST /api/calendar/feed-token` → `{ url }`, `GET /cal/:token.ics` publik. Kolom `users.ics_token varchar(64)`.
- **Keputusan:** Token = 32 byte acak (base64url, 43 karakter); yang disimpan di `ics_token` adalah SHA-256 hex-nya (pola yang sama dengan sesi), sehingga kebocoran DB tidak membuka feed. Konsekuensinya URL hanya bisa ditampilkan saat dibuat/rotasi; UI menjelaskan ini dan menyediakan "Buat ulang URL". Isi ekspor: tugas belum selesai dengan deadline 30 hari ke belakang s.d. ~6 bulan ke depan (blok 30 menit berakhir tepat di deadline, `TRANSP:TRANSPARENT`) + agenda hari ini s.d. 6 bulan (berjam → 1 jam, tanpa jam → seharian). Jadwal kuliah mingguan tidak diekspor (tidak diminta API.md). Feed memakai rate limiter API per IP dan `X-Robots-Tag: noindex`.
- **Konsekuensi:** Tidak ada endpoint untuk melihat ulang URL lama.

## ADR-021 Prettier tidak memformat `public/index.html`
- **Konteks:** `prettier --check .` (S5-07) menandai file non-TS. CSS/YAML/manifest/`offline.html` diformat ulang tanpa perubahan perilaku (diverifikasi ulang dengan seluruh skrip Playwright).
- **Keputusan:** `public/index.html` dimasukkan ke `.prettierignore`. Markup diturunkan dari `legacy/` dan whitespace antar elemen inline (mis. `Campus<b>Flow</b>`, label + ikon) memengaruhi tampilan; reformat HTML berisiko mengubah tampilan tanpa manfaat fungsional.
- **Konsekuensi:** file itu dirapikan manual; semua file lain lulus `prettier --check`.


## ADR-022 Sprint Admin: kolom kelas di user dan lingkungan dev terpisah dari produksi
- **Konteks:** SPRINT_ADMIN §2 meminta `users.class_group` kecuali repo sudah punya kolom setara. Repo hanya punya `class_schedules.class_name` (kelas per jadwal kuliah, bisa berbeda per mata kuliah), bukan kelas mahasiswa. Selain itu folder repo ini sekarang juga dipakai sebagai deployment produksi (`compose.yaml` + tunnel, project `campusflow`).
- **Keputusan:** Tambah `users.class_group varchar(30)` (uppercase + trim), `users.role` (`user_role`), `users.is_active`. Pengembangan/test memakai stack terpisah `docker compose -p campusflow-dev -f compose.yaml -f compose.dev.yaml` dengan override image `campusflow-app:dev` (file override di luar repo), sehingga volume, container, dan tag image produksi tidak tersentuh. Migrasi `0001_admin_assignments_surveys` diuji pada salinan DB lama (51 user, 45 tugas): data utuh, semua user menjadi `student` aktif.
- **Konsekuensi:** Kelas di profil terpisah dari kolom "Kelas" pada jadwal kuliah. Deploy versi baru ke produksi dilakukan pemilik (`docker compose up -d --build`).

## ADR-023 Penugasan admin: fan-out, dependency `csv-stringify`, push di latar belakang
- **Konteks:** SPRINT_ADMIN §4/§5. Penugasan disalin menjadi baris `tasks` biasa per mahasiswa agar daftar tugas, kalender, pengingat H-1/3 jam, dan ekspor .ics bekerja tanpa perubahan.
- **Keputusan:** Fan-out = satu transaksi `INSERT INTO tasks … SELECT … FROM users u WHERE u.role='student' AND u.is_active AND <target> ON CONFLICT (assignment_id, user_id) DO NOTHING RETURNING …`, lalu notifikasi `assignment_new` (dedupe `assignment_new:{task_id}`). Push dikirim **setelah commit** dan **tidak ditunggu** oleh respons API (kirim ke ratusan perangkat bisa lama); kegagalan hanya dicatat. Pencocokan prodi tidak peka huruf besar & spasi tepi; kelas disimpan uppercase sehingga cocok persis. `syncAssignmentsForUser` dipanggil setelah registrasi, setelah kelas/prodi di profil berubah, dan saat admin mengaktifkan kembali / menurunkan admin menjadi student; kegagalannya dicatat tanpa menggagalkan permintaan (data user sudah tersimpan). Hapus penugasan juga menghapus notifikasi tugas turunannya. Dependency baru **`csv-stringify`** (diminta §5) untuk CSV RFC 4180; helper bersama `src/lib/csv.ts` menambah BOM dan awalan `'` untuk nilai berawalan `= + - @ tab CR`.
- **Konsekuensi:** Target `users` disimpan di `assignment_targets` dan tidak diperluas ke mahasiswa baru. Edit penugasan menimpa judul/matkul/deskripsi/deadline/prioritas di semua tugas turunan; status tiap mahasiswa tetap.

## ADR-024 Formulir responden: modul `surveys`, aturan prompt, dan kunci pertanyaan
- **Konteks:** SPRINT_ADMIN §1/§3/§4. Beberapa detail belum ditentukan dokumen.
- **Keputusan:**
  - Modul `src/modules/surveys` dengan dua router: `surveyRouter()` (`/api/survey/*`, `requireAuth`) dan `surveysAdminRouter()` (dipasang setelah `adminGuard`). `escapeLike` dipindah ke `src/lib/sql.ts` (dipakai tasks, admin, surveys).
  - Skala tetap 1–5 (sesuai §2 `scaleMin?: 1, scaleMax?: 5`); label ujung opsional. ID pertanyaan boleh dikirim editor; jika kosong dibuat server (`q_xxxxxxxx`). Opsi pilihan unik (tidak peka huruf besar).
  - `GET /api/survey/active` mengembalikan `{ survey: null, prompt: null }` bila tidak ada formulir aktif. `prompt` ditambah `canRespond` (mahasiswa yang belum mengisi; dipakai tautan Profil walau popup tidak eligible karena snooze/dismiss).
  - Admin tidak pernah eligible dan `POST /survey/:id/prompt|responses` untuk admin → 403 `FORBIDDEN`. Formulir yang tidak aktif → 404.
  - Aksi `shown` saat status `dismissed` tidak membatalkan "Jangan tampilkan lagi" (mis. dibuka ulang dari Profil). `snooze` = 24 jam sejak aksi; penghitung 60 detik di-reset di klien.
  - Jawaban dibersihkan sebelum disimpan: kunci tak dikenal dibuang, teks di-trim, pilihan ganda diurutkan sesuai urutan opsi, skala berupa angka (string angka diterima).
  - PATCH `questions` yang **identik** (dibandingkan tanpa memperhatikan urutan kunci, karena jsonb mengurutkan ulang kunci) tetap diterima walau terkunci, agar editor bisa menyimpan judul/deskripsi sekaligus. Perubahan nyata → 409 `SURVEY_LOCKED`.
  - DELETE formulir berisi jawaban tanpa `?confirm=true` → 409 `CONFIRM_REQUIRED`. Menghapus satu jawaban juga menghapus baris `survey_prompts` user itu sehingga ia bisa mengisi lagi (kasus data uji).
  - Mengaktifkan formulir tanpa pertanyaan → 400. Aktivasi memakai advisory lock + dua UPDATE dalam satu transaksi (indeks unik parsial `surveys_single_active` tetap menjadi pengaman terakhir).
  - Persentase opsi dihitung terhadap jumlah responden yang menjawab pertanyaan itu (pilihan ganda bisa > 100% total). "Tampil" = user dengan `shown_count > 0`, minimal sama dengan jumlah yang mengisi.
  - Popup (`public/js/survey-prompt.js`): menutup popup lewat ×/Esc/latar tanpa memilih diperlakukan sebagai **Nanti saja** (snooze), agar popup tidak langsung muncul lagi karena penghitung sudah melewati jeda. Dari Profil, formulir langsung dibuka di langkah isian (teks persetujuan tetap tampil di atas). Status dicek ulang saat tab kembali terlihat bila pengecekan terakhir > 10 menit (snooze 24 jam habis / formulir baru diaktifkan). Durasi mengisi dihitung dari klik "Isi sekarang" (atau dibuka dari Profil) sampai kirim. Pratinjau admin memakai renderer yang sama (`public/js/survey-form.js`).
- **Konsekuensi:** Ringkasan dihitung di aplikasi dari semua jawaban formulir (cukup untuk skala kelas/angkatan; perlu agregasi SQL jika jawaban puluhan ribu).

## ADR-025 Sprint Redesign: lingkungan kerja, font, CSS ringkas, tema
- **Konteks:** `docs/REDESIGN.md` mengganti seluruh tampilan (frontend saja) dengan budget CSS ≤ 35 KB tanpa minify dan font ≤ 160 KB. Folder repo ini juga deployment produksi.
- **Keputusan:**
  - Sprint dikerjakan di branch `redesign` (commit per task RD-xx) karena commit antara menghasilkan UI setengah jadi; `main` tetap bisa di-deploy. Pemilik me-merge setelah review.
  - Font: Inter variable (sumbu `wght`, subset latin, 48 KB, dari `@fontsource-variable/inter` 5.3.1, OFL) + Plus Jakarta Sans 600/700 (24 KB). DM Sans dan PJS 800 dihapus. Total 72 KB. Dua file dipreload (Inter, PJS 700).
  - CSS ditulis ringkas (satu aturan per baris) dan `public/css/` dikecualikan dari Prettier, karena format Prettier menambah ±35% ukuran yang dihitung oleh budget.
  - Tema: `cf_theme` = `light|dark|system` di `localStorage`, diterapkan oleh `public/js/theme-init.js` (skrip klasik sinkron di `<head>`, bukan modul) ke `<html data-theme>`, sekaligus memperbarui `meta theme-color`. Nilai lama `cf_dark=true` dibaca sebagai `dark`. Halaman memanggil `window.cfTheme.set()`.
- **Konsekuensi:** Gaya CSS tidak diperiksa Prettier; konsistensi dijaga oleh konvensi token + komponen.

## ADR-026 Sprint Redesign: kontras, pemuatan modul, ikon
- **Konteks:** Audit RD-11 (axe, Lighthouse, budget) menemukan kombinasi token §2 yang di bawah AA untuk teks kecil dan skor Performance mobile 54–77.
- **Keputusan:**
  - Nilai token §2 tidak diubah. Teks kecil memakai `--meta-strong`, bukan `--meta`; teks pill "hari ini" digelapkan dengan `color-mix`; sel kalender di luar bulan/selesai tidak lagi memakai `opacity`.
  - Modul admin (`pages/admin/main.js`) dan `survey-form.js` dimuat dengan `import()` saat dibutuhkan. Modul statis diberi `<link rel="modulepreload">` di `index.html`; daftar ini dijaga oleh `tests/pwa.test.ts`. Pendaftaran service worker ditunda 3 detik setelah `load` agar precache tidak bersaing dengan render pertama.
  - Ikon PWA dan warna manifest mengikuti palet baru (burgundy polos, tanpa gradient). Aplikasi yang sudah terpasang memperbarui ikonnya sesuai jadwal browser masing-masing.
  - `linear-gradient` yang tersisa hanya teknis: shimmer skeleton dan garis jam di grid jadwal.
- **Konsekuensi:** Modul statis baru perlu ditambahkan ke daftar modulepreload secara manual; jika terlewat aplikasi tetap jalan, hanya sedikit lebih lambat.

## ADR-027 Lupa password dan layar masuk baru
- **Konteks:** Pemilik meminta opsi lupa password serta layar masuk/daftar yang lebih hidup. Belum ada SMTP di produksi.
- **Keputusan:**
  - Satu mekanisme: token acak 256 bit, sekali pakai, hanya hash SHA-256 yang disimpan (`password_resets`). Token ada di fragment URL (`/#reset?token=…`) sehingga tidak terkirim ke server/log. Memakainya menghapus semua sesi dan tautan lain milik user.
  - Dua cara penyampaian: email (berlaku 1 jam) bila `EMAIL_ENABLED=true`, atau tautan buatan admin dari Admin > Pengguna (24 jam). Admin yang terkunci memakai CLI `reset-link`.
  - `/auth/forgot` selalu menjawab sama dan tidak menunggu email, agar tidak membocorkan akun yang terdaftar. Batas: 10 permintaan/jam per IP, 3/jam per akun.
  - Dependency baru `nodemailer` (sudah direncanakan di Backlog SPRINT_PLAN); SMTP sendiri terlalu rawan ditulis manual.
  - Layar masuk: jam orbit (`public/js/ui/orbit.js`) menggantikan garis orbit statis REDESIGN §5.2-1, dan kartu form dihapus. Semua isinya waktu sebenarnya, bukan data contoh. `prefers-reduced-motion` mematikan geraknya.
- **Konsekuensi:** Admin secara teknis bisa mengambil alih akun mahasiswa lewat tautan reset; pembuatannya dicatat di log (`actorId`, `userId`) dan mahasiswa akan ter-logout. Total CSS kini 37,3 KB, melewati budget 35 KB di REDESIGN §1 sekitar 1,4 KB.

## ADR-028 Aset berversi (`/v-<hash>/`) karena cache Cloudflare
- **Konteks:** Cloudflare mengganti `no-cache` pada `.js`/`.css` menjadi `max-age=14400`. Setelah deploy, browser memakai HTML baru dengan JS/CSS lama; tombol "Lupa password?" tampil tetapi tidak bereaksi.
- **Keputusan:** Server menulis ulang tautan aset di `index.html` ke `/v-<hash isi public>/…` (`src/lib/assets.ts`) dan melayani prefix itu dengan `immutable`. Import relatif antar-modul mewarisi prefix, jadi tetap tanpa build step. Hash lama dijawab dengan berkas terbaru dan `no-store`. Service worker menyimpan aset dengan path tanpa prefix.
- **Konsekuensi:** Tidak perlu purge Cloudflare setelah deploy. Import antar-modul JS harus tetap relatif, bukan `/js/...`.

## ADR-029 Peran kelas menggantikan admin
- **Konteks:** SPRINT_KELAS memindahkan pengelolaan dari satu admin ke kosma tiap kelas. Data penugasan admin sudah ada di produksi.
- **Keputusan:**
  - Hak melekat pada `class_members` dan `course_pjs`, bukan `users.role`. `admin` kini hanya peneliti (formulir). Kelola pengguna, penugasan admin, tautan reset buatan admin, dan CLI `reset-link` dihapus (mengganti sebagian ADR-023 dan ADR-027).
  - Migrasi `0003_kelas` menghapus baris penugasan admin; salinannya tetap sebagai tugas pribadi. Tabel `assignment_targets` dan nilai enum lama dibiarkan agar migrasi tidak lebih destruktif dari yang perlu.
  - Kosma tidak bisa keluar tanpa memindahkan peran. Menghapus akun kosma → 409 bila ada anggota aktif lain, selain itu kelasnya ikut terhapus.
  - Batas `CLASS_*` menghitung permintaan yang masih menunggu. Gabung, setujui, keluar, dan pindah kosma mengunci baris kelas agar batas dan "selalu satu kosma" tetap benar saat bersamaan.
- **Konsekuensi:** Tidak ada admin yang bisa menolong user lupa password bila SMTP mati; langkah darurat lewat SQL ada di DEPLOYMENT. Kosma yang hilang kontak juga hanya bisa diganti lewat DB.

## ADR-030 Isi kelas: posting, penugasan, jadwal, kehadiran
- **Keputusan:**
  - Fan-out ADR-023 dipakai ulang dengan target anggota aktif. `assignments.post_id` tanpa FK karena `course_posts.assignment_id` sudah menunjuk balik.
  - Jadwal kelas digabung saat dibaca, tidak disalin ke `class_schedules`.
  - Progres penugasan untuk PJ hanya berupa jumlah; status per nama tidak tersedia di API.
  - Kehadiran dosen: satu laporan per pertemuan. Koreksi PJ menghapus konfirmasi lama dan hanya memberi notifikasi bila statusnya berubah.
  - Info tidak boleh punya deadline. Ganti nama mata kuliah disalin ke tugas turunannya. Maksimal 40 mata kuliah per kelas. Penulis posting ikut mendapat notifikasi.
  - Endpoint tambahan di luar spesifikasi: `GET /api/classes/overview`, supaya Beranda cukup satu permintaan. Notifikasi penugasan membuka tugasnya, notifikasi info membuka postingnya.
  - Tautan ajakan memakai domain sendiri. `/j/:code` melewati skrip boot dan mengalihkan lewat meta refresh, sehingga CSP tetap ketat.
- **Konsekuensi:** Anggota yang keluar kehilangan tugas kelasnya beserta statusnya, juga bila ia bergabung lagi.

## ADR-031 Login Google tanpa skrip pihak ketiga
- **Konteks:** CLAUDE.md melarang layanan auth pihak ketiga; pemilik memintanya secara eksplisit di sprint ini.
- **Keputusan:** Dependency `google-auth-library`, redirect penuh, sesi tetap buatan sendiri. Cookie `cf_oauth` ditandatangani dengan `GOOGLE_CLIENT_SECRET` supaya tidak perlu rahasia baru. Bila email akun lama belum terbukti, selain password dan sesi, juga dicabut tautan reset, perangkat push, dan feed kalender. Stub login hanya aktif bila `DEV_ENDPOINTS=true` **dan** origin-nya localhost.
- **Konsekuensi:** Pemilik akun lama yang masuk dengan Google perlu membuat password baru bila masih ingin login dengan password.

## ADR-032 Asisten AI: kuota, biaya, privasi
- **Keputusan:**
  - Dependency `@anthropic-ai/sdk`. Model dari env; tanpa fallback model di sisi server.
  - Token berpikir ikut dihitung ke `max_tokens` (1500/3000), jadi jawaban panjang bisa terpotong; UI menawarkan "lanjutkan".
  - Gagal total: poin kembali dan pertanyaannya dibuang. Klien memutus di tengah: poin tetap terpakai dan biaya dicatat dengan taksiran.
  - Putusnya klien dideteksi lewat `res.on('close')`; pada Node sekarang `close` di `req` sudah terpicu setelah body dibaca.
  - Nama, NIM, dan email user disamarkan di semua pesan keluar, termasuk yang ia ketik sendiri dan riwayat. Ini lebih ketat dari spesifikasi.
  - Markdown jawaban dirender lewat DOM; tautan tetap teks biasa agar tautan karangan tidak bisa diklik.
  - Tiruan AI untuk dev berupa klien tiruan di belakang `/api/ai/chat`, bukan endpoint `/api/dev/ai-stub`, sehingga jalur yang diuji sama dengan produksi.
- **Konsekuensi:** Nama orang lain yang diketik user tetap terkirim. Anggaran diperiksa sebelum tiap permintaan, jadi bisa terlampaui sebesar biaya permintaan yang sedang berjalan.

## ADR-033 Pemeriksaan impor frontend
- **Konteks:** Tanpa build step, satu impor bernama yang salah mematikan halaman Kelas dari KLS-12 sampai KLS-16 tanpa ada tes yang merah.
- **Keputusan:** `tests/frontend-imports.test.ts` membaca sumber dan mencocokkan impor dengan ekspor. Galat pemuatan modul dicatat dengan `console.error`.
- **Konsekuensi:** Galat di dalam fungsi halaman tetap hanya tertangkap oleh uji browser, yang tidak termasuk `npm test`.

## ADR-034 Penyedia AI per mode
- **Konteks:** `docs/PATCH_AI_PROVIDER.md`: mode Cepat dan Teliti bisa memakai penyedia berbeda tanpa mengubah kode.
- **Keputusan:**
  - `src/modules/ai/providers/` dengan satu kontrak `ChatProvider`. Kegagalan dinormalkan menjadi `ProviderError` (`busy`, `network`, `aborted`, `other`) supaya `service.ts` tidak mengenal SDK mana pun.
  - `AI_*_FREE` diabaikan untuk Anthropic, agar salah isi tidak mematikan pencatatan biaya.
  - Model berbayar yang tidak ada di daftar harga dihitung US$5/US$25 per juta token. Pagar anggaran hanya untuk penyedia berbayar.
  - Jatah aplikasi dihitung per alamat dan model. Permintaan yang gagal tetap dihitung.
  - Pengalihan hanya untuk 429/5xx sebelum ada teks yang tampil, dan untuk jatah gratis yang habis. Batas panjang tetap milik mode Cepat; biayanya dicatat sebagai Teliti.
  - Isian penyedia yang belum lengkap menyembunyikan mode dan menulis peringatan di log, bukan menggagalkan start. Alamat yang bukan https menggagalkan start.
  - Jawaban kosong tanpa galat dianggap gagal dan poinnya kembali.
- **Konsekuensi:** Bentuk `meta.ai` berubah dari boolean menjadi `{ fast, deep }`.

## ADR-035 Lampiran dokumen tugas, ekstraksi teks, dan panduan pengerjaan AI
- **Konteks:** `docs/REVISI.md`: PJ dan pengguna mandiri perlu melampirkan dokumen tugas (PDF, DOCX, teks) agar AI memahami tugas tanpa dijelaskan ulang dan bisa menyusun panduan pengerjaan terstruktur.
- **Keputusan:**
  - **Penyimpanan di database (`bytea`)**: tabel `task_attachments` dan `task_guides` (migrasi `0005_task_attachments`). Container `app` tetap `read_only` tanpa volume tambahan, dan berkas otomatis ikut `backup.sh` dan `restore.sh`.
  - **Unggah mentah (`application/octet-stream`) + header `X-File-Name`**: tanpa pustaka `multipart` baru; `originCheck` mengizinkan `application/octet-stream` khusus rute berakhiran `/attachments` dengan pemeriksaan `Origin` tetap berlaku.
  - **Rute penugasan kelas** di bawah `/api/classes/:id/courses/:courseId/posts/:postId/{attachments,guide}` (konsisten dengan struktur posting kelas), dan tugas mandiri di `/api/tasks/:id/{attachments,guide}`. Anggota kelas membaca lampiran/panduan lewat `/api/tasks/:id/{attachments,guide}` tanpa salinan per orang.
  - **Dependency baru**: `unpdf` (MIT, berbasis pdf.js tanpa binary native atau akses jaringan) untuk PDF, dan `fflate` (MIT, ringan) untuk membuka `word/document.xml` pada DOCX. Jenis berkas dideteksi dari magic bytes, bukan ekstensi/header klien.
  - **Ekstraksi sekali saat unggah**: teks dibersihkan dari email dan nomor telepon (maks 30.000 karakter) dan disimpan di `extracted_text`. PDF hasil scan atau pendek (<20 karakter) ditandai `empty`.
  - **Panduan pengerjaan**: dibuat AI (2 poin kuota) lalu dikembalikan sebagai draf untuk ditinjau sebelum disimpan. Untuk penugasan kelas, hanya panduan berstatus `published` yang terlihat anggota dan masuk konteks AI; untuk tugas mandiri langsung `published`.
  - **Keamanan konteks**: `<dokumen_tugas>` dan `<panduan_tugas>` diperlakukan sebagai data di `prompt.ts`, tag penutup dibersihkan di `cleanContext`, dan identitas user disamarkan di `redactIdentity`.
- **Konsekuensi:** Ukuran dump database tumbuh seiring unggahan (dibatasi `ATTACH_MAX_MB`, `ATTACH_MAX_PER_TASK`, `ATTACH_MAX_MB_PER_USER`). Dokumen hasil scan/gambar belum terbaca sampai ada OCR atau model visi. Nama orang lain di dalam dokumen PJ tetap terkirim ke penyedia AI (dicatat di `/privasi`).

## ADR-036 Sprint Kelas v2: Wakosma, Profil/WA, Materi, Semester, Silabus, Presensi, dan Logo
- **Konteks:** Permintaan Sprint Kelas v2 menambahkan peran `wakosma`, avatar/WhatsApp profil, mode Online/Offline + link Google Meet, arsip materi per pertemuan, periode semester & checkpoint, info UTS/UAS/Quiz + silabus PDF + bobot nilai, presensi & pengajuan izin/sakit dengan bukti surat, serta logo kelas & aplikasi.
- **Keputusan:**
  - **Penyimpanan biner di PostgreSQL (`bytea`)**: mengikuti ADR-035 agar container `app` tetap `read_only` tanpa volume baru dan seluruh berkas (avatar, logo kelas, silabus PDF, materi, bukti surat izin) otomatis ikut `backup.sh` dan `restore.sh`. Jenis berkas selalu divalidasi lewat magic bytes (JPEG/PNG/WebP untuk gambar; PDF/DOCX/teks/gambar untuk materi; PDF untuk silabus; PDF/JPEG/PNG untuk bukti izin).
  - **Hierarki peran kelas**: `kosma` (pemilik penuh: hapus kelas, transfer kosma, angkat/copot wakosma) > `wakosma` (mendampingi operasional kelas: kelola mata kuliah, jadwal, semester/checkpoint, anggota pending, logo kelas, PJ, dan seluruh konten mata kuliah) > `pj` (mengelola mata kuliah yang ditugaskan: posting, mode/GMeet, materi, ujian, silabus, bobot, presensi & verifikasi izin) > `member`. Guard terpusat di `src/modules/classes/access.ts` (`requireClassAdmin`, `requireKosma`, `requireCourseManager`).
  - **Privasi AI**: nomor WhatsApp user tidak pernah masuk konteks AI dan ikut disamarkan di `redactIdentity`.
  - **Logo utama aplikasi**: `scripts/gen-icons.mjs` dan `public/index.html` disiapkan memakai `public/icons/logo-buatan.jpeg` bila file tersebut tersedia di server, dengan fallback ke `icon.svg`.
- **Konsekuensi:** Semua unggahan dibatasi ukuran ketat (avatar & logo kelas maks 2 MB; bukti izin & materi maks 5 MB; silabus PDF maks 10 MB) agar ukuran database tetap terkendali.



## ADR-037 Aturan kuota absen dan rekap izin (audit A-05, A-06)
- **Konteks:** Audit 22 Des 2026: rekap menghitung izin yang belum disetujui sebagai "Izin", izin yang ditolak menjadi Alpha tetapi tidak memotong kuota, dan mahasiswa bisa menimpa presensi yang sudah dipastikan PJ (termasuk `hadir`), sehingga surat dari izin yang disetujui ikut terhapus.
- **Keputusan:**
  - Satu fungsi `tally()` di `src/modules/classes/academics.ts` untuk rekap pribadi dan roster. `izin`/`sakit` baru dihitung setelah disetujui; pengajuan yang menunggu punya angka sendiri (`pending`).
  - **Semua ketidakhadiran memotong kuota**: izin/sakit yang disetujui, yang masih menunggu, yang ditolak (menjadi `alpha`), dan alpha dari PJ. Hanya `hadir` yang tidak.
  - Mahasiswa hanya boleh mengajukan untuk pertemuan tanpa catatan, pengajuan yang masih menunggu, atau yang tercatat `alpha` (termasuk pengajuan yang ditolak). Selain itu `409 LEAVE_LOCKED`; perubahan lewat PJ. Keputusan izin hanya bisa diambil sekali (`409 LEAVE_LOCKED` dari halaman yang basi).
- **Konsekuensi:** Bila kampus tidak menghitung izin/sakit yang disetujui sebagai jatah absen, ubah `used` di `tally()`. Keputusan ini milik pemilik/kampus; belum dikonfirmasi.

## ADR-038 Batas total berkas per kelas (audit A-10)
- **Konteks:** Materi (maks 120 × 5 MB per mata kuliah) dan silabus disimpan sebagai `bytea` (ADR-035/036). Tanpa batas per kelas, satu kelas bisa membuat disk dan setiap cadangan membengkak.
- **Keputusan:** `CLASS_STORAGE_MAX_MB` (bawaan 300, rentang 10–10.000) membatasi jumlah `size_bytes` materi + `octet_length(syllabus_content)` semua mata kuliah satu kelas. Dicek sebelum unggah materi berkas dan silabus; tautan tidak dihitung. Melewati batas → `409 CLASS_STORAGE`. Berkas lama tidak dihapus.
- **Konsekuensi:** Pemeriksaan tanpa kunci, jadi dua unggahan bersamaan bisa sedikit melewati batas; dapat diterima untuk batas lunak. Saat dipasang (22 Des 2026) total berkas semua kelas di produksi 0 MB.

## ADR-039 Tanggal checkpoint pertemuan (`classes.current_meeting_on`, AR-03)
- **Konteks:** `predictCourseMeetings` selalu menghitung dari hari ini memakai `currentMeeting`. Bila kosma lupa menekan "+1 Pertemuan", pertemuan berikutnya selalu P(checkpoint+1) dan prediksi akhir semester terus mundur.
- **Keputusan:**
  - Migrasi `0008`: kolom `classes.current_meeting_on date null`, hanya tambahan; baris lama tidak diisi.
  - `createClass` dan `updateClass` (setiap kali `currentMeeting` dikirim) mengisi tanggal hari ini dalam WIB.
  - Prediksi memakai checkpoint efektif per mata kuliah = `currentMeeting` + jumlah hari pertemuan mata kuliah itu sesudah `current_meeting_on` sampai kemarin. Libur tidak dihitung; pengganti dan ujian dihitung; dibatasi `totalMeetings` dan `semesterEndDate`.
  - `null` = perilaku lama. Kelas lama berubah setelah kosma menyetel checkpoint sekali.
- **Konsekuensi:** Kartu "Progres semester" dan tombol "+1/-1" tetap menampilkan `currentMeeting` yang tersimpan, bukan checkpoint efektif. Kosma yang menekan "+1" dari angka lama justru menyetel ulang hitungan ke angka itu. Menampilkan checkpoint efektif di kartu itu belum dikerjakan (di luar AUDIT_REPO).
