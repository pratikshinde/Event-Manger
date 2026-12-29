# Start the server so that the Android app on the same Wi-Fi can use it:   .\start-for-phone.ps1
#
# The connection is not encrypted: use it only on a network you trust, never public Wi-Fi.
# The first time, Windows may ask whether Node.js may accept connections: allow it for private networks.
# Creating a company account needs the invite code printed below. It is kept in data\invite-code.txt.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$viewer = Join-Path $PSScriptRoot '..\poc\viewer'
if (-not (Test-Path (Join-Path $viewer 'dist\index.html'))) { throw "Build the app first: run 'npm install' and 'npm run build' in poc\viewer." }

$file = Join-Path $PSScriptRoot 'data\invite-code.txt'
if (-not (Test-Path $file)) {
  New-Item -ItemType Directory -Force (Split-Path $file) | Out-Null
  $bytes = New-Object byte[] 6
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  Set-Content -LiteralPath $file -Value (($bytes | ForEach-Object { $_.ToString('x2') }) -join '') -Encoding ascii
}
$env:SIGNUP_CODE = (Get-Content -LiteralPath $file -Raw).Trim()
$env:HOST = '0.0.0.0'
if (-not $env:PORT) { $env:PORT = '8787' }

# the address of the network that has a way out: virtual adapters (WSL, Docker) have none
$addresses = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway } | ForEach-Object { $_.IPv4Address.IPAddress }
Write-Host ''
if ($addresses) { $addresses | ForEach-Object { Write-Host "In the phone app, type:  ${_}:$($env:PORT)" } }
else { Write-Host 'No network found. Connect this PC to the same Wi-Fi as the phone.' }
Write-Host "Invite code (to create an account):  $($env:SIGNUP_CODE)"
Write-Host ''
node src\main.mjs
