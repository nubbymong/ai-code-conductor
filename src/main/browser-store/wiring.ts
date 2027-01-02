/**
 * wiring.ts: the save of the browser's stores of an earlier version
 * (rewrite.ts) in the app. Each store is opened on a hidden page of its own,
 * in no window, and read and written through the engine's own protocol, which
 * keeps every attribute of a value (Electron's cookies API drops the partition
 * and the priority).
 *
 * Only in the packaged app: the switch that turns the engine's encryption on is
 * not in the development program. It starts after a restore that nobody was
 * asked about, otherwise 15 s after the window is ready, and nothing waits for
 * it. No default export.
 */
import { app, session, webContents, WebContentsView } from 'electron'
import { join } from 'node:path'
import { signInInFlight } from '../account-web/sign-in-flight'
import { refreshClaudeWebExpiry } from '../account-web/web-session-expiry'
import { CLAUDE_WEB_PARTITION_PREFIX } from '../../shared/account-web-session'
import { logError, logInfo } from '../debug-logger'
import { keptPartition, keptSession, keyDoorOpen, openKeyStore } from './door'
import { afterRestore, recordAt, rewriteStores, storesUnder, within, type RewriteDeps, type StoredValue, type StorePage } from './rewrite'

/** How long after the window's word that no restore is under way it starts. */
export const SETTLE_MS = 15_000
/** When it starts in a run whose window said no word (no splash). */
export const SILENT_MS = 90_000
const sessionOf = (store: string) => (store === '' ? session.defaultSession : keptSession(`persist:${store}`))
/** Each hidden page's view, from its making to its close. A variable is not enough: the build drops one that only
 *  `webContents` is read from, and a view nothing holds goes, with its page, when memory is cleaned up. */
const held = new Set<WebContentsView>()

async function open(store: string): Promise<StorePage> {
  const view = new WebContentsView({
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false, ...(store === '' ? {} : keptPartition(`persist:${store}`)) },
  })
  held.add(view)
  const contents = view.webContents
  const close = (): void => {
    held.delete(view)
    try { contents.debugger.detach() } catch { /* never attached */ }
    try { contents.close() } catch { /* gone already */ }
  }
  try {
    // A load that never ends would hold this page until the app quit, so it fails as any other load does.
    await within(contents.loadURL('about:blank'))
    contents.debugger.attach('1.3')
  } catch (err) {
    close()
    throw err
  }
  let read = false
  return {
    page: contents,
    values: async () => {
      const { cookies } = (await contents.debugger.sendCommand('Network.getAllCookies')) as { cookies: StoredValue[] }
      read = true
      return cookies
    },
    write: async (value) => ((await contents.debugger.sendCommand('Network.setCookie', value)) as { success?: boolean }).success === true,
    flush: () => contents.session.cookies.flushStore(),
    close: () => {
      close()
      if (read) followSessionEnd(store)
    },
  }
}

/** A claude.ai account's saved session end follows its store once the save has read it (web-session-expiry.ts). */
function followSessionEnd(store: string): void {
  const partition = `persist:${store}`
  if (partition.startsWith(CLAUDE_WEB_PARTITION_PREFIX)) void refreshClaudeWebExpiry(partition.slice(CLAUDE_WEB_PARTITION_PREFIX.length))
}

/** A sign-in of any service, or a page other than the save's own on this store (the app's window always has the default one). */
function busy(store: string, own: StorePage | null): boolean | 'shut' {
  if (signInInFlight()) return true
  if (store === '') return false
  // A store the door does not open now is left for another start.
  if (!keyDoorOpen(`persist:${store}`)) return 'shut'
  const target = sessionOf(store)
  return webContents.getAllWebContents().some((w) => !w.isDestroyed() && w !== own?.page && w.session === target)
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
      keyReady: async () => (await openKeyStore()) === 'open',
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
