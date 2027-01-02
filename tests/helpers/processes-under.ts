/** A process of one read of the process list. `born` grows with the time it was
 *  started; 0 where the list does not say (on Unix, and on Windows for a process
 *  with no creation date). */
export interface Proc { pid: number; ppid: number; name: string; born: number }

/** Every process under `root` in `all`. A parent id outlives its owner on Windows
 *  and is handed out again, so a process born before the one that now holds that
 *  id is no child of it (on Unix an orphan is given a new parent, and `born`
 *  stays 0). */
export function processesUnder(all: readonly Proc[], root: number): Proc[] {
  const out: Proc[] = []
  const from = [root]
  while (from.length > 0) {
    const at = from.shift() as number
    const since = all.find((p) => p.pid === at)?.born ?? 0
    for (const p of all) if (p.ppid === at && p.born >= since && p.pid !== root && !out.some((x) => x.pid === p.pid)) { out.push(p); from.push(p.pid) }
  }
  return out
}

/** Those of `before` that `now` still holds: the same id, started at the same
 *  time (an id is handed out again). */
export function stillRunning(before: readonly Proc[], now: readonly Proc[]): Proc[] {
  return before.filter((p) => now.some((q) => q.pid === p.pid && q.born === p.born))
}

/** The command that prints the process list: on Windows PowerShell's
 *  Win32_Process as JSON, each with the time it was started; elsewhere ps. */
export function processListCommand(platform: string, systemRoot?: string): { file: string; args: string[] } {
  if (platform !== 'win32') return { file: 'ps', args: ['-A', '-o', 'pid=,ppid=,comm='] }
  return {
    file: `${systemRoot || 'C:\\Windows'}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`,
    args: ['-NoProfile', '-NonInteractive', '-Command', "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,@{n='Born';e={if($_.CreationDate){$_.CreationDate.ToFileTimeUtc()}else{0}}} | ConvertTo-Json -Compress"],
  }
}

/** What that command printed, as processes. */
export function parseProcessList(platform: string, stdout: string): Proc[] {
  if (platform === 'win32') return (JSON.parse(stdout) as Array<{ ProcessId: number; ParentProcessId: number; Name: string; Born: number }>).map((p) => ({ pid: p.ProcessId, ppid: p.ParentProcessId, name: p.Name, born: p.Born }))
  return stdout.split('\n').map((l) => /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(l)).filter((m) => m !== null).map((m) => ({ pid: Number(m![1]), ppid: Number(m![2]), name: m![3].trim().split('/').pop() as string, born: 0 }))
}
