param(
    [switch]$PrimaryFenced,
    [Parameter(Mandatory)][string]$EnvFile,
    [Parameter(Mandatory)][string]$AppImage
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'sqlite-standby-files.ps1')
if (-not $PrimaryFenced) { throw 'Stop the primary SQLite service and disable its restart policy, or power-fence the primary host, before using -PrimaryFenced.' }

$backupRoot = Join-Path $env:ProgramData 'WickCentral-Backup'
$standbyRoot = Join-Path $env:ProgramData 'WickCentral-Standby'
$edgeRoot = Join-Path $env:ProgramData 'WickCentral-Edge'
if (-not (Test-Path -LiteralPath $EnvFile -PathType Leaf)) { throw 'Standby environment file is missing' }
$snapshot = Find-WickCentralSnapshot -BackupRoot $backupRoot
if ((docker ps -a --format '{{.Names}}') -contains 'wc-sqlite-standby') { throw 'Standby container already exists; inspect it before proceeding' }

Disable-ScheduledTask -TaskName 'WickCentral SQLite standby backup' | Out-Null
Stop-ScheduledTask -TaskName 'WickCentral SQLite standby backup'
$snapshot = Find-WickCentralSnapshot -BackupRoot $backupRoot
Stop-ScheduledTask -TaskName 'WickCentral native edge'
New-Item -ItemType Directory -Path $standbyRoot -Force | Out-Null
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls $standbyRoot /inheritance:r /grant:r ('*' + $sid + ':(OI)(CI)F') '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not protect the standby directory' }
$database = Join-Path $standbyRoot 'wickcentral.db'
Copy-Item -LiteralPath $snapshot -Destination $database -Force
if (-not (Test-WickCentralSnapshot -Path $database)) { throw 'Copied standby database failed integrity checks' }
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'sqlite-healthcheck.mjs') -Destination (Join-Path $standbyRoot 'healthcheck.mjs') -Force

$args = @('run','-d','--name','wc-sqlite-standby','--init','--restart','unless-stopped','--publish','127.0.0.1:3010:3010','--mount',"type=bind,source=$standbyRoot,target=/data",'--env-file',$envFile,'-e','HOST=0.0.0.0','-e','PORT=3010','-e','DATABASE_PATH=/data/wickcentral.db','-e','BACKGROUND_SYNC=true','-e','AI_BACKGROUND_SYNC=false','-e','APP_ORIGIN=https://nextblock.fyi','--health-cmd','node /data/healthcheck.mjs','--health-interval','15s','--health-timeout','5s','--health-retries','3','--entrypoint','/usr/local/bin/node',$AppImage,'server/index.mjs')
& docker @args | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not start the standby service' }
$ready = $false
for ($i=0; $i -lt 20; $i++) {
    try { $ready = (Invoke-WebRequest -Uri 'http://127.0.0.1:3010/healthz' -TimeoutSec 2).StatusCode -eq 200 } catch { $ready = $false }
    if ($ready) { break }
    Start-Sleep -Seconds 1
}
if (-not $ready) { throw 'JackPC standby failed its health check; public edge remains stopped' }

$config = @{ host='127.0.0.1'; port=3012; probePath='/healthz'; backends=@('http://127.0.0.1:3010') } | ConvertTo-Json -Compress
Set-Content -LiteralPath (Join-Path $edgeRoot 'edge.json') -Value $config -NoNewline
Start-ScheduledTask -TaskName 'WickCentral native edge'
Write-Output ('JackPC standby active from snapshot ' + (Split-Path -Leaf $snapshot))
