#!/usr/bin/env bash
# Ghép ips.env + mN.env -> .env (tương đương merge-env.ps1 cho WSL/Linux).
set -euo pipefail

usage() {
  echo "Dung: $0 <1|2|3|4|5>" >&2
  exit 1
}

[[ $# -eq 1 ]] || usage
N="$1"
[[ "$N" =~ ^[1-5]$ ]] || usage

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IPS="$ROOT/ips.env"
ROLE="$ROOT/m${N}.env"
OUT="$ROOT/.env"

[[ -f "$IPS" ]] || { echo "Thieu ips.env tai $IPS" >&2; exit 1; }
[[ -f "$ROLE" ]] || { echo "Thieu m${N}.env tai $ROLE" >&2; exit 1; }

if grep -qE '^M[1-5]_IP=100\.x\.x\.[0-9]' "$IPS" 2>/dev/null; then
  echo "ips.env con IP mau (100.x.x.1 ...). Dien IP Tailscale that (tailscale ip -4 tren tung may)." >&2
  exit 1
fi
for i in 1 2 3 4 5; do
  if ! grep -qE "^M${i}_IP=100\\." "$IPS" 2>/dev/null; then
    echo "Thieu hoac sai M${i}_IP trong ips.env (can dang 100.... Tailscale)." >&2
    exit 1
  fi
done

# Xuong dong giua ips.env va mN.env (tranh dinh dong CRDB_VERSION voi comment)
{ cat "$IPS"; echo; cat "$ROLE"; } > "$OUT"
echo "Da tao .env cho M$N -> $OUT"