#!/usr/bin/env bash
# Backup database CampusFlow: pg_dump lewat `docker compose exec -T db`, gzip,
# simpan di ./backups/campusflow-YYYYmmdd-HHMM.sql.gz, hapus backup > 14 hari.
#
# Pemakaian:
#   ./scripts/backup.sh
#   crontab: 0 2 * * * cd /path/campusflow && ./scripts/backup.sh >> backups/backup.log 2>&1
#
# Variabel opsional:
#   COMPOSE_FILES   file compose (default: compose.yaml), mis. "compose.yaml compose.dev.yaml"
#   BACKUP_DIR      folder tujuan (default: ./backups)
#   RETENTION_DAYS  lama simpan (default: 14)
set -euo pipefail

cd "$(dirname "$0")/.."

env_value() {
  # Ambil nilai KEY dari environment, atau dari .env jika tidak diset.
  local key="$1" val="${!1:-}"
  if [[ -z "$val" && -f .env ]]; then
    val="$(grep -E "^${key}=" .env | tail -n1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//')"
  fi
  printf '%s' "$val"
}

PGUSER_="$(env_value POSTGRES_USER)"
PGDB_="$(env_value POSTGRES_DB)"
if [[ -z "$PGUSER_" || -z "$PGDB_" ]]; then
  echo "backup: POSTGRES_USER/POSTGRES_DB tidak ditemukan (isi .env)" >&2
  exit 1
fi

compose_args=()
for f in ${COMPOSE_FILES:-compose.yaml}; do compose_args+=(-f "$f"); done

BACKUP_DIR="${BACKUP_DIR:-backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

stamp="$(date +%Y%m%d-%H%M)"
target="$BACKUP_DIR/campusflow-$stamp.sql.gz"
tmp="$target.partial"
trap 'rm -f "$tmp"' EXIT

umask 077
docker compose "${compose_args[@]}" exec -T db \
  pg_dump -U "$PGUSER_" -d "$PGDB_" --clean --if-exists --no-owner --no-privileges \
  | gzip -9 > "$tmp"

# Validasi minimal: arsip utuh dan berisi dump PostgreSQL.
gzip -t "$tmp"
header="$(gunzip -c "$tmp" 2>/dev/null | head -n 20 || true)"
if ! grep -q "PostgreSQL database dump" <<<"$header"; then
  echo "backup: hasil dump tidak valid" >&2
  exit 1
fi
mv "$tmp" "$target"
trap - EXIT

find "$BACKUP_DIR" -maxdepth 1 -name 'campusflow-*.sql.gz' -type f -mtime +"$RETENTION_DAYS" -print -delete \
  | sed 's/^/backup: hapus lama /'

echo "backup: $(date -Iseconds) $target ($(du -h "$target" | cut -f1))"
