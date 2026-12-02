# Remove what install.ps1 added. The browser extension is removed in the browser.
# Run: powershell -ExecutionPolicy Bypass -File uninstall.ps1
$ErrorActionPreference = 'Stop'

$Data = Join-Path $HOME '.local\share\kokoro-tts'
$Conf = Join-Path $HOME '.config\kokoro-tts'
$Server = Join-Path $PSScriptRoot 'server.py'
$Startup = Join-Path ([Environment]::GetFolderPath('Startup')) 'Kindread voice.lnk'

if (Test-Path $Startup) {
  Remove-Item -Force $Startup
  Get-CimInstance Win32_Process -Filter "Name = 'pythonw.exe'" |
    Where-Object { $_.CommandLine -and $_.CommandLine.Contains($Server) } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  Write-Host 'Removed the voice server.'
}

if (Test-Path (Join-Path $Data '.installed-by-kindread')) {
  Remove-Item -Recurse -Force $Data
  if (Test-Path $Conf) { Remove-Item -Recurse -Force $Conf }
  Write-Host "Removed the voice and its settings ($Data, $Conf)."
} elseif (Test-Path $Data) {
  Write-Host "Kept ${Data}: it was there before Kindread, so other tools may use it."
}

Write-Host "Last step: remove Kindread from your browser's extensions page."
