# Sprint Admin — Penugasan & Formulir Responden

> Simpan file ini di `docs/SPRINT_ADMIN.md` pada repo CampusFlow yang **sudah jadi** (Sprint 0–5 selesai). Sprint ini menambah fitur baru di atas kode yang ada. Jangan mengulang atau mengubah sprint sebelumnya kecuali yang diminta di sini.

## Prompt untuk Claude Code

```
Baca CLAUDE.md, docs/PROGRESS.md, lalu docs/SPRINT_ADMIN.md. Kerjakan semua task di SPRINT_ADMIN.md (ADM-00 sampai ADM-12) secara berurutan dan otonom dengan aturan yang sama di CLAUDE.md: satu task satu commit, verifikasi acceptance criteria, centang di docs/PROGRESS.md, jalankan npm test + smoke di akhir. Sesuaikan nama file, modul, dan pola dengan kode yang SUDAH ADA di repo; jangan membuat struktur paralel. Jangan berhenti minta konfirmasi.
```

## 0. Aturan sprint ini

- **Ikuti kode yang ada.** Sebelum mulai, baca struktur `src/`, `public/js/`, schema Drizzle, helper test, dan pola error/validasi yang sudah dipakai. Jika dokumen ini berbeda dengan pola repo (nama tabel, nama fungsi, folder), ikuti repo dan catat di `docs/DECISIONS.md`.
- **Jangan merusak fitur lama.** Semua test lama harus tetap lulus. Migrasi harus jalan di DB yang sudah berisi data.
- **Formulir hanya mode internal.** Tidak ada embed atau link Google Forms/eksternal. Jawaban disimpan di database sendiri.
- **Privasi:** admin **tidak boleh** membaca tugas pribadi mahasiswa. Admin hanya melihat tugas yang berasal dari penugasannya dan jawaban formulir.
- Otorisasi admin dicek di server (`requireAdmin`), bukan hanya disembunyikan di UI.
- Teks UI Bahasa Indonesia; tidak ada `innerHTML` dengan data user tanpa `esc()`; patuhi CSP yang sudah ada (tanpa inline script/style).

## 1. Ringkasan fitur

### Peran
- `student` (default) dan `admin`. Tidak ada registrasi langsung sebagai admin.
- Admin ditetapkan lewat env `ADMIN_EMAILS` (dipisah koma; diterapkan saat app start dan saat email itu mendaftar) atau CLI `npm run user:role -- <email> admin|student`.
- Admin tetap bisa memakai aplikasi seperti mahasiswa, ditambah menu **Admin**.

### Penugasan (admin menambahkan tugas ke mahasiswa)
- Admin membuat tugas (judul, mata kuliah, deskripsi, deadline tanggal+jam, prioritas) untuk target: **semua mahasiswa**, **satu kelas** (mis. IF-5A), **satu program studi**, atau **mahasiswa terpilih**.
- Setiap mahasiswa target mendapat salinan di daftar tugasnya, berlabel **"Dari Admin · {nama admin}"**. Mahasiswa hanya bisa **mengubah status**; tidak bisa edit konten atau hapus.
- Mahasiswa yang mendaftar atau mengubah kelas/prodi **setelah** penugasan dibuat ikut menerima penugasan yang cocok dan deadline-nya belum lewat.
- Notifikasi "Tugas baru dari Admin: {judul}" (in-app + push). Pengingat H-1 dan 3 jam berlaku otomatis karena tugasnya baris `tasks` biasa.
- Admin melihat rekap per penugasan (belum/proses/selesai, % selesai, daftar mahasiswa + status + waktu selesai) dan bisa ekspor CSV.

### Formulir responden (internal)
- Admin menyusun formulir di dashboard admin: judul, deskripsi, teks persetujuan, jeda popup (default **60 detik**), dan pertanyaan.
- Tipe pertanyaan: **pilihan tunggal**, **pilihan ganda (checkbox)**, **skala 1–5** (label ujung bisa diatur), **teks singkat**, **teks panjang**. Setiap pertanyaan bisa wajib/opsional, urutan bisa diubah.
- Hanya **satu formulir aktif** pada satu waktu.
- Di sisi mahasiswa, popup muncul setelah **60 detik pemakaian aktif** (waktu saat tab tersembunyi tidak dihitung; akumulasi bertahan saat reload/pindah halaman). Popup berisi teks persetujuan (wajib dicentang), lalu pertanyaan. Tombol: **Isi sekarang**, **Nanti saja** (muncul lagi setelah 24 jam + 60 detik pemakaian), **Jangan tampilkan lagi**. Setelah terkirim, tidak muncul lagi.
- Mahasiswa bisa membuka formulir lagi dari menu Profil → "Formulir responden" selama belum mengisi.
- **Dashboard admin → Hasil responden:** statistik (tampil / mengisi / menolak / tingkat respons), **ringkasan per pertanyaan** (jumlah & persentase per opsi untuk pilihan, rata-rata + distribusi untuk skala, daftar jawaban untuk teks), **tabel jawaban per responden** (bisa dicari, paginasi, klik untuk detail), dan **ekspor CSV** (opsi anonim tanpa nama/NIM/email) serta **ekspor XLSX** opsional bila mudah.
- Pertanyaan dikunci setelah ada jawaban masuk (judul/deskripsi masih boleh diubah). Untuk mengubah pertanyaan, admin menduplikasi formulir menjadi versi baru.

## 2. Perubahan database (migrasi baru, Drizzle)

### users (tambah kolom)
| kolom | tipe | catatan |
|---|---|---|
| role | enum `user_role` ('student','admin') not null default 'student' | |
| class_group | varchar(30) null | kelas, simpan uppercase + trim. **Lewati jika repo sudah punya kolom setara** |
| is_active | boolean not null default true | false = tidak bisa login, sesi dihapus |

### tasks (tambah kolom)
- `assignment_id uuid null references assignments(id) on delete cascade`
- unique `(assignment_id, user_id)`

### assignments
`id uuid pk, created_by uuid fk users on delete set null, title varchar(120), course varchar(80), description varchar(1000), due_at timestamptz, priority task_priority, target_type enum ('all','class_group','study_program','users'), target_value varchar(100) null, created_at, updated_at`

### assignment_targets
`assignment_id fk cascade, user_id fk cascade, primary key (assignment_id, user_id)` — hanya untuk target `users`.

### surveys
| kolom | tipe | catatan |
|---|---|---|
| id | uuid pk | |
| title | varchar(150) not null | |
| description | varchar(1000) | |
| consent_text | varchar(2000) not null | default diisi teks etika (lihat §6) |
| questions | jsonb not null default '[]' | divalidasi zod, bentuk di bawah |
| delay_seconds | int not null default 60 | 10–3600 |
| is_active | boolean not null default false | partial unique index `where is_active` |
| created_by | uuid fk set null | |
| created_at, updated_at | | |

`questions[]`: `{ id: string, type: 'single'|'multiple'|'scale'|'short_text'|'long_text', label: string(1..300), required: boolean, options?: string[2..10] (single/multiple), scaleMin?: 1, scaleMax?: 5, minLabel?: string, maxLabel?: string }`. Maksimal 40 pertanyaan.

### survey_responses
`id uuid pk, survey_id fk cascade, user_id fk users on delete cascade, answers jsonb not null ({ [questionId]: string | string[] | number }), consent_at timestamptz not null, duration_seconds int null (lama mengisi), created_at`. Unique `(survey_id, user_id)`.

### survey_prompts
`survey_id fk cascade, user_id fk cascade, pk (survey_id, user_id), status enum ('shown','snoozed','dismissed','completed'), shown_count int default 0, snooze_until timestamptz null, updated_at`.

### notifications
Tambah nilai enum kind `assignment_new` (dedupe key `assignment_new:{task_id}`).

## 3. API

Error baru: `FORBIDDEN` 403, `ACCOUNT_DISABLED` 403, `ASSIGNED_TASK_READONLY` 403, `SURVEY_LOCKED` 409, `ALREADY_RESPONDED` 409.

### Perubahan endpoint lama
- `user` di respons auth/profil menambah `role`, `classGroup`.
- `PATCH /api/me` menerima `classGroup` → setelah update panggil `syncAssignmentsForUser`.
- `POST /api/auth/register` menerima `classGroup` (opsional) → setelah register panggil `syncAssignmentsForUser`; terapkan `ADMIN_EMAILS`.
- Login akun `is_active=false` → 403 `ACCOUNT_DISABLED` "Akun dinonaktifkan. Hubungi admin."
- `task` menambah `assignment: null | { id, createdByName }`. Untuk tugas ber-assignment: PATCH selain `status` dan DELETE → 403 `ASSIGNED_TASK_READONLY` "Tugas dari admin tidak bisa diubah atau dihapus".

### Mahasiswa — formulir
| Metode | Path | Keterangan |
|---|---|---|
| GET | `/api/survey/active` | `{ survey: null \| { id, title, description, consentText, questions }, prompt: { eligible, delaySeconds, status } }`. `eligible=false` untuk admin, sudah mengisi, dismissed, atau masih dalam snooze |
| POST | `/api/survey/:id/prompt` | `{ action: 'shown' \| 'snooze' \| 'dismiss' }` |
| POST | `/api/survey/:id/responses` | `{ consent: true, answers, durationSeconds? }` → 201. Validasi: pertanyaan wajib terisi, opsi harus salah satu dari `options`, skala dalam rentang, teks singkat ≤ 300, teks panjang ≤ 3000. Kedua kali → 409 |

### Admin (`requireAuth` + `requireAdmin`)
| Metode | Path | Keterangan |
|---|---|---|
| GET | `/api/admin/stats` | `{ students, activeLast7d, assignments, activeSurvey: { id, title, responses, responseRate } \| null }` |
| GET | `/api/admin/options` | `{ classGroups: [], studyPrograms: [] }` nilai unik dari mahasiswa |
| GET | `/api/admin/users?q=&classGroup=&studyProgram=&role=&page=` | 20 per halaman, tanpa hash |
| PATCH | `/api/admin/users/:id` | `{ role?, isActive? }`; tidak boleh menurunkan/menonaktifkan dirinya sendiri atau admin terakhir |
| POST | `/api/admin/assignments/preview` | `{ target }` → `{ recipients: n }` (pratinjau sebelum kirim) |
| GET | `/api/admin/assignments` | daftar + `{ total, todo, doing, done }` per penugasan |
| POST | `/api/admin/assignments` | `{ title, course, description?, dueAt, priority?, target: { type, value?, userIds? } }` → 201 `{ assignment, recipients }` |
| GET | `/api/admin/assignments/:id` | detail + penerima `{ name, nim, classGroup, status, completedAt }` |
| PATCH | `/api/admin/assignments/:id` | konten saja (target tidak bisa diubah) |
| DELETE | `/api/admin/assignments/:id` | hapus beserta tugas turunannya |
| GET | `/api/admin/assignments/:id/export.csv` | rekap |
| GET | `/api/admin/surveys` | daftar + `{ shown, completed, dismissed, snoozed }` |
| POST | `/api/admin/surveys` | buat (nonaktif) |
| POST | `/api/admin/surveys/:id/duplicate` | salin jadi formulir baru (nonaktif), judul + " (salinan)" |
| GET / PATCH / DELETE | `/api/admin/surveys/:id` | PATCH `questions` → 409 `SURVEY_LOCKED` jika sudah ada jawaban. DELETE formulir yang sudah punya jawaban butuh `?confirm=true` |
| POST | `/api/admin/surveys/:id/activate` | aktifkan; formulir lain otomatis nonaktif |
| POST | `/api/admin/surveys/:id/deactivate` | |
| GET | `/api/admin/surveys/:id/summary` | per pertanyaan: single/multiple `{ counts: { opsi: n }, percentages }`; scale `{ average, distribution: { 1: n, ... } }`; teks `{ answered, samples: [10 terbaru] }`; plus `{ shown, completed, dismissed, snoozed, responseRate, avgDurationSeconds }` |
| GET | `/api/admin/surveys/:id/responses?q=&page=` | `{ items: [{ id, user: { name, nim, classGroup, studyProgram }, createdAt, durationSeconds, answers }], total }` |
| GET | `/api/admin/surveys/:id/responses/:responseId` | detail satu responden |
| DELETE | `/api/admin/surveys/:id/responses/:responseId` | hapus jawaban (mis. data uji) |
| GET | `/api/admin/surveys/:id/export.csv?anonymous=true\|false` | lihat §5 |

## 4. Logika penting

- **Fan-out penugasan** (satu transaksi): insert `assignments` (+ `assignment_targets`), lalu `INSERT INTO tasks (...) SELECT ... FROM users WHERE role='student' AND is_active AND <cocok target> ON CONFLICT (assignment_id, user_id) DO NOTHING RETURNING id, user_id`; untuk setiap baris kirim notifikasi `assignment_new`. Pengiriman push dilakukan setelah commit.
- **`syncAssignmentsForUser(userId)`**: tambahkan tugas dari penugasan yang cocok dengan user (all / class_group / study_program) dan `due_at > now()` yang belum ia miliki. Tidak menghapus tugas lama jika kelas berubah.
- **Edit penugasan**: `UPDATE tasks SET title, course, description, due_at, priority WHERE assignment_id = $1` (status tidak disentuh; pengingat otomatis terjadwal ulang karena `dedupe_key` memakai `due_at`).
- **Eligibility popup**: survei aktif ada, user `student`, belum ada `survey_responses`, prompt bukan `dismissed`, dan (`snooze_until` null atau sudah lewat).
- **Penghitung waktu aktif** (`public/js/survey-prompt.js`): tambah 1 detik setiap detik hanya saat `document.visibilityState === 'visible'`; simpan di `localStorage` key `cf_survey_active_{userId}_{surveyId}`; jika ≥ `delaySeconds` dan tidak ada modal lain terbuka → tampilkan popup dan kirim `action: 'shown'`. "Nanti saja" → reset penghitung + `snooze`. Catat `durationSeconds` dari popup dibuka sampai kirim.

## 5. Format ekspor CSV formulir
- UTF-8 dengan BOM (agar Excel membaca huruf Indonesia dengan benar), pemisah koma, semua nilai di-quote sesuai RFC 4180 (pakai `csv-stringify`).
- Kolom: `response_id, submitted_at (WIB, YYYY-MM-DD HH:mm), duration_seconds, name, nim, email, class_group, study_program, semester`, lalu satu kolom per pertanyaan dengan header `Q1. {label}`, `Q2. {label}`, ...
- Mode anonim: hapus `name, nim, email`, ganti `response_id` dengan ID acak stabil per baris (`R001`, `R002`, ...).
- Pilihan ganda digabung dengan `; `. Skala ditulis angka. Kosong = sel kosong.
- **Cegah CSV injection:** nilai yang diawali `=`, `+`, `-`, `@`, tab, atau CR diberi awalan `'`.
- Nama file: `formulir-{slug-judul}-{YYYYMMDD}.csv`.

## 6. Teks persetujuan default
> Data yang kamu isi digunakan untuk penelitian proyek Computational Thinking tentang pengelolaan waktu belajar mahasiswa. Data dikumpulkan seminimal mungkin, hanya diakses oleh tim proyek, tidak dipublikasikan dengan identitas pribadi, dan akan dihapus ketika tidak lagi diperlukan. Mengisi formulir ini bersifat sukarela.

Checkbox: "Saya memahami dan setuju untuk berpartisipasi."

## 7. Task

| ID | Task | Acceptance criteria |
|---|---|---|
| ADM-00 | Baca kode yang ada; tulis rencana singkat pemetaan dokumen ini ke struktur repo di `docs/PROGRESS.md` (bagian "Sprint Admin") | Rencana tercatat |
| ADM-01 | Migrasi §2 + update schema Drizzle; tambah `ADMIN_EMAILS` ke `.env.example` dan validasi env | `npm run db:migrate` sukses di DB berisi data lama; test lama tetap lulus |
| ADM-02 | Role & akun: bootstrap `ADMIN_EMAILS`, CLI `user:role`, `requireAdmin`, blokir login `is_active=false` (hapus sesinya), field **Kelas** di form daftar & profil, `role`/`classGroup` di respons user | Test: non-admin → 403 di semua `/api/admin/*`; akun nonaktif tidak bisa login; email di `ADMIN_EMAILS` jadi admin saat daftar |
| ADM-03 | Penugasan backend: preview, CRUD, fan-out, `syncAssignmentsForUser`, notifikasi `assignment_new`, ekspor CSV rekap | Test: target all/kelas/prodi/users tepat; mahasiswa baru ikut menerima; admin tidak termasuk penerima; edit menyalin konten tanpa mengubah status; hapus menghapus turunan; tidak ada notifikasi ganda |
| ADM-04 | Aturan read-only di modul tasks + UI: label "Dari Admin · {nama}", sembunyikan edit/hapus, ubah status tetap bisa | Test 403 `ASSIGNED_TASK_READONLY` untuk PATCH konten & DELETE; PATCH status 200 |
| ADM-05 | Dashboard Admin frontend, kerangka: route `#admin` dengan tab **Ringkasan**, **Penugasan**, **Formulir**, **Pengguna**; menu Admin di sidebar dan bottom-nav mobile hanya untuk admin; non-admin yang membuka `#admin` diarahkan ke Beranda | Mahasiswa tidak melihat menu; admin bisa membuka semua tab di desktop dan HP |
| ADM-06 | Tab Penugasan: daftar dengan progress bar, form buat (pemilih target Semua / Kelas dropdown / Prodi dropdown / Pilih mahasiswa dengan cari + checkbox), pratinjau jumlah penerima, edit, hapus dengan konfirmasi, detail rekap + ekspor CSV | Admin mengirim tugas ke IF-5A, mahasiswa IF-5A melihatnya, progres di rekap berubah saat mahasiswa menyelesaikan |
| ADM-07 | Tab Pengguna: cari, filter kelas/prodi/peran, jadikan/cabut admin, nonaktifkan/aktifkan (dengan konfirmasi) | Aturan admin terakhir ditegakkan |
| ADM-08 | Formulir backend: endpoint mahasiswa + admin di §3, validasi `questions` dan `answers` (zod), satu formulir aktif, kunci pertanyaan, duplikat | Test: wajib kosong → 400; opsi tidak dikenal → 400; isi dua kali → 409; snooze → tidak eligible sampai 24 jam (waktu di-mock); dismiss → tidak eligible; admin → tidak eligible; aktifkan B menonaktifkan A |
| ADM-09 | Pembuat formulir (tab Formulir): daftar formulir + status aktif + jumlah jawaban; editor (judul, deskripsi, teks persetujuan dengan default §6, jeda detik, pertanyaan: tambah, hapus, naik/turun, pilih tipe, opsi, label skala, wajib); **pratinjau** seperti yang dilihat mahasiswa; aktifkan/nonaktifkan; duplikat; editor pertanyaan terkunci jika sudah ada jawaban (tampil pesan + tombol Duplikat) | Admin bisa membuat formulir 5 pertanyaan berbagai tipe dan mengaktifkannya |
| ADM-10 | Popup formulir mahasiswa (`survey-prompt.js`) sesuai §1 dan §4 + akses ulang dari Profil | Manual: akun mahasiswa baru + formulir aktif → popup muncul ±60 detik; tidak muncul jika tab disembunyikan selama menunggu; Nanti saja/Jangan tampilkan lagi/kirim bekerja; setelah kirim tidak muncul lagi |
| ADM-11 | **Hasil responden** di dashboard admin (di dalam detail formulir): kartu statistik (tampil, mengisi, menolak, tingkat respons, rata-rata lama mengisi); ringkasan per pertanyaan (bar horizontal CSS untuk pilihan & skala, rata-rata skala, daftar jawaban teks); tabel responden (cari nama/NIM, paginasi, klik → detail jawaban, hapus jawaban); tombol **Ekspor CSV** dan **Ekspor CSV (anonim)** sesuai §5 | Test ekspor: BOM ada, header benar, anonim tanpa nama/NIM/email, nilai `=1+1` diawali `'`. Manual: angka ringkasan cocok dengan data |
| ADM-12 | Seed demo: akun `admin@campusflow.local` (password `DEMO_PASSWORD`), 1 penugasan contoh ke kelas IF-5A (akun demo mahasiswa diberi kelas IF-5A), 1 formulir contoh **nonaktif** berisi pertanyaan dari variabel proposal Bab 2.1 (lihat §8). Perluas `scripts/smoke.sh`: admin buat penugasan → mahasiswa melihat → admin cek rekap; aktifkan formulir → mahasiswa kirim jawaban → admin ambil summary & ekspor CSV. Update `README.md`, `docs/PRD.md` (peran admin), `docs/API.md`, `docs/TESTING.md` (skenario §9), dan ringkasan di `docs/PROGRESS.md` | `npm test` dan smoke exit 0; dokumen terbarui |

## 8. Pertanyaan contoh untuk seed formulir
1. (single, wajib) Di mana kamu biasanya mencatat tugas kuliah? — Buku/kertas; Aplikasi catatan HP; Grup WhatsApp/chat; Kalender digital; Tidak dicatat, hanya diingat
2. (scale 1–5, wajib) Seberapa sering kamu hampir atau benar-benar terlambat mengumpulkan tugas? — 1 "Tidak pernah", 5 "Sangat sering"
3. (multiple, wajib) Kendala apa yang paling sering kamu alami saat mengatur waktu belajar? — Tugas menumpuk di waktu berdekatan; Sulit menentukan prioritas; Menunda-nunda; Jadwal sering berubah; Lupa tenggat; Lainnya
4. (scale 1–5, wajib) Seberapa membantu CampusFlow dalam mengatur tugasmu? — 1 "Tidak membantu", 5 "Sangat membantu"
5. (long_text, opsional) Fitur apa yang paling kamu butuhkan atau saran untuk CampusFlow?

## 9. Skenario uji (tambahkan ke docs/TESTING.md)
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
