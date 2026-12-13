#!/usr/bin/env bash
# Backup berkala: dump DB produksi + salinan berkas penting (.env, compose, kode ber-versi).
# Retensi default 7 hari. Dipanggil dari cron; keluaran dicatat di backups/backup.log.
#
# Crontab (setiap hari 02:00 dan 14:00):
#   0 2,14 * * * /home/pikat/campusflow/scripts/backup-auto.sh >> /home/pikat/campusflow/backups/backup.log 2>&1
#
# Variabel opsional: BACKUP_DIR (default ./backups), RETENTION_DAYS (default 7)
set -euo pipefail

cd "$(dirname "$0")/.."
export BACKUP_DIR="${BACKUP_DIR:-backups}"
export RETENTION_DAYS="${RETENTION_DAYS:-7}"
umask 077
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

# 1. Dump database (backup.sh memvalidasi dan menghapus dump lebih lama dari RETENTION_DAYS).
./scripts/backup.sh

# 2. Berkas penting: .env, compose, dan kode yang terlacak git (tanpa node_modules/dist/backups).
stamp="$(date +%Y%m%d-%H%M)"
files="$BACKUP_DIR/campusflow-files-$stamp.tar.gz"
tmp="$files.partial"
trap 'rm -f "$tmp"' EXIT
{ git ls-files; for f in .env compose.yaml compose.dev.yaml compose.devstack.yaml; do [[ -f "$f" ]] && echo "$f"; done; } \
  | sort -u | tar -czf "$tmp" -T -
gzip -t "$tmp"
mv "$tmp" "$files"
trap - EXIT

# 3. Retensi untuk arsip berkas.
find "$BACKUP_DIR" -maxdepth 1 -name 'campusflow-files-*.tar.gz' -type f -mtime +"$RETENTION_DAYS" -print -delete \
  | sed 's/^/backup: hapus lama /'

echo "backup: $(date -Iseconds) $files ($(du -h "$files" | cut -f1))"
