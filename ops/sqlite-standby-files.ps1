function Test-WickCentralSnapshot {
    param([Parameter(Mandatory)][string]$Path)

    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $false }
    $PSNativeCommandUseErrorActionPreference = $false
    & python (Join-Path $PSScriptRoot 'verify-sqlite-snapshot.py') $Path 2>$null
    return $LASTEXITCODE -eq 0
}

function Publish-WickCentralSnapshot {
    param(
        [Parameter(Mandatory)][string]$BackupRoot,
        [Parameter(Mandatory)][string]$Incoming
    )

    if (-not (Test-WickCentralSnapshot -Path $Incoming)) { throw 'Copied snapshot failed integrity checks' }
    $current = Join-Path $BackupRoot 'current.db'
    $previous = Join-Path $BackupRoot 'previous.db'
    if (-not (Test-Path -LiteralPath $current)) {
        [System.IO.File]::Move($Incoming, $current)
        return
    }
    if (Test-WickCentralSnapshot -Path $current) {
        [System.IO.File]::Replace($Incoming, $current, $previous)
        return
    }
    # Preserve the verified previous copy when the current file is already corrupt.
    [System.IO.File]::Replace($Incoming, $current, [NullString]::Value)
}

function Find-WickCentralSnapshot {
    param([Parameter(Mandatory)][string]$BackupRoot)

    foreach ($name in 'current.db', 'previous.db') {
        $candidate = Join-Path $BackupRoot $name
        if (Test-WickCentralSnapshot -Path $candidate) { return $candidate }
    }
    throw 'Neither current.db nor previous.db is an intact standby snapshot'
}
