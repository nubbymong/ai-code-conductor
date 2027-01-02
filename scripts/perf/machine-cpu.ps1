# Performance harness (scripts/perf, see README.md, "The hooks off/on pairs"): how busy the WHOLE machine was
# over -Seconds seconds, as processor seconds, and whether Windows Defender's live check was on.
#
# The hook events of a held session start short processes (Git's launcher and bash, the helper, the console host)
# that the per-process sampler (sample-processes.ps1, a reading every 5 s) never holds, so what an event costs is
# read from the machine: the system's idle, kernel and user times (GetSystemTimes: the kernel's own time counts
# the idle time, so busy = kernel + user - idle) at the start and at the end of the window, every process in it,
# the short ones included. A window with hooks off and one with hooks on differ by what the events cost.
# Read-only: it starts nothing and changes nothing.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File machine-cpu.ps1 -Seconds <n> -Out <file>
#   writes one JSON object: { cpus, seconds, idleSec, kernelSec, userSec, busySec, defenderRealtime }
#   (defenderRealtime: true or false as Get-MpComputerStatus says its live check is (RealTimeProtectionEnabled), or, where that
#   cannot be read, as Get-MpPreference says it is set; null where neither can be read)
param(
  [Parameter(Mandatory = $true)][int]$Seconds,
  [Parameter(Mandatory = $true)][string]$Out
)
$ErrorActionPreference = 'Stop'
if ($Seconds -lt 1) { throw 'Seconds must be at least 1' }
Add-Type -Namespace Ccc -Name Times -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("kernel32.dll", SetLastError = true)]
public static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
'@
function Read-Times {
  $idle = 0L; $kernel = 0L; $user = 0L
  if (-not [Ccc.Times]::GetSystemTimes([ref]$idle, [ref]$kernel, [ref]$user)) { throw 'GetSystemTimes failed' }
  [pscustomobject]@{ Idle = $idle; Kernel = $kernel; User = $user }
}
# The live state first (a preference that says on is not a check that ran: tamper protection, a group policy or another product can switch it off).
$defender = $null
try { $live = (Get-MpComputerStatus).RealTimeProtectionEnabled; if ($null -ne $live) { $defender = [bool]$live } } catch { $defender = $null }
if ($null -eq $defender) {
  try { $defender = -not (Get-MpPreference).DisableRealtimeMonitoring } catch { $defender = $null }
}
$cpus = [Environment]::ProcessorCount
$watch = [System.Diagnostics.Stopwatch]::StartNew()
$a = Read-Times
Start-Sleep -Seconds $Seconds
$b = Read-Times
$watch.Stop()
$tick = 1e7  # 100 ns units in a second
$idle = ($b.Idle - $a.Idle) / $tick
$kernel = ($b.Kernel - $a.Kernel) / $tick
$user = ($b.User - $a.User) / $tick
$result = [ordered]@{
  cpus = $cpus
  seconds = [math]::Round($watch.Elapsed.TotalSeconds, 3)
  idleSec = [math]::Round($idle, 3)
  kernelSec = [math]::Round($kernel, 3)
  userSec = [math]::Round($user, 3)
  busySec = [math]::Round($kernel + $user - $idle, 3)
  defenderRealtime = $defender
}
[System.IO.File]::WriteAllText($Out, ($result | ConvertTo-Json -Compress), (New-Object System.Text.UTF8Encoding($false)))
