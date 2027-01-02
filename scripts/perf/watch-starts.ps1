# Performance harness (scripts/perf, see README.md, "The beta.33 probes"): record every process that
# starts on the Windows test VM for -DurationSec seconds, as JSON lines in -Out, so a cold start's
# report can count what the app started in its first 20 s (reg.exe above all) and read the app's own
# start time from Windows.
#
# Read-only: it starts, stops and changes nothing. It listens to Win32_ProcessStartTrace (kernel
# process-start events, exact, but an administrator's only); where that is refused it falls back to
# __InstanceCreationEvent WITHIN 0.1 (WMI polls the process list ten times a second: a process that
# lives less than that can be missed, and the polling costs the WMI service CPU while it runs). The
# header line names the source, so the report can say which one counted. It prints "armed <source>"
# once it listens: run-matrix.cjs starts the app only after that line.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File watch-starts.ps1 -Out <file> [-DurationSec 40]
#   lines: { kind: 'header', source, armedAt } then { kind: 'start', t, pid, ppid, name } per process,
#          and { kind: 'tick', t } every 10 s
param(
  [Parameter(Mandatory = $true)][string]$Out,
  [int]$DurationSec = 40
)
$ErrorActionPreference = 'Stop'
if ($DurationSec -lt 1) { throw 'DurationSec must be at least 1' }
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Emit([string]$line) { [System.IO.File]::AppendAllText($Out, $line + "`n", $utf8) }
function Now { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
# Win32_ProcessStartTrace's TIME_CREATED: 100 ns units since 1601 (a FILETIME).
function FileTimeMs([uint64]$ft) { [DateTimeOffset]::FromFileTime([int64]$ft).ToUnixTimeMilliseconds() }

$id = 'ccc-perf-starts-' + [guid]::NewGuid().ToString('N')
$source = $null
try {
  Register-CimIndicationEvent -ClassName Win32_ProcessStartTrace -SourceIdentifier $id -ErrorAction Stop
  $source = 'Win32_ProcessStartTrace'
} catch {
  Register-CimIndicationEvent -Query "SELECT * FROM __InstanceCreationEvent WITHIN 0.1 WHERE TargetInstance ISA 'Win32_Process'" -SourceIdentifier $id -ErrorAction Stop
  $source = '__InstanceCreationEvent'
}
Emit (@{ kind = 'header'; source = $source; armedAt = (Now) } | ConvertTo-Json -Compress)
Write-Output "armed $source"

$until = (Now) + $DurationSec * 1000
# A tick every 10 s: the report reads when the watcher was last heard, so a watcher that died early is not taken for a quiet one.
$nextTick = (Now) + 10000
try {
  while ((Now) -lt $until) {
    $e = Wait-Event -SourceIdentifier $id -Timeout 1
    if ((Now) -ge $nextTick) { Emit (@{ kind = 'tick'; t = (Now) } | ConvertTo-Json -Compress); $nextTick = (Now) + 10000 }
    while ($e) {
      $n = $e.SourceEventArgs.NewEvent
      if ($source -eq 'Win32_ProcessStartTrace') {
        $row = @{ kind = 'start'; t = (FileTimeMs $n.TIME_CREATED); pid = [int]$n.ProcessID; ppid = [int]$n.ParentProcessID; name = [string]$n.ProcessName }
      } else {
        $p = $n.TargetInstance
        $t = if ($p.CreationDate) { [DateTimeOffset]::new(([datetime]$p.CreationDate).ToUniversalTime()).ToUnixTimeMilliseconds() } else { Now }
        $row = @{ kind = 'start'; t = $t; pid = [int]$p.ProcessId; ppid = [int]$p.ParentProcessId; name = [string]$p.Name }
      }
      Emit ($row | ConvertTo-Json -Compress)
      Remove-Event -EventIdentifier $e.EventIdentifier
      $e = Get-Event -SourceIdentifier $id -ErrorAction SilentlyContinue | Select-Object -First 1
    }
  }
} finally {
  Unregister-Event -SourceIdentifier $id -ErrorAction SilentlyContinue
  Get-Event -SourceIdentifier $id -ErrorAction SilentlyContinue | Remove-Event -ErrorAction SilentlyContinue
}
