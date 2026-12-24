/**
 * The Restoring cover and the sizes a window tells its sessions, read the same
 * way by both update specs (tests/e2e/back-after-update.spec.ts and
 * tests/e2e/update-keeps-sessions.spec.ts). Each function is self-contained:
 * its own text is sent into the window or the main process.
 */
export interface CoverSeen { seen: boolean; gone: boolean; kept: string[] }
export interface SizeTold { id: string; cols: number; rows: number }

/** In the window: watches the cover from now: that it stood, what it kept, and that it went (read as window.__cover). */
export function watchCover(): void {
  const w = window as unknown as { __cover: CoverSeen }
  w.__cover = { seen: false, gone: false, kept: [] }
  const read = (): void => {
    const cover = document.querySelector('[data-testid="restoring-overlay"]')
    if (cover) {
      w.__cover.seen = true
      w.__cover.kept = [...cover.querySelectorAll('[data-testid="restoring-chip"][data-st="kept"]')].map((c) => c.getAttribute('aria-label') ?? '')
    } else if (w.__cover.seen) w.__cover.gone = true
  }
  new MutationObserver(read).observe(document.documentElement, { childList: true, subtree: true, attributes: true })
  read()
}

/** In the main process, given the electron module: counts every size a window tells a session from now. */
export function countSizesInMain(electron: { ipcMain: { on: (channel: string, listener: (event: unknown, id: string, cols: number, rows: number) => void) => unknown } }): void {
  const g = globalThis as unknown as { __sizes: SizeTold[] }
  g.__sizes = []
  electron.ipcMain.on('pty:resize', (_event, id, cols, rows) => { g.__sizes.push({ id, cols, rows }) })
}

/** In the main process: the sizes counted so far. */
export function sizesToldInMain(): SizeTold[] {
  return (globalThis as unknown as { __sizes: SizeTold[] }).__sizes
}
