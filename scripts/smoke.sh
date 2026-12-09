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

echo "Semua smoke test lulus."
