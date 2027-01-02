/**
 * app:ready, the one channel the splash adds (2.1.3-beta.42, WAIT42 PR 6, #825): window to main, one way, one boolean.
 *
 * The app's window says it once it is ready and again each time the word changes: true while a restore of the sessions is under way, false
 * otherwise (a screen that needs the user, nothing to restore). Main hands the boolean to the splash, which can only end itself and choose between
 * its two ways of ending. Nothing is answered, no state is read back, and nothing but a boolean is let through: the handler reads exactly one
 * argument, checks it is a boolean, and passes it on.
 *
 * Trusted sender (ADR-009): the app's own window, its main frame only (appWindowSender). Any other window, a sub-frame or an embedded page is dropped.
 */
import { ipcMain } from 'electron'
import type { BrowserWindow } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import { appWindowSender } from './trusted-sender'

export function registerAppReadyHandlers(getWindow: () => BrowserWindow | null, onWord: (restoring: boolean) => void): void {
  const fromAppWindow = appWindowSender(getWindow)
  ipcMain.on(IPC.APP_READY, (event, ...args: unknown[]) => {
    try {
      if (!fromAppWindow(event)) return
      if (args.length !== 1 || typeof args[0] !== 'boolean') return
      onWord(args[0])
    } catch { /* a word that cannot be read is no word */ }
  })
}
