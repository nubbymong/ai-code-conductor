/**
 * The PowerShell an e2e app's session helper left running (#981).
 *
 * The Machines page asks the session helper for this computer's tools
 * (helper/src/tools.rs, its `tools` mode), and the helper counts Hyper-V's
 * machines with one short Windows PowerShell command (HYPERV_SCRIPT). An app
 * that ends meanwhile ends the helper with it, not the helper's own child:
 * that goes on until it is done by itself, about 20 to over 39 s on GitHub's
 * Windows runners, and holds the app's output, which Playwright waits for at the
 * worker's end until its 30 s teardown limit. What the helper does about it
 * is #980.
 *
 * So closeIsolatedApp, when the app's `close` did not come after the tree
 * kill (app-end.ts readAppEnd), ends that one process, and only that one:
 *   - from the process list that reading already made, no list of its own;
 *   - a process is it when its name is powershell.exe, its command line holds
 *     the command's own words (HYPERV_READ), it started since this app did
 *     (app-end.ts survivors: `under` the app, or `parentGone`), and the helper
 *     that started it is not in the list. One whose helper still runs is that
 *     helper's to end;
 *   - by its pid, with its children, in what the list left of its limit, one
 *     deadline with the vision browser's end (vision-leftover.ts).
 * The reading has named it by then (app-end.ts survivorLines), so the run's
 * log still says that it outlived the app.
 *
 * No Playwright import, so the unit suite reads this directly
 * (tests/unit/e2e-tools-leftover.test.ts).
 */
import type { Running, Survivors } from './app-end'

/** The words of the helper's command that no other program's command line holds (HYPERV_SCRIPT; the unit test reads them there). */
export const HYPERV_READ = "try{$s=Get-Service -Name vmms}catch{'absent';exit 0}"

/** Whether a process is the helper's Hyper-V read. */
export function isHyperVRead(r: Running): boolean {
  return /^powershell(?:\.exe)?$/i.test(r.name) && r.args.includes(HYPERV_READ)
}

/** Whether the process that started `r` still runs. One with its id that started after it is another process. */
const starterRuns = (r: Running, rows: readonly Running[]): boolean => rows.some((p) => p.pid === r.ppid && !(p.at > 0 && r.at > 0 && p.at > r.at))

/**
 * End the Hyper-V reads an app left, of the list `rows`. Says one line for each, nothing when
 * there is none. Never throws. Returns the pids it ended.
 */
export function endToolsLeftovers(left: Pick<Survivors, 'under' | 'parentGone'>, rows: readonly Running[], say: (line: string) => void, endTree: (pid: number) => void): number[] {
  const ended: number[] = []
  for (const r of [...left.under, ...left.parentGone].filter((x) => isHyperVRead(x) && !starterRuns(x, rows))) {
    try {
      endTree(r.pid)
      ended.push(r.pid)
      say(`[e2e] the app's helper left its Hyper-V read running (#980): ended pid ${r.pid}`)
    } catch (err) {
      say(`[e2e] the app's helper left its Hyper-V read running (#980), pid ${r.pid}, and it could not be ended: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  return ended
}
