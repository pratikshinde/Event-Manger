# Runs the video-to-splat pipeline inside a dedicated WSL2 Ubuntu distro ("venue3d") that lives on D:.
#
#   .\run.ps1 setup                           first time only: create the distro on D: and install everything (30 to 60 minutes)
#   .\run.ps1 check                           prove the GPU works for PyTorch, gsplat and COLMAP
#   .\run.ps1 splat <video-or-folder> [name]  turn a video (or a folder of photos) in data\in into data\out\<name>.venue.splat (+ raw .ply)
#   .\run.ps1 shell                           a shell inside the distro
#   .\run.ps1 stop                            shut the distro down to give its memory back to Windows
#
# Settings for "splat" can be given as environment variables first, for example:
#   $env:ITERS = 7000; $env:FPS = 1; .\run.ps1 splat venue.mp4
#
# To delete everything this created:  wsl --unregister venue3d   (then delete D:\WSL\venue3d)
param(
  [Parameter(Position = 0)][string]$Command = 'help',
  [Parameter(Position = 1, ValueFromRemainingArguments = $true)][string[]]$Rest,
  [string]$Location = 'D:\WSL'
)
$ErrorActionPreference = 'Stop'
$distro = 'venue3d'
$root = $PSScriptRoot
$data = Join-Path $root 'data'
foreach ($d in 'in', 'out') { New-Item -ItemType Directory -Force (Join-Path $data $d) | Out-Null }

function ConvertTo-WslPath([string]$p) {
  $full = (Resolve-Path $p).Path
  '/mnt/' + $full.Substring(0, 1).ToLower() + '/' + ($full.Substring(3) -replace '\\', '/')
}

function Test-Distro {
  $names = (wsl.exe -l -q 2>$null) -replace "`0", '' | ForEach-Object { $_.Trim() }
  return ($names -contains $distro)
}

# Runs a bash snippet as root inside the distro. The snippet is base64-encoded so quoting never gets in the way.
function Invoke-Wsl([string]$Bash) {
  $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Bash.Replace("`r`n", "`n")))
  wsl.exe -d $distro -u root --cd / -- bash -c "echo $b64 | base64 -d | bash"
  if ($LASTEXITCODE -ne 0) { throw "Command failed inside WSL (exit $LASTEXITCODE)" }
}

function New-Distro {
  $target = Join-Path $Location $distro
  $tar = Join-Path $Location 'ubuntu-noble-wsl-amd64-wsl.rootfs.tar.gz'
  New-Item -ItemType Directory -Force $Location | Out-Null
  if (-not (Test-Path $tar)) {
    Write-Host 'Downloading Ubuntu 24.04 for WSL (340 MB) from cloud-images.ubuntu.com ...'
    curl.exe -fL --retry 3 -o $tar 'https://cloud-images.ubuntu.com/wsl/releases/24.04/current/ubuntu-noble-wsl-amd64-wsl.rootfs.tar.gz'
    if ($LASTEXITCODE -ne 0) { throw 'Download failed' }
  }
  Write-Host "Creating the '$distro' distro in $target ..."
  wsl.exe --import $distro $target $tar --version 2
  if ($LASTEXITCODE -ne 0) { throw 'wsl --import failed' }
}

switch ($Command) {
  'setup' {
    if (-not (Test-Distro)) { New-Distro } else { Write-Host "'$distro' already exists, only installing what is missing." }
    $setup = ConvertTo-WslPath (Join-Path $root 'wsl\setup.sh')
    # setup.sh runs from /tmp, so tell it where the pipeline folder is (it copies scripts/ from there at the end).
    $pipe = ConvertTo-WslPath $root
    Invoke-Wsl "sed 's/\r$//' '$setup' > /tmp/setup.sh && SRC_DIR='$pipe' bash /tmp/setup.sh"
  }
  'check' { Invoke-Wsl 'source /opt/pipeline/env.sh; python /opt/pipeline/check_gpu.py' }
  'splat' {
    if (-not $Rest -or $Rest.Count -lt 1) { throw 'Usage: .\run.ps1 splat <video-or-folder in data\in> [name]' }
    $vars = "export DATA_IN='$(ConvertTo-WslPath (Join-Path $data 'in'))' DATA_OUT='$(ConvertTo-WslPath (Join-Path $data 'out'))' WORK_ROOT=/root/work;"
    foreach ($k in 'FPS', 'MAX_FRAMES', 'WIDTH', 'ITERS', 'MATCHER', 'MAPPER', 'FAST', 'PREVIEW', 'FORCE', 'CAMERA_HEIGHT','STOP_AFTER') {
      $v = [Environment]::GetEnvironmentVariable($k)
      if ($v) { $vars += " export $k='$v';" }
    }
    $args = ($Rest | ForEach-Object { "'" + ($_ -replace "'", "'\''") + "'" }) -join ' '
    Invoke-Wsl "source /opt/pipeline/env.sh; $vars video-to-splat $args"
  }
  'shell' { wsl.exe -d $distro -u root --cd ~ }
  'stop' { wsl.exe --terminate $distro }
  default { Get-Content $PSCommandPath -TotalCount 15 | Select-Object -Skip 1 | ForEach-Object { $_ -replace '^# ?', '' } }
}
