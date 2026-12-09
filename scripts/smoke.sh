#!/usr/bin/env bash
# Smoke test end-to-end terhadap instance yang sedang berjalan.
# Pemakaian: ./scripts/smoke.sh            (BASE_URL default http://localhost:3000)
#            BASE_URL=https://campusflow.example.com ./scripts/smoke.sh
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:3000}"
BASE_URL="${BASE_URL%/}"
JAR="$(mktemp)"
BODY="$(mktemp)"
trap 'rm -f "$JAR" "$BODY"' EXIT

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
print("" if o is None else o)' "$BODY" "$1"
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

# --- Bersih-bersih: hapus akun smoke ---
expect 204 DELETE /api/me "{\"password\":\"$PASS\"}" "hapus akun smoke"

echo "Semua smoke test lulus."
