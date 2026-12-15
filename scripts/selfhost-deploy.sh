#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────
#  رایوانا (Rayvana) — اسکریپت استقرار خودمیزبان
#  استفاده:
#    ./scripts/selfhost-deploy.sh            # حالت ساده (PGlite داخلی)
#    ./scripts/selfhost-deploy.sh local-ai   # + مدل محلی Ollama
#    ./scripts/selfhost-deploy.sh pro        # + PostgreSQL پایدار
# ─────────────────────────────────────────────────────────────
set -euo pipefail
cd "$(dirname "$0")/.."

MODE="${1:-simple}"
if [[ ! -f .env ]]; then
  cp .env.selfhost.example .env
  echo "⚠️  فایل .env ساخته شد. حالا JWT_SECRET را داخلش پر کن:"
  echo "    openssl rand -base64 48"
  exit 1
fi

if ! grep -q '^JWT_SECRET=.\+' .env; then
  echo "❌ مقدار JWT_SECRET در .env خالی است. با «openssl rand -base64 48» بساز و بگذار."
  exit 1
fi

case "$MODE" in
  simple)  docker compose up -d --build ;;
  local-ai) docker compose --profile local-ai up -d --build ;;
  pro)      docker compose --profile pro up -d --build ;;
  *) echo "حالت نامعتبر: $MODE (simple | local-ai | pro)"; exit 1 ;;
esac

echo "✅ رایوانا بالا آمد: http://localhost:${PORT:-8080}"
echo "   سلامت: curl http://localhost:${PORT:-8080}/api/health"
echo "   اگر SEED_DEMO_USER=true بوده: admin@rayvana.local / مقدار SEED_DEMO_PASSWORD"
echo "   بعد از اولین ورود، مقدار SEED_DEMO_USER را false کن و رمز مدیر را عوض کن."
