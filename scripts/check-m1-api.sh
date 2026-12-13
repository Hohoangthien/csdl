#!/usr/bin/env bash
M1="${1:-100.69.9.103}"
base="http://${M1}:8000"
for path in "/" "/api/accounts?limit=3&cache=false" "/api/transactions/stats"; do
  echo "=== GET ${path} ==="
  curl -sS -m 20 -w "\nHTTP %{http_code} (${time_total}s)\n" "${base}${path}" | head -12
  echo
done