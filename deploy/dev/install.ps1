# Installs or updates the dev site on this PC's Docker, with automatic updates. Safe to run again.
# The running copy lives in the git-ignored private folder, so switching branches never affects it.
$ErrorActionPreference = 'Stop'
$target = Join-Path $PSScriptRoot '..\..\private\deploy\dev'
New-Item -ItemType Directory -Force $target | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'compose.yaml'), (Join-Path $PSScriptRoot 'updater.yaml') $target -Force

$envFile = Join-Path $target '.env'
if (-not (Test-Path $envFile)) {
  $bytes = New-Object byte[] 32
  $random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $random.GetBytes($bytes)
  $random.Dispose()
  $password = ($bytes | ForEach-Object { $_.ToString('x2') }) -join ''
  [IO.File]::WriteAllText($envFile, "DB_PASSWORD=$password`n")
}

# Settings to fill in by hand. Only missing lines are added; what's there is never shown or changed.
if (-not [IO.File]::ReadAllText($envFile).EndsWith("`n")) { [IO.File]::AppendAllText($envFile, "`n") }
foreach ($name in 'MAXMIND_ACCOUNT', 'MAXMIND_KEY', 'PRETEND_COUNTRY') {
  if (-not (Select-String -Path $envFile -Pattern "^$name=" -Quiet)) { [IO.File]::AppendAllText($envFile, "$name=`n") }
}

Push-Location $target
try {
  foreach ($step in @(@('compose.yaml', 'pull', '--quiet'), @('compose.yaml', 'up', '--detach', '--wait'), @('updater.yaml', 'up', '--detach', '--force-recreate'))) {
    docker compose --file $step[0] $step[1..($step.Length - 1)]
    if ($LASTEXITCODE -ne 0) { throw "docker compose $($step -join ' ') failed" }
  }
}
finally { Pop-Location }
Write-Host 'The dev site is running at http://localhost:3000 and updates itself.'
