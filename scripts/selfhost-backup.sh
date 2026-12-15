#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────
#  پشتیبان‌گیری از دیتابیس رایوانا در استقرار خودمیزبان
#  استفاده: ./scripts/selfhost-backup.sh [مسیر-خروجی]
# ─────────────────────────────────────────────────────────────
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-backups}"
mkdir -p "$OUT"
STAMP="$(date +%Y%m%d-%H%M%S)"

if [[ -n "${DATABASE_URL:-}" ]] || grep -q '^DATABASE_URL=.\+' .env 2>/dev/null; then
  # PostgreSQL بیرونی/پروفایل pro
  SRC_URL="$(grep '^DATABASE_URL=' .env | cut -d= -f2-)"
  docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-rayvana}" "${POSTGRES_DB:-rayvana}" \
    > "$OUT/rayvana-postgres-$STAMP.sql"
  echo "✅ پشتیبان Postgres: $OUT/rayvana-postgres-$STAMP.sql"
else
  # PGlite داخل کانتینر: کل پوشه‌ی داده را آرشیو می‌کنیم
  docker compose exec -T rayvana tar czf - -C /data pg > "$OUT/rayvana-pglite-$STAMP.tar.gz"
  echo "✅ پشتیبان PGlite: $OUT/rayvana-pglite-$STAMP.tar.gz"
fi

echo "برای بازگردانی Postgres:  docker compose exec -T postgres psql -U ${POSTGRES_USER:-rayvana} ${POSTGRES_DB:-rayvana} < فایل.sql"
echo "برای بازگردانی PGlite:   docker compose cp فایل.tar.gz rayvana:/tmp/restore.tar.gz && docker compose exec rayvana tar xzf /tmp/restore.tar.gz -C /data"
