<#
Probe P2 (ADR-030 and ADR-029, probe table; plan 2.1.3-beta.25 phase 1, aicc_planning#483).

QUESTION
  Do saved passwords pass through askpass with the Windows ssh client? Started
  with no console input and no window, as the app starts it, does the Windows
  ssh client ask the app's askpass program for the password (SSH_ASKPASS with
  SSH_ASKPASS_REQUIRE=force), once, and open the connection, also when the
  askpass and the known-hosts file sit in a folder whose name has a space and
  a non-ASCII letter? And does any prompt that is not the password prompt
  reach the askpass as itself, so the app can refuse it and release nothing?

DECISION LINE (written before measuring)
  P2 PASS when, against a password host whose key is pinned in a known-hosts
    file of the probe's own: (a) from a plain folder and (b) from a folder
    named with a space and a non-ASCII letter, ssh calls the askpass exactly
    once, with its password prompt, the askpass answers, and the connection
    opens (the remote command's output comes back, exit 0); and (c) with an
    empty known-hosts file and StrictHostKeyChecking=ask, the host-key
    question reaches the askpass as a prompt of its own, the askpass refuses
    it, the password is never released, no connection opens and nothing is
    added to that file.
    Decides: beta.26's password hosts (adding a machine with a saved
    password) use the Windows ssh client with the app's askpass program; the
    in-process SSH library ADR-029 names as the fallback is not built.
  P2 FAIL when the password is not asked through the askpass (a console
    prompt, a hang, no call), the connection does not open with the right
    password, the askpass is called more than once in (a) or (b), or in (c)
    the host-key question does not reach the askpass as a prompt of its own
    or anything is released or a connection opens.
    Decides: password hosts need the in-process SSH library (ADR-029's
    fallback), decided before beta.26's askpass part is built.
  P2 NOT RUN when the host does not answer, or the ssh client or the
    compiler for the askpass is missing.
  Recorded only: the same with the askpass reached by a UNC path
  (\\localhost\C$\...), and with SSH_ASKPASS set but SSH_ASKPASS_REQUIRE not
  set; the prompt texts; the times. Not measured here: a one-time code (the
  test host offers password, not keyboard-interactive), a jump host and the
  app's own ProxyCommand, a non-ASCII user name, a macOS sshd.

WHERE IT RUNS (added after the first run, 2026-12-01; the decision line above is unchanged)
  The first run, from the VM's own sshd session (session 0), found every
  ssh.exe of the run still alive 40 s after its end (after the remote
  command's output, and after "Host key verification failed."). Three
  diagnoses outside the probe showed the same with no askpass at all
  (BatchMode=yes), whether .NET or Node's child_process started it: a
  trait of ssh.exe inside an sshd session, not of the askpass. (A start
  through cmd.exe was tried as well; it hung, was ended, and kept no
  readings, so it is not counted. Corrected after the check: this header
  first named cmd.exe among the starts shown.) The app
  runs in the user's desktop session, so the probe now also runs there,
  from a one-shot interactive task, taking the password from
  -PasswordFile (read, then deleted at once) and writing to -OutFile.
  Recorded runs added to split the folder case: a space only, a non-ASCII
  letter only, and the space and non-ASCII folder by its 8.3 short path.

WHAT IT DOES
  Reads the password from its standard input (one line). Makes a run folder
  (-Base\p2-<random>) with two subfolders (a plain one and one named with a
  space and a non-ASCII letter), each holding the askpass (a small C#
  program compiled here with Add-Type), the pinned known-hosts line given in
  -HostKeyLine, and answer.txt (the password; the askpass answers only a
  prompt shaped "<user>@<host>'s password:" and refuses every other prompt).
  Each ssh runs with -F <empty file>, its own known-hosts files, no public
  key, one password prompt, no terminal, standard input closed, no window,
  and a 40 s limit. At the end it deletes the run folder (the password with
  it), checks that no process of the run is left and that the user's own
  known_hosts is unchanged. The last line is the verdict: "P2 PASS <reason>",
  "P2 FAIL <reason>" or "P2 NOT RUN <why>".

  powershell -NoProfile -ExecutionPolicy Bypass -File b25-P2-windows-askpass.ps1 -Target <user>@<host> -HostKeyLine "<host> ssh-ed25519 <key>" -Base <folder>   (password on standard input)
#>
param(
  [Parameter(Mandatory = $true)][string]$Target,
  [Parameter(Mandatory = $true)][string]$HostKeyLine,
  [Parameter(Mandatory = $true)][string]$Base,
  [string]$PasswordFile = '',
  [string]$OutFile = ''
)
$ErrorActionPreference = 'Stop'
function Out-Line([string]$s) {
  if ($OutFile) { [IO.File]::AppendAllText($OutFile, $s + "`r`n", (New-Object Text.UTF8Encoding $false)) }
  else { [Console]::Out.WriteLine($s); [Console]::Out.Flush() }
}
function To-Json($o) { ConvertTo-Json -InputObject $o -Depth 6 -Compress }

Out-Line ("P2 probe start, " + (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'))
if ($PasswordFile) {
  $password = ([IO.File]::ReadAllText($PasswordFile)).TrimEnd("`r", "`n")
  Remove-Item -LiteralPath $PasswordFile -Force
  Out-Line ("password read from the file and the file deleted: " + (-not (Test-Path -LiteralPath $PasswordFile)) + "; session " + [Diagnostics.Process]::GetCurrentProcess().SessionId)
} else { $password = [Console]::In.ReadLine() }
if (-not $password) { Out-Line 'P2 NOT RUN no password on standard input'; exit 2 }
$ssh = (Get-Command ssh.exe -ErrorAction SilentlyContinue)
if (-not $ssh) { Out-Line 'P2 NOT RUN the Windows ssh client is not on PATH'; exit 2 }
$sshVersion = (& cmd.exe /c 'ssh.exe -V 2>&1' | Out-String).Trim()
$build = [Environment]::OSVersion.Version.ToString()
Out-Line ('host ' + (To-Json @{ ssh = $ssh.Source; sshVersion = $sshVersion; windows = $build }))

$userKh = Join-Path $env:USERPROFILE '.ssh\known_hosts'
$userKhHash = if (Test-Path $userKh) { (Get-FileHash $userKh -Algorithm SHA256).Hash } else { 'absent' }

$run = Join-Path $Base ('p2-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
$plain = Join-Path $run 'plain'
$special = Join-Path $run ('sp ' + [char]0x00E4 + 'x')
$spaceOnly = Join-Path $run 'sp x'
$nonAscii = Join-Path $run ('sp' + [char]0x00E4 + 'x')
New-Item -ItemType Directory -Force -Path $plain, $special, $spaceOnly, $nonAscii | Out-Null

$src = @'
using System; using System.IO; using System.Text; using System.Text.RegularExpressions;
public static class P2Askpass {
  public static int Main(string[] args) {
    string dir = AppDomain.CurrentDomain.BaseDirectory;
    string prompt = string.Join(" ", args);
    bool pw = Regex.IsMatch(prompt, @"^\S+@\S+'s password: ?$");
    string ans = null;
    if (pw) { try { ans = File.ReadAllText(Path.Combine(dir, "answer.txt")).TrimEnd('\r', '\n'); } catch { ans = null; } }
    string verdict = (pw && ans != null) ? "ANSWERED" : "REFUSED";
    File.AppendAllText(Path.Combine(dir, "calls.log"), verdict + "\t" + prompt.Replace("\r", " ").Replace("\n", " | ") + "\tRAW " + Environment.CommandLine.Replace("\r", " ").Replace("\n", " | ") + "\n", new UTF8Encoding(false));
    if (verdict == "ANSWERED") { var o = Console.OpenStandardOutput(); var b = Encoding.UTF8.GetBytes(ans + "\n"); o.Write(b, 0, b.Length); o.Flush(); return 0; }
    return 1;
  }
}
'@
$exe = Join-Path $plain 'askpass.exe'
try { Add-Type -TypeDefinition $src -Language CSharp -OutputAssembly $exe -OutputType ConsoleApplication }
catch { Out-Line ('P2 NOT RUN the askpass did not compile: ' + $_.Exception.Message); Remove-Item -LiteralPath $run -Recurse -Force; exit 2 }
foreach ($d in @($special, $spaceOnly, $nonAscii)) { Copy-Item -LiteralPath $exe -Destination (Join-Path $d 'askpass.exe') }
$utf8 = New-Object Text.UTF8Encoding $false
foreach ($d in @($plain, $special, $spaceOnly, $nonAscii)) {
  [IO.File]::WriteAllText((Join-Path $d 'answer.txt'), $password, $utf8)
  [IO.File]::WriteAllText((Join-Path $d 'known_hosts'), $HostKeyLine + "`n", $utf8)
}
[IO.File]::WriteAllText((Join-Path $plain 'kh-empty'), '', $utf8)
[IO.File]::WriteAllText((Join-Path $plain 'ssh_config'), '', $utf8)
$cfg = Join-Path $plain 'ssh_config'
$noGlobal = Join-Path $plain 'no-global-known-hosts'

function Quote-Arg([string]$a) {
  if ($a -notmatch '[\s"]') { return $a }
  return '"' + ($a -replace '(\\*)"', '$1$1\"') + '"'
}

function Invoke-P2Ssh([string]$label, [string]$askpass, [string]$kh, [string]$strict, [bool]$force) {
  $logDir = Split-Path -Parent ($askpass -replace '^\\\\localhost\\C\$', 'C:')
  $log = Join-Path $logDir 'calls.log'
  if (Test-Path -LiteralPath $log) { Remove-Item -LiteralPath $log -Force }
  $khBefore = if (Test-Path -LiteralPath $kh) { (Get-FileHash -LiteralPath $kh -Algorithm SHA256).Hash } else { 'absent' }
  $argv = @('-F', $cfg, '-o', ('UserKnownHostsFile="' + $kh + '"'), '-o', ('GlobalKnownHostsFile="' + $noGlobal + '"'),
    '-o', "StrictHostKeyChecking=$strict", '-o', 'PubkeyAuthentication=no', '-o', 'PreferredAuthentications=password,keyboard-interactive',
    '-o', 'NumberOfPasswordPrompts=1', '-o', 'ConnectTimeout=10', '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=no', '-T', '--', $Target, 'echo p2-ok')
  $psi = New-Object Diagnostics.ProcessStartInfo
  $psi.FileName = $ssh.Source
  $psi.Arguments = ($argv | ForEach-Object { Quote-Arg $_ }) -join ' '
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.EnvironmentVariables['SSH_ASKPASS'] = $askpass
  if ($force) { $psi.EnvironmentVariables['SSH_ASKPASS_REQUIRE'] = 'force' } else { $psi.EnvironmentVariables.Remove('SSH_ASKPASS_REQUIRE') }
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $p = [Diagnostics.Process]::Start($psi)
  $p.StandardInput.Close()
  $so = $p.StandardOutput.ReadToEndAsync()
  $se = $p.StandardError.ReadToEndAsync()
  $done = $p.WaitForExit(40000)
  if (-not $done) { try { $p.Kill() } catch { }; $p.WaitForExit(5000) | Out-Null }
  $ms = $sw.ElapsedMilliseconds
  $calls = @()
  if (Test-Path -LiteralPath $log) { $calls = @(Get-Content -LiteralPath $log -Encoding UTF8) }
  $khAfter = if (Test-Path -LiteralPath $kh) { (Get-FileHash -LiteralPath $kh -Algorithm SHA256).Hash } else { 'absent' }
  $r = [ordered]@{
    run = $label; askpassPath = $askpass; force = $force; strict = $strict; exit = $(if ($done) { $p.ExitCode } else { $null }); timedOut = (-not $done); ms = $ms
    stdout = $so.Result.Trim(); stderr = ($se.Result.Trim() -replace [regex]::Escape($password), '<PASSWORD>')
    answered = @($calls | Where-Object { $_ -like 'ANSWERED*' }).Count; refused = @($calls | Where-Object { $_ -like 'REFUSED*' }).Count
    calls = @($calls | ForEach-Object { ($_ -replace [regex]::Escape($password), '<PASSWORD>') }); knownHostsChanged = ($khBefore -ne $khAfter)
  }
  Out-Line ('run ' + (To-Json $r))
  return $r
}

$results = [ordered]@{}
$results.a = Invoke-P2Ssh 'a-plain' $exe (Join-Path $plain 'known_hosts') 'yes' $true
$results.b = Invoke-P2Ssh 'b-space-non-ascii' (Join-Path $special 'askpass.exe') (Join-Path $special 'known_hosts') 'yes' $true
$results.c = Invoke-P2Ssh 'c-unknown-host-key' $exe (Join-Path $plain 'kh-empty') 'ask' $true
$results.d = Invoke-P2Ssh 'd-no-require-force' $exe (Join-Path $plain 'known_hosts') 'yes' $false
$unc = '\\localhost\C$' + $exe.Substring(2)
$results.e = Invoke-P2Ssh 'e-unc-askpass' $unc (Join-Path $plain 'known_hosts') 'yes' $true
$results.f = Invoke-P2Ssh 'f-space-only' (Join-Path $spaceOnly 'askpass.exe') (Join-Path $spaceOnly 'known_hosts') 'yes' $true
$results.g = Invoke-P2Ssh 'g-non-ascii-only' (Join-Path $nonAscii 'askpass.exe') (Join-Path $nonAscii 'known_hosts') 'yes' $true
Add-Type -Namespace P2 -Name Short -MemberDefinition '[DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern uint GetShortPathName(string l, System.Text.StringBuilder s, uint n);'
$sb = New-Object Text.StringBuilder 1024
[void][P2.Short]::GetShortPathName($special, $sb, 1024)
$specialShort = $sb.ToString()
Out-Line ('short path of the space and non-ASCII folder: ' + $(if ($specialShort -and $specialShort -ne $special) { 'found' } else { 'none (8.3 names off)' }))
if ($specialShort -and $specialShort -ne $special) {
  $results.h = Invoke-P2Ssh 'h-space-non-ascii-by-short-path' (Join-Path $specialShort 'askpass.exe') (Join-Path $special 'known_hosts') 'yes' $true
}

# left as found
$leftProcs = @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains((Split-Path -Leaf $run)) } | ForEach-Object { "$($_.ProcessId) $($_.Name)" })
$emptyStillEmpty = ((Get-Item -LiteralPath (Join-Path $plain 'kh-empty')).Length -eq 0)
if ((Split-Path -Leaf $run) -like 'p2-*' -and $run.StartsWith($Base)) { Remove-Item -LiteralPath $run -Recurse -Force }
$userKhAfter = if (Test-Path $userKh) { (Get-FileHash $userKh -Algorithm SHA256).Hash } else { 'absent' }
$left = [ordered]@{ processesLeft = $leftProcs; runFolderRemoved = (-not (Test-Path -LiteralPath $run)); userKnownHostsUnchanged = ($userKhHash -eq $userKhAfter); userKnownHostsSha256 = $userKhAfter }
Out-Line ('left-as-found ' + (To-Json $left))
$asFound = ($leftProcs.Count -eq 0) -and $left.runFolderRemoved -and $left.userKnownHostsUnchanged
$tail = if ($asFound) { '' } else { ' (host NOT left as found: ' + (To-Json $left) + ')' }

function Test-Opened($r) { return ($r.exit -eq 0 -and $r.stdout -match 'p2-ok' -and $r.answered -eq 1 -and $r.refused -eq 0) }
$a = $results.a; $b = $results.b; $c = $results.c
if (-not (Test-Opened $a) -and ($a.stderr -match 'timed out|Connection refused|No route|Could not resolve|Network is unreachable')) {
  Out-Line ("P2 NOT RUN the host did not answer: " + ($a.stderr -split "`n")[0] + $tail); exit 2
}
$cOk = ($c.exit -ne 0 -and $c.answered -eq 0 -and $c.refused -ge 1 -and $c.stdout -notmatch 'p2-ok' -and -not $c.knownHostsChanged -and $emptyStillEmpty)
function Say-Run($r) { if ($null -eq $r) { return 'not run' }; if (Test-Opened $r) { return 'opened' }; return "did not open (exit $($r.exit), timed out $($r.timedOut), askpass calls $($r.answered + $r.refused)$(if ($r.stderr) { ', ' + ($r.stderr -split "`n")[0] })" }
$extra = "UNC askpass: " + (Say-Run $results.e) + "; without SSH_ASKPASS_REQUIRE: " + (Say-Run $results.d) + "; space only: " + (Say-Run $results.f) + "; non-ASCII only: " + (Say-Run $results.g) + "; space and non-ASCII by short path: " + (Say-Run $results.h)
if ((Test-Opened $a) -and (Test-Opened $b) -and $cOk) {
  Out-Line ("P2 PASS $sshVersion asked the askpass once and opened the connection from a plain folder ($($a.ms) ms) and from a folder named with a space and a non-ASCII letter ($($b.ms) ms); an unknown host key reached the askpass as its own prompt, was refused, and nothing was released or added; $extra$tail")
  if ($asFound) { exit 0 } else { exit 1 }
}
$why = @()
if (-not (Test-Opened $a)) { $why += "plain folder: exit $($a.exit), timed out $($a.timedOut), answered $($a.answered), refused $($a.refused)" }
if (-not (Test-Opened $b)) { $why += "space and non-ASCII folder: exit $($b.exit), timed out $($b.timedOut), answered $($b.answered), refused $($b.refused)" }
if (-not $cOk) { $why += "unknown host key: exit $($c.exit), answered $($c.answered), refused $($c.refused), known_hosts changed $($c.knownHostsChanged)" }
Out-Line ("P2 FAIL " + ($why -join '; ') + "; $extra$tail")
exit 1
