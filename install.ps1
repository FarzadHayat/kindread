# Install the local Kokoro voice for Kindread on Windows and start it when you log in.
# Run: powershell -ExecutionPolicy Bypass -File install.ps1
# Safe to run again: anything already in place is kept.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'  # Invoke-WebRequest is much faster without the progress bar

$Repo = $PSScriptRoot
$Data = Join-Path $HOME '.local\share\kokoro-tts'
$Conf = Join-Path $HOME '.config\kokoro-tts'
$Models = 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1'
$Py = Join-Path $Data '.venv\Scripts\python.exe'
$Pyw = Join-Path $Data '.venv\Scripts\pythonw.exe'
$Server = Join-Path $Repo 'server.py'
$Startup = Join-Path ([Environment]::GetFolderPath('Startup')) 'Kindread voice.lnk'

if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
  Write-Error 'Kindread needs uv: https://docs.astral.sh/uv/'
}

# Remember whether this script made the folder, so uninstall only removes what it added.
if (-not (Test-Path $Data)) {
  New-Item -ItemType Directory -Force $Data | Out-Null
  New-Item -ItemType File (Join-Path $Data '.installed-by-kindread') | Out-Null
}

Write-Host 'Setting up Python (kokoro-onnx)...'
if (-not (Test-Path $Py)) { uv venv -q --python 3.12 (Join-Path $Data '.venv'); if ($LASTEXITCODE) { exit 1 } }
uv pip install -q --python $Py 'kokoro-onnx>=0.6.1' numpy onnx
if ($LASTEXITCODE) { exit 1 }

foreach ($f in 'kokoro-v1.0.onnx', 'voices-v1.0.bin') {
  $dest = Join-Path $Data $f
  if (-not ((Test-Path $dest) -and (Get-Item $dest).Length -gt 0)) {
    Write-Host "Downloading $f..."
    try { Invoke-WebRequest "$Models/$f" -OutFile "$dest.part" }
    catch { Write-Error "Could not download $f. Check your connection and run install.ps1 again." }
    Move-Item -Force "$dest.part" $dest
  }
}

# A copy of the model that reports its timings, for exact word highlighting.
$Timed = Join-Path $Data 'kokoro-v1.0-timed.onnx'
if (-not (Test-Path $Timed)) {
  Write-Host 'Preparing word timings...'
  & $Py (Join-Path $Repo 'add-duration-output.py') (Join-Path $Data 'kokoro-v1.0.onnx') $Timed
  if ($LASTEXITCODE) { exit 1 }
}

New-Item -ItemType Directory -Force $Conf | Out-Null
$VoiceFile = Join-Path $Conf 'voice'
if (-not (Test-Path $VoiceFile)) { Set-Content -NoNewline -Encoding ascii $VoiceFile 'af_heart' }

# Start the voice at login with a hidden window, through a shortcut in the Startup folder.
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($Startup)
$s.TargetPath = $Pyw
$s.Arguments = "`"$Server`""
$s.WorkingDirectory = $Repo
$s.Save()

# Restart it now.
Get-CimInstance Win32_Process -Filter "Name = 'pythonw.exe'" |
  Where-Object { $_.CommandLine -and $_.CommandLine.Contains($Server) } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Process $Pyw -ArgumentList "`"$Server`"" -WorkingDirectory $Repo

if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
  Write-Host 'To simplify pages, install Claude Code (https://claude.com/claude-code) and sign in with: claude'
}

Write-Host ''
Write-Host "Voice server running. Last step, add the extension folder: $Repo\extension"
Write-Host '  Chrome, Brave, Edge: chrome://extensions, turn on Developer mode, click Load unpacked'
Write-Host '  Firefox: about:debugging#/runtime/this-firefox, click Load Temporary Add-on, pick manifest.firefox.json'
