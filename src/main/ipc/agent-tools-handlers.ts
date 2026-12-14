// The Agent tools page (2.1.3-beta.38): the one reading it asks main for. For
// each of its three rows (vision, canvas, review), the ids of the sessions
// whose launch has called one of that row's tools, off the tool server's own
// per-launch record (conductor-mcp-server.ts agentToolSessionsInUse). The page
// groups them by machine itself.
//
// One invoke, no argument, the app's own window only (trusted-sender.ts). It
// answers row keys and session ids: no folder, no credential, no provider, no
// tool argument, no time. A call from anything else, or with an argument, is
// answered null.
import { ipcMain, type BrowserWindow } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import type { AgentToolsInUse } from '../../shared/agent-tools'
import { agentToolSessionsInUse } from '../conductor-mcp-server'
import { appWindowSender } from './trusted-sender'

export function registerAgentToolsHandlers(getWindow: () => BrowserWindow | null): void {
  const fromApp = appWindowSender(getWindow)
  ipcMain.handle(IPC.AGENT_TOOLS_IN_USE, (e, ...args: unknown[]): AgentToolsInUse | null => {
    if (!fromApp(e) || args.length > 0) return null
    return agentToolSessionsInUse()
  })
}
