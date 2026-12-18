$ErrorActionPreference = "Stop"
$pgBin = "C:\Program Files\PostgreSQL\17\bin"
$rootDir = Split-Path -Parent $PSScriptRoot
$pgData = Join-Path $rootDir ".pgdata"

if (-not (Test-Path $pgData)) {
  & "$pgBin\initdb.exe" -D $pgData -U postgres -A trust -E UTF8 --locale=C
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

& "$pgBin\pg_ctl.exe" -D $pgData status *> $null
if ($LASTEXITCODE -ne 0) {
  & "$pgBin\pg_ctl.exe" -D $pgData -l "$pgData\postgres.log" -o "-p 5433 -k $pgData" start
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

foreach ($db in @("tekzow_dev", "tekzow_test")) {
  $exists = & "$pgBin\psql.exe" -h 127.0.0.1 -p 5433 -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$db'"
  if ($exists -ne "1") {
    & "$pgBin\createdb.exe" -h 127.0.0.1 -p 5433 -U postgres $db
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }
}
Write-Host "PostgreSQL 17 ready on 127.0.0.1:5433 (tekzow_dev, tekzow_test)"
