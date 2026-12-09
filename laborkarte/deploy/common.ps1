# Gemeinsames von install.ps1 und uninstall.ps1 (wird eingelesen, nicht selbst aufgerufen).
$ErrorActionPreference = 'Stop'

$Name = 'laborkarte'
$Mark = 'laborkarte-package'                       # steht in allem, was dieses Paket selbst angelegt hat
$Dst = Join-Path $env:LOCALAPPDATA $Name
$ConfDir = Join-Path $env:APPDATA $Name
$LogDir = Join-Path $env:LOCALAPPDATA "$Name-log"
$TaskName = $Name
$Shortcut = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Laborkarte Vollbild.lnk'
$KioskProfile = Join-Path $env:LOCALAPPDATA "$Name-kiosk"

$E_OTHER = 1; $E_USAGE = 2; $E_FOREIGN = 3; $E_PORT = 4; $E_PREREQ = 5; $E_START = 6; $E_CONFIG = 7

# Ausgabe und Python-Meldungen als UTF-8, auch wenn ein Programm (das Plugin) die Ausgabe einliest.
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false) } catch { }
$env:PYTHONUTF8 = '1'

function Say([string]$Text) { [Console]::Out.WriteLine($Text) }

function Die([int]$Code, [string[]]$Lines) {
    foreach ($line in $Lines) { [Console]::Error.WriteLine("Laborkarte: $line") }
    exit $Code
}

trap {
    [Console]::Error.WriteLine("Laborkarte: unerwarteter Fehler (Zeile $($_.InvocationInfo.ScriptLineNumber)): $($_.Exception.Message)")
    exit 1
}

function Test-Scheduler { [bool](Get-Command Get-ScheduledTask -ErrorAction SilentlyContinue) }

function Test-Ours([string]$File) {
    $item = Get-Item -LiteralPath $File -Force -ErrorAction SilentlyContinue
    if (-not $item -or $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { return $false }
    return ((Get-Content -LiteralPath $File -Raw -ErrorAction SilentlyContinue) -like "*$Mark*")
}

function Get-ShortcutDescription([string]$File) {
    (New-Object -ComObject WScript.Shell).CreateShortcut($File).Description
}

# Bricht ab, wenn irgendwo unter unserem Namen etwas liegt, das nicht aus diesem Paket stammt. Aendert nichts.
function Assert-NotForeign {
    $item = Get-Item -LiteralPath $Dst -Force -ErrorAction SilentlyContinue
    if ($item) {
        $link = [bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)
        $filled = $item.PSIsContainer -and (@(Get-ChildItem -LiteralPath $Dst -Force).Count -gt 0)
        if ($link -or -not $item.PSIsContainer -or ($filled -and -not (Test-Ours (Join-Path $Dst ".$Mark")))) {
            Die $E_FOREIGN "In $Dst liegt bereits etwas, das nicht von diesem Paket stammt.", 'Es wurde nichts geändert.'
        }
    }
    if ((Test-Path -LiteralPath $Shortcut) -and ("$(Get-ShortcutDescription $Shortcut)" -notlike "*$Mark*")) {
        Die $E_FOREIGN "$Shortcut stammt nicht von diesem Paket.", 'Es wurde nichts geändert.'
    }
    if (Test-Scheduler) {
        $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
        if ($task -and ("$($task.Description)" -notlike "*$Mark*")) {
            Die $E_FOREIGN "Es gibt schon eine geplante Aufgabe $TaskName aus anderer Quelle.", 'Es wurde nichts geändert.'
        }
    }
}

# Die laufenden Programme dieser Installation (der Dienst startet pythonw.exe mit laborkarte.py aus $Dst).
function Get-OwnProcesses {
    $script = Join-Path $Dst 'laborkarte.py'
    @(Get-CimInstance Win32_Process -Filter "Name='pythonw.exe' OR Name='python.exe'" |
        Where-Object { $_.CommandLine -and $_.CommandLine.IndexOf($script, [StringComparison]::OrdinalIgnoreCase) -ge 0 })
}

function Stop-Card {
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($task) { Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue }
    for ($i = 0; $i -lt 20 -and (Get-OwnProcesses).Count -gt 0; $i++) { Start-Sleep -Milliseconds 500 }
    foreach ($p in Get-OwnProcesses) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
}
