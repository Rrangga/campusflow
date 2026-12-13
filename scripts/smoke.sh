#!/usr/bin/env bash
# Smoke test end-to-end terhadap instance yang sedang berjalan.
# Pemakaian: ./scripts/smoke.sh            (BASE_URL default http://localhost:3000)
#            BASE_URL=https://campusflow.example.com ./scripts/smoke.sh
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:3000}"
BASE_URL="${BASE_URL%/}"
USER_JAR="$(mktemp)"
ADMIN_JAR="$(mktemp)"
MEMBER_JAR="$(mktemp)"
JAR="$USER_JAR"
BODY="$(mktemp)"
trap 'rm -f "$USER_JAR" "$ADMIN_JAR" "$MEMBER_JAR" "$BODY"' EXIT

as_user() { JAR="$USER_JAR"; }
as_member() { JAR="$MEMBER_JAR"; }
as_admin() { JAR="$ADMIN_JAR"; }
pass() { printf '  \033[32m✔\033[0m %s\n' "$1"; }
fail() { printf '  \033[31m✘ %s\033[0m\n' "$1" >&2; [ -s "$BODY" ] && { cat "$BODY" >&2; echo >&2; }; exit 1; }

# req METHOD PATH [JSON_BODY] → mencetak status HTTP, body ke $BODY
req() {
  local method="$1" path="$2" data="${3:-}"
  local args=(-sS -o "$BODY" -w '%{http_code}' -X "$method" -b "$JAR" -c "$JAR" -H "Origin: $BASE_URL")
  if [ -n "$data" ]; then args+=(-H 'Content-Type: application/json' --data "$data"); fi
  curl "${args[@]}" "$BASE_URL$path"
}
expect() { # expect STATUS METHOD PATH [BODY] DESC
  local want="$1" desc="$5" got
  got="$(req "$2" "$3" "${4:-}")"
  [ "$got" = "$want" ] && pass "$desc ($got)" || fail "$desc: harap $want, dapat $got"
}
json_field() { # json_field KEY.PATH → nilai dari $BODY (butuh jq atau python3)
  if command -v jq >/dev/null; then
    jq -r --arg p "$1" 'getpath($p | split(".") | map(if test("^[0-9]+$") then tonumber else . end)) // empty' "$BODY"
  else
    python3 -c 'import json,sys
o=json.load(open(sys.argv[1]))
for k in sys.argv[2].split("."):
    o=(o[int(k)] if isinstance(o,list) else o.get(k)) if o is not None else None
print("" if o is None else json.dumps(o) if isinstance(o, bool) else o)' "$BODY" "$1"
  fi
}

echo "Smoke test → $BASE_URL"

# --- Sistem ---
expect 200 GET /healthz "" "healthz"
[ "$(json_field db)" = "ok" ] && pass "db ok" || fail "db tidak ok"
code="$(curl -sS -o /dev/null -w '%{http_code}' "$BASE_URL/")"
[ "$code" = "200" ] && pass "halaman utama ($code)" || fail "halaman utama: $code"

# --- Akun ---
SUFFIX="$(date +%s)$RANDOM"
NIM="9${SUFFIX: -11}"
EMAIL="smoke-${SUFFIX}@example.com"
PASS="smoke-pass-${SUFFIX}"
expect 201 POST /api/auth/register "{\"name\":\"Smoke Test\",\"nim\":\"$NIM\",\"email\":\"$EMAIL\",\"password\":\"$PASS\"}" "register"
expect 200 GET /api/auth/me "" "me setelah register"
[ "$(json_field user.email)" = "$EMAIL" ] && pass "me = user baru" || fail "me tidak cocok"
expect 204 POST /api/auth/logout "" "logout"
expect 401 GET /api/auth/me "" "me setelah logout ditolak"
expect 401 POST /api/auth/login "{\"identifier\":\"$EMAIL\",\"password\":\"salah-password\"}" "login password salah"
expect 200 POST /api/auth/login "{\"identifier\":\"$NIM\",\"password\":\"$PASS\"}" "login via NIM"
expect 200 GET /api/auth/me "" "me setelah login"

# --- Tugas ---
DUE_LATE="$(date -u -d '+5 days' +%Y-%m-%dT10:00:00Z)"
DUE_SOON="$(date -u -d '+2 days' +%Y-%m-%dT10:00:00Z)"
expect 400 POST /api/tasks '{"title":"","course":""}' "tugas tidak lengkap ditolak"
[ "$(json_field error.fields.title)" = "Nama tugas wajib diisi" ] && pass "pesan per kolom" || fail "pesan validasi tidak sesuai"
expect 201 POST /api/tasks "{\"title\":\"Smoke B\",\"course\":\"Smoke\",\"dueAt\":\"$DUE_LATE\"}" "buat tugas B"
expect 201 POST /api/tasks "{\"title\":\"Smoke A\",\"course\":\"Smoke\",\"dueAt\":\"$DUE_SOON\",\"priority\":\"high\"}" "buat tugas A"
TASK_ID="$(json_field task.id)"
expect 200 GET /api/tasks "" "daftar tugas"
[ "$(json_field tasks.0.title)" = "Smoke A" ] && pass "urut deadline terdekat" || fail "urutan salah"
expect 200 PATCH "/api/tasks/$TASK_ID" '{"title":"Smoke A2"}' "edit tugas"
expect 200 POST "/api/tasks/$TASK_ID/cycle-status" "" "ubah status → doing"
[ "$(json_field task.status)" = "doing" ] && pass "status doing" || fail "status bukan doing"
expect 200 GET /api/tasks/summary "" "ringkasan tugas"
[ "$(json_field total)" = "2" ] && pass "summary total = 2" || fail "summary total salah"
expect 204 DELETE "/api/tasks/$TASK_ID" "" "hapus tugas"
expect 404 GET "/api/tasks/$TASK_ID" "" "tugas terhapus → 404"

# --- Jadwal kuliah, agenda, kalender (Sprint 3) ---
DOW="$(TZ=Asia/Jakarta date +%u)"
expect 400 POST /api/schedule "{\"course\":\"Smoke\",\"dayOfWeek\":$DOW,\"startTime\":\"10:00\",\"endTime\":\"09:00\"}" "jadwal jam selesai < mulai ditolak"
expect 201 POST /api/schedule "{\"course\":\"Smoke Kuliah\",\"dayOfWeek\":$DOW,\"startTime\":\"08:00\",\"endTime\":\"09:40\",\"room\":\"A-1\"}" "buat jadwal kuliah hari ini"
CLASS_ID="$(json_field schedule.id)"
expect 200 GET /api/schedule/today "" "jadwal hari ini"
[ "$(json_field classes.0.course)" = "Smoke Kuliah" ] && pass "jadwal hari ini berisi kelas baru" || fail "jadwal hari ini kosong"
AGENDA_DATE="$(TZ=Asia/Jakarta date -d '+3 days' +%Y-%m-%d)"
expect 201 POST /api/agendas "{\"title\":\"Smoke UTS\",\"type\":\"exam\",\"date\":\"$AGENDA_DATE\",\"time\":\"13:00\"}" "buat agenda ujian"
AGENDA_ID="$(json_field agenda.id)"
expect 200 PATCH "/api/agendas/$AGENDA_ID" '{"title":"Smoke UTS 2"}' "edit agenda"
expect 200 GET "/api/calendar?month=${AGENDA_DATE:0:7}" "" "kalender bulan agenda"
if command -v jq >/dev/null; then
  jq -e --arg d "$AGENDA_DATE" '[.events[] | select(.type=="exam" and .date==$d and .title=="Smoke UTS 2")] | length == 1' "$BODY" >/dev/null \
    && pass "kalender memuat agenda" || fail "agenda tidak ada di kalender"
  jq -e '[.events[] | select(.type=="class" and .title=="Smoke Kuliah")] | length >= 1' "$BODY" >/dev/null \
    && pass "kalender memuat kelas mingguan" || fail "kelas tidak ada di kalender"
else
  grep -q 'Smoke UTS 2' "$BODY" && pass "kalender memuat agenda" || fail "agenda tidak ada di kalender"
fi
expect 400 GET "/api/calendar?month=2026-13" "" "bulan tidak valid ditolak"
expect 204 DELETE "/api/agendas/$AGENDA_ID" "" "hapus agenda"
expect 204 DELETE "/api/schedule/$CLASS_ID" "" "hapus jadwal"
expect 404 GET "/api/schedule/$CLASS_ID" "" "jadwal terhapus → 404"

# --- Asisten & informasi ---
expect 200 POST /api/assistant '{"message":"Apa deadline tugas terdekat saya?"}' "asisten: deadline terdekat"
[ "$(json_field intent)" = "next_deadline" ] && pass "intent next_deadline" || fail "intent salah"
expect 400 POST /api/assistant '{"message":""}' "asisten: pesan kosong ditolak"
expect 200 GET /api/information "" "informasi"
[ "$(json_field items.0.sample)" = "true" ] && pass "informasi berlabel sample" || fail "informasi tanpa flag sample"

# --- Push & notifikasi (Sprint 4) ---
code="$(curl -sS -o /dev/null -w '%{http_code};%header{cache-control};%header{service-worker-allowed};%header{server}' "$BASE_URL/sw.js")"
case "$code" in
  "200;no-cache;/;"*) pass "sw.js no-cache + Service-Worker-Allowed" ;;
  # Cloudflare mengganti Cache-Control untuk browser (ADR-028), tetapi tetap memvalidasi ulang ke origin.
  "200;max-age="*";/;cloudflare") pass "sw.js tersaji lewat Cloudflare + Service-Worker-Allowed" ;;
  *) fail "sw.js header salah: $code" ;;
esac
code="$(curl -sS -o /dev/null -w '%{http_code}' "$BASE_URL/manifest.webmanifest")"
[ "$code" = "200" ] && pass "manifest ($code)" || fail "manifest: $code"
expect 200 GET /api/push/vapid-public-key "" "VAPID public key"
[ -n "$(json_field key)" ] && pass "VAPID key tersedia" || fail "VAPID key kosong"
expect 400 POST /api/push/subscriptions '{"endpoint":"https://evil.example/x","keys":{"p256dh":"a","auth":"b"}}' "endpoint push asing ditolak"
expect 200 GET /api/push/subscriptions "" "daftar perangkat"
DUE_3H="$(date -u -d '+2 hours' +%Y-%m-%dT%H:%M:00Z)"
expect 201 POST /api/tasks "{\"title\":\"Smoke Pengingat\",\"course\":\"Smoke\",\"dueAt\":\"$DUE_3H\"}" "buat tugas due +2 jam"
REMIND_TASK="$(json_field task.id)"
code="$(req POST /api/dev/run-reminders)"
if [ "$code" = "200" ]; then
  pass "dev: jalankan job pengingat ($code)"
  expect 200 GET "/api/notifications?unread=true" "" "notifikasi belum dibaca"
  if command -v jq >/dev/null; then
    jq -e --arg id "$REMIND_TASK" '[.items[] | select(.taskId==$id and .kind=="reminder_3h")] | length == 1' "$BODY" >/dev/null \
      && pass "notifikasi 3 jam tercatat" || fail "notifikasi 3 jam tidak ada"
  fi
  expect 200 POST /api/dev/run-reminders "" "job diulang"
  [ "$(json_field reminders.created)" = "0" ] && pass "job ulang tidak menggandakan" || fail "notifikasi ganda"
  expect 204 POST /api/notifications/read-all "" "tandai semua dibaca"
  expect 200 GET /api/notifications "" "notifikasi"
  [ "$(json_field unreadCount)" = "0" ] && pass "unreadCount = 0" || fail "unreadCount bukan 0"
else
  pass "dev endpoint nonaktif ($code) — lewati uji job (DEV_ENDPOINTS=false)"
fi
expect 204 DELETE "/api/tasks/$REMIND_TASK" "" "hapus tugas pengingat"

# --- Kelas (Sprint Kelas): kosma = akun smoke, anggota = akun kedua ---
KELAS="Smoke ${SUFFIX: -8}"
TODAY="$(TZ=Asia/Jakarta date +%Y-%m-%d)"
expect 400 POST /api/classes '{"name":"X"}' "kelas tidak lengkap ditolak"
expect 201 POST /api/classes "{\"name\":\"$KELAS\",\"university\":\"Uji\",\"faculty\":\"Uji\",\"studyProgram\":\"Uji\"}" "buat kelas"
KELAS_ID="$(json_field class.id)"
KODE="$(json_field class.joinCode)"
[[ "$KODE" =~ ^[A-HJ-NP-Z2-9]{8}$ ]] && pass "kode kelas 8 karakter" || fail "kode kelas salah: $KODE"
expect 201 POST "/api/classes/$KELAS_ID/courses" "{\"name\":\"Smoke Matkul\",\"meetings\":[{\"dayOfWeek\":$DOW,\"startTime\":\"08:00\",\"endTime\":\"09:40\"}]}" "kosma menambah mata kuliah"
COURSE="/api/classes/$KELAS_ID/courses/$(json_field course.id)"
code="$(curl -sS -o "$BODY" -w '%{http_code}' "$BASE_URL/j/$KODE")"
[ "$code" = "200" ] && grep -q 'og:title' "$BODY" && grep -q "$KELAS" "$BODY" && pass "tautan ajakan memuat pratinjau" || fail "tautan ajakan salah: $code"
code="$(curl -sS -o "$BODY" -w '%{http_code}' "$BASE_URL/api/classes/preview/$KODE")"
[ "$code" = "200" ] && [ "$(json_field class.name)" = "$KELAS" ] && pass "pratinjau publik" || fail "pratinjau publik: $code"

as_member
expect 201 POST /api/auth/register "{\"name\":\"Smoke Anggota\",\"nim\":\"8${NIM:1}\",\"email\":\"anggota-$EMAIL\",\"password\":\"$PASS\"}" "register anggota"
expect 404 GET "/api/classes/$KELAS_ID" "" "bukan anggota → 404"
expect 200 POST /api/classes/join "{\"code\":\"$KODE\"}" "gabung dengan kode"
expect 200 GET /api/schedule/today "" "jadwal anggota"
grep -q 'Smoke Matkul' "$BODY" && pass "jadwal kelas muncul di anggota" || fail "jadwal kelas tidak muncul"
expect 403 POST "$COURSE/posts" '{"kind":"info","title":"X","body":"X"}' "anggota biasa tidak bisa memposting"
expect 201 POST "$COURSE/attendance" "{\"meetingDate\":\"$TODAY\",\"status\":\"hadir\"}" "anggota melapor kehadiran dosen"
[ "$(json_field report.verified)" != "true" ] && pass "laporan anggota belum terverifikasi" || fail "laporan anggota langsung terverifikasi"
REPORT_ID="$(json_field report.id)"

as_user
expect 201 POST "$COURSE/posts" "{\"kind\":\"assignment\",\"title\":\"Smoke Penugasan\",\"body\":\"Kerjakan.\",\"dueAt\":\"$DUE_LATE\"}" "kosma membuat penugasan"
POST_ID="$(json_field post.id)"
expect 200 POST "$COURSE/attendance/$REPORT_ID/verify" "" "kosma memverifikasi kehadiran"

as_member
expect 200 GET "$COURSE" "" "halaman mata kuliah"
[ "$(json_field attendance.report.verified)" = "true" ] && pass "label Diverifikasi PJ" || fail "kehadiran belum terverifikasi"
KELAS_TASK="$(json_field posts.0.assignment.task.id)"
[ -n "$KELAS_TASK" ] && pass "penugasan menjadi tugas anggota" || fail "tugas turunan tidak ada"
expect 403 PATCH "/api/tasks/$KELAS_TASK" '{"title":"Diubah"}' "tugas kelas tidak bisa diedit"
expect 200 PATCH "/api/tasks/$KELAS_TASK" '{"status":"done"}' "anggota menyelesaikan tugas kelas"
expect 200 GET /api/classes/overview "" "ringkasan kelas di Beranda"

as_user
expect 200 GET "$COURSE/posts/$POST_ID/progress" "" "progres agregat"
[ "$(json_field progress.done)" = "1" ] && ! grep -q 'Smoke Anggota' "$BODY" && pass "progres: 1 selesai, tanpa nama" || fail "progres salah"

as_member
expect 204 POST "/api/classes/$KELAS_ID/leave" "" "anggota keluar kelas"
expect 404 GET "/api/tasks/$KELAS_TASK" "" "tugas turunan ikut hilang"

# --- Asisten AI: hanya status; chat tidak dipanggil agar tidak menimbulkan biaya ---
expect 200 GET /api/ai/quota "" "kuota AI"
pass "AI aktif: $(json_field enabled)"
expect 400 POST /api/ai/messages/x/feedback '{"value":5}' "feedback AI tidak valid ditolak"
expect 204 DELETE /api/me "{\"password\":\"$PASS\"}" "hapus akun anggota"

as_user
expect 400 DELETE "/api/classes/$KELAS_ID" '{"confirmName":"salah"}' "hapus kelas dengan nama salah ditolak"
expect 204 DELETE "/api/classes/$KELAS_ID" "{\"confirmName\":\"$KELAS\"}" "hapus kelas"

# --- Panel peneliti: formulir ---
# Butuh akun peneliti: SMOKE_ADMIN_EMAIL + SMOKE_ADMIN_PASSWORD (mis. akun demo admin@campusflow.local / DEMO_PASSWORD).
expect 403 GET /api/admin/stats "" "mahasiswa → API peneliti 403"
if [ -n "${SMOKE_ADMIN_EMAIL:-}" ] && [ -n "${SMOKE_ADMIN_PASSWORD:-}" ]; then
  as_admin
  expect 200 POST /api/auth/login "{\"identifier\":\"$SMOKE_ADMIN_EMAIL\",\"password\":\"$SMOKE_ADMIN_PASSWORD\"}" "login peneliti"
  [ "$(json_field user.role)" = "admin" ] && pass "peran peneliti" || fail "akun SMOKE_ADMIN_EMAIL bukan peneliti"
  expect 200 GET /api/admin/stats "" "statistik formulir"
  PREV_SURVEY="$(json_field activeSurvey.id)"
  expect 404 GET /api/admin/users "" "endpoint admin lama sudah tidak ada"

  # Formulir: jeda 3600 detik agar popup tidak sempat muncul ke mahasiswa sungguhan saat smoke di produksi
  expect 201 POST /api/admin/surveys '{"title":"Smoke Formulir","delaySeconds":3600,"questions":[{"id":"q1","type":"single","label":"Pilih satu","required":true,"options":["A","B"]},{"id":"q2","type":"short_text","label":"Komentar","required":false}]}' "peneliti membuat formulir"
  SURVEY_ID="$(json_field survey.id)"
  expect 200 POST "/api/admin/surveys/$SURVEY_ID/activate" "" "aktifkan formulir"
  as_user
  expect 200 GET /api/survey/active "" "mahasiswa: formulir aktif"
  [ "$(json_field survey.id)" = "$SURVEY_ID" ] && [ "$(json_field prompt.eligible)" = "true" ] && pass "formulir aktif & eligible" || fail "formulir aktif salah"
  expect 400 POST "/api/survey/$SURVEY_ID/responses" '{"consent":true,"answers":{"q1":"Z"}}' "opsi tidak dikenal ditolak"
  expect 201 POST "/api/survey/$SURVEY_ID/responses" '{"consent":true,"answers":{"q1":"B","q2":"=1+1"},"durationSeconds":12}' "mahasiswa kirim jawaban"
  expect 409 POST "/api/survey/$SURVEY_ID/responses" '{"consent":true,"answers":{"q1":"A"}}' "kirim kedua kali ditolak"
  as_admin
  expect 200 GET "/api/admin/surveys/$SURVEY_ID/summary" "" "ringkasan formulir"
  [ "$(json_field completed)" = "1" ] && [ "$(json_field questions.0.counts.B)" = "1" ] && pass "ringkasan: 1 jawaban, opsi B" || fail "ringkasan salah"
  curl -sS -o "$BODY" -b "$ADMIN_JAR" "$BASE_URL/api/admin/surveys/$SURVEY_ID/export.csv?anonymous=true"
  head -c 3 "$BODY" | od -An -tx1 | grep -q 'ef bb bf' && grep -q '"R001"' "$BODY" && grep -q "\"'=1+1\"" "$BODY" && ! grep -q 'Smoke Test' "$BODY" \
    && pass "ekspor CSV anonim (BOM, R001, cegah injection)" || fail "ekspor CSV anonim salah"

  expect 204 DELETE "/api/admin/surveys/$SURVEY_ID?confirm=true" "" "hapus formulir smoke"
  if [ -n "$PREV_SURVEY" ]; then
    expect 200 POST "/api/admin/surveys/$PREV_SURVEY/activate" "" "pulihkan formulir aktif sebelumnya"
  fi
  expect 204 POST /api/auth/logout "" "logout peneliti"
  as_user
else
  pass "SMOKE_ADMIN_EMAIL/SMOKE_ADMIN_PASSWORD kosong — lewati uji peneliti"
fi

# --- Bersih-bersih: hapus akun smoke ---
expect 204 DELETE /api/me "{\"password\":\"$PASS\"}" "hapus akun smoke"

echo "Semua smoke test lulus."
