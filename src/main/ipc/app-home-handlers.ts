// Command buttons v1 (approved 2026-12-11; ADR-040, PART 1.5): the home
// folder of this computer, for the header of this computer's partner terminal
// of a session that runs on another machine. That partner is spawned with no
// folder, so main starts it in the home folder (path-utils resolveCwd); the
// renderer cannot read the folder itself (it imports no Node module), so it
// asks here, once, the first time such a header shows, and keeps the answer
// for the app's run.
//
// One invoke, no argument, the app's own window only (the sender rule
// paste-handlers.ts uses: trusted-sender.ts). It tells the renderer the
// account's folder name and nothing else; it reads no file and starts
// nothing. A call from anything else, or with an argument, is answered null.
import { ipcMain, type BrowserWindow } from 'electron'
import { homedir } from 'os'
import { IPC } from '../../shared/ipc-channels'
import { appWindowSender } from './trusted-sender'

export function registerAppHomeHandlers(getWindow: () => BrowserWindow | null): void {
  const fromApp = appWindowSender(getWindow)
  ipcMain.handle(IPC.APP_HOME_DIR, (e, ...args: unknown[]): string | null => {
    if (!fromApp(e) || args.length > 0) return null
    try {
      const home = homedir()
      return typeof home === 'string' && home !== '' ? home : null
    } catch {
      return null
    }
  })
}
