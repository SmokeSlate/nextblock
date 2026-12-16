param([Parameter(Mandatory)][string]$Source)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'sqlite-standby-files.ps1')
$root = Join-Path $env:ProgramData 'WickCentral-Backup'
$remote = & ssh -o BatchMode=yes -o ConnectTimeout=8 $source 'python3 /opt/wickcentral-ha/production/snapshot-sqlite-primary.py'
if ($LASTEXITCODE -ne 0 -or $remote -notmatch '^/opt/wickcentral-ha/sqlite-backups/wickcentral-[0-9]+-[0-9]+\.db$') { throw 'Could not create the primary snapshot' }
New-Item -ItemType Directory -Path $root -Force | Out-Null
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls $root /inheritance:r /grant:r ('*' + $sid + ':(OI)(CI)F') '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not protect the backup directory' }
$incoming = Join-Path $root ('incoming-' + [Guid]::NewGuid().ToString('N') + '.db')
try {
    & scp -q -o BatchMode=yes -o ConnectTimeout=8 ('{0}:{1}' -f $Source, $remote) $incoming
    if ($LASTEXITCODE -ne 0) { throw 'Could not copy the primary snapshot' }
    Publish-WickCentralSnapshot -BackupRoot $root -Incoming $incoming
    Set-Content -LiteralPath (Join-Path $root 'last-success.txt') -Value ([DateTime]::UtcNow.ToString('o'))
} finally {
    if (Test-Path -LiteralPath $incoming) { Remove-Item -LiteralPath $incoming -Force }
}
