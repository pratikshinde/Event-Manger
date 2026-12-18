# One command from a walk-through video (or a folder of frames) to the clean venue the planner designs in.
#
#   .\video_to_design.ps1 <video-or-folder in data\in> <name> [-Bearing 180] [-Known gate=2.8] [-NoSplat]
#
# A. camera   frames + camera positions (about 1 minute). If the camera model is not trustworthy (no floor, walls do not form
#             a box, two size guesses disagree), it is redone with another method, up to 3 tries.
# B. look     a local vision model finds the gate, doors, windows, pillars, stairs, cabinets in 24 frames (about 2 minutes)
# C. place    the camera points put each of them at a real spot, and the room is fitted around them (seconds)
#             -> data\out\<name>.design.venue.json   (open it in the viewer with Hall > Load venue file)
# D. splat    the photo-like backdrop is trained afterwards (about 2.5 minutes). Skip it with -NoSplat.
#
# Needs the model files in ..\ai\ollama (see ..\ai\README.md). The model server is started and stopped here.
# Size is a vote between "the phone was held 1.5 m high" and "doors are 2.1 m high" unless you pass -Known with a real
# width in metres (for example gate=2.8).
param(
  [Parameter(Mandatory = $true, Position = 0)][string]$InputName,
  [Parameter(Mandatory = $true, Position = 1)][string]$Name,
  [double]$Bearing = [double]::NaN,
  [string[]]$Known = @(),
  [switch]$NoSplat,
  [string]$Python = 'python'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ai = Join-Path (Split-Path -Parent $root) 'ai'
$out = Join-Path $root 'data\out'
$tmp = Join-Path $out "$Name-work"
New-Item -ItemType Directory -Force $tmp | Out-Null
function To-Wsl([string]$p) { '/mnt/' + $p.Substring(0, 1).ToLower() + $p.Substring(2).Replace('\', '/') }
$design = Join-Path $out "$Name.design.venue.json"
$model = Join-Path $tmp 'model'
$detections = Join-Path $tmp 'detections.json'
$env:PREVIEW = '1'; if (-not $env:ITERS) { $env:ITERS = '6000' }

# the camera step is nondeterministic, so it can be redone with these settings (first: the fast method)
$attempts = @(
  @{ FORCE = '0'; MAPPER = 'global'; MATCHER = 'sequential' },
  @{ FORCE = '1'; MAPPER = 'incremental'; MATCHER = 'sequential' },
  @{ FORCE = '1'; MAPPER = 'incremental'; MATCHER = 'exhaustive' }
)

function Invoke-Camera($a) {
  $env:STOP_AFTER = 'camera'; $env:FORCE = $a.FORCE; $env:MAPPER = $a.MAPPER; $env:MATCHER = $a.MATCHER
  & (Join-Path $root 'run.ps1') splat $InputName $Name
  Remove-Item Env:STOP_AFTER, Env:FORCE, Env:MAPPER, Env:MATCHER -ErrorAction SilentlyContinue
  if ($LASTEXITCODE -ne 0) { throw 'the camera step failed' }
  Remove-Item -Recurse -Force $model -ErrorAction SilentlyContinue
  wsl.exe -d venue3d -u root --cd / -- bash ((To-Wsl $root) + '/scripts/export_model_txt.sh') $Name (To-Wsl $model)
  if ($LASTEXITCODE -ne 0) { throw 'could not export the camera model' }
}

function Invoke-Look {
  $started = $null
  if (-not (Get-NetTCPConnection -LocalPort 11435 -State Listen -ErrorAction SilentlyContinue)) {
    $env:OLLAMA_MODELS = Join-Path $ai 'ollama'; $env:OLLAMA_HOST = '127.0.0.1:11435'
    $started = Start-Process ollama -ArgumentList 'serve' -WindowStyle Hidden -PassThru
    Start-Sleep 8
  }
  try {
    & $Python -W ignore (Join-Path $ai 'detect_objects.py') --frames "\\wsl.localhost\venue3d\root\work\$Name\images" --model-txt $model --out $detections --count 20
    if ($LASTEXITCODE -ne 0) { throw 'the vision step failed' }
  } finally {
    if ($started) { Stop-Process -Id $started.Id -Force -ErrorAction SilentlyContinue }
  }
}

function Invoke-Place {
  $a = @('--model-txt', $model, '--detections', $detections, '--out', $design, '--plot', (Join-Path $tmp 'plan.png'), '--name', $Name)
  if (-not [double]::IsNaN($Bearing)) { $a += @('--bearing', "$Bearing") }
  foreach ($k in $Known) { $a += @('--known', $k) }
  & $Python (Join-Path $root 'scripts\lift_objects.py') @a | Out-Host   # (output must not leak into the return value)
  return [int]$LASTEXITCODE
}

$ok = $false
for ($i = 0; $i -lt $attempts.Count -and -not $ok; $i++) {
  Write-Host "A. camera positions (try $($i + 1) of $($attempts.Count): $($attempts[$i].MAPPER) mapper, $($attempts[$i].MATCHER) matching)"
  Invoke-Camera $attempts[$i]
  if ($i -eq 0 -or -not (Test-Path $detections)) { Write-Host 'B. look (vision model)'; Invoke-Look }
  Write-Host 'C. place and fit the room'
  $code = Invoke-Place
  if ($code -eq 0) { $ok = $true } elseif ($code -ne 3) { throw 'placing failed' } else { Write-Host 'Redoing the camera step with another method.' }
}
if (-not $ok) { throw 'The camera model was not trustworthy after 3 tries. Film again: slower, steady, in good light, without people walking through.' }
Write-Host "Design ready: $design"

if (-not $NoSplat) {
  Write-Host 'D. photo-like scan (trains in the background of your review)'
  Remove-Item Env:STOP_AFTER, Env:FORCE -ErrorAction SilentlyContinue
  $env:MAPPER = $attempts[$i - 1].MAPPER; $env:MATCHER = $attempts[$i - 1].MATCHER
  & (Join-Path $root 'run.ps1') splat $InputName $Name
}
