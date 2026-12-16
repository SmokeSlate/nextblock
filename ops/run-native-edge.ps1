param(
    [Parameter(Mandatory=$true)][string]$NodePath,
    [Parameter(Mandatory=$true)][string]$ScriptPath,
    [Parameter(Mandatory=$true)][string]$ConfigPath
)
$ErrorActionPreference = 'Stop'
# The native watchdog stays outside Docker and restarts only its own Node child.
# Bounded log files contain startup/errors, never HTTP headers or request bodies.
$root = Split-Path -Parent $ScriptPath
while ($true) {
    foreach ($name in @('edge.stdout.log','edge.stderr.log')) {
        $path = Join-Path $root $name
        if ((Test-Path $path) -and (Get-Item $path).Length -gt 10MB) {
            Move-Item -Force $path ($path+'.1')
        }
    }
    $arguments = '"'+$ScriptPath+'" --config "'+$ConfigPath+'"'
    $process = Start-Process -FilePath $NodePath -ArgumentList $arguments -PassThru -WindowStyle Hidden -RedirectStandardOutput (Join-Path $root 'edge.stdout.log') -RedirectStandardError (Join-Path $root 'edge.stderr.log')
    $process.WaitForExit()
    Start-Sleep -Seconds 2
}
