# One video -> one file the app builds the event design from: what was asked for out loud, the room's size, and the
# path and angles that were filmed.
#
#   .\video_to_event.ps1 <video file> -Name wedding1 [-Rotate left] [-Start 2] [-Language kn] [-Phone myphone] [-Photo3D] [-Scan <name> | -NoScan]
#
#   -Phone      a name for the phone that filmed it: its lens is learned once and reused, saving about a minute
#   -Photo3D   after the event file is ready (about 3 min), also build the photo-like 3D room (about 15 min more).
#              The design does not need it: it uses the room's size and the filmed path.
#   -TextFile  what is wanted, typed in a UTF-8 text file, for a video filmed without speaking. The sound is not used.
#   -Silent    a video with no directions: nothing is listened to, and the app asks in a chat instead
#   -Scan      reuse a room already converted (the name of its files in data\out) instead of converting again
#   -NoScan    only the spoken requirements
#   -Language  kn, hi or en, if the spoken language is detected wrongly. Kannada, Hindi and English can be mixed.
#
# With the environment variable VENUE_ROOM_BUILDER=1 and an Anthropic API key, Claude also builds the room itself from
# the pictures (scripts\room_builder.py): pictures of the place are sent to Anthropic and the account is charged.
#
# Writes data\out\<name>.event.json. In the app: New design > Upload video.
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
  [ValidatePattern('^[A-Za-z0-9_-]+$')][string]$Phone,
  [string]$TextFile,
  [switch]$Silent,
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

# The room is measured while the video is listened to: measuring is mostly the processor's work, listening the graphics card's.
$measuring = $null
if (-not $NoScan -and -not $Scan) {
  $Scan = $Name
  $n = 2
  while ((Test-Path (Join-Path $out "$Scan.venue.splat")) -or (Test-Path (Join-Path $out "$Scan.quick.json"))) { $Scan = "$Name-$n"; $n++ }
  $made = $true
  $log = Join-Path $out "$Scan.measure.log"
  $line = "-NoProfile -File `"$(Join-Path $PSScriptRoot 'make_3d.ps1')`" -Video `"$Video`" -Name $Scan -Start $($Start.ToString([Globalization.CultureInfo]::InvariantCulture)) -Quick"
  if ($Rotate) { $line += " -Rotate $Rotate" }
  if ($Phone) { $line += " -Phone $Phone" }
  $measuring = Start-Process powershell.exe -ArgumentList $line -WindowStyle Hidden -PassThru -RedirectStandardOutput $log -RedirectStandardError "$log.errors"
  $null = $measuring.Handle  # without this Windows PowerShell loses the exit code
  Write-Host "measuring the room in the background (log: $log)"
}

try {
  # what was said. The speech and language models run one after the other.
  $speech = Join-Path $out "$Name.speech.json"
  $server = $null
  if (-not $Silent -and -not (Get-NetTCPConnection -LocalPort 11435 -State Listen -ErrorAction SilentlyContinue)) {
    $env:OLLAMA_MODELS = Join-Path $ai 'ollama'; $env:OLLAMA_HOST = '127.0.0.1:11435'
    $server = Start-Process ollama -ArgumentList 'serve' -WindowStyle Hidden -PassThru
    Start-Sleep 8
  }
  try {
    if ($Silent) { Write-Host '1. no spoken directions to listen to' } else {
    if ($TextFile) { Write-Host '1. reading your message' } else { Write-Host '1. listening to the video' }
    $a = @((Join-Path $ai 'test_video.py'), $Video, '--out', $speech)
    if ($Language) { $a += @('--language', $Language) }
    if ($TextFile) { $a += @('--text-file', (Resolve-Path -LiteralPath $TextFile).ProviderPath) }
    # the speech libraries print notes on the error channel: when the output goes to a file, that must not stop the run
    $ErrorActionPreference = 'Continue'
    & (Join-Path $ai '.venv\Scripts\python.exe') @a
    $ErrorActionPreference = 'Stop'
    if ($LASTEXITCODE -ne 0) { Write-Warning 'Nothing could be heard. The requirements can be picked in the app.' }
    }
  } finally {
    if ($server) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue }
  }

  # the room and the filmed path
  if ($measuring) {
    Write-Host '2. waiting for the room measurement'
    $measuring.WaitForExit()
    Get-Content $log | Where-Object { $_ -match '^(lens|Size|Room|filmed|COLMAP model|WARNING)' }
    if ($measuring.ExitCode -ne 0) { throw "The room could not be measured. See $log and $log.errors" }
    # an earlier run that stopped half way makes the converter pick another name, so take the name it reports
    $done = Select-String -LiteralPath $log -Pattern ': ([A-Za-z0-9_-]+)\.quick\.json' | Select-Object -Last 1
    if ($done) { $Scan = $done.Matches[0].Groups[1].Value }
  }
  if (-not $NoScan) {
    $measured = Join-Path $out "$Scan.venue.splat.json"  # from a full 3D room, if there is one
    if (-not (Test-Path $measured)) { $measured = Join-Path $out "$Scan.quick.json" }
    if (-not (Test-Path $measured)) { throw "No converted room called $Scan in data\out." }
  }
} finally {
  # if something went wrong, do not leave the measurement running
  if ($measuring -and -not $measuring.HasExited) { & taskkill.exe /T /F /PID $measuring.Id | Out-Null }
}

# real pictures with their camera places (from the camera step), how far away things are in them, and so where the walls are
$photos = Join-Path $out "$Scan.photos.json"
if ($Scan -and -not $NoScan -and (Test-Path $photos)) {
  $ErrorActionPreference = 'Continue'
  & (Join-Path $ai '.venv\Scripts\python.exe') (Join-Path $PSScriptRoot 'scripts\photo_depth.py') $photos $measured
  $ErrorActionPreference = 'Stop'
}

# the room as it looked (doors, windows, colours, furniture), so the app can build it cleanly
$look = Join-Path $out "$Name.look.json"
$tour = Join-Path $out "$Scan.tour.json"
if ($Scan -and -not $NoScan -and (Test-Path $tour)) {
  Write-Host '3. drawing the room from the video'
  $server = $null
  if (-not (Get-NetTCPConnection -LocalPort 11435 -State Listen -ErrorAction SilentlyContinue)) {
    $env:OLLAMA_MODELS = Join-Path $ai 'ollama'; $env:OLLAMA_HOST = '127.0.0.1:11435'
    $server = Start-Process ollama -ArgumentList 'serve' -WindowStyle Hidden -PassThru
    Start-Sleep 8
  }
  try {
    $a = @((Join-Path $PSScriptRoot 'scripts\room_look.py'), $Video, $tour, $measured, $look, '--start', $Start.ToString([Globalization.CultureInfo]::InvariantCulture))
    if ($Rotate) { $a += @('--rotate', $Rotate) }
    $ErrorActionPreference = 'Continue'
    & (Join-Path $ai '.venv\Scripts\python.exe') @a
    $ErrorActionPreference = 'Stop'
    if ($LASTEXITCODE -ne 0) { Write-Warning 'The room could not be drawn from the video: a plain hall of its size is used.' }
  } finally {
    if ($server) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue }
  }
}

# the walls as they really look, cut from many views of the video and put on the drawn room. And, only when switched on
# with VENUE_ROOM_BUILDER=1, the room built by Claude: that sends pictures of the place to Anthropic and is charged.
$views = Join-Path $out "$Scan.frames.json"
$room = Join-Path $out "$Name.venue.json"
$buildRoom = $env:VENUE_ROOM_BUILDER -eq '1'
if ($Scan -and -not $NoScan -and (Test-Path $views)) {
  if ((Test-Path $look) -or $buildRoom) {
    $py = Join-Path $ai '.venv\Scripts\python.exe'
    $ErrorActionPreference = 'Continue'
    & $py (Join-Path $PSScriptRoot 'scripts\photo_depth.py') $views
    $deep = $LASTEXITCODE -eq 0
    if ($deep -and (Test-Path $look)) {
      Write-Host '   copying your walls onto the room'
      & $py (Join-Path $PSScriptRoot 'scripts\wall_pictures.py') $views $measured $look
      if ($LASTEXITCODE -ne 0) { Write-Warning 'The walls could not be copied: they are drawn instead.' }
    }
    if ($buildRoom) {
      Write-Host '   building your room with Claude'
      & $py (Join-Path $PSScriptRoot 'scripts\room_builder.py') $views $measured $room
      if ($LASTEXITCODE -ne 0) { Write-Warning 'Claude could not build the room: the simpler room is used.' }
    }
    $ErrorActionPreference = 'Stop'
  }
  Remove-Item -LiteralPath $views
}

# 4. one file for the app
$a = @((Join-Path $PSScriptRoot 'scripts\event_file.py'), '--name', $Name, '--out', $event, '--speech', $speech)
if ($Scan -and -not $NoScan) { $a += @('--scan', $measured, '--tour', $tour, '--look', $look, '--photos', $photos, '--venue', $room) }
& $Python @a
if ($LASTEXITCODE -ne 0) { throw 'Could not write the event file.' }
Write-Host ("Ready in {0:n1} min: $event  (in the app: New design > Upload video)" -f $clock.Elapsed.TotalMinutes)

if ($Photo3D -and $made) {
  Write-Host '5. building the photo-like 3D room (about 15 minutes more; the event file above can be used already)'
  $a = @{ Video = $Video; Name = "$Scan-3d"; Start = $Start }
  if ($Rotate) { $a.Rotate = $Rotate }
  if ($Phone) { $a.Phone = $Phone }
  & (Join-Path $PSScriptRoot 'make_3d.ps1') @a
}
