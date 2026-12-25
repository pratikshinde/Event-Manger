# One video -> one file the app builds the event design from: what was asked for out loud, the room's size, and the
# path and angles that were filmed.
#
#   .\video_to_event.ps1 <video file> -Name wedding1 [-Rotate left] [-Start 2] [-Language kn] [-Photo3D] [-Scan <name> | -NoScan]
#
#   -Photo3D   after the event file is ready (about 5 min), also build the photo-like 3D room (about 15 min more).
#              The design does not need it: it uses the room's size and the filmed path.
#   -Scan      reuse a room already converted (the name of its files in data\out) instead of converting again
#   -NoScan    only the spoken requirements
#   -Language  kn, hi or en, if the spoken language is detected wrongly. Kannada, Hindi and English can be mixed.
#
# Writes data\out\<name>.event.json. In the app: Plan an event > From a video.
# Needs ..\ai\.venv and ..\ai\ollama (see ..\ai\README.md), and for the room the WSL setup of make_3d.ps1.
param(
  [Parameter(Mandatory = $true, Position = 0)][string]$Video,
  [Parameter(Mandatory = $true)][string]$Name,
  [ValidateSet('left', 'right', 'half')][string]$Rotate,
  [double]$Start = 0,
  [ValidateSet('kn', 'hi', 'en')][string]$Language,
  [string]$Scan,
  [switch]$NoScan,
  [switch]$Photo3D,
  [string]$Python = 'python'
)
$ErrorActionPreference = 'Stop'
$clock = [Diagnostics.Stopwatch]::StartNew()
$made = $false
$ai = Join-Path (Split-Path -Parent $PSScriptRoot) 'ai'
$out = Join-Path $PSScriptRoot 'data\out'
New-Item -ItemType Directory -Force $out | Out-Null
$Video = (Resolve-Path -LiteralPath $Video).ProviderPath
$Name = $Name -replace '[^A-Za-z0-9_-]', '-'
$event = Join-Path $out "$Name.event.json"
if (Test-Path $event) { throw "$event already exists. Use another -Name." }

# 1. what was said. The speech and language models run one after the other, before the graphics card is busy.
$speech = Join-Path $out "$Name.speech.json"
$server = $null
if (-not (Get-NetTCPConnection -LocalPort 11435 -State Listen -ErrorAction SilentlyContinue)) {
  $env:OLLAMA_MODELS = Join-Path $ai 'ollama'; $env:OLLAMA_HOST = '127.0.0.1:11435'
  $server = Start-Process ollama -ArgumentList 'serve' -WindowStyle Hidden -PassThru
  Start-Sleep 8
}
try {
  Write-Host '1. listening to the video'
  $a = @((Join-Path $ai 'test_video.py'), $Video, '--out', $speech)
  if ($Language) { $a += @('--language', $Language) }
  & (Join-Path $ai '.venv\Scripts\python.exe') @a
  if ($LASTEXITCODE -ne 0) { Write-Warning 'Nothing could be heard. The requirements can be picked in the app.' }
} finally {
  if ($server) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue }
}

# 2. the room and the filmed path
if (-not $NoScan) {
  if (-not $Scan) {
    Write-Host '2. measuring the room (about 3 minutes)'
    $Scan = $Name
    $n = 2
    while ((Test-Path (Join-Path $out "$Scan.venue.splat")) -or (Test-Path (Join-Path $out "$Scan.quick.json"))) { $Scan = "$Name-$n"; $n++ }
    $a = @{ Video = $Video; Name = $Scan; Start = $Start; Quick = $true }
    $made = $true
    if ($Rotate) { $a.Rotate = $Rotate }
    & (Join-Path $PSScriptRoot 'make_3d.ps1') @a
  }
  $measured = Join-Path $out "$Scan.venue.splat.json"  # from a full 3D room, if there is one
  if (-not (Test-Path $measured)) { $measured = Join-Path $out "$Scan.quick.json" }
  if (-not (Test-Path $measured)) { throw "No converted room called $Scan in data\out." }
}

# 3. one file for the app
$a = @((Join-Path $PSScriptRoot 'scripts\event_file.py'), '--name', $Name, '--out', $event, '--speech', $speech)
if ($Scan -and -not $NoScan) { $a += @('--scan', $measured, '--tour', (Join-Path $out "$Scan.tour.json")) }
& $Python @a
if ($LASTEXITCODE -ne 0) { throw 'Could not write the event file.' }
Write-Host ("Ready in {0:n1} min: $event  (in the app: Plan an event > From a video)" -f $clock.Elapsed.TotalMinutes)

if ($Photo3D -and $made) {
  Write-Host '4. building the photo-like 3D room (about 15 minutes more; the event file above can be used already)'
  $a = @{ Video = $Video; Name = "$Scan-3d"; Start = $Start }
  if ($Rotate) { $a.Rotate = $Rotate }
  & (Join-Path $PSScriptRoot 'make_3d.ps1') @a
}
