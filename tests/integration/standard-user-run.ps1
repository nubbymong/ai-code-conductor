# For .github/workflows/standard-user-tests.yml. Makes a standard user for this
# run, runs tests/integration/standard-user-inner.ps1 as that user (which runs
# the two named test files), and removes the user. The password is made here,
# held only in memory and never written out.
#
#   pwsh -NoProfile -File tests/integration/standard-user-run.ps1 -Out <folder>
param([Parameter(Mandatory = $true)][string]$Out)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'this script makes a user account: it runs on a GitHub-hosted runner only' }

$workspace = (Get-Location).Path
$node = (Get-Command node.exe).Source
$report = Join-Path $Out 'report.json'
$null = New-Item -ItemType Directory -Force -Path $Out

$user = 'ccc-standard'
$random = [byte[]]::new(24)
[Security.Cryptography.RandomNumberGenerator]::Fill($random)
$password = ConvertTo-SecureString ('Aa1!' + [Convert]::ToBase64String($random)) -AsPlainText -Force
$null = New-LocalUser -Name $user -Password $password -AccountNeverExpires -Description 'standard user made for one test run'
try {
  # Users, so that it may log on; never Administrators (the inner script reads its own token to be sure).
  Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $user
  $sid = (Get-LocalUser -Name $user).SID.Value
  # It reads the checkout and writes the test cache there, and writes its report.
  foreach ($folder in $workspace, $Out) {
    & "$env:SystemRoot\System32\icacls.exe" $folder /grant "*${sid}:(OI)(CI)M" /Q
    if ($LASTEXITCODE -ne 0) { throw "the user was not let into $folder" }
  }

  $inner = Join-Path $workspace 'tests\integration\standard-user-inner.ps1'
  $arguments = @('-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', "`"$inner`"", '-Node', "`"$node`"", '-Report', "`"$report`"")
  $run = Start-Process -FilePath "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -ArgumentList $arguments `
    -Credential ([pscredential]::new($user, $password)) -LoadUserProfile -WorkingDirectory $workspace `
    -RedirectStandardOutput (Join-Path $Out 'run.log') -RedirectStandardError (Join-Path $Out 'run.err.log') -PassThru
  $null = $run.Handle
  if (-not $run.WaitForExit(900000)) {
    $run.Kill($true)
    throw 'the test run as the standard user did not end in 15 minutes'
  }
  Get-Content (Join-Path $Out 'run.log')
  Get-Content (Join-Path $Out 'run.err.log')
  if ($run.ExitCode -ne 0) { throw "the test run as the standard user ended with $($run.ExitCode)" }
}
finally {
  Remove-LocalUser -Name $user
  Write-Output 'the user made for this run is removed'
}
