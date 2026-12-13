param(
    [Parameter(Mandatory)]
    [ValidateSet('1', '2', '3', '4', '5', 'ade')]
    [string]$Machine
)

$root = $PSScriptRoot
$ips = Join-Path $root 'ips.env'
$role = if ($Machine -eq 'ade') { Join-Path $root 'm-ade.env' } else { Join-Path $root "m$Machine.env" }
$out = Join-Path $root '.env'

if (-not (Test-Path $ips)) { throw "Thieu ips.env tai $ips" }
if (-not (Test-Path $role)) { throw "Thieu file vai tro tai $role" }

$ipsText = Get-Content $ips -Raw
if ($Machine -eq 'ade') {
    if ($ipsText -notmatch 'M1_IP=100\.90\.107\.68' -or $ipsText -match 'M1_IP=100\.x\.x\.') {
        throw "Chua dat M1_IP (va M4/M5 neu gop may) bang IP Tailscale that trong ips.env."
    }
}
elseif ($ipsText -match '100\.x\.x\.' -or $ipsText -match 'M\?') {
    throw "ips.env van dung IP mau (100.x.x.N). Dien IP Tailscale that truoc khi chay script nay."
}

Get-Content $ips, $role | Set-Content -Encoding ascii $out
$label = if ($Machine -eq 'ade') { 'A+D+E (m-ade.env)' } else { "M$Machine" }
Write-Host "Da tao .env cho $label -> $out"