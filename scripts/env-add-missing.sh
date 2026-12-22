#!/usr/bin/env bash
# Tambahkan ke .env hanya variabel yang ada di .env.example tetapi belum ada di .env.
# Nilai yang sudah ada TIDAK diubah. Cadangan .env dibuat dulu (izin 600).
# Pemakaian: ./scripts/env-add-missing.sh [--dry-run]
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
[[ -f .env && -f .env.example ]] || { echo "butuh .env dan .env.example" >&2; exit 1; }

missing=()
while IFS= read -r line; do
  key="${line%%=*}"
  grep -qE "^${key}=" .env || missing+=("$line")
done < <(grep -E '^[A-Z0-9_]+=' .env.example)

if ((${#missing[@]} == 0)); then echo "Tidak ada variabel yang kurang."; exit 0; fi
echo "Akan ditambahkan (${#missing[@]}):"
printf '  %s\n' "${missing[@]%%=*}"
[[ "${1:-}" == "--dry-run" ]] && exit 0

cp -p .env ".env.bak-$(date +%Y%m%d-%H%M%S)"
[[ -n "$(tail -c1 .env)" ]] && echo >> .env
{ echo "# --- ditambahkan dari .env.example pada $(date +%F) ---"; printf '%s\n' "${missing[@]}"; } >> .env
echo "Selesai. Isi nilainya di .env; cadangan: .env.bak-*"
