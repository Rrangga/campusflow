# API — CampusFlow

Base path `/api`. Semua request/response JSON (UTF-8). Waktu dalam ISO 8601 dengan offset (server mengembalikan UTC `Z`). Semua endpoint kecuali yang bertanda 🌐 memerlukan cookie sesi (`401 UNAUTHENTICATED` jika tidak ada/kedaluwarsa).

Format error standar:
```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Periksa kembali isian kamu.", "fields": { "title": "Nama tugas wajib diisi" } } }
```
Kode: `VALIDATION_ERROR` 400, `UNAUTHENTICATED` 401, `INVALID_CREDENTIALS` 401, `FORBIDDEN` 403, `ACCOUNT_DISABLED` 403, `ASSIGNED_TASK_READONLY` 403, `NOT_FOUND` 404, `CONFLICT` 409, `SURVEY_LOCKED` 409, `ALREADY_RESPONDED` 409, `CONFIRM_REQUIRED` 409, `NIM_REQUIRED` 409, `CLASS_LIMIT` 409, `CLASS_FULL` 409, `CLASS_CLOSED` 409, `COURSE_LIMIT` 409, `RATE_LIMITED` 429, `AI_QUOTA` 429, `AI_FREE_QUOTA` 429, `AI_BUDGET` 503, `AI_BUSY` 503, `AI_DISABLED` 503, `INTERNAL` 500.

## Sistem
| Metode | Path | Keterangan |
|---|---|---|
| GET 🌐 | `/healthz` | (di luar `/api`) status app + DB |
| GET 🌐 | `/api/meta` | `{ appName, version, vapidPublicKey, registrationOpen, emailEnabled, googleLogin, ai: { fast, deep } }`. `googleLogin` dan tiap mode `ai` = false bila kredensialnya kosong; frontend menyembunyikan fiturnya |
| GET 🌐 | `/privasi`, `/ketentuan` | (di luar `/api`) halaman HTML statis |

## Auth
| Metode | Path | Body | Respons |
|---|---|---|---|
| POST 🌐 | `/api/auth/register` | `{ name, nim?, email, password, studyProgram?, classGroup?, semester? }` | 201 `{ user }` + set cookie. 409 jika email/NIM terpakai. 403 `REGISTRATION_CLOSED` jika `REGISTRATION_OPEN=false` |
| POST 🌐 | `/api/auth/login` | `{ identifier, password }` (identifier = email atau NIM) | 200 `{ user }` + set cookie |
| POST 🌐 | `/api/auth/forgot` | `{ identifier }` | 202 `{ ok: true }`, sama untuk akun yang ada maupun tidak. 403 `EMAIL_DISABLED` jika `EMAIL_ENABLED=false` |
| POST 🌐 | `/api/auth/reset` | `{ token, password }` (token dari tautan `/#reset?token=…`) | 204, semua sesi user dihapus. 400 `RESET_INVALID` jika tautan terpakai/kedaluwarsa |
| GET 🌐 | `/api/auth/google/start?next=/#join/KODE` | — | 302 ke Google (Authorization Code + PKCE, `state`, `nonce`). `next` hanya path internal. 404 tanpa kredensial |
| GET 🌐 | `/api/auth/google/callback` | — | 302: `/#onboarding` (akun baru), `next`, atau `/#masuk?error=google\|closed\|disabled`. Bila email sudah punya akun yang belum terverifikasi, password dan sesi lamanya dicabut dan URL membawa `notice=password-disabled` |
| GET 🌐 | `/api/dev/google-stub?email=&name=&next=` | — | Hanya bila `DEV_ENDPOINTS=true` **dan** `APP_ORIGIN` lokal: login tiruan untuk uji UI |
| POST | `/api/auth/logout` | — | 204, hapus sesi + clear cookie |
| GET | `/api/auth/me` | — | 200 `{ user }` |

`user` = `{ id, name, nim (boleh null), email, studyProgram, classGroup, faculty, university, semester, timezone, role, settings: { notify24h, notify3h, notifyDailyDigest }, calendarFeedEnabled, hasPassword, emailVerified, onboarded, createdAt }` (tanpa hash). `role` = `student` | `admin` (= peneliti; tidak memberi hak apa pun di kelas). Login akun nonaktif → 403 `ACCOUNT_DISABLED` "Akun dinonaktifkan. Hubungi admin."

## Akun
| Metode | Path | Body |
|---|---|---|
| PATCH | `/api/me` | `{ name?, nim?, studyProgram?, classGroup?, faculty?, university?, semester? }` |
| POST | `/api/me/onboarding` | `{ name?, nim?, studyProgram?, university? }` → `{ user }`; kolom kosong tidak menimpa data lama |
| GET | `/api/me/identities` | `{ items: [{ provider, email }] }` |
| DELETE | `/api/me/identities/google` | 204; 409 bila akun belum punya password |
| PATCH | `/api/me/settings` | `{ notify24h?, notify3h?, notifyDailyDigest? }` |
| POST | `/api/me/password` | `{ currentPassword, newPassword }` → 204. Akun tanpa password cukup `{ newPassword }` |
| DELETE | `/api/me` | `{ password }`, atau `{ confirmEmail }` untuk akun tanpa password → 204, semua data terhapus. 409 bila masih kosma di kelas yang punya anggota aktif lain; kelas tanpa anggota lain ikut terhapus |

## Tugas
| Metode | Path | Keterangan |
|---|---|---|
| GET | `/api/tasks?status=todo\|doing\|done\|active\|overdue&q=&from=&to=` | default: semua, urut `due_at asc, priority desc, created_at asc`. `active` = todo+doing; `overdue` = belum selesai dan `due_at < now` |
| POST | `/api/tasks` | `{ title, course, description?, dueAt, priority?, status? }` → 201 `{ task }` |
| GET | `/api/tasks/:id` | 404 jika bukan milik user |
| PATCH | `/api/tasks/:id` | field parsial |
| POST | `/api/tasks/:id/cycle-status` | todo→doing→done→todo, → `{ task }` |
| DELETE | `/api/tasks/:id` | 204 |
| GET | `/api/tasks/summary` | `{ total, todo, doing, done, overdue, nextDeadline: task\|null, focus: [{ task, score, reasons[] }], weekly: { completed, total } }` |

`task` = `{ id, title, course, description, dueAt, priority, status, completedAt, createdAt, updatedAt }`.

Validasi `dueAt`: ISO valid; saat **membuat** tugas, tidak boleh lebih dari 1 hari di masa lalu (pesan: "Deadline sudah lewat"). Saat mengedit boleh (untuk mencatat tugas terlambat).

## Jadwal kuliah
| Metode | Path | Body |
|---|---|---|
| GET | `/api/schedule?day=1..7` | urut `day_of_week, start_time` |
| POST | `/api/schedule` | `{ course, dayOfWeek, startTime: "08:00", endTime: "09:40", room?, lecturer?, className?, color? }` |
| PATCH / DELETE | `/api/schedule/:id` | |
| GET | `/api/schedule/today` | jadwal hari ini (timezone user) + `state: 'done'\|'ongoing'\|'next'\|'later'` |

GET menggabungkan jadwal pribadi dengan pertemuan mata kuliah kelas yang diikuti. Entri kelas ber-`source: 'class'`, membawa `classId` dan `courseId`, dan tidak bisa diubah lewat endpoint ini.

## Agenda
| Metode | Path | Body |
|---|---|---|
| GET | `/api/agendas?from=YYYY-MM-DD&to=YYYY-MM-DD` | |
| POST | `/api/agendas` | `{ title, type, date, time?, notes? }` |
| PATCH / DELETE | `/api/agendas/:id` | |

## Kalender
| Metode | Path | Keterangan |
|---|---|---|
| GET | `/api/calendar?month=YYYY-MM` | `{ events: [{ date, time?, title, type: 'deadline'\|'class'\|'exam'\|'presentation'\|'other', refId }] }` — jadwal kuliah diekspansi per tanggal di bulan itu |
| GET | `/api/calendar/export.ics` | unduh .ics (deadline belum selesai + agenda 6 bulan ke depan) |
| POST | `/api/calendar/feed-token` | buat/rotasi token → `{ url }` |
| DELETE | `/api/calendar/feed-token` | nonaktifkan feed |
| GET 🌐 | `/cal/:token.ics` | feed .ics publik bertoken (di luar `/api`), `Cache-Control: private, max-age=900` |

## Notifikasi & push
| Metode | Path | Keterangan |
|---|---|---|
| GET 🌐 | `/api/push/vapid-public-key` | `{ key }` |
| POST | `/api/push/subscriptions` | body = `PushSubscription.toJSON()` (`{ endpoint, keys: { p256dh, auth } }`); upsert by endpoint (endpoint milik user lain dipindahkan ke user ini) → 201 |
| GET | `/api/push/subscriptions` | `[{ id, userAgent, createdAt, lastSuccessAt }]` |
| DELETE | `/api/push/subscriptions/:id` | |
| POST | `/api/push/unsubscribe` | `{ endpoint }` (dipakai saat user mematikan notifikasi di perangkat ini) |
| POST | `/api/push/test` | kirim notifikasi uji ke semua perangkat user → `{ sent, failed }` |
| GET | `/api/notifications?unread=true&limit=20&before=` | terbaru dulu, `{ items, unreadCount }` |
| POST | `/api/notifications/:id/read` | |
| POST | `/api/notifications/read-all` | |

## Asisten & informasi
| Metode | Path | Keterangan |
|---|---|---|
| POST | `/api/assistant` | `{ message }` (≤ 300 karakter) → `{ reply: { text, items?: [...] }, intent }`. Respons berupa data terstruktur; frontend yang merender (tidak ada HTML dari server) |
| GET | `/api/information?category=` | data contoh dari `src/modules/information/data.json`, setiap item ber-flag `sample: true` |

## Tugas dari kelas
Setiap `task` punya `assignment: null | { id, source: 'class', classId, className, courseId, courseName, postId, createdByName }`. Untuk tugas ber-assignment, PATCH selain `status` dan DELETE → 403 `ASSIGNED_TASK_READONLY`.

## Kelas
Bukan anggota aktif → 404 di semua endpoint kelas. Hak di bawah kosma/PJ yang dibutuhkan → 403. Role `admin` tidak punya akses khusus.

| Metode | Path | Hak | Keterangan |
|---|---|---|---|
| GET 🌐 | `/j/:code` | publik | (di luar `/api`) HTML kecil dengan Open Graph kelas, lalu ke `/#join/KODE`. Kode salah → Open Graph umum |
| GET 🌐 | `/api/classes/preview/:code` | publik | `{ class: { name, university, faculty, studyProgram, term, description, memberCount, joinable, joinMode } }`, tanpa id dan data anggota |
| GET | `/api/classes` | masuk | `{ classes: [{ id, name, university, studyProgram, term, role, status, memberCount, pendingCount? }] }` |
| GET | `/api/classes/overview` | masuk | Untuk Beranda: `{ classCount, posts (maks. 4 terbaru), today: [{ classId, className, courseId, courseName, report: { status, verified, confirmations } \| null }] }` |
| POST | `/api/classes` | NIM terisi | `{ name, university, faculty, studyProgram, term?, description?, joinMode?: 'open'\|'approval' }` → 201. 409 `NIM_REQUIRED` / `CLASS_LIMIT` |
| POST | `/api/classes/join` | NIM terisi | `{ code }` → `{ status: 'active'\|'pending', classId }`. 404 kode salah, 409 `CLASS_CLOSED` / `CLASS_FULL` / `CLASS_LIMIT` |
| GET | `/api/classes/:id` | anggota | detail + `courses[]`; `joinCode`, `shareLink`, `shareText`, `pendingCount` hanya untuk kosma |
| PATCH | `/api/classes/:id` | kosma | kolom di atas + `joinOpen`, `semesterEndDate`, `totalMeetings`, `currentMeeting`. Mengirim `currentMeeting` juga mencatat tanggal hari ini (WIB) sebagai `current_meeting_on` (ADR-039) |
| DELETE | `/api/classes/:id` | kosma | `{ confirmName }` → 204 |
| POST | `/api/classes/:id/code/regenerate` | kosma | kode lama langsung mati |
| POST | `/api/classes/:id/leave` | anggota | 204; juga membatalkan permintaan yang menunggu. Kosma → 409 |
| GET | `/api/classes/:id/members` | anggota | `{ members, pending? }`; `nim`, `joinedAt`, dan `pending` hanya untuk kosma |
| PATCH | `/api/classes/:id/members/:userId` | kosma | `{ action: 'approve' \| 'make_kosma' }` |
| DELETE | `/api/classes/:id/members/:userId` | kosma | keluarkan anggota / tolak permintaan |

### Mata kuliah, posting, kehadiran
Awalan `/api/classes/:id/courses`.

| Metode | Path | Hak | Keterangan |
|---|---|---|---|
| POST | `/` | kosma | `{ name, code?, lecturer?, color?, meetings: [{ dayOfWeek, startTime, endTime, room? }] (maks. 7) }` → 201. Maks. 40 per kelas (`COURSE_LIMIT`) |
| GET | `/:courseId?before=<postId>` | anggota | `{ class, course, attendance: { today, report }, posts, nextBefore }`; 20 posting per halaman, yang disematkan di halaman pertama |
| PATCH / DELETE | `/:courseId` | kosma | `meetings` mengganti seluruh jadwal; `archived` menyembunyikan dari jadwal |
| PUT | `/:courseId/pjs` | kosma | `{ userIds }` (maks. 5, anggota aktif) |
| POST | `/:courseId/posts` | PJ/kosma | `{ kind: 'info', title, body, links? (maks. 5, https), pinned? }` atau `{ kind: 'assignment', …, dueAt, priority? }`. Penugasan menjadi tugas semua anggota aktif |
| PATCH / DELETE | `/:courseId/posts/:postId` | PJ/kosma | status pengerjaan tidak berubah saat diedit; hapus ikut menghapus tugas turunannya |
| GET | `/:courseId/posts/:postId/progress` | PJ/kosma | `{ progress: { total, todo, doing, done } }`, tanpa nama |
| GET | `/:courseId/attendance?limit=` | anggota | `{ reports }` |
| POST | `/:courseId/attendance` | anggota | `{ meetingDate (±7 hari), status: 'hadir'\|'terlambat'\|'tidak_hadir'\|'online'\|'diganti_tugas', note? }`. Sudah dilaporkan → 409; PJ/kosma mengoreksi (200) dan langsung terverifikasi |
| POST | `/:courseId/attendance/:reportId/confirm` | anggota biasa | sekali, bukan pelapornya |
| POST | `/:courseId/attendance/:reportId/verify` | PJ/kosma | anggota mendapat notifikasi sekali |

## Asisten AI
Percakapan milik orang lain → 404. Mode tanpa penyedia → 503 `AI_DISABLED`; bila kedua mode mati, UI memakai asisten berbasis aturan. Jatah harian penyedia gratis habis → 429 `AI_FREE_QUOTA`, berlaku untuk semua pengguna.

| Metode | Path | Keterangan |
|---|---|---|
| POST | `/api/ai/chat` | `{ message (≤ 2000), conversationId?, taskId?, mode?: 'fast'\|'deep' }` → `text/event-stream`: `meta { conversationId, messageId }`, `delta { text }`…, lalu `done { usage, remainingPoints, truncated }` atau `error { code, message }`. Komentar heartbeat tiap 15 detik. Kuota, anggaran, dan validasi diperiksa sebelum stream, sehingga gagalnya tetap JSON biasa. Maks. 6 permintaan per menit |
| GET | `/api/ai/quota` | `{ enabled, usedPoints, limitPoints, resetAt }`; Cepat 1 poin, Teliti 3 |
| GET | `/api/ai/conversations` | 30 terbaru |
| GET / DELETE | `/api/ai/conversations/:id` | isi / hapus |
| POST | `/api/ai/messages/:id/feedback` | `{ value: 1 \| -1 }` |

## Formulir — mahasiswa
| Metode | Path | Keterangan |
|---|---|---|
| GET | `/api/survey/active` | `{ survey: null, prompt: null }` bila tidak ada formulir aktif; selain itu `{ survey: { id, title, description, consentText, questions }, prompt: { eligible, canRespond, delaySeconds, status, snoozeUntil } }`. `eligible=false` untuk admin, sudah mengisi, dismissed, atau masih snooze. `canRespond` = mahasiswa yang belum mengisi (tautan Profil) |
| POST | `/api/survey/:id/prompt` | `{ action: 'shown' \| 'snooze' \| 'dismiss' }` → `{ prompt }`. Snooze = 24 jam. Admin → 403, formulir tidak aktif → 404 |
| POST | `/api/survey/:id/responses` | `{ consent: true, answers: { [questionId]: string \| string[] \| number }, durationSeconds? }` → 201 `{ response: { id, createdAt } }`. Wajib kosong / opsi tak dikenal / skala di luar 1–5 / teks > 300 (singkat) atau > 3000 (panjang) → 400 dengan `fields["answers.<id>"]`. Kedua kali → 409 `ALREADY_RESPONDED` |

`questions[]` = `{ id, type: 'single'|'multiple'|'scale'|'short_text'|'long_text', label, required, options? (2–10, single/multiple), scaleMin: 1, scaleMax: 5, minLabel?, maxLabel? }`, maksimal 40.

## Peneliti (`requireAuth` + `requireAdmin`; non-admin → 403 di semua `/api/admin/*`)
| Metode | Path | Keterangan |
|---|---|---|
| GET | `/api/admin/stats` | `{ surveys, responses, activeSurvey: { id, title, responses, responseRate } \| null }` |
| GET | `/api/admin/surveys` | `{ items: [{ …survey, counts: { shown, completed, dismissed, snoozed, responseRate }, locked, createdByName }] }` |
| POST | `/api/admin/surveys` | `{ title, description?, consentText? (default teks etika), delaySeconds? (10–3600, default 60), questions? }` → 201 `{ survey }` (nonaktif) |
| GET / PATCH | `/api/admin/surveys/:id` | PATCH `questions` yang berbeda saat sudah ada jawaban → 409 `SURVEY_LOCKED` (pertanyaan identik tetap diterima) |
| DELETE | `/api/admin/surveys/:id[?confirm=true]` | formulir berisi jawaban tanpa `confirm=true` → 409 `CONFIRM_REQUIRED` |
| POST | `/api/admin/surveys/:id/duplicate` | 201, salinan nonaktif berjudul "… (salinan)" |
| POST | `/api/admin/surveys/:id/activate` / `deactivate` | aktifkan (formulir lain otomatis nonaktif; tanpa pertanyaan → 400) / nonaktifkan |
| GET | `/api/admin/surveys/:id/summary` | `{ shown, completed, dismissed, snoozed, responseRate, avgDurationSeconds, questions: [...] }`. single/multiple: `{ answered, counts, percentages }`; scale: `{ answered, average, distribution }`; teks: `{ answered, samples (10 terbaru) }` |
| GET | `/api/admin/surveys/:id/responses?q=&page=` | `{ items: [{ id, user: { name, nim, classGroup, studyProgram }, createdAt, durationSeconds, answers }], total, page, pageSize: 20 }` |
| GET / DELETE | `/api/admin/surveys/:id/responses/:responseId` | detail / hapus satu jawaban (user itu bisa mengisi lagi) |
| GET | `/api/admin/surveys/:id/export.csv?anonymous=true\|false` | UTF-8 + BOM, semua sel di-quote, `formulir-{slug}-{YYYYMMDD}.csv`. Kolom: `response_id, submitted_at (WIB), duration_seconds, name, nim, email, class_group, study_program, semester, Q1. …`. Anonim: tanpa `name, nim, email`, ID `R001…`. Pilihan ganda digabung `; `. Nilai berawalan `= + - @ tab CR` diberi awalan `'` |

## Lampiran dokumen tugas & panduan pengerjaan (`requireAuth`; ADR-035)
| Metode | Path | Keterangan |
|---|---|---|
| GET | `/api/tasks/:id/attachments` | `{ attachments: [{ id, fileName, mime, sizeBytes, extractStatus, source, canDelete, createdAt }] }`. Untuk tugas kelas, membaca lampiran penugasannya (`canDelete: false`) |
| POST | `/api/tasks/:id/attachments` | Tugas mandiri saja (tugas kelas → 403). `Content-Type: application/octet-stream`, header `X-File-Name` (URI-encoded). Jenis PDF/DOCX/teks dideteksi dari magic bytes; batas `ATTACH_MAX_MB`, `ATTACH_MAX_PER_TASK`, `ATTACH_MAX_MB_PER_USER` → 201 `{ attachment }` |
| GET / POST | `/api/classes/:id/courses/:courseId/posts/:postId/attachments` | Daftar (anggota) / unggah (PJ atau kosma, anggota biasa → 403, bukan anggota → 404) untuk posting berjenis `assignment` |
| GET | `/api/attachments/:id` | Unduh isi berkas (pemilik tugas atau anggota kelas; lainnya → 404). Header `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox` |
| DELETE | `/api/attachments/:id` | Pemilik tugas mandiri atau PJ/kosma mata kuliah (lainnya → 403/404) → 204 |
| GET | `/api/tasks/:id/guide` | `{ guide: { body, status, aiGenerated, updatedAt } \| null }`. Tugas kelas hanya menampilkan panduan berstatus `published` |
| POST | `/api/tasks/:id/guide/generate` | Tugas mandiri saja. Memanggil AI (2 poin) untuk menyusun draf 7 bagian (tidak otomatis disimpan) → `{ body }`. Butuh dokumen terbaca atau catatan ≥30 karakter (`400 GUIDE_NO_SOURCE`) |
| PUT / DELETE | `/api/tasks/:id/guide` | Simpan (`{ body, status, fromAi }`; tugas mandiri selalu `published`) / hapus panduan tugas mandiri |
| GET / POST / PUT / DELETE | `/api/classes/:id/courses/:courseId/posts/:postId/guide[/generate]` | Sama seperti tugas mandiri, dikelola PJ/kosma (`draft` terlihat PJ/kosma; anggota hanya melihat `published`) |

## Sprint Kelas v2 & Kalender Cerdas (`requireAuth`; ADR-036..039, migrasi `0006`..`0008`)
| Metode | Path | Keterangan |
|---|---|---|
| PUT / DELETE | `/api/me/avatar` | Unggah (`application/octet-stream`, JPEG/PNG/WebP maks 2 MB, rate-limited) / hapus foto profil. `PATCH /api/me` menerima `whatsapp` (dinormalisasi ke `62...`) |
| GET | `/api/users/:id/avatar` | Ambil foto profil. Hanya untuk pemilik sendiri atau teman sekelas aktif; lainnya → 404 |
| GET / PUT / DELETE | `/api/classes/:id/logo` | Ambil (anggota) / unggah (kosma & wakosma, maks 2 MB) / hapus logo kelas |
| PATCH | `/api/classes/:id/members/:userId` | `action`: `approve` (kosma/wakosma), `make_kosma`, `make_wakosma`, `remove_wakosma` (khusus kosma). Daftar anggota menyertakan `avatarUrl`, `whatsapp`, `pjCourses` |
| PATCH | `/api/classes/:id/courses/:courseId/settings` | PJ/kosma/wakosma: `mode` (`offline`/`online`), `meetUrl` (`https://`), `maxAbsences`, `weightUts`/`weightUas`/`weightIndividual`/`weightGroup` (total wajib 100%) |
| GET / PUT / DELETE | `/api/classes/:id/courses/:courseId/syllabus` | Unduh (anggota) / unggah PDF maks 10 MB / hapus (PJ/kosma/wakosma). Total materi + silabus satu kelas dibatasi `CLASS_STORAGE_MAX_MB` (bawaan 300) → `409 CLASS_STORAGE` (ADR-038) |
| GET / POST / DELETE | `/api/classes/:id/courses/:courseId/materials[/:materialId \| /file]` | Arsip materi per pertemuan 1..N (tautan https atau berkas maks 5 MB). Unggahan berkas yang membuat total kelas melewati `CLASS_STORAGE_MAX_MB` → `409 CLASS_STORAGE`; tautan tidak dihitung |
| GET / POST / PATCH / DELETE | `/api/classes/:id/courses/:courseId/exams[/:examId]` | Pengumuman `uts`/`uas`/`quiz` (jadwal opsional + `meetingNumber`, otomatis tampil di kalender). Membuat ujian memberi tahu semua anggota aktif kecuali pelaku; `PATCH` hanya memberi tahu bila waktu, tempat, atau jenisnya berubah |
| GET / PUT | `/api/classes/:id/courses/:courseId/student-attendance` | Rekap presensi + sisa kuota absen (anggota hanya melihat miliknya; PJ/kosma/wakosma melihat seluruh roster & mencatat status `hadir`/`izin`/`sakit`/`alpha`). Rekap (`mine` dan tiap baris `roster`): `hadir`, `izin`, `sakit`, `alpha` (izin/sakit dihitung setelah disetujui), `pending` (pengajuan yang menunggu), `absencesUsed` = semua ketidakhadiran termasuk yang menunggu/ditolak, `absencesRemaining` (ADR-037). `nim` di `roster` hanya dikirim ke kosma/wakosma |
| POST / PUT / GET / PATCH | `/api/classes/:id/courses/:courseId/student-attendance/leave` & `/:recordId/{proof,verify}` | Mahasiswa ajukan `izin`/`sakit` + unggah bukti surat PDF/gambar (selama `pending`); PJ/kosma/wakosma setujui/tolak & unduh bukti. `POST …/leave` hanya boleh untuk pertemuan tanpa catatan, pengajuan yang masih `pending`, atau yang tercatat `alpha` (termasuk pengajuan yang ditolak); presensi `hadir`/`izin`/`sakit` yang sudah dipastikan PJ → `409 LEAVE_LOCKED`. `PATCH …/verify` hanya untuk pengajuan `pending`; keputusan yang sudah ada → `409 LEAVE_LOCKED`. Pengajuan memberi tahu PJ/kosma/wakosma; hasilnya memberi tahu mahasiswa |
| GET / PUT / DELETE | `/api/classes/:id/courses/:courseId/calendar-overrides[/:overrideId]` | Perubahan kalender per tanggal (`holiday`, `uts`, `uas`, `quiz`, `reschedule`) & `predictedLastDate`. `PUT` untuk tanggal hari ini atau sesudahnya memberi tahu semua anggota aktif kecuali pelaku. `GET /api/calendar` otomatis memprediksi akhir pertemuan sesuai checkpoint & menggeser saat `holiday`; event dari override menyertakan `overrideId` dan `overrideKind`. Checkpoint efektif = `currentMeeting` + pertemuan sesudah `current_meeting_on` sampai kemarin (ADR-039) |


