#!/usr/bin/env bash
# Kiem tra role tren MAY HIEN TAI (local) va/hoac ca 5 may qua Tailscale (cluster).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IPS="$ROOT/ips.env"
MODE="${1:-all}"

get_ip() {
  local key=$1
  grep "^${key}=" "$IPS" 2>/dev/null | head -1 | cut -d= -f2- | tr -d ' \r' || true
}

port_open() {
  local ip=$1 port=$2
  [[ -n "$ip" && -n "$port" ]] || return 1
  timeout 2 bash -c "echo >/dev/tcp/${ip}/${port}" 2>/dev/null
}

check_local() {
  echo "=== May hien tai (docker compose ps) ==="
  if [[ ! -f "$ROOT/.env" ]]; then
    echo "Chua co .env — chay ./scripts/merge-env.sh N hoac merge-env.ps1 truoc."
    return 1
  fi
  cd "$ROOT"
  docker compose ps -a --format 'table {{.Name}}\t{{.Status}}\t{{.Ports}}' 2>/dev/null || docker compose ps
  echo ""
  if docker compose exec -T crdb ./cockroach node status --insecure 2>/dev/null | head -20; then
    echo "(CRDB node status tu container crdb tren may nay)"
  else
    echo "(Chua co crdb running hoac cluster chua init)"
  fi
}

check_cluster() {
  [[ -f "$IPS" ]] || { echo "Thieu $IPS"; return 1; }
  echo "=== Kiem tra cong qua mang (ips.env) ==="
  printf "%-6s %-18s %-8s %s\n" "Máy" "IP" "Cổng" "TCP"
  printf "%-6s %-18s %-8s %s\n" "----" "--" "----" "---"

  probe() {
    local label=$1 ip=$2 port=$3
    if port_open "$ip" "$port"; then st="OK"; else st="--"; fi
    printf "%-6s %-18s %-8s %s\n" "$label" "$ip" "$port" "$st"
  }

  for n in 1 2 3 4 5; do
  ip="$(get_ip M${n}_IP)"
  probe "M$n CRDB" "$ip" 26257
  probe "M$n UI" "$ip" 8080
  done
  probe "M1 app" "$(get_ip M1_IP)" 8000
  probe "M3 Redis" "$(get_ip M3_IP)" 6379
  probe "M2 Redis" "$(get_ip M2_IP)" 6379
  probe "M4 Redis" "$(get_ip M4_IP)" 6379
  probe "M2 Sent" "$(get_ip M2_IP)" 26379
  probe "M5 Prom" "$(get_ip M5_IP)" 9090
  probe "M5 Graf" "$(get_ip M5_IP)" 3000

  echo ""
  echo "=== App HTTP (M1) ==="
  m1="$(get_ip M1_IP)"
  if curl -sf -m 3 -o /dev/null "http://${m1}:8000/"; then
    echo "http://${m1}:8000/ → OK"
  else
    echo "http://${m1}:8000/ → chua mo hoac loi"
  fi
}

cd "$ROOT"
case "$MODE" in
  local) check_local ;;
  cluster) check_cluster ;;
  all)
    check_local || true
    echo ""
    check_cluster ;;
  *)
    echo "Dung: $0 [local|cluster|all]" >&2
    exit 1
    ;;
esac