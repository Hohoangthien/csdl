# Kiem tra role tren may hien tai + cong 5 may (Tailscale). Windows, khong can WSL.
param(
    [ValidateSet('local', 'cluster', 'all')]
    [string]$Mode = 'all'
)

$ErrorActionPreference = 'Continue'
$Root = Split-Path $PSScriptRoot -Parent
$IpsFile = Join-Path $Root 'ips.env'

function Get-LabIp([string]$Key) {
    $line = Select-String -Path $IpsFile -Pattern "^${Key}=" -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $line) { return '' }
    ($line.Line -split '=', 2)[1].Trim()
}

function Test-LabPort([string]$Ip, [int]$Port) {
    if (-not $Ip) { return $false }
    try {
        return (Test-NetConnection -ComputerName $Ip -Port $Port -WarningAction SilentlyContinue).TcpTestSucceeded
    } catch { return $false }
}

function Show-Local {
    Write-Host '=== May hien tai (docker compose ps) ===' -ForegroundColor Cyan
    if (-not (Test-Path "$Root\.env")) {
        Write-Host 'Chua co .env — chay .\merge-env.ps1 -Machine N truoc.'
        return
    }
    Push-Location $Root
    docker compose ps -a
  try {
    docker compose exec crdb ./cockroach node status --insecure 2>$null
  } catch { Write-Host '(CRDB chua chay hoac chua init)' }
    Pop-Location
}

function Show-Cluster {
    if (-not (Test-Path $IpsFile)) { Write-Host "Thieu $IpsFile"; return }
    Write-Host '=== Kiem tra cong (ips.env) ===' -ForegroundColor Cyan
    $checks = @(
        @{ L = 'M1 CRDB'; K = 'M1_IP'; P = 26257 },
        @{ L = 'M1 app';  K = 'M1_IP'; P = 8000 },
        @{ L = 'M2 CRDB'; K = 'M2_IP'; P = 26257 },
        @{ L = 'M2 Redis'; K = 'M2_IP'; P = 6379 },
        @{ L = 'M2 Sent'; K = 'M2_IP'; P = 26379 },
        @{ L = 'M3 CRDB'; K = 'M3_IP'; P = 26257 },
        @{ L = 'M3 Redis'; K = 'M3_IP'; P = 6379 },
        @{ L = 'M4 CRDB'; K = 'M4_IP'; P = 26257 },
        @{ L = 'M4 Redis'; K = 'M4_IP'; P = 6379 },
        @{ L = 'M5 CRDB'; K = 'M5_IP'; P = 26257 },
        @{ L = 'M5 Prom'; K = 'M5_IP'; P = 9090 },
        @{ L = 'M5 Graf'; K = 'M5_IP'; P = 3000 }
    )
    foreach ($c in $checks) {
        $ip = Get-LabIp $c.K
        $ok = Test-LabPort $ip $c.P
        $mark = if ($ok) { 'OK' } else { '--' }
        Write-Host ("{0,-12} {1,-16} :{2,-6} {3}" -f $c.L, $ip, $c.P, $mark)
    }
    $m1 = Get-LabIp 'M1_IP'
    if ($m1) {
        Write-Host ''
        try {
            $r = Invoke-WebRequest -Uri "http://${m1}:8000/" -TimeoutSec 3 -UseBasicParsing
            Write-Host "http://${m1}:8000/ -> HTTP $($r.StatusCode)"
        } catch { Write-Host "http://${m1}:8000/ -> chua mo" }
    }
}

Push-Location $Root
switch ($Mode) {
    'local'   { Show-Local }
    'cluster' { Show-Cluster }
    'all'     { Show-Local; Write-Host ''; Show-Cluster }
}
Pop-Location