$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../ops/sqlite-standby-files.ps1')

function New-TestSnapshot([string]$Path, [string]$Value) {
    & python -c 'import sqlite3, sys; db = sqlite3.connect(sys.argv[1]); db.execute("CREATE TABLE users(id TEXT)"); db.execute("CREATE TABLE settings(value TEXT)"); db.execute("INSERT INTO settings VALUES(?)", (sys.argv[2],)); db.commit(); db.close()' $Path $Value
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the SQLite test fixture' }
}

function Read-TestSnapshot([string]$Path) {
    & python -c 'import sqlite3, sys; db = sqlite3.connect(sys.argv[1]); print(db.execute("SELECT value FROM settings").fetchone()[0]); db.close()' $Path
    if ($LASTEXITCODE -ne 0) { throw 'Could not read the SQLite test fixture' }
}

$base = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$root = Join-Path $base ('wickcentral-standby-test-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $root | Out-Null
try {
    $current = Join-Path $root 'current.db'
    $previous = Join-Path $root 'previous.db'
    $incoming = Join-Path $root 'incoming.db'
    foreach ($value in 'first','second','third') {
        New-TestSnapshot $incoming $value
        Publish-WickCentralSnapshot -BackupRoot $root -Incoming $incoming
        if ((Read-TestSnapshot (Find-WickCentralSnapshot -BackupRoot $root)) -ne $value) { throw 'Newest snapshot was not selected' }
    }
    if ((Read-TestSnapshot $previous) -ne 'second') { throw 'Rotation did not retain the previous snapshot' }

    Set-Content -LiteralPath $incoming -Value 'corrupt'
    $rejected = $false
    try { Publish-WickCentralSnapshot -BackupRoot $root -Incoming $incoming } catch { $rejected = $true }
    if (-not $rejected -or (Read-TestSnapshot $current) -ne 'third') { throw 'A failed promotion changed the current snapshot' }

    Set-Content -LiteralPath $current -Value 'corrupt'
    if ((Find-WickCentralSnapshot -BackupRoot $root) -ne $previous) { throw 'Recovery did not select the verified previous snapshot' }
    Remove-Item -LiteralPath $incoming -Force
    New-TestSnapshot $incoming 'recovered'
    Publish-WickCentralSnapshot -BackupRoot $root -Incoming $incoming
    if ((Read-TestSnapshot $current) -ne 'recovered' -or (Read-TestSnapshot $previous) -ne 'second') { throw 'Repair replaced the previous verified copy' }
    Remove-Item -LiteralPath $current -Force
    if ((Find-WickCentralSnapshot -BackupRoot $root) -ne $previous) { throw 'Recovery could not use the previous snapshot on its own' }
    Write-Output 'Standby snapshot rotation and recovery passed.'
} finally {
    $resolved = (Resolve-Path -LiteralPath $root).Path
    if ((Split-Path -Parent $resolved).TrimEnd([IO.Path]::DirectorySeparatorChar) -ne $base.TrimEnd([IO.Path]::DirectorySeparatorChar) -or
        (Split-Path -Leaf $resolved) -notlike 'wickcentral-standby-test-*') { throw 'Unexpected test directory' }
    Remove-Item -LiteralPath $resolved -Recurse -Force
}
