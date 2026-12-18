$ErrorActionPreference = "Stop"
$pgBin = "C:\Program Files\PostgreSQL\17\bin"
$rootDir = Split-Path -Parent $PSScriptRoot
$pgData = Join-Path $rootDir ".pgdata"

if (Test-Path $pgData) {
  & "$pgBin\pg_ctl.exe" -D $pgData stop -m fast
}
