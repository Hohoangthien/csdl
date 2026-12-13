#!/usr/bin/env bash
cd "$(dirname "$0")/.."
for h in 100.69.9.103:26257 100.80.151.97:26257 100.90.107.68:26257; do
  echo "=== $h ==="
  timeout 15 docker compose exec crdb ./cockroach sql --insecure --host="$h" -e 'SELECT 1 AS ok' 2>&1 | tail -4
done