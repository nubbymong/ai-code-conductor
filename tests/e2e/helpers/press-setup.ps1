# Press the buttons of the app's Setup as a user does, for the update-keeps-sessions
# check (#871). It runs on a GitHub-hosted runner only; the check refuses to start
# anywhere else. It reads and presses the windows of the processes named -Name (the
# installer the app downloaded and started), writes one JSON line to -Out for every
# page it sees, and ends when those processes are gone or -TimeoutSeconds pass.
# It presses Next, Install and Finish as they are offered and changes no choice of
# the wizard but one: on the page that asks who the app is for, "Only for me" is
# picked where it is not already, which is what the installed copy is.
param(
  [Parameter(Mandatory = $true)] [string]$Name,
  [Parameter(Mandatory = $true)] [string]$Out,
  [int]$TimeoutSeconds = 600
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'this presses an installer, so it runs only on a GitHub-hosted runner' }

Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class SetupWindows {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageW")] static extern IntPtr SendText(IntPtr h, uint msg, IntPtr w, StringBuilder s);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr h, int id);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  public static List<IntPtr> Top() { var r = new List<IntPtr>(); EnumWindows((h, l) => { r.Add(h); return true; }, IntPtr.Zero); return r; }
  public static List<IntPtr> Children(IntPtr p) { var r = new List<IntPtr>(); EnumChildWindows(p, (h, l) => { r.Add(h); return true; }, IntPtr.Zero); return r; }
  public static string Text(IntPtr h) { var s = new StringBuilder(4096); SendText(h, 0x000D, (IntPtr)s.Capacity, s); return s.ToString(); }
  public static string Class(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, s.Capacity); return s.ToString(); }
  public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
}
'@

function Write-Line($data) {
  $data.at = (Get-Date).ToUniversalTime().ToString('o')
  Add-Content -LiteralPath $Out -Value ($data | ConvertTo-Json -Compress -Depth 4) -Encoding UTF8
}

$BM_CLICK = 0x00F5
$BM_GETCHECK = 0x00F0
$deadline = (Get-Date).AddSeconds($TimeoutSeconds)
$appeared = $false
$seen = @{}
$pressed = @{}
while ((Get-Date) -lt $deadline) {
  $ids = @(Get-CimInstance Win32_Process -Filter "Name='$Name'" | ForEach-Object { [uint32]$_.ProcessId })
  if ($ids.Count -eq 0) {
    if ($appeared) { Write-Line @{ event = 'setup-ended' }; return }
    Start-Sleep -Milliseconds 500
    continue
  }
  if (-not $appeared) { $appeared = $true; Write-Line @{ event = 'setup-running'; pids = $ids } }
  foreach ($w in [SetupWindows]::Top()) {
    if (-not [SetupWindows]::IsWindowVisible($w) -or $ids -notcontains [SetupWindows]::Pid($w)) { continue }
    $children = @([SetupWindows]::Children($w) | Where-Object { [SetupWindows]::IsWindowVisible($_) })
    $title = [SetupWindows]::Text($w)
    $buttons = @($children | Where-Object { [SetupWindows]::Class($_) -eq 'Button' })
    $statics = @($children | Where-Object { [SetupWindows]::Class($_) -in @('Static', 'Edit') } | ForEach-Object { [SetupWindows]::Text($_) } | Where-Object { $_ })
    $labels = @($buttons | ForEach-Object { [SetupWindows]::Text($_) })
    # A wizard page holds an inner dialog; a message box holds none.
    $wizard = @($children | Where-Object { [SetupWindows]::Class($_) -eq '#32770' }).Count -gt 0
    $page = "$title|$($statics -join '|')|$($labels -join '|')"
    if (-not $seen.ContainsKey($page)) {
      $seen[$page] = Get-Date
      Write-Line @{ event = 'page'; wizard = $wizard; title = $title; statics = $statics; buttons = $labels }
    }
    if ($pressed.ContainsKey($page) -and ((Get-Date) - $pressed[$page]).TotalSeconds -lt 10) { continue }
    if (-not $wizard) {
      # A message box: a user reads it, then takes its default answer.
      if (((Get-Date) - $seen[$page]).TotalSeconds -lt 20) { continue }
      $ok = [SetupWindows]::GetDlgItem($w, 1)
      if ($ok -eq [IntPtr]::Zero) { $ok = [SetupWindows]::GetDlgItem($w, 6) }
      if ($ok -ne [IntPtr]::Zero) {
        Write-Line @{ event = 'pressed-message-box'; statics = $statics; button = [SetupWindows]::Text($ok) }
        [void][SetupWindows]::SetForegroundWindow($w)
        [void][SetupWindows]::PostMessage($ok, $BM_CLICK, [IntPtr]::Zero, [IntPtr]::Zero)
        $pressed[$page] = Get-Date
      }
      continue
    }
    foreach ($b in $buttons) {
      if ([SetupWindows]::Text($b) -match 'Only for &?me') {
        if ([SetupWindows]::SendMessage($b, $BM_GETCHECK, [IntPtr]::Zero, [IntPtr]::Zero) -eq [IntPtr]::Zero) {
          Write-Line @{ event = 'picked'; choice = [SetupWindows]::Text($b) }
          [void][SetupWindows]::PostMessage($b, $BM_CLICK, [IntPtr]::Zero, [IntPtr]::Zero)
          Start-Sleep -Milliseconds 800
        }
      }
    }
    $next = [SetupWindows]::GetDlgItem($w, 1)
    if ($next -ne [IntPtr]::Zero -and [SetupWindows]::IsWindowVisible($next) -and [SetupWindows]::IsWindowEnabled($next)) {
      $checked = @($buttons | Where-Object { [SetupWindows]::SendMessage($_, $BM_GETCHECK, [IntPtr]::Zero, [IntPtr]::Zero) -ne [IntPtr]::Zero } | ForEach-Object { [SetupWindows]::Text($_) })
      Write-Line @{ event = 'pressed'; button = [SetupWindows]::Text($next); checked = $checked }
      [void][SetupWindows]::SetForegroundWindow($w)
      [void][SetupWindows]::PostMessage($next, $BM_CLICK, [IntPtr]::Zero, [IntPtr]::Zero)
      $pressed[$page] = Get-Date
    }
  }
  Start-Sleep -Milliseconds 700
}
Write-Line @{ event = 'timeout'; appeared = $appeared }
exit 1
