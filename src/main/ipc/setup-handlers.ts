import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { logInfo } from '../debug-logger'
import { probeClaudeCli } from '../claude-cli-probe'
import { afterPathRefresh } from '../windows-path-refresh'
import { pathHintFor } from '../install-folder-path'
import type { PathHintView } from '../../shared/providers'

export { getDataDirectory, getResourcesDirectory } from '../data-paths'

/**
 * `beforeFirstAnswer`: the app's page asks setup:windowHears at each start, and reads its config, saves it or opens a tab only after the
 * answer. index.ts hands in the check that the window hears keys (window-hears.ts, issue 816), which the answer waits for.
 */
export function registerSetupHandlers(beforeFirstAnswer: (event: IpcMainInvokeEvent) => Promise<void> = async () => {}): void {
  ipcMain.handle('setup:windowHears', async (event) => {
    await beforeFirstAnswer(event)
  })

  // Is the CLI installed at all? Fail CLOSED: a probe that throws reports
  // "not installed" with the reason.
  // ASYNC and coalescing since the 2026-09-01 adversarial pass: the probe used
  // to be `execFileSync`, so this ungated renderer channel blocked the main
  // process for up to 24s (three sequential 8s probes) on demand. `probeClaudeCli`
  // now runs on the event loop and collapses overlapping calls onto one probe;
  // this handler must AWAIT it so a rejection still lands in the catch below
  // rather than escaping as an unhandled rejection.
  // Owner decision D4 (2026-10-10): every probe here is one a screen asked
  // for, so on
  // Windows this process's PATH is brought up to date from the registry
  // first (windows-path-refresh.ts: folders appended, never dropped), and a
  // Claude Code installed since the app started is found without a restart.
  // A probe that still finds nothing says what helps (install-folder-path.ts):
  // Anthropic's installer put claude in its own folder, which PATH does not
  // name (Windows: Add it to PATH for me; macOS and Linux: the shell line),
  // or a restart would help. Display text only.
  ipcMain.handle('setup:probeCli', async () => {
    try {
      const found = await afterPathRefresh(probeClaudeCli)
      if (found.installed) return found
      let pathHint: PathHintView | undefined
      try { pathHint = await pathHintFor('claude') } catch { pathHint = undefined }
      return pathHint ? { ...found, pathHint } : found
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      logInfo(`[setup] Claude CLI probe failed: ${message}`)
      return { installed: false, probe: `probe failed: ${message}` }
    }
  })
}
