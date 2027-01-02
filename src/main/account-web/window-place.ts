// Where the app's own web windows open, and that they stay as they opened: over
// the app's window, inside the screen it is on, at the size asked for. One
// helper for the sign-in windows (sign-in-link, in-app-sign-in) and the
// artifacts window.
import { screen, type BrowserWindow, type Rectangle } from 'electron'

/** The options a window is made with to open there; x and y are left to the system where no screen can be asked. */
export type OverTheApp = { x?: number; y?: number; width: number; height: number; fullscreenable: false }

/** No larger than `area`; its middle on the middle of `over` (of the area where
 *  there is none); then wholly inside the area. Whole numbers. */
export function placeOver(over: Rectangle | null, area: Rectangle, width: number, height: number): Rectangle {
  const w = Math.round(Math.min(width, area.width))
  const h = Math.round(Math.min(height, area.height))
  const on = over ?? area
  const within = (at: number, from: number, room: number): number => Math.round(Math.min(Math.max(at, from), from + room))
  return { x: within(on.x + (on.width - w) / 2, area.x, area.width - w), y: within(on.y + (on.height - h) / 2, area.y, area.height - h), width: w, height: h }
}

let appWindow: () => BrowserWindow | null = () => null
/** The app's window, as it is when a web window opens. */
export function setWindowsOver(getWindow: () => BrowserWindow | null): void { appWindow = getWindow }

/** A window of `width` by `height` at most, over the app. */
export function overTheApp(width: number, height: number): OverTheApp {
  try {
    const app = appWindow()
    // A minimised window is over nothing: where it stands once it is back.
    const over = app && !app.isDestroyed() ? (app.isMinimized() ? app.getNormalBounds() : app.getBounds()) : null
    const area = (over ? screen.getDisplayMatching(over) : screen.getPrimaryDisplay()).workArea
    return { ...placeOver(over, area, width, height), fullscreenable: false }
  } catch {
    return { width, height, fullscreenable: false }
  }
}

/** A sign-in window: over the app, and never larger than it opens. */
export function signInOverTheApp(width: number, height: number): OverTheApp & { maxWidth: number; maxHeight: number; maximizable: false } {
  const at = overTheApp(width, height)
  return { ...at, maxWidth: at.width, maxHeight: at.height, maximizable: false }
}

/** For a window just made, before it loads anything: it keeps the place and
 *  size it opens with (only a person moves or sizes it), and where the system
 *  put it elsewhere than asked it is put there once. */
export function keepInPlace(win: BrowserWindow, at: OverTheApp): void {
  win.webContents.on('content-bounds-updated', (e: { preventDefault: () => void }) => { e.preventDefault() })
  const { x, y, width, height } = at
  if (x === undefined || y === undefined) return
  try {
    const now = win.getBounds()
    if ([now.x - x, now.y - y, now.width - width, now.height - height].some((d) => Math.abs(d) > 2)) win.setBounds({ x, y, width, height })
  } catch { /* shown where the system put it */ }
}

/** The windows a page of `win` is let open stay as they opened too, and so on down. */
export function keepPopupsInPlace(win: BrowserWindow, at: OverTheApp): void {
  win.webContents.on('did-create-window', (child: BrowserWindow) => {
    keepInPlace(child, at)
    keepPopupsInPlace(child, at)
  })
}
