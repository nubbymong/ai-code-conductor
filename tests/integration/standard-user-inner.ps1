# Runs as the standard user tests/integration/standard-user-run.ps1 made: checks
# that this user is not an administrator, gives the run this user's own folders,
# and runs exactly the two test files with the repository's vitest config.
param(
  [Parameter(Mandatory = $true)][string]$Node,
  [Parameter(Mandatory = $true)][string]$Report
)
$ErrorActionPreference = 'Stop'

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$inRole = ([Security.Principal.WindowsPrincipal]$identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$held = & "$env:SystemRoot\System32\whoami.exe" /groups /fo csv | ConvertFrom-Csv | Where-Object { $_.SID -eq 'S-1-5-32-544' }
if ($inRole -or $held) { throw 'the user of this run is an administrator, so the four cases would be skipped' }
Write-Output 'the user of this run is not an administrator: not in that role, and its token holds no Administrators group'

# Its own folders: the environment this process started with may still name the runner's.
$profileDir = [Environment]::GetFolderPath('UserProfile')
$local = [Environment]::GetFolderPath('LocalApplicationData')
$env:USERPROFILE = $profileDir
$env:HOME = $profileDir
$env:APPDATA = [Environment]::GetFolderPath('ApplicationData')
$env:LOCALAPPDATA = $local
$env:TEMP = Join-Path $local 'Temp'
$env:TMP = $env:TEMP
$env:USERNAME = $identity.Name.Split('\')[-1]
$null = New-Item -ItemType Directory -Force -Path $env:TEMP

# These two files run only on CI or a test VM (scripts/host-quarantine.mjs): this is a CI runner.
$env:GITHUB_ACTIONS = 'true'
& $Node node_modules/vitest/vitest.mjs run tests/unit/main/owner-only-folders-real.test.ts tests/wp1/codex-realm-isolation.test.ts --reporter=default --reporter=json "--outputFile.json=$Report"
exit $LASTEXITCODE
