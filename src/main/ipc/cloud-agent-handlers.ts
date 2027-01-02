import { ipcMain, type BrowserWindow } from 'electron'
import { CLOUD_AGENTS_RETIRED } from '../../shared/cloud-agents-retired'
import { earlierAgentOutput, listEarlierAgents } from '../earlier-agents'
import { appWindowSender } from './trusted-sender'

// Cloud agents is retired in 2.1.3 and replaced in a later version with new features.
// Every channel the page and its store used is still registered, so a caller
// gets an answer rather than a missing-handler error, and none of them
// reaches the cloud agent manager: nothing is loaded, started, resumed,
// stopped or written. A request to start, retry, remove or clear an agent is
// answered with the retirement words. The saved list (cloud-agents.json) is
// left byte for byte as it is, for that version to take over.
//
// Earlier agents (2.1.3-beta.39, nothing lost): the two read channels answer
// the saved agents, so a past user can still see and copy what they saved. The
// list is rows (no folder, account, cost or token figure) and an output is one
// agent's, as it was saved. Both are a plain read (earlier-agents.ts), and
// both answer the app's own window only: anything else gets an empty list or
// an empty string.

/** The answer to a request to start or retry an agent. */
const RETIRED = { rejected: CLOUD_AGENTS_RETIRED } as const

export function registerCloudAgentHandlers(getWindow: () => BrowserWindow | null): void {
  const fromApp = appWindowSender(getWindow)
  ipcMain.handle('cloudAgent:dispatch', async () => RETIRED)
  ipcMain.handle('cloudAgent:retry', async () => RETIRED)
  // Nothing runs, so there is nothing to stop.
  ipcMain.handle('cloudAgent:cancel', async () => false)
  // The saved list is kept as it is: nothing is removed or cleared from it.
  ipcMain.handle('cloudAgent:remove', async () => ({ ok: false, removed: false, error: CLOUD_AGENTS_RETIRED }))
  ipcMain.handle('cloudAgent:clearCompleted', async () => ({ ok: false, removed: 0, error: CLOUD_AGENTS_RETIRED }))
  ipcMain.handle('cloudAgent:list', async (e) => (fromApp(e) ? listEarlierAgents() : []))
  ipcMain.handle('cloudAgent:getOutput', async (e, id: unknown) => (fromApp(e) ? earlierAgentOutput(id) : ''))
}
