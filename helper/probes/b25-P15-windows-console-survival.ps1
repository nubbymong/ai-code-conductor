<#
Probe P15 (ADR-030, probe table; plan 2.1.3-beta.25 phase 1, aicc_planning#483).

QUESTION
  On a Windows host reached over its own OpenSSH server: can a holder started
  from an ssh exec create a console terminal (a pseudo console, ConPTY, with
  cmd.exe in it) that outlives the connection, when the holder is started
  with PR4's job breakaway (CREATE_BREAKAWAY_FROM_JOB)? And which shell does
  sshd give an exec?

DECISION LINE (written before measuring)
  P15 PASS when the exec's job allows breakaway, and a holder started from
    connection 1 with CREATE_BREAKAWAY_FROM_JOB (no inherited handles, no
    console of its own) creates a pseudo console running cmd.exe that echoes
    a line typed from connection 1; and 10 s and 60 s after connection 1
    ended, a new connection finds the holder and the cmd.exe in its console
    alive (same process id and start time), and a line typed from that new
    connection comes back in the terminal's output.
    Decides: beta.28's Windows host holder creates the session's console
    terminal itself (ConPTY in the holder), started with job breakaway; the
    exec's shell recorded below sets how the app starts the helper there.
  P15 FAIL when the job forbids breakaway, the pseudo console cannot be made
    from the exec, or the holder or its cmd.exe is gone at 10 s or 60 s, or
    the terminal no longer answers a typed line.
    Decides: the terminal is carried as frames on the side connection
    (ADR-030's fallback), and the owner is told before Windows machines
    become a default.
  P15 NOT RUN when the host does not answer, or the holder does not compile.
  Recorded only: the same holder started WITHOUT breakaway (the control:
  PR4 found a plain start dies at the disconnect); the exec's job limit
  flags; the exec's shell (the OpenSSH DefaultShell value, COMSPEC, and the
  exec's parent processes); the holder's session id; sshd's version.

WHAT IT DOES
  One script, run once per connection with -Phase:
    start  (connection 1) records the exec's shell and job, compiles the
           holder (C#, Add-Type) into -Dir, starts holder A with breakaway
           and holder B without it (both DETACHED_PROCESS, no inherited
           handles), types "echo p15-start-<x>" into each and reads it back.
    check  (connections 2 and 3, at 10 s and 60 s after connection 1 ended)
           finds each holder and its cmd.exe by pid and start time, types
           "echo p15-<label>-<x>" into each live terminal and reads it back.
    end    (connection 4) asks each holder to stop (a stop file), ends any
           process of the run still there (by pid, checking its path), reads
           the verdict from the run's state file, deletes -Dir, and checks
           nothing of the run is left.
  Each phase appends its readings to -Dir\state.json; the end phase prints
  them, then the verdict as the last line: "P15 PASS <reason>",
  "P15 FAIL <reason>" or "P15 NOT RUN <why>".

  powershell -NoProfile -ExecutionPolicy Bypass -File b25-P15-windows-console-survival.ps1 -Phase start|check|end -Dir <folder> [-Label after10]
#>
param(
  [Parameter(Mandatory = $true)][ValidateSet('start', 'check', 'end')][string]$Phase,
  [Parameter(Mandatory = $true)][string]$Dir,
  [string]$Label = 'check'
)
$ErrorActionPreference = 'Stop'
function Out-Line([string]$s) { [Console]::Out.WriteLine($s); [Console]::Out.Flush() }
function To-Json($o) { ConvertTo-Json -InputObject $o -Depth 8 -Compress }
$stateFile = Join-Path $Dir 'state.json'
function Add-State([string]$key, $value) {
  $s = @{}
  if (Test-Path -LiteralPath $stateFile) { $j = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json; foreach ($p in $j.PSObject.Properties) { $s[$p.Name] = $p.Value } }
  $s[$key] = $value
  [IO.File]::WriteAllText($stateFile, (To-Json $s))
}
function Get-State { if (Test-Path -LiteralPath $stateFile) { return (Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json) } return $null }

$holderSrc = @'
using System; using System.IO; using System.Text; using System.Threading; using System.Runtime.InteropServices; using Microsoft.Win32.SafeHandles;
public static class P15Holder {
  [StructLayout(LayoutKind.Sequential)] struct COORD { public short X; public short Y; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct STARTUPINFO { public int cb; public string lpReserved; public string lpDesktop; public string lpTitle; public int dwX; public int dwY; public int dwXSize; public int dwYSize; public int dwXCountChars; public int dwYCountChars; public int dwFillAttribute; public int dwFlags; public short wShowWindow; public short cbReserved2; public IntPtr lpReserved2; public IntPtr hStdInput; public IntPtr hStdOutput; public IntPtr hStdError; }
  [StructLayout(LayoutKind.Sequential)] struct STARTUPINFOEX { public STARTUPINFO StartupInfo; public IntPtr lpAttributeList; }
  [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION { public IntPtr hProcess; public IntPtr hThread; public int dwProcessId; public int dwThreadId; }
  [DllImport("kernel32.dll", SetLastError = true)] static extern int CreatePseudoConsole(COORD size, SafeFileHandle hInput, SafeFileHandle hOutput, uint flags, out IntPtr hPC);
  [DllImport("kernel32.dll", SetLastError = true)] static extern void ClosePseudoConsole(IntPtr hPC);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool CreatePipe(out SafeFileHandle r, out SafeFileHandle w, IntPtr sa, int size);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attr, IntPtr value, IntPtr cb, IntPtr prev, IntPtr ret);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool CreateProcessW(string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFOEX si, out PROCESS_INFORMATION pi);
  public static int Main(string[] a) {
    string dir = a[0];
    try {
      SafeFileHandle inR, inW, outR, outW;
      CreatePipe(out inR, out inW, IntPtr.Zero, 0); CreatePipe(out outR, out outW, IntPtr.Zero, 0);
      COORD size; size.X = 120; size.Y = 30;
      IntPtr hpc; int hr = CreatePseudoConsole(size, inR, outW, 0, out hpc);
      if (hr != 0) { File.WriteAllText(Path.Combine(dir, "error.txt"), "CreatePseudoConsole hr=0x" + hr.ToString("x")); return 2; }
      inR.Dispose(); outW.Dispose();
      IntPtr sz = IntPtr.Zero; InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref sz);
      IntPtr list = Marshal.AllocHGlobal(sz); InitializeProcThreadAttributeList(list, 1, 0, ref sz);
      if (!UpdateProcThreadAttribute(list, 0, (IntPtr)0x20016, hpc, (IntPtr)IntPtr.Size, IntPtr.Zero, IntPtr.Zero)) { File.WriteAllText(Path.Combine(dir, "error.txt"), "UpdateProcThreadAttribute " + Marshal.GetLastWin32Error()); return 3; }
      STARTUPINFOEX si = new STARTUPINFOEX(); si.StartupInfo.cb = Marshal.SizeOf(typeof(STARTUPINFOEX)); si.lpAttributeList = list;
      PROCESS_INFORMATION pi;
      if (!CreateProcessW(null, new StringBuilder("cmd.exe /q /k prompt P15$G"), IntPtr.Zero, IntPtr.Zero, false, 0x00080000, IntPtr.Zero, dir, ref si, out pi)) { File.WriteAllText(Path.Combine(dir, "error.txt"), "CreateProcess " + Marshal.GetLastWin32Error()); return 4; }
      File.WriteAllText(Path.Combine(dir, "child.pid"), pi.dwProcessId.ToString());
      FileStream o = new FileStream(outR, FileAccess.Read);
      FileStream log = new FileStream(Path.Combine(dir, "out.log"), FileMode.Append, FileAccess.Write, FileShare.ReadWrite);
      Thread pump = new Thread(delegate () { byte[] b = new byte[4096]; int n; try { while ((n = o.Read(b, 0, b.Length)) > 0) { log.Write(b, 0, n); log.Flush(); } } catch { } });
      pump.IsBackground = true; pump.Start();
      FileStream inp = new FileStream(inW, FileAccess.Write);
      int next = 1;
      while (!File.Exists(Path.Combine(dir, "stop"))) {
        string f = Path.Combine(dir, "in-" + next + ".txt");
        if (File.Exists(f)) { byte[] b = File.ReadAllBytes(f); inp.Write(b, 0, b.Length); inp.Flush(); next++; }
        File.WriteAllText(Path.Combine(dir, "heartbeat"), DateTime.UtcNow.ToString("o"));
        Thread.Sleep(200);
      }
      ClosePseudoConsole(hpc);
      return 0;
    } catch (Exception e) { File.WriteAllText(Path.Combine(dir, "error.txt"), e.ToString()); return 1; }
  }
}
'@

$launchSrc = @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class P15Launch {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct STARTUPINFO { public int cb; public string lpReserved; public string lpDesktop; public string lpTitle; public int dwX; public int dwY; public int dwXSize; public int dwYSize; public int dwXCountChars; public int dwYCountChars; public int dwFillAttribute; public int dwFlags; public short wShowWindow; public short cbReserved2; public IntPtr lpReserved2; public IntPtr hStdInput; public IntPtr hStdOutput; public IntPtr hStdError; }
  [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFORMATION { public IntPtr hProcess; public IntPtr hThread; public int dwProcessId; public int dwThreadId; }
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool CreateProcessW(string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags, IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool IsProcessInJob(IntPtr p, IntPtr job, out bool result);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool QueryInformationJobObject(IntPtr job, int cls, IntPtr info, int len, IntPtr ret);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  public static string Start(string exe, string args, string cwd, bool breakaway) {
    STARTUPINFO si = new STARTUPINFO(); si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
    uint flags = 0x00000008 | 0x00000200 | 0x00000400; // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_UNICODE_ENVIRONMENT
    if (breakaway) flags |= 0x01000000; // CREATE_BREAKAWAY_FROM_JOB
    PROCESS_INFORMATION pi;
    bool ok = CreateProcessW(exe, new StringBuilder("\"" + exe + "\" " + args), IntPtr.Zero, IntPtr.Zero, false, flags, IntPtr.Zero, cwd, ref si, out pi);
    return ok ? ("pid " + pi.dwProcessId) : ("error " + Marshal.GetLastWin32Error());
  }
  public static string Job() {
    bool inJob; IsProcessInJob(GetCurrentProcess(), IntPtr.Zero, out inJob);
    if (!inJob) return "not in a job";
    IntPtr buf = Marshal.AllocHGlobal(64);
    try {
      if (!QueryInformationJobObject(IntPtr.Zero, 2, buf, 64, IntPtr.Zero)) return "in a job; query error " + Marshal.GetLastWin32Error();
      uint f = (uint)Marshal.ReadInt32(buf, 16);
      return "in a job; LimitFlags 0x" + f.ToString("x") + "; BREAKAWAY_OK " + ((f & 0x800) != 0) + "; SILENT_BREAKAWAY_OK " + ((f & 0x1000) != 0) + "; KILL_ON_JOB_CLOSE " + ((f & 0x2000) != 0);
    } finally { Marshal.FreeHGlobal(buf); }
  }
}
'@

# A file's text as a plain string, or $null (fix after run 2: Get-Content's string carries PSPath, PSDrive and
# PSProvider, which To-Json wrote out in full, about 190 MB a check line). The holder rewrites its heartbeat every
# 200 ms, so a read that meets the writer is tried again.
function Read-Text([string]$path) {
  for ($i = 0; $i -lt 5; $i++) {
    if (-not (Test-Path -LiteralPath $path)) { return $null }
    try { return [string][IO.File]::ReadAllText($path) } catch { Start-Sleep -Milliseconds 50 }
  }
  return $null
}
function Get-Proc([int]$procId) { try { return Get-Process -Id $procId -ErrorAction Stop } catch { return $null } }
function Get-Out([string]$d) { $f = Join-Path $d 'out.log'; if (Test-Path -LiteralPath $f) { $fs = [IO.File]::Open($f, 'Open', 'Read', 'ReadWrite'); try { $r = New-Object IO.StreamReader($fs); return $r.ReadToEnd() } finally { $fs.Close() } } return '' }
function Type-Line([string]$d, [string]$text) {
  $n = 1; while (Test-Path -LiteralPath (Join-Path $d "in-$n.txt")) { $n++ }
  [IO.File]::WriteAllText((Join-Path $d "in-$n.txt.tmp"), "$text`r`n")
  Move-Item -LiteralPath (Join-Path $d "in-$n.txt.tmp") -Destination (Join-Path $d "in-$n.txt")
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while ($sw.ElapsedMilliseconds -lt 8000) {
    # the screen text only: OSC (a window title can hold the command) and CSI sequences removed
    $o = (Get-Out $d) -replace '\x1b\][^\x07\x1b]*(\x07|\x1b\\)', '' -replace '\x1b\[[0-9;?]*[ -/]*[@-~]', ''
    $marker = ($text -replace '^echo ', '')
    # typed line echoed on the screen, then the command's own output: two
    if (([regex]::Matches($o, [regex]::Escape($marker))).Count -ge 2) { return [ordered]@{ typed = $text; answeredMs = $sw.ElapsedMilliseconds } }
    Start-Sleep -Milliseconds 100
  }
  return [ordered]@{ typed = $text; answeredMs = $null; outputTail = ((Get-Out $d) -replace '\x1b\[[0-9;?]*[A-Za-z]', '' -replace '\s+', ' ').Trim() | ForEach-Object { if ($_.Length -gt 200) { $_.Substring($_.Length - 200) } else { $_ } } }
}
function Holder-State($h, [string]$label) {
  $hp = Get-Proc ([int]$h.pid)
  $alive = ($null -ne $hp) -and ($hp.StartTime.ToUniversalTime().ToString('o') -eq $h.start) -and ($hp.Path -eq $h.path)
  $cpid = [int](Get-Content -LiteralPath (Join-Path $h.dir 'child.pid') -ErrorAction SilentlyContinue)
  $cp = if ($cpid) { Get-Proc $cpid } else { $null }
  $childAlive = ($null -ne $cp) -and ($cp.StartTime.ToUniversalTime().ToString('o') -eq $h.childStart)
  $hb = Read-Text (Join-Path $h.dir 'heartbeat')
  $r = [ordered]@{ holder = $h.name; holderAlive = $alive; childAlive = $childAlive; heartbeat = $hb; sessionId = $(if ($hp) { $hp.SessionId }) }
  if ($alive -and $childAlive) { $r.typed = Type-Line $h.dir ("echo p15-$label-" + $h.name + '-' + (Get-Random)) }
  return $r
}

if ($Phase -eq 'start') {
  Out-Line ("P15 start phase, " + (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'))
  if (Test-Path -LiteralPath $Dir) { Out-Line 'P15 NOT RUN the run folder already exists; give a new one'; exit 2 }
  New-Item -ItemType Directory -Force -Path $Dir | Out-Null
  $me = Get-CimInstance Win32_Process -Filter "ProcessId=$PID"
  $chain = @(); $p = $me
  for ($i = 0; $i -lt 5 -and $p; $i++) { $chain += ('{0} ({1})' -f $p.Name, ($p.CommandLine -replace [regex]::Escape($Dir), '<dir>')); $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($p.ParentProcessId)" }
  $defShell = (Get-ItemProperty -Path 'HKLM:\SOFTWARE\OpenSSH' -Name DefaultShell -ErrorAction SilentlyContinue).DefaultShell
  $sshd = Get-Command sshd.exe -ErrorAction SilentlyContinue
  try { Add-Type -TypeDefinition $launchSrc -Language CSharp } catch { Out-Line ('P15 NOT RUN the launcher did not compile: ' + $_.Exception.Message); exit 2 }
  $shell = [ordered]@{ defaultShell = $(if ($defShell) { $defShell } else { 'not set (cmd.exe)' }); comspec = $env:ComSpec; execChain = $chain; job = [P15Launch]::Job(); sessionId = $me.SessionId
    sshdVersion = $(if ($sshd) { $sshd.FileVersionInfo.ProductVersion } else { 'not found' }); windows = [Environment]::OSVersion.Version.ToString() }
  Out-Line ('exec ' + (To-Json $shell))
  Add-State 'exec' $shell
  $exe = Join-Path $Dir 'p15-holder.exe'
  try { Add-Type -TypeDefinition $holderSrc -Language CSharp -OutputAssembly $exe -OutputType ConsoleApplication } catch { Out-Line ('P15 NOT RUN the holder did not compile: ' + $_.Exception.Message); exit 2 }
  $holders = @()
  foreach ($h in @(@{ name = 'A'; breakaway = $true }, @{ name = 'B'; breakaway = $false })) {
    $hd = Join-Path $Dir $h.name
    New-Item -ItemType Directory -Force -Path $hd | Out-Null
    $r = [P15Launch]::Start($exe, ('"' + $hd + '"'), $hd, $h.breakaway)
    $rec = [ordered]@{ name = $h.name; breakaway = $h.breakaway; dir = $hd; launch = $r; path = $exe }
    if ($r -like 'pid *') {
      $hpid = [int]($r -replace 'pid ', ''); $rec.pid = $hpid
      $sw = [Diagnostics.Stopwatch]::StartNew()
      while (-not (Test-Path -LiteralPath (Join-Path $hd 'child.pid')) -and -not (Test-Path -LiteralPath (Join-Path $hd 'error.txt')) -and $sw.ElapsedMilliseconds -lt 10000) { Start-Sleep -Milliseconds 100 }
      $hp = Get-Proc $hpid
      $rec.start = $(if ($hp) { $hp.StartTime.ToUniversalTime().ToString('o') })
      $rec.error = Read-Text (Join-Path $hd 'error.txt')
      $cpid = [int](Get-Content -LiteralPath (Join-Path $hd 'child.pid') -ErrorAction SilentlyContinue)
      if ($cpid) { $cp = Get-Proc $cpid; $rec.childPid = $cpid; $rec.childName = $(if ($cp) { $cp.ProcessName }); $rec.childStart = $(if ($cp) { $cp.StartTime.ToUniversalTime().ToString('o') }) }
      $rec.sessionId = $(if ($hp) { $hp.SessionId })
      if ($cpid) { $rec.typedAtStart = Type-Line $hd ('echo p15-start-' + $h.name + '-' + (Get-Random)) }
    }
    Out-Line ('holder ' + (To-Json $rec))
    $holders += $rec
  }
  Add-State 'holders' $holders
  Add-State 'startEnded' ((Get-Date).ToUniversalTime().ToString('o'))
  Out-Line 'start phase done; this connection now ends'
  exit 0
}

$state = Get-State
if (-not $state) { Out-Line 'P15 NOT RUN no state from the start phase'; exit 2 }

if ($Phase -eq 'check') {
  $since = ((Get-Date).ToUniversalTime() - [DateTime]::Parse($state.startEnded).ToUniversalTime()).TotalSeconds
  $res = [ordered]@{ label = $Label; secondsSinceStartPhase = [math]::Round($since, 1); holders = @() }
  foreach ($h in $state.holders) { if ($h.pid) { $res.holders += (Holder-State $h $Label) } }
  Out-Line ('check ' + (To-Json $res))
  Add-State ('check-' + $Label) $res
  exit 0
}

# end
$leftBefore = @()
foreach ($h in $state.holders) {
  if (Test-Path -LiteralPath $h.dir) { [IO.File]::WriteAllText((Join-Path $h.dir 'stop'), '') }
}
Start-Sleep -Seconds 2
$ended = @()
foreach ($h in $state.holders) {
  foreach ($procId in @($h.pid, $h.childPid)) {
    if (-not $procId) { continue }
    $p = Get-Proc ([int]$procId)
    if ($p -and (($p.Path -eq $h.path) -or ($p.ProcessName -eq 'cmd' -and $p.StartTime.ToUniversalTime().ToString('o') -eq $h.childStart))) { Stop-Process -Id $p.Id -Force; $ended += "$($p.ProcessName) $($p.Id)" }
  }
}
$exe = Join-Path $Dir 'p15-holder.exe'
$state2 = Get-State
Start-Sleep -Seconds 1
# this end phase's own powershell and the cmd.exe that started it name -Dir too: not left over (fix after run 1)
$own = @($PID, (Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId)
$left = @(Get-CimInstance Win32_Process | Where-Object { $own -notcontains $_.ProcessId -and (($_.ExecutablePath -eq $exe) -or ($_.CommandLine -and $_.CommandLine.Contains($Dir))) } | ForEach-Object { "$($_.ProcessId) $($_.Name)" })
Out-Line ('state ' + (To-Json $state2))
if ((Split-Path -Leaf $Dir) -like 'p15-*') { Remove-Item -LiteralPath $Dir -Recurse -Force -ErrorAction SilentlyContinue }
$lf = [ordered]@{ endedByProbe = $ended; processesLeft = $left; runFolderRemoved = (-not (Test-Path -LiteralPath $Dir)) }
Out-Line ('left-as-found ' + (To-Json $lf))
$asFound = ($left.Count -eq 0) -and $lf.runFolderRemoved
$tail = if ($asFound) { '' } else { ' (host NOT left as found: ' + (To-Json $lf) + ')' }

$A = $state2.holders | Where-Object { $_.name -eq 'A' }
$job = $state2.exec.job
$shellSays = "exec shell: DefaultShell $($state2.exec.defaultShell), parent $((@($state2.exec.execChain))[1])"
$c10 = $state2.'check-after10'; $c60 = $state2.'check-after60'
function Check-Ok($c) { if (-not $c) { return $false }; $x = $c.holders | Where-Object { $_.holder -eq 'A' }; return ($x -and $x.holderAlive -and $x.childAlive -and $x.typed -and $x.typed.answeredMs -ne $null) }
function Control-Says($c) { if (-not $c) { return 'not checked' }; $x = $c.holders | Where-Object { $_.holder -eq 'B' }; if (-not $x) { return 'not started' }; return "holder alive $($x.holderAlive), cmd alive $($x.childAlive)" }
$controlSays = "control without breakaway at 10 s: " + (Control-Says $c10)
if ($job -notmatch 'BREAKAWAY_OK True' -and $job -ne 'not in a job') { Out-Line "P15 FAIL the exec's job forbids breakaway ($job); $shellSays$tail"; exit 1 }
if (-not $A -or -not $A.childPid -or -not $A.typedAtStart -or $A.typedAtStart.answeredMs -eq $null) { Out-Line ("P15 FAIL the holder could not make a working console terminal from the exec: launch $($A.launch), error $($A.error); $shellSays$tail"); exit 1 }
if ((Check-Ok $c10) -and (Check-Ok $c60)) {
  $x10 = $c10.holders | Where-Object { $_.holder -eq 'A' }; $x60 = $c60.holders | Where-Object { $_.holder -eq 'A' }
  Out-Line ("P15 PASS the breakaway holder's ConPTY cmd.exe outlived connection 1 and answered a line typed from a new connection at $($c10.secondsSinceStartPhase) s ($($x10.typed.answeredMs) ms) and $($c60.secondsSinceStartPhase) s ($($x60.typed.answeredMs) ms); $controlSays; $shellSays; job: $job$tail")
  if ($asFound) { exit 0 } else { exit 1 }
}
Out-Line ("P15 FAIL at 10 s: " + $(if (Check-Ok $c10) { 'held' } else { (To-Json ($c10.holders | Where-Object { $_.holder -eq 'A' })) }) + "; at 60 s: " + $(if (Check-Ok $c60) { 'held' } else { (To-Json ($c60.holders | Where-Object { $_.holder -eq 'A' })) }) + "; $controlSays; $shellSays$tail")
exit 1
