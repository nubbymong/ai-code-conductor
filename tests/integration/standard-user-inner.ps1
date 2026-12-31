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

# Its own folders. This process started with the variables of the user that started
# it, so each one that names a user's folder is set to this user's own. The folders
# are made from the profile's path: this process has already asked Windows for them
# under the other user's variables, and keeps the empty answer.
$profileDir = [Environment]::GetFolderPath('UserProfile', 'DoNotVerify')
if (-not $profileDir) { throw "this user has no profile folder of its own: '$profileDir'" }
$roaming = Join-Path $profileDir 'AppData\Roaming'
$local = Join-Path $profileDir 'AppData\Local'
$temp = Join-Path $local 'Temp'
$null = New-Item -ItemType Directory -Force -Path $roaming, $temp
$env:USERPROFILE = $profileDir
$env:HOME = $profileDir
$env:HOMEDRIVE = Split-Path -Qualifier $profileDir
$env:HOMEPATH = Split-Path -NoQualifier $profileDir
$env:APPDATA = $roaming
$env:LOCALAPPDATA = $local
$env:TEMP = $temp
$env:TMP = $temp
$env:USERNAME = $identity.Name.Split('\')[-1]
# The programs started from here inherit these, and Windows must answer them with
# the same folders: asked of a new process, as the tests' own programs are.
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders'
Write-Output "this user's local folder is written in its registry as: $((Get-Item $key).GetValue('Local AppData', '', 'DoNotExpandEnvironmentNames'))"
$ask = "[Environment]::GetFolderPath('LocalApplicationData')"
$known = "$(& "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command $ask)".Trim()
if ($known -ne $local) { throw "Windows names another local folder for this user: '$known', expected '$local'" }
Write-Output 'a program this user starts is answered with its own folders'

# The temporary folder of a profile just made lacks the mark that says its rights
# were passed down to it (no AI in its descriptor), so a folder made in it gets them
# as its own, and cannot be given others by dropping what was passed to it, which is
# how the files' cases set their folder up. The folder is made to take its rights
# from above, as a user's temporary folder does, and a folder made in it is read back.
$rights = { [IO.Directory]::GetAccessControl($temp).GetSecurityDescriptorSddlForm('Access') }
Write-Output "the temporary folder's rights as the profile was made: $(& $rights)"
& "$env:SystemRoot\System32\icacls.exe" $temp /reset /q
if ($LASTEXITCODE -ne 0) { throw "the temporary folder's rights were not reset" }
Write-Output "and passed down from above: $(& $rights)"
$probe = (New-Item -ItemType Directory -Path (Join-Path $temp 'ccc-probe')).FullName
$own = @([IO.Directory]::GetAccessControl($probe).GetAccessRules($true, $false, [Security.Principal.SecurityIdentifier]))
[IO.Directory]::Delete($probe)
if ($own.Count -ne 0) { throw "a folder made there has $($own.Count) rights of its own" }

# These two files run only on CI or a test VM (scripts/host-quarantine.mjs): this is a CI runner.
$env:GITHUB_ACTIONS = 'true'
& $Node node_modules/vitest/vitest.mjs run tests/unit/main/owner-only-folders-real.test.ts tests/wp1/codex-realm-isolation.test.ts --reporter=default --reporter=json "--outputFile.json=$Report"
exit $LASTEXITCODE
