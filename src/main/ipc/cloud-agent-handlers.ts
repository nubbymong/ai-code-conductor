import { ipcMain } from 'electron'
import { CLOUD_AGENTS_RETIRED } from '../../shared/cloud-agents-retired'

// Cloud agents is retired in 2.1.3 and replaced in 2.2 with new features.
// Every channel the page and its store used is still registered, so a caller
// gets an answer rather than a missing-handler error, and none of them
// reaches the cloud agent manager: nothing is loaded, started, resumed,
// stopped or written. A request to start, retry, remove or clear an agent is
// answered with the retirement words. The saved list (cloud-agents.json) is
// left byte for byte as it is, for 2.2 to take over.

/** The answer to a request to start or retry an agent. */
const RETIRED = { rejected: CLOUD_AGENTS_RETIRED } as const

export function registerCloudAgentHandlers(): void {
  ipcMain.handle('cloudAgent:dispatch', async () => RETIRED)
  ipcMain.handle('cloudAgent:retry', async () => RETIRED)
  // Nothing runs, so there is nothing to stop.
  ipcMain.handle('cloudAgent:cancel', async () => false)
  // The saved list is kept as it is: nothing is removed or cleared from it.
  ipcMain.handle('cloudAgent:remove', async () => ({ ok: false, removed: false, error: CLOUD_AGENTS_RETIRED }))
  ipcMain.handle('cloudAgent:clearCompleted', async () => ({ ok: false, removed: 0, error: CLOUD_AGENTS_RETIRED }))
  // The page no longer lists agents, and nothing is read for it.
  ipcMain.handle('cloudAgent:list', async () => [])
  ipcMain.handle('cloudAgent:getOutput', async () => '')
}
