# Installiert oder aktualisiert die Laborkarte fuer den aktuellen Windows-Benutzer, ohne Administratorrechte. Fragt nichts,
# darf beliebig oft laufen:
#   powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install.ps1
# Programm: %LOCALAPPDATA%\laborkarte · Dienst: geplante Aufgabe "laborkarte" (Start bei der Anmeldung) · Seite: http://127.0.0.1:8790/
# Eigene Dateien unter %APPDATA%\laborkarte\ werden nie ueberschrieben.
#
# Rueckgabewerte: 0 installiert und erreichbar · 1 unerwarteter Fehler · 2 falscher Aufruf
#   3 fremde Installation vorhanden · 4 Port belegt · 5 Voraussetzung fehlt   (bei 2 bis 5 und 7 wurde nichts geaendert)
#   6 installiert, aber der Dienst antwortet nicht · 7 eigene Konfiguration oder Topologie fehlerhaft
. (Join-Path $PSScriptRoot 'common.ps1')
$Src = Split-Path -Parent $PSScriptRoot

if ($args.Count -gt 0) {
    if ($args[0] -in '-h', '--help', '-Help') {
        Get-Content -LiteralPath $PSCommandPath -TotalCount 9 | ForEach-Object { $_ -replace '^# ?', '' }
        exit 0
    }
    Die $E_USAGE "Unbekannte Angabe: $($args[0]) (das Skript braucht keine)"
}

# ---------------------------------------------------------------- 1. pruefen, ohne etwas zu aendern
if ([Environment]::OSVersion.Platform -ne 'Win32NT') { Die $E_PREREQ 'Dieses Skript läuft nur unter Windows (unter Linux: deploy/install.sh).' }
foreach ($f in 'laborkarte.py', 'lk\main.py', 'web\index.html', 'config\topology.json', 'deploy\common.ps1', 'deploy\uninstall.ps1', 'deploy\portcheck.py', 'deploy\laborkarte-kiosk.ps1') {
    if (-not (Test-Path -LiteralPath (Join-Path $Src $f))) { Die $E_PREREQ "Paket unvollständig, es fehlt $(Join-Path $Src $f)" }
}

# Aus der bisherigen Installation heraus aufrufbar: sie wird ersetzt, also von einer Kopie aus weiterlaufen.
if ($Src.TrimEnd('\').StartsWith($Dst.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase) -or $Src.TrimEnd('\') -eq $Dst.TrimEnd('\')) {
    $copy = Join-Path ([IO.Path]::GetTempPath()) ("laborkarte-setup-" + [Guid]::NewGuid().ToString('N'))
    try {
        Copy-Item -LiteralPath $Src -Destination $copy -Recurse
        & (Get-Process -Id $PID).Path -NoProfile -ExecutionPolicy Bypass -File (Join-Path $copy 'deploy\install.ps1')
        $code = $LASTEXITCODE
    } finally {
        Remove-Item -LiteralPath $copy -Recurse -Force -ErrorAction SilentlyContinue
    }
    exit $code
}

if (-not (Test-Scheduler)) { Die $E_PREREQ 'Die Aufgabenplanung von Windows ist nicht erreichbar (Get-ScheduledTask fehlt).' }

# Ein brauchbares Python 3.9+ suchen: erst das, was im Pfad liegt, dann die Standardordner einer Benutzerinstallation.
function Find-Python {
    $cands = New-Object System.Collections.ArrayList
    $launcher = Get-Command py.exe -ErrorAction SilentlyContinue
    if ($launcher) { [void]$cands.Add(@{ Exe = $launcher.Source; Pre = @('-3') }) }
    foreach ($n in 'python.exe', 'python3.exe') {
        $c = Get-Command $n -ErrorAction SilentlyContinue
        if ($c -and $c.CommandType -eq 'Application') { [void]$cands.Add(@{ Exe = $c.Source; Pre = @() }) }
    }
    foreach ($root in (Join-Path $env:LOCALAPPDATA 'Programs\Python'), $env:ProgramFiles) {
        if (-not $root) { continue }
        foreach ($d in @(Get-ChildItem -LiteralPath $root -Directory -Filter 'Python3*' -ErrorAction SilentlyContinue | Sort-Object Name -Descending)) {
            $e = Join-Path $d.FullName 'python.exe'
            if (Test-Path -LiteralPath $e) { [void]$cands.Add(@{ Exe = $e; Pre = @() }) }
        }
    }
    $saved = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'            # Windows PowerShell 5.1 macht aus Meldungen eines Programms sonst Fehler
    try {
        foreach ($c in $cands) {
            $out = & $c.Exe @($c.Pre) -I -c 'import sys; print(sys.executable); sys.exit(sys.version_info < (3, 9))' 2>$null
            if ($LASTEXITCODE -eq 0) {
                $path = ("$out" -split "`r?`n")[0].Trim()
                if ($path -and (Test-Path -LiteralPath $path -PathType Leaf)) { return $path }
            }
        }
    } finally { $ErrorActionPreference = $saved }
    return $null
}

$Py = Find-Python
if (-not $Py) { Die $E_PREREQ 'Python 3.9 oder neuer wurde nicht gefunden.', 'Ohne Installation lässt sich die Karte direkt starten:  python laborkarte.py' }
$Pyw = Join-Path (Split-Path -Parent $Py) 'pythonw.exe'     # ohne Konsolenfenster
if (-not (Test-Path -LiteralPath $Pyw)) { $Pyw = $Py }
Assert-NotForeign

# eigene Konfiguration und Topologie pruefen; liefert "adresse port eigene-topologie-gesetzt"
$ErrorActionPreference = 'Continue'
$info = (& $Py -I -B (Join-Path $Src 'laborkarte.py') --check 2>&1 | ForEach-Object { $_.ToString() }) -join "`n"
$checked = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($checked -ne 0) { Die $E_CONFIG "Die eigene Einrichtung unter $ConfDir ist fehlerhaft:", $info, 'Es wurde nichts geändert.' }
$listen = [regex]::Match($info, '(?m)^listen=(\S+) (\d+) (\d)\s*$')
if (-not $listen.Success) { Die $E_OTHER 'Die Prüfung der Konfiguration lieferte keine Adresse.' }
$Bind = $listen.Groups[1].Value; $Port = $listen.Groups[2].Value; $OwnTopo = $listen.Groups[3].Value

$own = @(Get-OwnProcesses)
$pidOfCard = if ($own.Count -gt 0) { $own[0].ProcessId } else { 0 }
$ErrorActionPreference = 'Continue'
& $Py -I -B (Join-Path $Src 'deploy\portcheck.py') $Port $pidOfCard
$free = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($free -ne 0) {
    Die $E_PORT "Auf Port $Port läuft bereits ein anderes Programm.", 'Es wurde nichts geändert.', "Anderen Port wählen: `"port`" in $ConfDir\config.json eintragen."
}

# ---------------------------------------------------------------- 2. installieren
Set-Location -LiteralPath $env:SystemRoot
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Dst), $ConfDir | Out-Null
$New = "$Dst.neu." + [Guid]::NewGuid().ToString('N').Substring(0, 8)
try {
    New-Item -ItemType Directory -Path $New | Out-Null
    foreach ($item in 'laborkarte.py', 'lk', 'web', 'config', 'deploy', 'README.md', 'LICENSE') {
        if (Test-Path -LiteralPath (Join-Path $Src $item)) { Copy-Item -LiteralPath (Join-Path $Src $item) -Destination $New -Recurse }
    }
    Get-ChildItem -LiteralPath $New -Recurse -Directory -Force -Filter '__pycache__' | Remove-Item -Recurse -Force
    Set-Content -LiteralPath (Join-Path $New ".$Mark") -Value $Mark -Encoding ASCII

    Stop-Card
    if (Test-Path -LiteralPath $Dst) { Remove-Item -LiteralPath $Dst -Recurse -Force }
    Move-Item -LiteralPath $New -Destination $Dst
} finally {
    if (Test-Path -LiteralPath $New) { Remove-Item -LiteralPath $New -Recurse -Force -ErrorAction SilentlyContinue }
}

$Topo = Join-Path $ConfDir 'topology.json'
if ($OwnTopo -eq '0' -and -not (Test-Path -LiteralPath $Topo)) {
    Copy-Item -LiteralPath (Join-Path $Dst 'config\topology.json') -Destination $Topo
    Say "Start-Topologie angelegt: $Topo"
}

# Vollbild-Anzeige: ein Eintrag im Startmenue des Benutzers (Gegenstueck zu laborkarte-kiosk unter Linux).
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($Shortcut)
$link.TargetPath = (Get-Process -Id $PID).Path
$link.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$(Join-Path $Dst 'deploy\laborkarte-kiosk.ps1')`""
$link.WorkingDirectory = $env:SystemRoot
$link.WindowStyle = 7
$link.Description = "$Mark`: Laborkarte im Vollbild"
$link.Save()

# Start bei der Anmeldung, ohne Administratorrechte, nur fuer diesen Benutzer. Neustart nach einem Absturz.
$who = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$action = New-ScheduledTaskAction -Execute $Pyw -Argument "-I `"$(Join-Path $Dst 'laborkarte.py')`"" -WorkingDirectory $env:SystemRoot
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $who
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId $who -LogonType Interactive -RunLevel Limited
$description = "$Mark`: von deploy\install.ps1 angelegt, wird bei jeder Installation überschrieben. Laborkarte (live map of your infrastructure and Claude Code agents)"
try {
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
        -Description $description -Force | Out-Null
    Start-ScheduledTask -TaskName $TaskName
} catch {
    Die $E_START "Der Dienst ließ sich nicht einrichten oder starten: $($_.Exception.Message)"
}

$ErrorActionPreference = 'Continue'
& $Py -I -B (Join-Path $Dst 'deploy\portcheck.py') --wait $Port $Bind
$answers = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($answers -ne 0) {
    Die $E_START "Installiert, aber die Seite antwortet nicht auf Port $Port.", "Meldungen: $(Join-Path $LogDir "$Name.log")"
}

Say "Laborkarte läuft: http://127.0.0.1:$Port/"
Say "Eigene Rechner eintragen: $Topo  (Anleitung: $(Join-Path $Dst 'README.md')), danach: schtasks /End /TN $TaskName  und  schtasks /Run /TN $TaskName"
Say "Vollbild-Anzeige: Startmenü, Eintrag 'Laborkarte Vollbild'"
Say "Entfernen: powershell -NoProfile -ExecutionPolicy Bypass -File $(Join-Path $Dst 'deploy\uninstall.ps1')"
exit 0
