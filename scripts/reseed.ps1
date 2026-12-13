# Drop database bank + nạp lại seed.sql (tên khách mới, 200k TK).
# Không chạy cockroach init — cluster phải đã init sẵn.
param(
    [ValidateSet('5may', 'local5')]
    [string]$Mode = 'local5',
    [int]$Machine = 2
)

$Root = Split-Path $PSScriptRoot -Parent
Set-Location $Root

Write-Host "==> Thu muc: $Root"
Write-Host "==> Che do: $Mode"

if ($Mode -eq '5may') {
    & "$Root\merge-env.ps1" -Machine $Machine
    $crdb = 'crdb'
    $compose = @('compose')
} else {
    $crdb = 'crdb1'
    $compose = @('-f', 'docker-compose.local5.yml', 'compose')
}

function Invoke-Dc {
    param([string[]]$Args)
    docker @compose @Args
}

Write-Host "==> DROP DATABASE bank ..."
Get-Content "$Root\scripts\drop_bank.sql" | Invoke-Dc exec -T $crdb ./cockroach sql --insecure
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "==> Nap seed.sql (co the mat vai phut) ..."
Get-Content "$Root\seed.sql" | Invoke-Dc exec -T $crdb ./cockroach sql --insecure
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "==> Kiem tra ..."
Invoke-Dc exec $crdb ./cockroach sql --insecure -e "USE bank; SELECT count(*) AS accounts FROM accounts;"
Invoke-Dc exec $crdb ./cockroach sql --insecure -e "USE bank; SELECT full_name FROM customers LIMIT 3;"

if ($Mode -eq 'local5') {
    Write-Host "==> Xoa cache Redis (local5) ..."
    Invoke-Dc exec redis1 redis-cli FLUSHDB | Out-Null
    Invoke-Dc restart app
} else {
    Write-Host "==> Tren M3: docker compose exec redis_master redis-cli FLUSHDB"
    Write-Host "==> Tren M1: docker compose restart app"
}

Write-Host "Xong."