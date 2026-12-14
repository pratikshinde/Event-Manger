# NOT TESTED. Runs the video-to-splat pipeline in Docker instead of WSL (see Dockerfile). The path actually used is ..\run.ps1 (WSL).
#
#   .\run-docker.ps1 build                         build the image (first time only, 20 to 40 minutes, about 15 GB)
#   .\run-docker.ps1 check                         prove the container can use the GPU
#   .\run-docker.ps1 splat <video-or-folder> [name]   turn a video (or a folder of photos) from data\in into data\out\<name>.ply
#   .\run-docker.ps1 shell                         a shell inside the container
#
# Settings for "splat" can be given as environment variables first, for example:
#   $env:ITERS = 7000; $env:FPS = 1; .\run-docker.ps1 splat venue.mp4
param(
  [Parameter(Position = 0)][string]$Command = 'help',
  [Parameter(Position = 1, ValueFromRemainingArguments = $true)][string[]]$Rest
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent   # the pipeline folder
$image = 'venue3d-pipeline:latest'
$data = Join-Path $root 'data'
foreach ($d in 'in', 'work', 'out') { New-Item -ItemType Directory -Force (Join-Path $data $d) | Out-Null }

function Invoke-Pipeline([string[]]$ContainerArgs) {
  $envArgs = @()
  foreach ($k in 'FPS', 'MAX_FRAMES', 'WIDTH', 'ITERS', 'MATCHER', 'FORCE') {
    $v = [Environment]::GetEnvironmentVariable($k)
    if ($v) { $envArgs += @('-e', "$k=$v") }
  }
  docker run --rm -it --gpus all --shm-size=4g -p 7007:7007 `
    -v "${data}:/data" `
    @envArgs $image @ContainerArgs
}

switch ($Command) {
  'build' {
    docker build -t $image -f (Join-Path $root 'docker\Dockerfile') $root
  }
  'check' { Invoke-Pipeline @('python', '/opt/pipeline/check_gpu.py') }
  'splat' {
    if (-not $Rest -or $Rest.Count -lt 1) { throw 'Usage: .\run-docker.ps1 splat <video-or-folder in data\in> [name]' }
    Invoke-Pipeline (@('video-to-splat') + $Rest)
  }
  'shell' { Invoke-Pipeline @('bash') }
  default { Get-Content $PSCommandPath -TotalCount 12 | Select-Object -Skip 1 | ForEach-Object { $_ -replace '^# ?', '' } }
}
