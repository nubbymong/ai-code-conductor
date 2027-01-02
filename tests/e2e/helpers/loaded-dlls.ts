/**
 * The files a Windows process has loaded (its DLLs, and so its `.node` add-ons),
 * read from OUTSIDE the process.
 *
 * Why not Node's own report (`process.report.getReport()`) run in the app's
 * main process, as snap-windows.spec.ts did until 2.1.3-beta.40: on Windows the
 * report walks main's native stack with dbghelp, in a process of many threads,
 * and it corrupted main's heap. The first probe, an hour of the Snap spec on
 * windows-2025 runners, lost the app 16 times in 266 runs on its two plain
 * arms: 12 at 0xC0000409 and 2 at 0xC0000374 inside the report, and 2 at
 * 0xC0000374 at D7 run 1, the test right after it. So 14 of the 16 crash dumps
 * were in the report's dbghelp calls (R1, D6), and the 2 at D7 run 1 found the
 * corruption when the add-on's first load allocated or freed. An arm under
 * page heap lost it 35 times in 118 runs, all 33 of its dumps in the report's
 * dbghelp calls. The same presses from fresh apps with no report: 1,656
 * presses, no loss. A list read from outside never touches the app's heap.
 *
 * PowerShell's Get-Process lists the modules (EnumProcessModules), and prints
 * them as base64 of UTF-8 JSON, so no console code page is in the way. Windows
 * only; anywhere else, and on any failure, the list is `null` (not read). A read
 * that fails, or answers no list, is made once more after 250 ms (a module
 * list can fail for a moment while the target's loader list changes), and no
 * more. A read that its own 30 s timeout ended (a PowerShell that hung) is not
 * made again: it would block the worker another 30 s.
 */
import { execFileSync } from 'child_process'
import path from 'path'

export interface LoadedDllsDeps {
  platform: NodeJS.Platform
  /** The base64 text the script prints for this pid. */
  run: (script: string) => string
  /** A pause of `ms` before the one more read; none when absent. */
  pause?: (ms: number) => void
}

/** How long a failed read waits before the one more read. */
export const READ_AGAIN_MS = 250

/** The PowerShell that prints a process's loaded files, for a pid that is a positive whole number. */
export function loadedDllsScript(pid: number): string {
  if (!Number.isInteger(pid) || pid <= 0) throw new Error(`not a process id: ${String(pid)}`)
  return [
    `$l = @(Microsoft.PowerShell.Management\\Get-Process -Id ${pid} -ErrorAction Stop | Select-Object -ExpandProperty Modules | ForEach-Object { [string]$_.FileName })`,
    '[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $l -Compress)))',
  ].join('; ')
}

/** The script's output as a list of paths, or null when it is not a list of text. */
export function parseLoadedDlls(out: string): string[] | null {
  try {
    const parsed = JSON.parse(Buffer.from(out.trim(), 'base64').toString('utf8')) as unknown
    const list = Array.isArray(parsed) ? parsed : typeof parsed === 'string' ? [parsed] : null
    if (!list || list.length === 0 || !list.every((f) => typeof f === 'string')) return null
    return list as string[]
  } catch {
    return null
  }
}

const SYSTEM_ROOT = process.env.SystemRoot ?? 'C:\\Windows'
const POWERSHELL = path.win32.join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

const realDeps: LoadedDllsDeps = {
  platform: process.platform,
  run: (script) => execFileSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 30_000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }),
  pause: (ms) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms) },
}

/** The files process `pid` has loaded, read from outside it (twice at most); null when not read. */
export function loadedDlls(pid: number, deps: LoadedDllsDeps = realDeps): string[] | null {
  if (deps.platform !== 'win32') return null
  let script: string
  try {
    script = loadedDllsScript(pid)
  } catch {
    return null
  }
  for (let attempt = 1; ; attempt++) {
    let list: string[] | null = null
    let endedByTimeout = false
    try {
      list = parseLoadedDlls(deps.run(script))
    } catch (e) {
      /* the read failed: no list. One its own timeout ended is a PowerShell that hung (execFileSync sets killed and the signal). */
      const err = e as { killed?: unknown; signal?: unknown } | null
      endedByTimeout = Boolean(err?.killed) || Boolean(err?.signal)
    }
    if (list || endedByTimeout || attempt >= 2) return list
    deps.pause?.(READ_AGAIN_MS)
  }
}
