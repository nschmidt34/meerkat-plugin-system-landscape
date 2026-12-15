# Entfernt Programm und Dienst der Laborkarte. Die eigene Einrichtung unter %APPDATA%\laborkarte\ bleibt erhalten.
#   powershell -NoProfile -ExecutionPolicy Bypass -File deploy\uninstall.ps1      (liegt auch unter %LOCALAPPDATA%\laborkarte\deploy\)
#
# Rueckgabewerte: 0 entfernt (oder war nicht installiert) · 1 unerwarteter Fehler · 2 falscher Aufruf
#   3 fremde Installation, nichts angefasst · 5 Aufgabenplanung nicht erreichbar, nichts angefasst
. (Join-Path $PSScriptRoot 'common.ps1')

if ($args.Count -gt 0) {
    if ($args[0] -in '-h', '--help', '-Help') {
        Get-Content -LiteralPath $PSCommandPath -TotalCount 5 | ForEach-Object { $_ -replace '^# ?', '' }
        exit 0
    }
    Die $E_USAGE "Unbekannte Angabe: $($args[0]) (das Skript braucht keine)"
}

# Aus der Installation heraus aufgerufen wird sie geloescht, also von einer Kopie aus weiterlaufen.
$Here = Split-Path -Parent $PSScriptRoot
if ($Here.TrimEnd('\').StartsWith($Dst.TrimEnd('\'), [StringComparison]::OrdinalIgnoreCase)) {
    $copy = Join-Path ([IO.Path]::GetTempPath()) ("laborkarte-setup-" + [Guid]::NewGuid().ToString('N'))
    try {
        New-Item -ItemType Directory -Path (Join-Path $copy 'deploy') | Out-Null
        Copy-Item -Path (Join-Path $PSScriptRoot '*') -Destination (Join-Path $copy 'deploy') -Recurse
        & (Get-Process -Id $PID).Path -NoProfile -ExecutionPolicy Bypass -File (Join-Path $copy 'deploy\uninstall.ps1')
        $code = $LASTEXITCODE
    } finally {
        Remove-Item -LiteralPath $copy -Recurse -Force -ErrorAction SilentlyContinue
    }
    exit $code
}

if (-not (Test-Scheduler)) { Die $E_PREREQ 'Die Aufgabenplanung von Windows ist nicht erreichbar (Get-ScheduledTask fehlt).', 'Es wurde nichts geändert.' }
$task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if (-not (Test-Path -LiteralPath $Dst) -and -not $task -and -not (Test-Path -LiteralPath $Shortcut)) {
    Say 'Die Laborkarte ist nicht installiert. Nichts zu tun.'
    exit 0
}
Assert-NotForeign

Stop-Card
if ($task) { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false }
Remove-Item -LiteralPath $Shortcut -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $KioskProfile -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $LogDir -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path ([IO.Path]::GetTempPath()) "$Name-run") -Recurse -Force -ErrorAction SilentlyContinue
if (Test-Path -LiteralPath $Dst) { Remove-Item -LiteralPath $Dst -Recurse -Force }

Say 'Laborkarte entfernt.'
if (Test-Path -LiteralPath $ConfDir) { Say "Deine Einrichtung bleibt erhalten: $ConfDir" }
exit 0
