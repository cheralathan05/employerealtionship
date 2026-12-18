param(
  [string]$DatabaseUrl = $env:DATABASE_URL,
  [string]$BackupDir = (Join-Path (Split-Path -Parent $PSScriptRoot) "backups")
)

$ErrorActionPreference = "Stop"
$pgBin = "C:\Program Files\PostgreSQL\17\bin"
if (-not $DatabaseUrl) {
  $DatabaseUrl = "postgresql://postgres@127.0.0.1:5433/tekzow_dev"
}

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$outFile = Join-Path $BackupDir "tekzow-$timestamp.dump"

& "$pgBin\pg_dump.exe" --format=custom --no-owner --no-acl --file="$outFile" "$DatabaseUrl"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "PostgreSQL backup created: $outFile"
