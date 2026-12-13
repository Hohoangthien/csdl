# MSI: Docker trong WSL, Tailscale tren Windows — WSL forward cong ra 127.0.0.1 Windows,
# khong ra IP Tailscale 100.x. Portproxy: listen IP Tailscale → 127.0.0.1 (WSL).
# Chay PowerShell Administrator tren M2. Can NODE_IP (Tailscale) trong .env hoac tham so -TailscaleIp
param(
  [string]$TailscaleIp = '',
  [switch]$Remove
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path

function Get-NodeIp {
  if ($TailscaleIp) { return $TailscaleIp.Trim() }
  $envFile = Join-Path $Root '.env'
  if (Test-Path $envFile) {
    foreach ($line in Get-Content $envFile) {
      if ($line -match '^NODE_IP=(.+)$') {
        $v = $Matches[1].Trim()
        if ($v -notmatch '^\$\{') { return $v }
      }
    }
  }
  foreach ($line in Get-Content (Join-Path $Root 'ips.env')) {
    if ($line -match '^M2_IP=(.+)$') { return $Matches[1].Trim() }
  }
  throw 'Khong tim thay NODE_IP — truyen -TailscaleIp 100.x.x.x'
}

$ip = Get-NodeIp
$ports = @(26257, 6379, 26379)

foreach ($p in $ports) {
  netsh interface portproxy delete v4tov4 listenaddress=$ip listenport=$p 2>$null | Out-Null
  if (-not $Remove) {
    netsh interface portproxy add v4tov4 listenaddress=$ip listenport=$p connectaddress=127.0.0.1 connectport=$p
    if (-not (Get-NetFirewallRule -DisplayName "BankLab portproxy $p" -ErrorAction SilentlyContinue)) {
      New-NetFirewallRule -DisplayName "BankLab portproxy $p" -Direction Inbound -Protocol TCP -LocalPort $p -Action Allow -Profile Any | Out-Null
    }
  }
}

Write-Host "Tailscale IP: $ip"
if ($Remove) { Write-Host 'Da xoa portproxy.'; exit 0 }
Write-Host 'Da them portproxy → 127.0.0.1. Kiem tra:'
Write-Host "  netsh interface portproxy show v4tov4"
Write-Host '  ./scripts/probe-m2-ports.sh (WSL)'