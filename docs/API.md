# API — CampusFlow

Base path `/api`. Semua request/response JSON (UTF-8). Waktu dalam ISO 8601 dengan offset (server mengembalikan UTC `Z`). Semua endpoint kecuali yang bertanda 🌐 memerlukan cookie sesi (`401 UNAUTHENTICATED` jika tidak ada/kedaluwarsa).

Format error standar:
```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Periksa kembali isian kamu.", "fields": { "title": "Nama tugas wajib diisi" } } }
```
Kode: `VALIDATION_ERROR` 400, `UNAUTHENTICATED` 401, `INVALID_CREDENTIALS` 401, `FORBIDDEN` 403, `ACCOUNT_DISABLED` 403, `ASSIGNED_TASK_READONLY` 403, `NOT_FOUND` 404, `CONFLICT` 409, `SURVEY_LOCKED` 409, `ALREADY_RESPONDED` 409, `CONFIRM_REQUIRED` 409, `RATE_LIMITED` 429, `INTERNAL` 500.

## Sistem
| Metode | Path | Keterangan |
|---|---|---|
| GET 🌐 | `/healthz` | (di luar `/api`) status app + DB |
| GET 🌐 | `/api/meta` | `{ appName, version, vapidPublicKey, registrationOpen }` |

## Auth
| Metode | Path | Body | Respons |
|---|---|---|---|
| POST 🌐 | `/api/auth/register` | `{ name, nim, email, password, studyProgram?, classGroup?, semester? }` | 201 `{ user }` + set cookie. 409 jika email/NIM terpakai. 403 `REGISTRATION_CLOSED` jika `REGISTRATION_OPEN=false` |
| POST 🌐 | `/api/auth/login` | `{ identifier, password }` (identifier = email atau NIM) | 200 `{ user }` + set cookie |
| POST 🌐 | `/api/auth/forgot` | `{ identifier }` | 202 `{ ok: true }`, sama untuk akun yang ada maupun tidak. 403 `EMAIL_DISABLED` jika `EMAIL_ENABLED=false` |
| POST 🌐 | `/api/auth/reset` | `{ token, password }` (token dari tautan `/#reset?token=…`) | 204, semua sesi user dihapus. 400 `RESET_INVALID` jika tautan terpakai/kedaluwarsa |
| POST 🛡 admin | `/api/admin/users/:id/reset-link` | — | 201 `{ url, expiresAt }` (24 jam, sekali pakai; tautan lama batal). 409 jika akun nonaktif |
| POST | `/api/auth/logout` | — | 204, hapus sesi + clear cookie |
| GET | `/api/auth/me` | — | 200 `{ user }` |

`user` = `{ id, name, nim, email, studyProgram, classGroup, faculty, university, semester, timezone, role, settings: { notify24h, notify3h, notifyDailyDigest }, createdAt }` (tanpa hash). `role` = `student` | `admin`. Login akun nonaktif → 403 `ACCOUNT_DISABLED` "Akun dinonaktifkan. Hubungi admin."

## Akun
| Metode | Path | Body |
|---|---|---|
| PATCH | `/api/me` | `{ name?, nim?, studyProgram?, classGroup?, faculty?, university?, semester? }` (ubah kelas/prodi → penugasan yang cocok ikut ditambahkan) |
| PATCH | `/api/me/settings` | `{ notify24h?, notify3h?, notifyDailyDigest? }` |
| POST | `/api/me/password` | `{ currentPassword, newPassword }` → 204 |
| DELETE | `/api/me` | `{ password }` → 204, semua data terhapus, cookie dihapus |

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

## Tugas dari admin
Setiap `task` punya `assignment: null | { id, createdByName }`. Untuk tugas ber-assignment, PATCH selain `status` dan DELETE → 403 `ASSIGNED_TASK_READONLY` "Tugas dari admin tidak bisa diubah atau dihapus".

## Formulir — mahasiswa
| Metode | Path | Keterangan |
|---|---|---|
| GET | `/api/survey/active` | `{ survey: null, prompt: null }` bila tidak ada formulir aktif; selain itu `{ survey: { id, title, description, consentText, questions }, prompt: { eligible, canRespond, delaySeconds, status, snoozeUntil } }`. `eligible=false` untuk admin, sudah mengisi, dismissed, atau masih snooze. `canRespond` = mahasiswa yang belum mengisi (tautan Profil) |
| POST | `/api/survey/:id/prompt` | `{ action: 'shown' \| 'snooze' \| 'dismiss' }` → `{ prompt }`. Snooze = 24 jam. Admin → 403, formulir tidak aktif → 404 |
| POST | `/api/survey/:id/responses` | `{ consent: true, answers: { [questionId]: string \| string[] \| number }, durationSeconds? }` → 201 `{ response: { id, createdAt } }`. Wajib kosong / opsi tak dikenal / skala di luar 1–5 / teks > 300 (singkat) atau > 3000 (panjang) → 400 dengan `fields["answers.<id>"]`. Kedua kali → 409 `ALREADY_RESPONDED` |

`questions[]` = `{ id, type: 'single'|'multiple'|'scale'|'short_text'|'long_text', label, required, options? (2–10, single/multiple), scaleMin: 1, scaleMax: 5, minLabel?, maxLabel? }`, maksimal 40.

## Admin (`requireAuth` + `requireAdmin`; non-admin → 403 di semua `/api/admin/*`)
| Metode | Path | Keterangan |
|---|---|---|
| GET | `/api/admin/stats` | `{ students, activeLast7d, assignments, activeSurvey: { id, title, responses, responseRate } \| null }` |
| GET | `/api/admin/options` | `{ classGroups, studyPrograms }` (nilai unik dari mahasiswa aktif) |
| GET | `/api/admin/users?q=&classGroup=&studyProgram=&role=&page=` | `{ items, total, page, pageSize: 20 }` |
| PATCH | `/api/admin/users/:id` | `{ role?, isActive? }` → `{ user }`. Diri sendiri / admin aktif terakhir → 409 |
| POST | `/api/admin/assignments/preview` | `{ target }` → `{ recipients }` |
| GET | `/api/admin/assignments` | `{ items: [{ …, target: { type, value }, createdByName, progress: { total, todo, doing, done, percentDone } }] }` |
| POST | `/api/admin/assignments` | `{ title, course, description?, dueAt (masa depan), priority?, target: { type: 'all' } \| { type: 'class_group' \| 'study_program', value } \| { type: 'users', userIds } }` → 201 `{ assignment, recipients }` |
| GET | `/api/admin/assignments/:id` | `{ assignment, recipients: [{ userId, name, nim, email, classGroup, studyProgram, taskId, status, completedAt }] }` |
| PATCH | `/api/admin/assignments/:id` | konten saja (`title, course, description, dueAt, priority`); status mahasiswa tidak berubah |
| DELETE | `/api/admin/assignments/:id` | 204, tugas turunan + notifikasinya ikut terhapus |
| GET | `/api/admin/assignments/:id/export.csv` | rekap CSV (`penugasan-{slug}-{YYYYMMDD}.csv`) |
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
