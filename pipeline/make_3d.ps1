# Stage 1 in one command: a video of a place -> a 3D model of it. See ..\docs\stage1-video-to-3d.md.
#
#   .\make_3d.ps1 <video file> [-Name hall1] [-Start 4] [-Seconds 24] [-Minutes 18] [-CameraHeight 1.5]
#
#   -Start, -Seconds   use only this part of the video (default: all of it)
#   -Minutes           time budget; training is shortened if finding the camera positions runs long
#   -Rotate            left, right or half: turn a video that was filmed sideways or upside down (left = anticlockwise)
#   -CameraHeight      how high the camera was held, in metres (use the flying height for a drone)
#   -Quick             only the room's size and the filmed path (about 3 min), no 3D picture of the room
#   -Phone <name>      learn this phone's lens once and reuse it (about a minute saved). Use another name for another
#                      phone or zoom setting, or lines will bend wrongly.
#   -Polish            the finished walk-through, about 40 min: sharper training, preview along the filmed path, blur
#                      cleanup, a plain floor and walls. Writes <name>-final.venue.json and <name>-final.venue.splat.
#   -NoWalls           with -Polish, for places that are not a closed room
#   -Outside           required with -Polish. indoor-only: the video has no outside, so one is imagined.
#                      recorded: the video shows the outside, so nothing is invented.
#
# Needs the WSL distro made by .\run.ps1 setup. Results go to data\out. Earlier results are never overwritten.
param(
  [Parameter(Mandatory = $true, Position = 0)][string]$Video,
  [string]$Name,
  [double]$Start = 0,
  [double]$Seconds = 0,
  [ValidateRange(12, 120)][int]$Minutes = 18,
  [double]$CameraHeight = 1.5,
  [ValidateSet('left', 'right', 'half')][string]$Rotate,
  [switch]$Detail,
  [switch]$Polish,
  [switch]$NoWalls,
  [ValidateSet('indoor-only', 'recorded')][string]$Outside,
  [switch]$LevelAisle,
  [switch]$Quick,
  [ValidatePattern('^[A-Za-z0-9_-]+$')][string]$Phone
)
$ErrorActionPreference = 'Stop'
$distro = 'venue3d'
if ($Polish -and -not $Outside) { throw 'Add -Outside indoor-only (the video has no outside, so one is imagined) or -Outside recorded.' }

function ConvertTo-WslPath([string]$p) {
  $full = (Resolve-Path -LiteralPath $p).ProviderPath
  if ($full -notmatch '^[A-Za-z]:\\') { throw "Copy the file to a drive on this computer first: $full" }
  '/mnt/' + $full.Substring(0, 1).ToLower() + '/' + ($full.Substring(3) -replace '\\', '/')
}
function ConvertTo-Quoted([string]$s) { "'" + ($s -replace "'", "'\''") + "'" }
function ConvertTo-Number([double]$n) { $n.ToString([Globalization.CultureInfo]::InvariantCulture) }

$names = (wsl.exe -l -q) -replace "`0", '' | ForEach-Object { $_.Trim() }
if ($names -notcontains $distro) { throw "The '$distro' environment is not set up yet. Run: .\run.ps1 setup" }

if (-not $Name) { $Name = [IO.Path]::GetFileNameWithoutExtension($Video) }
$Name = $Name -replace '[^A-Za-z0-9_-]', '-'
$out = Join-Path $PSScriptRoot 'data\out'
New-Item -ItemType Directory -Force $out | Out-Null

$script = ConvertTo-WslPath (Join-Path $PSScriptRoot 'scripts\make_3d.sh')
$bash = @(
  'exec 2>&1'  # PowerShell 5.1 takes anything on the error channel for a failure when the output is redirected
  'source /opt/pipeline/env.sh'
  if ($Detail -or $LevelAisle) { 'export DETAIL=1' }
  if ($LevelAisle) { 'export LEVEL_AISLE=1' }
  if ($Polish) { 'export POLISH=1' }
  if ($Quick) { 'export QUICK=1' }
  if ($Phone) { "export PHONE=$Phone LENS_DIR=$(ConvertTo-Quoted (ConvertTo-WslPath (Split-Path -Parent $out)))/lens" }
  if ($NoWalls) { 'export NO_WALLS=1' }
  if ($Rotate) { "export ROTATE=$Rotate" }
  if ($Outside -eq 'recorded') { 'export OUTSIDE=outside-recorded' } elseif ($Outside) { 'export OUTSIDE=indoor-only' }
  "export DATA_OUT=$(ConvertTo-Quoted (ConvertTo-WslPath $out)) BUDGET_MIN=$Minutes CAMERA_HEIGHT=$(ConvertTo-Number $CameraHeight)"
  foreach ($k in 'MAX_FRAMES', 'MAX_STEPS', 'WIDTH') { $v = [Environment]::GetEnvironmentVariable($k); if ($v) { "export $k=$(ConvertTo-Quoted $v)" } }
  "sed 's/\r`$//' $(ConvertTo-Quoted $script) > /tmp/make_3d.sh"
  # the other scripts are found next to the original, not next to the copy
  "sed -i 's#^SRC=.*#SRC=$((ConvertTo-WslPath (Join-Path $PSScriptRoot 'scripts')))#' /tmp/make_3d.sh"
  "bash /tmp/make_3d.sh $(ConvertTo-Quoted (ConvertTo-WslPath $Video)) $(ConvertTo-Quoted $Name) $(ConvertTo-Number $Start) $(ConvertTo-Number $Seconds)"
) -join '; '
$b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($bash))
wsl.exe -d $distro -u root --cd / -- bash -c "echo $b64 | base64 -d | bash"
if ($LASTEXITCODE -ne 0) { throw "The run failed (exit $LASTEXITCODE). The messages above say why." }
