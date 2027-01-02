// window:settled (issue #848; lane MEM43, pull request 3): the window asks
// "has my size settled?" and is answered once it has (window-home.ts).
//
// One invoke, no argument, the app's own window only (trusted-sender.ts). The
// answer is empty: it says when, and nothing else. A call from anything else,
// or with an argument, is answered at once, and so is one with no window home
// to ask (a window being closed).
import { ipcMain, type BrowserWindow } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import type { WindowHome } from '../window-home'
import { appWindowSender } from './trusted-sender'

export function registerWindowSettledHandler(
  getWindow: () => BrowserWindow | null,
  getHome: () => Pick<WindowHome, 'settled'> | null,
): void {
  const fromApp = appWindowSender(getWindow)
  ipcMain.handle(IPC.WINDOW_SETTLED, async (e, ...args: unknown[]): Promise<void> => {
    if (!fromApp(e) || args.length > 0) return
    await getHome()?.settled()
  })
}
