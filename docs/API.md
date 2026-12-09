# API — CampusFlow

Base path `/api`. Semua request/response JSON (UTF-8). Waktu dalam ISO 8601 dengan offset (server mengembalikan UTC `Z`). Semua endpoint kecuali yang bertanda 🌐 memerlukan cookie sesi (`401 UNAUTHENTICATED` jika tidak ada/kedaluwarsa).

Format error standar:
```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Periksa kembali isian kamu.", "fields": { "title": "Nama tugas wajib diisi" } } }
```
Kode: `VALIDATION_ERROR` 400, `UNAUTHENTICATED` 401, `INVALID_CREDENTIALS` 401, `NOT_FOUND` 404, `CONFLICT` 409, `RATE_LIMITED` 429, `INTERNAL` 500.

## Sistem
| Metode | Path | Keterangan |
|---|---|---|
| GET 🌐 | `/healthz` | (di luar `/api`) status app + DB |
| GET 🌐 | `/api/meta` | `{ appName, version, vapidPublicKey, registrationOpen }` |

## Auth
| Metode | Path | Body | Respons |
|---|---|---|---|
| POST 🌐 | `/api/auth/register` | `{ name, nim, email, password, studyProgram?, semester? }` | 201 `{ user }` + set cookie. 409 jika email/NIM terpakai. 403 `REGISTRATION_CLOSED` jika `REGISTRATION_OPEN=false` |
| POST 🌐 | `/api/auth/login` | `{ identifier, password }` (identifier = email atau NIM) | 200 `{ user }` + set cookie |
| POST | `/api/auth/logout` | — | 204, hapus sesi + clear cookie |
| GET | `/api/auth/me` | — | 200 `{ user }` |

`user` = `{ id, name, nim, email, studyProgram, faculty, university, semester, timezone, settings: { notify24h, notify3h, notifyDailyDigest }, createdAt }` (tanpa hash).

## Akun
| Metode | Path | Body |
|---|---|---|
| PATCH | `/api/me` | `{ name?, nim?, studyProgram?, faculty?, university?, semester? }` |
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
