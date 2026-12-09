# The Windows host legs' sshd and throwaway accounts (plan 2.1.3-beta.30,
# steps L7.1 and L7.2; aicc_planning#492, #519, #530).
#
# Run by the dispatch-only remote host jobs of ci.yml on a GitHub-hosted
# Windows runner, under Windows PowerShell 5.1, never on a person's computer:
# it changes the machine's sshd configuration, makes local accounts and sets
# the machine's Windows PowerShell execution policy. Nothing connects to any
# machine outside the runner: sshd listens on 127.0.0.1 only.
#
#   powershell -NoProfile -File tests/live/windows-host-setup.ps1 -Out <folder> -Leg <leg>
#
# What it does, in order. Each reading is written to setup.json in -Out and
# printed as one `SETUP <name>: <json>` line.
#   1. The OpenSSH server (fact F1): is it there, is its service running,
#      which version. When it is not there: the Windows feature, else a pinned
#      download checked by SHA-256 (Win32-OpenSSH 10.4.0.0p1).
#   2. Throwaway accounts, each with a password made here, masked before any
#      use and kept in a file only the runner's account can read:
#        standard           aicc-std. Its key is in a file under the ssh data
#                           folder that a Match User rule names, so no profile
#                           exists before its first sign-in (fact F3).
#        non-ascii-name     a name with a letter outside ASCII (F16, C14), its
#                           key named the same way.
#        space-name         a name with a space. A Match User rule cannot name
#                           it, so its profile is made first (one process
#                           started as the account with its profile loaded)
#                           and its key goes into the profile.
#        non-ascii-profile  made under a name outside ASCII, its profile made
#                           the same way, then renamed to an ASCII name: the
#                           profile folder keeps its first name, so host paths
#                           outside ASCII are proved apart from the name.
#        apostrophe-name    a name with a space and an apostrophe (lane L7 part
#                           2f, the owner's rule of 6 Dec 2026: Sean O'Brien).
#                           Its profile made first and its key in it, as the
#                           space-name one's. The ssh on the runner refuses
#                           such a name on its command line (valid_ruser), so
#                           the live file signs in by an ssh config file's
#                           User, and the app says why it cannot reach it.
#        apostrophe-profile made under a name with a space and an apostrophe,
#                           its profile made, then renamed to a name with a
#                           space only, which ssh's command line takes: its
#                           profile folder keeps the apostrophe, so the
#                           helper's path, the hooks and the session folder
#                           holding one are proved through the app's own ssh.
#      and the runner's own account as the administrator case, through the
#      shared administrators key file and its strict access list (F18).
#   3. sshd's config, written here: 127.0.0.1 only, key sign-in on port 22,
#      and a second port, 2223, where only a password signs in (a Match
#      LocalPort rule on the one service, F1). The service restarted with it,
#      and the host key put in the runner account's known_hosts for both.
#   4. The machine's Windows PowerShell execution policy set to Restricted
#      (the client default, F15), the runner's own account kept as it was.
#   5. Which ssh.exe this account finds first on PATH (the app takes that one,
#      src/main/ssh-program.ts) and its version.
#   6. The hosts file, windows-hosts.json in -Out (no secret): the host, the
#      two ports and, per account, its role, name, SID, key file, password
#      file, where its key is and how its profile was made.
#
# This file is ASCII: Windows PowerShell 5.1 reads a script with no byte order
# mark in the system code page, so each letter outside ASCII is made from its
# code point.

[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)] [string] $Out,
  [Parameter(Mandatory = $true)] [string] $Leg
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$null = New-Item -ItemType Directory -Force -Path $Out
$Utf8 = New-Object System.Text.UTF8Encoding($false)
$Readings = [ordered]@{ leg = $Leg }

function Save-Readings {
  [IO.File]::WriteAllText((Join-Path $Out 'setup.json'), (ConvertTo-Json -InputObject $Readings -Depth 10), $Utf8)
}

# Each reading is saved as it is taken, so a later failure keeps it.
function Write-Reading([string] $Name, $Value) {
  $Readings[$Name] = $Value
  Write-Host ('SETUP {0}: {1}' -f $Name, (ConvertTo-Json -InputObject $Value -Compress -Depth 8))
  Save-Readings
}

# One argument as CommandLineToArgvW reads it back.
function ConvertTo-Argument([string] $A) {
  if ($A -eq '') { return '""' }
  if ($A -notmatch '[\s"]') { return $A }
  $b = [regex]::Replace($A, '(\\*)"', { param($m) $m.Groups[1].Value + $m.Groups[1].Value + '\"' })
  $b = [regex]::Replace($b, '(\\+)$', { param($m) $m.Groups[1].Value + $m.Groups[1].Value })
  return '"' + $b + '"'
}

# A program run with its two streams read by .NET (no PowerShell stream
# reads a line of either, so a line on standard error is never an error here).
function Invoke-Program([string] $File, [string[]] $ArgList, [string] $StdIn = $null) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $File
  $psi.Arguments = (@($ArgList) | ForEach-Object { ConvertTo-Argument $_ }) -join ' '
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $p = [Diagnostics.Process]::Start($psi)
  $o = $p.StandardOutput.ReadToEndAsync()
  $e = $p.StandardError.ReadToEndAsync()
  if ($StdIn) { $p.StandardInput.Write($StdIn) }
  $p.StandardInput.Close()
  $p.WaitForExit()
  return [pscustomobject]@{ code = $p.ExitCode; out = $o.Result; err = $e.Result }
}

function Invoke-Checked([string] $File, [string[]] $ArgList) {
  $r = Invoke-Program $File $ArgList
  if ($r.code -ne 0) { throw ('{0} {1} exited {2}: {3} {4}' -f $File, ($ArgList -join ' '), $r.code, $r.out.Trim(), $r.err.Trim()) }
  return $r
}

$Sys32 = Join-Path $env:WINDIR 'System32'
$OpenSshClient = Join-Path $Sys32 'OpenSSH'
$Icacls = Join-Path $Sys32 'icacls.exe'
$SshKeygen = Join-Path $OpenSshClient 'ssh-keygen.exe'
$SshData = Join-Path $env:ProgramData 'ssh'
$SidSystem = 'S-1-5-18'
$SidAdmins = 'S-1-5-32-544'
$SidUsers = 'S-1-5-32-545'
$Me = [Security.Principal.WindowsIdentity]::GetCurrent()
$MySid = $Me.User.Value

# A file only these SIDs may use (each `<SID>:<rights>`), owned by the
# Administrators group, as sshd wants a key file: no other may write it.
function Set-StrictAccess([string] $Path, [string[]] $Grants) {
  $null = Invoke-Checked $Icacls @($Path, '/setowner', "*$SidAdmins")
  $list = @($Path, '/inheritance:r', '/grant:r') + @($Grants | ForEach-Object { "*$_" })
  $null = Invoke-Checked $Icacls $list
}

# ---------------------------------------------------------------- 1. the OpenSSH server (F1)

function Get-SshdPath {
  $svc = Get-CimInstance -ClassName Win32_Service -Filter "Name='sshd'"
  if (-not $svc) { return $null }
  $p = "$($svc.PathName)".Trim()
  if ($p.StartsWith('"')) { return $p.Substring(1, $p.IndexOf('"', 1) - 1) }
  return ($p -split ' ')[0]
}

$f1 = [ordered]@{}
$before = Get-Service -Name sshd -ErrorAction SilentlyContinue
$f1.serviceBefore = if ($before) { [ordered]@{ status = "$($before.Status)"; startType = "$($before.StartType)" } } else { 'no sshd service' }
$cap = $null
try {
  $cap = Get-WindowsCapability -Online -Name 'OpenSSH.Server*' | Select-Object -First 1
  $f1.capability = if ($cap) { "$($cap.Name) $($cap.State)" } else { 'none listed' }
} catch {
  $f1.capability = 'could not be read: ' + $_.Exception.Message
}

if ($before) {
  $f1.installedBy = 'present on the image'
} else {
  if ($cap -and "$($cap.State)" -ne 'Installed') {
    $job = Start-Job -ScriptBlock { param($n) Add-WindowsCapability -Online -Name $n | Out-Null } -ArgumentList $cap.Name
    if (Wait-Job -Job $job -Timeout 600) {
      try { Receive-Job -Job $job -ErrorAction Stop; $f1.installedBy = 'the Windows feature' } catch { $f1.featureError = $_.Exception.Message }
    } else {
      Stop-Job -Job $job
      $f1.featureError = 'Add-WindowsCapability did not finish in 10 minutes'
    }
    Remove-Job -Job $job -Force
  }
  if (-not (Get-Service -Name sshd -ErrorAction SilentlyContinue)) {
    # The pinned download: Win32-OpenSSH 10.4.0.0p1, each zip's SHA-256 as
    # its release lists it.
    if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') {
      $pin = @{ name = 'OpenSSH-ARM64'; sha256 = 'd2b1928225479fec9e0c938f527fdb5ed676446cca1bbcc5af84aca1f272842e' }
    } else {
      $pin = @{ name = 'OpenSSH-Win64'; sha256 = 'b67ff8becd203502190ec42ac7787c24c2cd3325ed7700485fe7a1c83d2a7957' }
    }
    $zip = Join-Path $env:RUNNER_TEMP ($pin.name + '.zip')
    Invoke-WebRequest -Uri ('https://github.com/PowerShell/Win32-OpenSSH/releases/download/10.4.0.0p1-Preview/' + $pin.name + '.zip') -OutFile $zip -UseBasicParsing
    $sha = [Security.Cryptography.SHA256]::Create()
    $fs = [IO.File]::OpenRead($zip)
    try { $got = -join ($sha.ComputeHash($fs) | ForEach-Object { $_.ToString('x2') }) } finally { $fs.Dispose() }
    if ($got -ne $pin.sha256) { throw "the downloaded $($pin.name).zip is not the pinned one (SHA-256 $got)" }
    Expand-Archive -Path $zip -DestinationPath $env:ProgramFiles -Force
    $null = Invoke-Checked (Join-Path $Sys32 'WindowsPowerShell\v1.0\powershell.exe') @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $env:ProgramFiles ($pin.name + '\install-sshd.ps1')))
    $f1.installedBy = 'the pinned download ' + $pin.name + '.zip, SHA-256 ' + $pin.sha256
  }
}
$SshdExe = Get-SshdPath
if (-not $SshdExe) { throw 'no sshd service after the install' }
$f1.sshdPath = $SshdExe
$f1.sshdFileVersion = (Get-Item $SshdExe).VersionInfo.FileVersion
$v = Invoke-Program $SshdExe @('-V')
$f1.sshdV = ($v.out + $v.err).Trim()
Write-Reading 'F1-server' $f1

# The first start makes the host keys, with the access lists sshd wants.
Set-Service -Name sshd -StartupType Manual
Start-Service -Name sshd
Stop-Service -Name sshd -Force

# ---------------------------------------------------------------- 2. throwaway accounts

$SecretDir = Join-Path $env:RUNNER_TEMP 'aicc-secrets'
$KeyDir = Join-Path $env:RUNNER_TEMP 'aicc-keys'
$null = New-Item -ItemType Directory -Force -Path $SecretDir, $KeyDir
$null = Invoke-Checked $Icacls @($SecretDir, '/inheritance:r', '/grant:r', "*${MySid}:(OI)(CI)F", "*${SidSystem}:(OI)(CI)F")
$null = Invoke-Checked $Icacls @($KeyDir, '/inheritance:r', '/grant:r', "*${MySid}:(OI)(CI)F", "*${SidSystem}:(OI)(CI)F")
$UserKeys = Join-Path $SshData 'aicc-keys'
$null = New-Item -ItemType Directory -Force -Path $UserKeys

$E = [string][char]0x00E9   # e with acute
$O = [string][char]0x00F8   # o with stroke
$Names = [ordered]@{
  'standard'          = 'aicc-std'
  'non-ascii-name'    = 'aicc-' + $E + 'l' + $E + 've'
  'space-name'        = 'aicc sp'
  'non-ascii-profile' = 'aicc-pr' + $O + 'f'
  'apostrophe-name'   = "aicc O'Brien"
  'apostrophe-profile' = "aicc D'Arcy"
}
$Renamed = 'aicc-prof'
# Lane L7 part 2f: the apostrophe-profile account's name after its rename.
$RenamedApostrophe = 'aicc darcy'
# The accounts whose key goes into their profile: a Match User rule cannot
# name a name with a space.
$ProfileKeyRoles = @('space-name', 'apostrophe-name', 'apostrophe-profile')

function New-Password {
  $b = New-Object byte[] 24
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  return 'Aa9-' + (-join ($b | ForEach-Object { $_.ToString('x2') }))
}

function New-Key([string] $Role) {
  $file = Join-Path $KeyDir $Role
  $null = Invoke-Checked $SshKeygen @('-q', '-t', 'ed25519', '-N', '', '-C', "aicc-$Role", '-f', $file)
  $null = Invoke-Checked $Icacls @($file, '/inheritance:r', '/grant:r', "*${MySid}:F", "*${SidSystem}:F")
  return $file
}

# One process started as the account with its profile loaded (the second
# recipe): the profile is made then, and its folder named by the name the
# account has at that moment. The name and its machine go to .NET as they
# are (CreateProcessWithLogonW): a PSCredential would read `machine\name`
# itself first.
function New-Profile($Account) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = Join-Path $Sys32 'cmd.exe'
  $psi.Arguments = '/c exit 0'
  $psi.WorkingDirectory = $Sys32
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.UserName = $Account.user
  $psi.Domain = $env:COMPUTERNAME
  $psi.Password = $Account.secure
  $psi.LoadUserProfile = $true
  $p = [Diagnostics.Process]::Start($psi)
  if (-not $p.WaitForExit(120000)) { throw "the process started as $($Account.role) did not end in 2 minutes" }
  if ($p.ExitCode -ne 0) { throw "the process started as $($Account.role) exited $($p.ExitCode)" }
  $folder = Get-ProfilePath $Account.sid
  if (-not $folder) { throw "the process started as $($Account.role) ended, and no profile is listed for it" }
  return $folder
}

# The same, but a refusal is a reading and not the end of the set-up: the
# facts that need no profile made first are still measured.
function New-ProfileOrNote($Account) {
  try {
    return New-Profile $Account
  } catch {
    $Account.profileError = $_.Exception.Message
    Write-Reading ('profile-not-made-' + $Account.role) $Account.profileError
    return $null
  }
}

function Get-ProfilePath([string] $Sid) {
  $k = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\' + $Sid
  if (-not (Test-Path $k)) { return $null }
  return (Get-ItemProperty -Path $k).ProfileImagePath
}

$Accounts = New-Object System.Collections.ArrayList
foreach ($role in $Names.Keys) {
  $name = $Names[$role]
  $pw = New-Password
  Write-Host "::add-mask::$pw"
  $secure = ConvertTo-SecureString -String $pw -AsPlainText -Force
  $null = New-LocalUser -Name $name -Password $secure -PasswordNeverExpires -AccountNeverExpires -Description 'aicc CI throwaway account'
  try { Add-LocalGroupMember -SID $SidUsers -Member $name } catch { if ("$($_.FullyQualifiedErrorId)" -notlike 'MemberExists*') { throw } }
  $pwFile = Join-Path $SecretDir "$role.pw"
  [IO.File]::WriteAllText($pwFile, $pw, $Utf8)
  Remove-Variable -Name pw
  $sid = (Get-LocalUser -Name $name).SID.Value
  $a = [ordered]@{ role = $role; user = $name; sid = $sid; key = (New-Key $role); passwordFile = $pwFile; secure = $secure; keyPlace = $null; profileMadeBy = $null; profileFolder = $null }
  [void]$Accounts.Add($a)
}

# The renamed account: its profile made under its first name, then renamed.
$np = $Accounts | Where-Object { $_.role -eq 'non-ascii-profile' }
$np.profileFolder = New-ProfileOrNote $np
$np.profileMadeBy = if ($np.profileFolder) { 'a process started as the account, before the rename' } else { 'none: the process started as the account was refused' }
Rename-LocalUser -Name $np.user -NewName $Renamed
$np.firstName = $np.user
$np.user = $Renamed

# Lane L7 part 2f: the apostrophe-profile account, its profile made under
# its first name (a space and an apostrophe), then renamed to a name with a
# space only; the folder keeps the first name.
$ap = $Accounts | Where-Object { $_.role -eq 'apostrophe-profile' }
$ap.profileFolder = New-ProfileOrNote $ap
$ap.profileMadeBy = if ($ap.profileFolder) { 'a process started as the account, before the rename' } else { 'none: the process started as the account was refused' }
Rename-LocalUser -Name $ap.user -NewName $RenamedApostrophe
$ap.firstName = $ap.user
$ap.user = $RenamedApostrophe

# The names with a space (space-name, and lane L7 part 2f's two apostrophe
# accounts): each profile made (apostrophe-profile's before its rename), its
# key in the profile.
foreach ($sp in @($Accounts | Where-Object { $ProfileKeyRoles -contains $_.role })) {
  if (-not $sp.profileMadeBy) {
    $sp.profileFolder = New-ProfileOrNote $sp
    if ($sp.profileFolder) { $sp.profileMadeBy = 'a process started as the account' }
  }
  if ($sp.profileFolder) {
    $spSsh = Join-Path $sp.profileFolder '.ssh'
    $null = New-Item -ItemType Directory -Force -Path $spSsh
    $spKeys = Join-Path $spSsh 'authorized_keys'
    [IO.File]::WriteAllText($spKeys, [IO.File]::ReadAllText($sp.key + '.pub'), $Utf8)
    Set-StrictAccess $spKeys @("$($sp.sid):R", "${SidSystem}:F", "${SidAdmins}:F")
    $sp.keyPlace = 'the profile, .ssh\authorized_keys'
  } else {
    # No profile to put the key in: the facts put it there after a password
    # sign-in has made the profile.
    if (-not $sp.profileMadeBy) { $sp.profileMadeBy = 'none: the process started as the account was refused' }
    $sp.keyPlace = 'none yet'
  }
}

# The others: a file per account under the ssh data folder, named by a Match
# User rule, so no profile has to exist before the first sign-in.
foreach ($a in @($Accounts | Where-Object { $ProfileKeyRoles -notcontains $_.role })) {
  $f = Join-Path $UserKeys $a.user
  [IO.File]::WriteAllText($f, [IO.File]::ReadAllText($a.key + '.pub'), $Utf8)
  Set-StrictAccess $f @("$($a.sid):R", "${SidSystem}:F", "${SidAdmins}:F")
  $a.keyPlace = 'the ssh data folder, a Match User rule'
  if (-not $a.profileMadeBy) { $a.profileMadeBy = 'none before the first sign-in' }
}

# The administrator case: the runner's own account, through the shared
# administrators key file and its strict access list.
$adminKey = New-Key 'administrator'
$adminFile = Join-Path $SshData 'administrators_authorized_keys'
[IO.File]::WriteAllText($adminFile, [IO.File]::ReadAllText($adminKey + '.pub'), $Utf8)
Set-StrictAccess $adminFile @("${SidSystem}:F", "${SidAdmins}:F")
$isAdmin = (New-Object Security.Principal.WindowsPrincipal($Me)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
[void]$Accounts.Add([ordered]@{ role = 'administrator'; user = $env:USERNAME; sid = $MySid; key = $adminKey; passwordFile = $null; keyPlace = 'the administrators key file'; profileMadeBy = 'the runner'; profileFolder = $env:USERPROFILE; elevatedHere = $isAdmin })

# ---------------------------------------------------------------- 3. sshd's config

$matchUsers = (@($Accounts | Where-Object { $_.keyPlace -like 'the ssh data folder*' }) | ForEach-Object { $_.user }) -join ','
$config = @(
  '# Written by tests/live/windows-host-setup.ps1 (plan 2.1.3-beta.30, step L7.2):',
  '# the job''s own sshd, on 127.0.0.1 only.',
  'Port 22',
  'Port 2223',
  'ListenAddress 127.0.0.1',
  'HostKey __PROGRAMDATA__/ssh/ssh_host_ed25519_key',
  'PubkeyAuthentication yes',
  'PasswordAuthentication no',
  'KbdInteractiveAuthentication no',
  'PermitEmptyPasswords no',
  'AuthorizedKeysFile .ssh/authorized_keys',
  'AllowTcpForwarding no',
  'LogLevel VERBOSE',
  'SyslogFacility LOCAL0',
  'Subsystem sftp sftp-server.exe',
  '__PENALTIES__',
  '',
  'Match LocalPort 2223',
  '    PasswordAuthentication yes',
  '    PubkeyAuthentication no',
  '',
  "Match User $matchUsers",
  '    AuthorizedKeysFile __PROGRAMDATA__/ssh/aicc-keys/%u',
  '',
  'Match Group administrators',
  '    AuthorizedKeysFile __PROGRAMDATA__/ssh/administrators_authorized_keys',
  ''
) -join "`n"
$configFile = Join-Path $SshData 'sshd_config'
# An sshd that keeps per-source penalties (OpenSSH 9.8 and later) would hold
# back a wrong password's next try from 127.0.0.1; an older one does not know
# the word.
[IO.File]::WriteAllText($configFile, $config.Replace('__PENALTIES__', 'PerSourcePenalties no'), $Utf8)
$t = Invoke-Program $SshdExe @('-t', '-f', $configFile)
$penalties = 'off'
if ($t.code -ne 0) {
  [IO.File]::WriteAllText($configFile, $config.Replace('__PENALTIES__', '# PerSourcePenalties: not known to this sshd'), $Utf8)
  $penalties = 'not known to this sshd'
  $null = Invoke-Checked $SshdExe @('-t', '-f', $configFile)
}
Start-Service -Name sshd

function Test-Port([int] $Port) {
  for ($i = 0; $i -lt 40; $i++) {
    $c = New-Object Net.Sockets.TcpClient
    try { $c.Connect('127.0.0.1', $Port); return $true } catch { Start-Sleep -Milliseconds 500 } finally { $c.Dispose() }
  }
  return $false
}
$listening = [ordered]@{ port22 = (Test-Port 22); port2223 = (Test-Port 2223) }
if (-not ($listening.port22 -and $listening.port2223)) { throw ('sshd does not answer: ' + (ConvertTo-Json -Compress $listening)) }
$svc = Get-Service -Name sshd
Write-Reading 'F1-service' ([ordered]@{ status = "$($svc.Status)"; listening = $listening; perSourcePenalties = $penalties; matchUser = $matchUsers })

$sshHome = Join-Path $env:USERPROFILE '.ssh'
$null = New-Item -ItemType Directory -Force -Path $sshHome
$known = Join-Path $sshHome 'known_hosts'
# The host key both ports present is the one the config's HostKey names. It is
# read from that key's own .pub file, after sshd has answered on both ports
# (the wait above, 20 s at most for each), and written as a scan writes it: the
# bare address for port 22, [address]:port for another. A scan of the server
# by the system's own client is not used: that client can be older than the
# sshd put in (a pinned download, where the capability install did not
# finish), and run 48195568386 ended there, with sshd answering on both ports
# a moment before: choose_kex: unsupported KEX method
# sntrup761x25519-sha512@openssh.com. No race: a client that cannot scan this
# server, however long it waits.
$hostKeyFile = Join-Path $SshData 'ssh_host_ed25519_key.pub'
$hostKey = $null
for ($i = 0; $i -lt 20 -and -not $hostKey; $i++) {
  if (Test-Path -LiteralPath $hostKeyFile) {
    $found = [regex]::Match([IO.File]::ReadAllText($hostKeyFile), '(?m)^(ssh-ed25519 [A-Za-z0-9+/=]+)')
    if ($found.Success) { $hostKey = $found.Groups[1].Value }
  }
  if (-not $hostKey) { Start-Sleep -Milliseconds 500 }
}
if (-not $hostKey) { throw ('no ssh-ed25519 host key in ' + $hostKeyFile + ' with sshd answering on both ports') }
foreach ($port in 22, 2223) {
  $address = if ($port -eq 22) { '127.0.0.1' } else { '[127.0.0.1]:' + $port }
  [IO.File]::AppendAllText($known, ($address + ' ' + $hostKey + "`n"), $Utf8)
}

# ---------------------------------------------------------------- 4. the execution policy (F15)

$policyBefore = @(Get-ExecutionPolicy -List | ForEach-Object { '{0}={1}' -f $_.Scope, $_.ExecutionPolicy })
$keep = "$(Get-ExecutionPolicy -Scope CurrentUser)"
if ($keep -eq 'Undefined') { $keep = "$(Get-ExecutionPolicy -Scope LocalMachine)" }
if ($keep -eq 'Undefined') { $keep = 'RemoteSigned' }
$policyErrors = @()
# Set-ExecutionPolicy reports a change that a more specific scope overrides
# as an error, though it made it: each is read back below.
try { Set-ExecutionPolicy -ExecutionPolicy $keep -Scope CurrentUser -Force } catch { $policyErrors += $_.Exception.Message }
try { Set-ExecutionPolicy -ExecutionPolicy Restricted -Scope LocalMachine -Force } catch { $policyErrors += $_.Exception.Message }
$policyAfter = @(Get-ExecutionPolicy -List | ForEach-Object { '{0}={1}' -f $_.Scope, $_.ExecutionPolicy })
$machine = "$(Get-ExecutionPolicy -Scope LocalMachine)"
Write-Reading 'F15-policy' ([ordered]@{ before = $policyBefore; after = $policyAfter; runnerKeeps = $keep; errors = $policyErrors })
if ($machine -ne 'Restricted') { throw "the machine's Windows PowerShell policy reads $machine, not Restricted" }

# ---------------------------------------------------------------- 5. the ssh program

$found = @(Get-Command -Name ssh.exe -CommandType Application -All -ErrorAction SilentlyContinue | ForEach-Object { $_.Source })
$first = if ($found.Count -gt 0) { $found[0] } else { $null }
$sshV = if ($first) { $r = Invoke-Program $first @('-V'); ($r.out + $r.err).Trim() } else { $null }
Write-Reading 'ssh-program' ([ordered]@{ first = $first; version = $sshV; all = $found })

# ---------------------------------------------------------------- 6. the hosts file

$hostsAccounts = @($Accounts | ForEach-Object {
  $a = $_
  $h = [ordered]@{}
  foreach ($k in $a.Keys) { if ($k -ne 'secure') { $h[$k] = $a[$k] } }
  $h
})
$hosts = [ordered]@{ host = '127.0.0.1'; port = 22; passwordPort = 2223; sshd = $SshdExe; ssh = $first; accounts = $hostsAccounts }
[IO.File]::WriteAllText((Join-Path $Out 'windows-hosts.json'), (ConvertTo-Json -InputObject $hosts -Depth 6), $Utf8)
Write-Reading 'accounts' @($hostsAccounts | ForEach-Object { [ordered]@{ role = $_.role; keyPlace = $_.keyPlace; profileMadeBy = $_.profileMadeBy } })
Save-Readings
Write-Host 'SETUP done'
