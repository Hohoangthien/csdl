#!/usr/bin/env bash
# Drop database bank + nạp lại seed.sql — chạy trong WSL/Linux (Docker Desktop).
# Không chạy cockroach init.
set -euo pipefail

MODE="${1:-local5}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "==> Thu muc: $ROOT"
echo "==> Che do: $MODE"

if [[ "$MODE" == "5may" ]]; then
  echo "Chay tren may Linux co merge-env / docker compose 5 may (khong dung script nay tu WSL tren Windows)."
  CRDB=crdb
  DC=(docker compose)
else
  CRDB=crdb1
  DC=(docker compose -f docker-compose.local5.yml)
fi

echo "==> DROP DATABASE bank ..."
"${DC[@]}" exec -T "$CRDB" ./cockroach sql --insecure < "$ROOT/scripts/drop_bank.sql"

echo "==> Nap seed.sql (co the mat vai phut) ..."
"${DC[@]}" exec -T "$CRDB" ./cockroach sql --insecure < "$ROOT/seed.sql"

echo "==> Kiem tra ten khach ..."
"${DC[@]}" exec "$CRDB" ./cockroach sql --insecure -e "USE bank; SELECT full_name FROM customers LIMIT 5;"

if [[ "$MODE" == "local5" ]]; then
  echo "==> Xoa cache Redis ..."
  "${DC[@]}" exec redis1 redis-cli FLUSHDB || true
  echo "==> Restart app ..."
  "${DC[@]}" restart app
fi

echo "Xong."