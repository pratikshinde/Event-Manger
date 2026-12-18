# Video of one hall/room -> measured 3D design, from DENSE geometry (MapAnything, Apache-2.0 weights).
#
#   .\video_to_design_dense.ps1 <video in data\in> <name> [-Mode room|hall] [-Start 0] [-Seconds 60] [-Views 30] [-CeilingHeight 2.8] [-KnownWidth 4] [-Aisle 2.4]
#   -Mode room (default): any indoor room: floor, walls, ceiling, furniture boxes.  -Mode hall: wedding hall with aisle, chair rows, stage.
#
# 1 frames   ffmpeg picks -Views sharp-ish frames evenly across the clip (seconds)
# 2 dense    MapAnything gives a metric 3D point for every pixel of those frames (about 30 s the first time, 10 s after)
# 3 level    floor is found and made flat, the room is squared to its walls and rows
# 4 design   room size, ceiling, aisle, blocks of chair rows (rows, pitch), stage, mandap, backdrop are measured
#            -> data\out\<name>.dense.venue.json   (open in the viewer with Hall > Load venue file)
# Scale: pass one real length (-Aisle = width of the aisle carpet, or -CeilingHeight) and it is exact. Without it the
# size is a GUESS from typical banquet chairs and rows, and the log says so.
# Uses 8 GB GPUs: 12 views fit; more need chunking (not done yet).
param(
  [Parameter(Mandatory = $true, Position = 0)][string]$InputName,
  [Parameter(Mandatory = $true, Position = 1)][string]$Name,
  [double]$Start = 0,
  [double]$Seconds = 0,
  [int]$Views = 30,
  [double]$Aisle = 0,
  [double]$CeilingHeight = 0,
  [double]$KnownWidth = 0,
  [ValidateSet('room', 'hall')][string]$Mode = 'room'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ai = Join-Path (Split-Path -Parent $root) 'ai'
$py = Join-Path $ai '.venv\Scripts\python.exe'
$in = if (Test-Path $InputName) { (Resolve-Path $InputName).Path } else { Join-Path $root "data\in\$InputName" }
$work = Join-Path $root "data\out\$Name-dense"
$frames = Join-Path $work 'frames'
Remove-Item $frames -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $frames | Out-Null
function To-Wsl([string]$p) { '/mnt/' + $p.Substring(0, 1).ToLower() + $p.Substring(2).Replace('\', '/') }
$sw = [Diagnostics.Stopwatch]::StartNew(); $t = @{}
function Mark($n) { $script:t[$n] = [math]::Round($sw.Elapsed.TotalSeconds, 1); $sw.Restart(); Write-Host ("{0,-8} {1,6} s" -f $n, $script:t[$n]) }

# 1 frames: a few more than needed, evenly spaced, 518 px wide is what the model uses anyway
$dur = if ($Seconds -gt 0) { $Seconds } else { 0 }
$ss = if ($Start -gt 0) { "-ss $Start" } else { '' }
$tt = if ($dur -gt 0) { "-t $dur" } else { '' }
$probe = wsl.exe -d venue3d -u root --cd / -- ffprobe -v error -show_entries format=duration -of csv=p=0 (To-Wsl $in)
$len = if ($dur -gt 0) { $dur } else { [double]$probe - $Start }
$fps = [math]::Round(($Views * 1.0) / $len, 4)
wsl.exe -d venue3d -u root --cd / -- bash -c "ffmpeg -nostdin -loglevel error $ss $tt -i '$(To-Wsl $in)' -an -vf 'fps=$fps,scale=1024:-2' -q:v 3 '$(To-Wsl $frames)/%05d.jpg'"
$n = (Get-ChildItem $frames -Filter *.jpg).Count
Mark 'frames'
Write-Host "$n frames"

# 2 dense
$dense = Join-Path $work 'dense.npz'
$use = $Views; $glitch = 0
while ($true) {
  & $py -W ignore (Join-Path $ai 'dense_geometry.py') --frames $frames --out $dense --count $use
  if ($LASTEXITCODE -eq 0) { break }
  if ($LASTEXITCODE -eq 4 -and $glitch -lt 4) { $glitch++; Write-Host "GPU glitch, trying again ($glitch)"; Start-Sleep -Seconds 4; continue }
  if ($LASTEXITCODE -eq 3 -and $use -gt 8) { $use = [int][math]::Max(8, [math]::Floor($use * 0.7)); Write-Host "GPU busy: trying $use views"; continue }
  throw 'dense geometry failed'
}
Mark 'dense'

# 3 level (hall mode only)
$prefix = Join-Path $work 'room'
if ($Mode -eq 'room') {
  $venue = Join-Path $root "data\out\$Name.room.venue.json"
  $extra = @()
  if ($CeilingHeight -gt 0) { $extra += @('--known-height', $CeilingHeight) }
  if ($KnownWidth -gt 0) { $extra += @('--known-width', $KnownWidth) }
  & $py -W ignore (Join-Path $root 'scripts\room_from_dense.py') $dense $venue --name $Name @extra
  if ($LASTEXITCODE -ne 0) { throw 'room extraction failed' }
  Mark 'room'
  Write-Host ("`nDone in {0} s. Open it in the viewer: Hall > Load venue file > {1}  (and Load scan > the .detail.venue.splat next to it)" -f [math]::Round(($t.Values | Measure-Object -Sum).Sum, 0), $venue)
  return
}
& $py -W ignore (Join-Path $root 'scripts\fit_dense.py') $dense $prefix
if ($LASTEXITCODE -ne 0) { throw 'levelling failed' }
Mark 'level'

# 4 design
$venue = Join-Path $root "data\out\$Name.dense.venue.json"
$extra = @()
if ($Aisle -gt 0) { $extra += @('--aisle', $Aisle) }
if ($CeilingHeight -gt 0) { $extra += @('--known-height', $CeilingHeight) }
& $py -W ignore (Join-Path $root 'scripts\dense_to_venue.py') "$prefix.frame.npz" $venue --name $Name @extra
if ($LASTEXITCODE -ne 0) { throw 'design failed' }
Mark 'design'
$total = ($t.Values | Measure-Object -Sum).Sum
Write-Host ("`nDone in {0} s. Open it in the viewer: Hall > Load venue file > {1}" -f [math]::Round($total, 0), $venue)
