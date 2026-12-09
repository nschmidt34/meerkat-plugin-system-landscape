# laborkarte-package: von deploy/install.ps1 angelegt
# Oeffnet die Karte als Vollbild-Anzeige (Bildschirmmodus), mit Edge, Chrome oder Firefox, was zuerst gefunden wird.
# Adresse optional als Argument, z.B. fuer ein Display im LAN:
#   powershell -NoProfile -ExecutionPolicy Bypass -File laborkarte-kiosk.ps1 "http://mein-rechner.local:8790/?key=..."
$ErrorActionPreference = 'Stop'
$Url = if ($args.Count -gt 0 -and $args[0]) { [string]$args[0] } else { 'http://127.0.0.1:8790/' }
$Url += $(if ($Url.Contains('?')) { '&kiosk=1' } else { '?kiosk=1' })
$Profile = Join-Path $env:LOCALAPPDATA 'laborkarte-kiosk'

# Wo ein Browser eingetragen ist (App Paths), sonst in den ueblichen Ordnern.
function Find-Browser([string]$Exe, [string[]]$Folders) {
    foreach ($hive in 'HKCU', 'HKLM') {
        $key = "${hive}:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$Exe"
        $path = (Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue).'(default)'
        if ($path -and (Test-Path -LiteralPath $path -PathType Leaf)) { return $path }
    }
    foreach ($folder in $Folders) {
        if ($folder) {
            $path = Join-Path $folder $Exe
            if (Test-Path -LiteralPath $path -PathType Leaf) { return $path }
        }
    }
    return $null
}

$pf86 = ${env:ProgramFiles(x86)}
$appArguments = @("--app=$Url", '--start-fullscreen', "--user-data-dir=`"$Profile`"", '--no-first-run')
$edge = Find-Browser 'msedge.exe' @("$pf86\Microsoft\Edge\Application", "$env:ProgramFiles\Microsoft\Edge\Application")
$chrome = Find-Browser 'chrome.exe' @("$env:ProgramFiles\Google\Chrome\Application", "$pf86\Google\Chrome\Application", "$env:LOCALAPPDATA\Google\Chrome\Application")
$firefox = Find-Browser 'firefox.exe' @("$env:ProgramFiles\Mozilla Firefox", "$pf86\Mozilla Firefox")
if ($edge) { Start-Process -FilePath $edge -ArgumentList $appArguments }
elseif ($chrome) { Start-Process -FilePath $chrome -ArgumentList $appArguments }
elseif ($firefox) { Start-Process -FilePath $firefox -ArgumentList @('-kiosk', $Url) }
else {
    [Console]::Error.WriteLine('Laborkarte: Weder Edge noch Chrome noch Firefox wurde gefunden.')
    exit 5
}
exit 0
