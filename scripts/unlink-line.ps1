# Unlink LINE for every member of one company (Telegram, Discord and LINE groups are left alone).
# Run on the server. Without -Apply it only lists who would be unlinked:
#   powershell -ExecutionPolicy Bypass -File "C:\Program Files\iisnode\www\portal\scripts\unlink-line.ps1" -Company ixcl
#   powershell -ExecutionPolicy Bypass -File "C:\Program Files\iisnode\www\portal\scripts\unlink-line.ps1" -Company ixcl -Apply
# It cannot be undone: each person has to link LINE again from Portal.
param(
  [Parameter(Mandatory = $true)][ValidatePattern('^[A-Za-z0-9_-]{1,64}$')][string]$Company,
  [switch]$Apply
)
$ErrorActionPreference = "Stop"

$EnvFile = Join-Path (Split-Path $PSScriptRoot -Parent) ".env"
if (-not (Test-Path $EnvFile)) { throw ".env not found: $EnvFile" }
function Read-EnvValue([string]$Name) {
  $line = Get-Content $EnvFile | Where-Object { $_ -match "^\s*$Name\s*=" } | Select-Object -Last 1
  if (-not $line) { throw "$Name is not set in .env" }
  return ($line -replace "^\s*$Name\s*=", "").Trim().Trim('"').Trim("'")
}
$Base = (Read-EnvValue "HUB_BASE_URL").TrimEnd("/")
$Headers = @{ Authorization = "Bearer $(Read-EnvValue 'HUB_API_KEY')" }

$links = Invoke-RestMethod -Uri "$Base/v1/links?company=$Company" -Headers $Headers
$targets = @($links.users | Where-Object { $_.channels.line -and $_.channels.line.status -ne "not_linked" })
Write-Host "Company '$Company': $($targets.Count) member(s) with LINE linked"
foreach ($u in $targets) { Write-Host "  $($u.userId)  $($u.channels.line.status)  OA $($u.channels.line.oa)" }

if (-not $targets.Count) { return }
if (-not $Apply) { Write-Host "Nothing changed. Add -Apply to unlink them."; return }

$failed = 0
foreach ($u in $targets) {
  try {
    $body = @{ company = $Company; channel = "line" } | ConvertTo-Json -Compress
    $r = Invoke-RestMethod -Method Post -Uri "$Base/v1/users/$([uri]::EscapeDataString($u.userId))/deactivate" -Headers $Headers -ContentType "application/json" -Body $body
    Write-Host "  $($u.userId)  unlinked=$($r.unlinked)"
  } catch {
    $failed++
    Write-Host "  $($u.userId)  FAILED: $($_.Exception.Message)"
  }
}
Write-Host "Done. $($targets.Count - $failed) ok, $failed failed."
if ($failed) { exit 1 }
