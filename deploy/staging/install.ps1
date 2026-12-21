# Installs staging on this PC's Docker, or updates it to the dev branch as it is here. Safe to run again.
# The images are built on this PC. The running copy of the settings lives in the git-ignored private folder.
$ErrorActionPreference = 'Stop'
$repository = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$target = Join-Path $repository 'private\deploy\staging'

$branch = git -C $repository rev-parse --abbrev-ref HEAD
if ($branch -ne 'dev') { throw "Staging is built from the dev branch, and this is '$branch'." }
if (git -C $repository status --porcelain) { throw 'There are changes that are not committed. Staging only runs what is in the dev branch.' }
$commit = git -C $repository rev-parse HEAD

New-Item -ItemType Directory -Force $target | Out-Null
Copy-Item (Join-Path $PSScriptRoot 'compose.yaml') $target -Force

# The data is older than the name "staging", see compose.yaml.
$volumes = 'arkos-dev_db', 'arkos-dev_blobs'
$existing = docker volume ls --quiet
$envFile = Join-Path $target '.env'
if (-not (Test-Path $envFile)) {
  # A new password would not open a database that is already there.
  if ($existing -contains $volumes[0]) { throw "There is a database, but not its password. Put the settings file back: $envFile" }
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

$source = 'org.opencontainers.image.source=https://github.com/SausoonAbedian/arkos'
foreach ($part in @(@('arkos-web', 'frontend'), @('arkos-api', 'backend'))) {
  docker build --quiet --tag "$($part[0]):staging" --build-arg "ARKOS_VERSION=$commit" --label "org.opencontainers.image.revision=$commit" --label $source (Join-Path $repository $part[1])
  if ($LASTEXITCODE -ne 0) { throw "Building $($part[0]) failed. Staging still runs the version it had." }
}

foreach ($volume in $volumes) { if ($existing -notcontains $volume) { docker volume create $volume | Out-Null } }

# Two databases on the same files would damage them, so the copy under the old name goes first. Its data stays.
if (docker ps --all --quiet --filter 'label=com.docker.compose.project=arkos-dev') {
  docker compose --project-name arkos-dev down
  if ($LASTEXITCODE -ne 0) { throw 'The copy under the old name, arkos-dev, did not stop.' }
}

Push-Location $target
try {
  docker compose --file compose.yaml up --detach --wait
  if ($LASTEXITCODE -ne 0) { throw 'Staging did not start. See: docker compose --project-name arkos-staging logs' }
}
finally { Pop-Location }

# The versions before this one. Only images without a name go, never data.
docker image prune --force --filter "label=$source" | Out-Null
Write-Host "Staging runs $($commit.Substring(0, 7)) at http://localhost:3000"
