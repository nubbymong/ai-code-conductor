/**
 * wiring.ts: the save of the browser's stores of an earlier version
 * (rewrite.ts) in the app. Each store is opened on a hidden page of its own,
 * in no window, and read and written through the engine's own protocol, which
 * keeps every attribute of a value (Electron's cookies API drops the partition
 * and the priority).
 *
 * Only in the packaged app: the switch that turns the engine's encryption on is
 * not in the development program. It starts once the sessions are back, and
 * nothing waits for it. No default export.
 */
import { app, safeStorage, session, webContents, WebContentsView } from 'electron'
import { join } from 'node:path'
import { signInInFlight } from '../account-web/sign-in-flight'
import { logError, logInfo } from '../debug-logger'
import { afterRestore, recordAt, rewriteStores, storesUnder, type RewriteDeps, type StoredValue, type StorePage } from './rewrite'

/** How long after the sessions are back it starts. */
export const SETTLE_MS = 15_000
/** When it starts in a run whose window said no word (no splash). */
export const SILENT_MS = 90_000
/** How long the key store may take to answer: a Mac may be asking the user. */
const KEY_MS = 120_000

const sessionOf = (store: string) => (store === '' ? session.defaultSession : session.fromPartition(`persist:${store}`))

async function open(store: string): Promise<StorePage> {
  const view = new WebContentsView({
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false, ...(store === '' ? {} : { partition: `persist:${store}` }) },
  })
  const contents = view.webContents
  const close = (): void => {
    try { contents.debugger.detach() } catch { /* never attached */ }
    try { contents.close() } catch { /* gone already */ }
  }
  try {
    await contents.loadURL('about:blank')
    contents.debugger.attach('1.3')
  } catch (err) {
    close()
    throw err
  }
  return {
    page: contents,
    values: async () => ((await contents.debugger.sendCommand('Network.getAllCookies')) as { cookies: StoredValue[] }).cookies,
    write: async (value) => ((await contents.debugger.sendCommand('Network.setCookie', value)) as { success?: boolean }).success === true,
    flush: () => contents.session.cookies.flushStore(),
    close,
  }
}

/** A sign-in of any service, or a page other than the save's own on this store (the app's window always has the default one). */
function busy(store: string, own: StorePage | null): boolean {
  if (signInInFlight()) return true
  if (store === '') return false
  const target = sessionOf(store)
  return webContents.getAllWebContents().some((w) => !w.isDestroyed() && w !== own?.page && w.session === target)
}

async function keyReady(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      safeStorage.encryptStringAsync('probe'),
      new Promise((_, failed) => { timer = setTimeout(() => failed(new Error('no answer')), KEY_MS); timer.unref?.() }),
    ])
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/** The listener for the window's word on a restore; it does nothing in the development app. */
export function startBrowserStoreRewrite(): (restoring: boolean) => void {
  if (!app.isPackaged) return () => {}
  let quitting = false
  app.once('will-quit', () => { quitting = true })
  return afterRestore(() => {
    if (quitting) return
    const sessionData = app.getPath('sessionData')
    const deps: RewriteDeps = {
      stores: () => storesUnder(sessionData),
      record: recordAt(join(sessionData, 'browser-store.json')),
      keyReady,
      sessionOf,
      open,
      busy,
      stopping: () => quitting,
      nowSeconds: () => Date.now() / 1000,
      log: logInfo,
    }
    rewriteStores(deps).catch((err) => logError(`[account-web] browser sign-ins: the stores could not be saved again (${(err as NodeJS.ErrnoException)?.code ?? 'no code'})`))
  }, SETTLE_MS, SILENT_MS)
}
