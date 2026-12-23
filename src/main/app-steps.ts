/**
 * app-steps.ts - main tells the app's own window which step a close or an update is on (2.1.3-beta.42, WAIT42 PR 5, #823).
 *
 * One way: `app:step`, from here to the app window and to no other (the window is the one index.ts registers; nothing here asks
 * Electron for the list of windows or for one by id, so a canvas, a splash or any other window never hears it). A step goes out
 * BEFORE its work starts, so a main process that is then held still has the right word on screen: the cover's light moves in
 * the window's own process. The step is read back through the same parser the window uses (shared/app-steps.ts), so a step the
 * window would drop is not sent. Nothing here listens: no window can ask for a step or send one.
 *
 * A word on a cover is never worth failing a close or an update for: a window that is gone, a send that throws, answer false.
 */
import type { BrowserWindow } from 'electron'
import { IPC } from '../shared/ipc-channels'
import { appStepFrom, type AppStep } from '../shared/app-steps'

let appWindow: () => BrowserWindow | null = () => null

/** The app's own window, read each time a step goes out (a window made again is the one that hears it). Set once by index.ts. */
export function setStepWindow(get: () => BrowserWindow | null): void {
  appWindow = get
}

/** Say the step to the app window. True when it was sent; false when there is no window, the step is not one, or the send threw. */
export function sayStep(step: AppStep): boolean {
  const checked = appStepFrom(step)
  if (checked === null) return false
  try {
    const win = appWindow()
    if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return false
    win.webContents.send(IPC.APP_STEP, checked)
    return true
  } catch {
    return false
  }
}
