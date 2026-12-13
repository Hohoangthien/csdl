<#
.SYNOPSIS
  Ghep ips.env + mN.env (hoac m-ade.env) -> .env cho docker compose (Windows, khong can WSL).

.EXAMPLE
  .\merge-env.ps1 -Machine 2

.EXAMPLE
  merge-env.cmd 3
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory, Position = 0)]
    [ValidateSet('1', '2', '3', '4', '5', 'ade')]
    [string]$Machine
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$ips = Join-Path $root 'ips.env'
$role = if ($Machine -eq 'ade') { Join-Path $root 'm-ade.env' } else { Join-Path $root "m$Machine.env" }
$out = Join-Path $root '.env'

if (-not (Test-Path $ips)) { throw "Thieu ips.env tai $ips" }
if (-not (Test-Path $role)) { throw "Thieu file vai tro tai $role" }

$ipsText = Get-Content $ips -Raw

if ($ipsText -match 'M[1-5]_IP=100\.x\.x\.[0-9]') {
    throw @"
ips.env con IP mau (100.x.x.N).
Dien IP Tailscale that tren tung may (tailscale ip -4), ca nhom dung CHUNG mot ips.env.
"@
}

if ($Machine -ne 'ade') {
    foreach ($i in 1..5) {
        if ($ipsText -notmatch "M${i}_IP=100\.[0-9]+\.[0-9]+\.[0-9]+") {
            throw "Thieu hoac sai M${i}_IP trong ips.env (can IP Tailscale dang 100.x.x.x)."
        }
    }
}
else {
    if ($ipsText -match 'M1_IP=100\.x\.x\.') {
        throw 'Chua dat IP that trong ips.env (goi may A+D+E).'
    }
}

$ipsLines = Get-Content $ips
$roleLines = Get-Content $role
# Dòng trống giữa hai file — tránh dính CRDB_VERSION với comment đầu mN.env
@($ipsLines + '' + $roleLines) | Set-Content -Path $out -Encoding ascii

$label = if ($Machine -eq 'ade') { 'A+D+E (m-ade.env)' } else { "M$Machine" }
Write-Host "Da tao .env cho $label -> $out"
Write-Host "Tiep theo (PowerShell, docker trong PATH):"
Write-Host "  docker compose config | Select-String advertise-addr"
Write-Host "  docker compose up -d --build  # service theo COMPOSE_PROFILES trong .env"