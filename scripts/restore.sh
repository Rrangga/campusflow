#!/usr/bin/env bash
# Restore database CampusFlow dari file hasil scripts/backup.sh.
# PERINGATAN: menimpa isi database tujuan (dump memakai DROP ... IF EXISTS).
#
# Pemakaian:
#   ./scripts/restore.sh backups/campusflow-YYYYmmdd-HHMM.sql.gz [--yes]
#
# Variabel opsional:
#   COMPOSE_FILES   file compose (default: compose.yaml)
#   RESTORE_DB      database tujuan (default: POSTGRES_DB). Harus sudah ada.
# Disarankan menghentikan app dulu: docker compose stop app
set -euo pipefail

cd "$(dirname "$0")/.."

file="${1:-}"
confirm="${2:-}"
if [[ -z "$file" || ! -f "$file" ]]; then
  echo "Pemakaian: $0 <backups/campusflow-*.sql.gz> [--yes]" >&2
  exit 1
fi

env_value() {
  local key="$1" val="${!1:-}"
  if [[ -z "$val" && -f .env ]]; then
    val="$(grep -E "^${key}=" .env | tail -n1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//')"
  fi
  printf '%s' "$val"
}

PGUSER_="$(env_value POSTGRES_USER)"
TARGET_DB="${RESTORE_DB:-$(env_value POSTGRES_DB)}"
if [[ -z "$PGUSER_" || -z "$TARGET_DB" ]]; then
  echo "restore: POSTGRES_USER/POSTGRES_DB tidak ditemukan (isi .env)" >&2
  exit 1
fi

gzip -t "$file"

compose_args=()
for f in ${COMPOSE_FILES:-compose.yaml}; do compose_args+=(-f "$f"); done

if [[ "$confirm" != "--yes" ]]; then
  read -r -p "Restore $file ke database '$TARGET_DB'? Data saat ini akan ditimpa. Ketik 'ya': " answer
  [[ "$answer" == "ya" ]] || { echo "Dibatalkan."; exit 1; }
fi

gunzip -c "$file" \
  | docker compose "${compose_args[@]}" exec -T db \
      psql -q -U "$PGUSER_" -d "$TARGET_DB" -v ON_ERROR_STOP=1 --single-transaction >/dev/null

echo "restore: $file -> $TARGET_DB selesai"
