#!/usr/bin/env bash
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=/dev/null
get_ip() { grep "^M${1}_IP=" "$ROOT/ips.env" | head -1 | cut -d= -f2- | tr -d ' \r'; }
for n in 1 2 3 4 5; do
  ip="$(get_ip "$n")"
  printf "M%s %s:26257 TCP " "$n" "$ip"
  timeout 2 bash -c "echo >/dev/tcp/${ip}/26257" 2>/dev/null && printf OK || printf --
  printf " | :8080/health "
  if curl -sf -m 4 "http://${ip}:8080/health?ready=1" >/dev/null; then
    echo ready
  else
    echo not_ready
  fi
done