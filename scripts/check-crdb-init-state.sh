#!/usr/bin/env bash
# Doc thong diep /health tren :8080 — phan biet "waiting for cluster initialization" vs ready.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IPS="$ROOT/ips.env"
get_ip() { grep "^M${1}_IP=" "$IPS" 2>/dev/null | head -1 | cut -d= -f2- | tr -d ' \r'; }

echo "=== CRDB /health?ready=1 (tung may) ==="
for n in 1 2 3 4 5; do
  ip="$(get_ip "$n")"
  printf "M%s %-16s " "$n" "$ip"
  body="$(curl -sf -m 4 "http://${ip}:8080/health?ready=1" 2>/dev/null)" || { echo "curl_FAIL"; continue; }
  if echo "$body" | grep -q 'waiting for cluster initialization'; then
    echo "WAITING_INIT"
  elif echo "$body" | grep -q '"error"'; then
    echo "$body" | tr '\n' ' ' | head -c 120
    echo
  else
    echo "ready_or_other: $(echo "$body" | tr '\n' ' ' | head -c 80)"
  fi
done