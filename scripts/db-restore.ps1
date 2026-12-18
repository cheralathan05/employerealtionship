param(
  [Parameter(Mandatory = $true)][string]$BackupFile,
  [string]$DatabaseUrl = $env:DATABASE_URL
)

$ErrorActionPreference = "Stop"
$pgBin = "C:\Program Files\PostgreSQL\17\bin"
if (-not $DatabaseUrl) {
  $DatabaseUrl = "postgresql://postgres@127.0.0.1:5433/tekzow_dev"
}

if (-not (Test-Path $BackupFile)) {
  throw "Backup file not found: $BackupFile"
}

& "$pgBin\pg_restore.exe" --clean --if-exists --no-owner --no-acl --dbname="$DatabaseUrl" "$BackupFile"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "PostgreSQL database restored from: $BackupFile"
