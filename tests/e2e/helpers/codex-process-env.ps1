# For tests/e2e/codex-rows.spec.ts on Windows: every process whose command line
# names one of the given conversation ids, with the CODEX_HOME it was started
# with, as JSON. The variable is read from the process's own environment block
# (its PEB, 64-bit offsets). It reads only, and is run on a test runner.
#
#   powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File codex-process-env.ps1 -Ids <id,id>
param([Parameter(Mandatory = $true)][string]$Ids)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class RunEnvironment {
  [StructLayout(LayoutKind.Sequential)]
  struct Basic { public IntPtr Exit; public IntPtr Peb; public IntPtr Affinity; public IntPtr Priority; public IntPtr Id; public IntPtr Parent; }
  [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr process, int kind, ref Basic info, int length, out int written);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, int id);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool ReadProcessMemory(IntPtr process, IntPtr at, byte[] into, IntPtr size, out IntPtr read);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

  static byte[] Read(IntPtr process, IntPtr at, int size) {
    var into = new byte[size]; IntPtr read;
    if (!ReadProcessMemory(process, at, into, (IntPtr)size, out read) || read.ToInt64() != size) throw new Exception("memory not read, error " + Marshal.GetLastWin32Error());
    return into;
  }
  static IntPtr Pointer(IntPtr process, IntPtr at) { return (IntPtr)BitConverter.ToInt64(Read(process, at, 8), 0); }

  // Null: the process was given no such variable. Anything that could not be read throws.
  public static string Variable(int id, string name) {
    IntPtr process = OpenProcess(0x0410, false, id);
    if (process == IntPtr.Zero) throw new Exception("not opened, error " + Marshal.GetLastWin32Error());
    try {
      var info = new Basic(); int written;
      int status = NtQueryInformationProcess(process, 0, ref info, Marshal.SizeOf(info), out written);
      if (status != 0) throw new Exception("not queried, status " + status);
      IntPtr parameters = Pointer(process, IntPtr.Add(info.Peb, 0x20));
      IntPtr block = Pointer(process, IntPtr.Add(parameters, 0x80));
      long size = BitConverter.ToInt64(Read(process, IntPtr.Add(parameters, 0x3F0), 8), 0);
      if (size <= 0 || size > 1048576) throw new Exception("environment block of " + size + " bytes");
      string all = System.Text.Encoding.Unicode.GetString(Read(process, block, (int)size));
      foreach (string entry in all.Split('\0'))
        if (entry.StartsWith(name + "=", StringComparison.OrdinalIgnoreCase)) return entry.Substring(name.Length + 1);
      return null;
    } finally { CloseHandle(process); }
  }
}
'@

$wanted = $Ids.Split(',')
$found = @()
foreach ($p in Get-CimInstance Win32_Process) {
  if ($p.ProcessId -eq $PID -or -not $p.CommandLine) { continue }
  if (-not ($wanted | Where-Object { $p.CommandLine.Contains($_) })) { continue }
  $given = $null
  $why = $null
  try { $given = [RunEnvironment]::Variable([int]$p.ProcessId, 'CODEX_HOME') } catch { $why = $_.Exception.Message }
  $found += [pscustomobject]@{ pid = [int]$p.ProcessId; name = $p.Name; commandLine = $p.CommandLine; codexHome = $given; unreadable = $why }
}
ConvertTo-Json -Compress -InputObject @($found)
