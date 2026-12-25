/**
 * What the app says before macOS asks, and after macOS has refused: one flow,
 * its kind a value. Screen Recording (Snap), a folder macOS guards (Desktop,
 * Documents, Downloads, an external or a network disk) and a machine on the
 * local network. Everything the flow touches is a parameter, so it tests with
 * a stand-in for macOS's answers on any system. On another system nothing here
 * says or does anything.
 *
 * What this does NOT claim: that a missing Screen Recording permission is what
 * made Snap close the app on a Mac. That cause is not known; the guard is a
 * defence that holds whatever the cause turns out to be.
 */
import { app, dialog, shell, type BrowserWindow } from 'electron'
import { promises as fs } from 'fs'
import { isIPv4, isIPv6 } from 'net'
import * as os from 'os'
import * as path from 'path'
import { logWarn } from './debug-logger'

export type MacKind = 'screen' | 'folder' | 'network'

/** The Screen Recording pane of System Settings. */
export const SCREEN_RECORDING_SETTINGS_URL = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
/** The Files and Folders pane. */
export const FILES_SETTINGS_URL = 'x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders'
/** The Local Network pane. */
export const NETWORK_SETTINGS_URL = 'x-apple.systempreferences:com.apple.preference.security?Privacy_LocalNetwork'

/** What Snap says when the permission is not granted. */
export const SCREEN_RECORDING_NEEDED_MESSAGE =
  'Snap needs permission to record your screen, and this app does not have it yet. Open System Settings, Privacy and Security, Screen Recording, switch on AI Code Conductor, then quit and reopen the app and press Snap again.'
/** What Snap says when an administrator's policy blocks the permission. */
export const SCREEN_RECORDING_RESTRICTED_MESSAGE =
  'Snap cannot record your screen because a policy on this Mac blocks it. Ask whoever manages this Mac to allow Screen Recording for AI Code Conductor.'
export const FOLDER_BEFORE_MESSAGE = 'macOS may ask whether AI Code Conductor can open this folder. Choose Allow so that a session can work in it.'
export const FOLDER_REFUSED_MESSAGE = 'AI Code Conductor cannot open this folder. In System Settings, Privacy and Security, Files and Folders, switch it on for AI Code Conductor.'
export const NETWORK_BEFORE_MESSAGE = 'macOS may ask whether AI Code Conductor can use your local network. Choose Allow to reach a machine on it.'
export const NETWORK_REFUSED_MESSAGE = 'AI Code Conductor cannot use your local network. In System Settings, Privacy and Security, Local Network, switch it on for AI Code Conductor.'

interface KindWords {
  title: string
  /** Said before macOS asks; none where macOS's own question stands alone. */
  before?: string
  refused: string
  /** Where a policy blocks it, so there is nothing to switch on. */
  restricted?: string
  settings: string
}

const KINDS: Record<MacKind, KindWords> = {
  screen: {
    title: 'Snap needs Screen Recording permission',
    refused: SCREEN_RECORDING_NEEDED_MESSAGE,
    restricted: SCREEN_RECORDING_RESTRICTED_MESSAGE,
    settings: SCREEN_RECORDING_SETTINGS_URL,
  },
  folder: { title: 'Refused', before: FOLDER_BEFORE_MESSAGE, refused: FOLDER_REFUSED_MESSAGE, settings: FILES_SETTINGS_URL },
  network: { title: 'Refused', before: NETWORK_BEFORE_MESSAGE, refused: NETWORK_REFUSED_MESSAGE, settings: NETWORK_SETTINGS_URL },
}
/** The title of the notice said before macOS asks. */
const BEFORE_TITLE: Record<Exclude<MacKind, 'screen'>, string> = { folder: 'macOS may ask about this folder', network: 'macOS may ask about your network' }

export interface MacPermissionDeps {
  platform: NodeJS.Platform
  /** The system's answer: 'granted', 'denied', 'not-determined', 'restricted' or 'unknown'. */
  status: () => string | Promise<string>
  /** Shows the notice said before macOS asks. */
  tell?: (message: string, title: string) => Promise<void>
  /** Shows `message` and asks whether to open System Settings; true when the user chose to. When
   *  `canOpen` is false there is nothing to open and the message is shown with an OK only. */
  ask: (message: string, canOpen: boolean, title: string) => Promise<boolean>
  /** Opens the pane of System Settings. */
  open: (url: string) => Promise<void> | void
  /** Makes one small request so macOS asks its own question, or lists the app. */
  prompt: () => Promise<void>
  /** Waits `ms` before the permission is read again after the request, so macOS can show its own
   *  prompt first. Defaults to a real timer; tests pass one that returns at once. */
  settle?: (ms: number) => Promise<void>
}

/** How long to wait after the request before reading the permission again. */
export const PROMPT_SETTLE_MS = 500

function defaultSettle(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

const errorName = (err: unknown): string => (err instanceof Error ? err.name : 'error')

/**
 * Whether the app may go on. True off macOS, and on macOS when the system says
 * it is granted, has not been asked yet, or cannot say (a failed read must not
 * stop what may well work). A kind with a notice says it before macOS asks and
 * reads again. Screen Recording, which has none, makes one request on a denial
 * (so the app is in macOS's list and macOS can prompt if it never has) and
 * reads again. A refusal that stands gets the message and the page of System
 * Settings. Never throws: a dialog that fails to show is logged.
 */
export async function macAllowed(kind: MacKind, deps: MacPermissionDeps): Promise<boolean> {
  if (deps.platform !== 'darwin') return true
  const words = KINDS[kind]
  const quietly = async (what: string, run: () => unknown): Promise<void> => {
    try { await run() } catch (err) { logWarn(`[mac-permission] ${kind}: ${what} (${errorName(err)})`) }
  }
  const read = async (): Promise<string> => {
    try { return await deps.status() } catch (err) {
      logWarn(`[mac-permission] ${kind}: the permission could not be read (${errorName(err)})`)
      return 'unknown'
    }
  }
  let status = await read()
  if (status === 'not-determined' && words.before && kind !== 'screen') {
    await quietly('the notice could not be shown', () => deps.tell?.(words.before!, BEFORE_TITLE[kind]))
    await quietly('the request could not be made', () => deps.prompt())
    status = await read()
  } else if (status === 'denied' && !words.before) {
    await quietly('the request could not be made', async () => {
      await deps.prompt()
      await (deps.settle ?? defaultSettle)(PROMPT_SETTLE_MS)
    })
    status = await read()
  }
  if (status !== 'denied' && status !== 'restricted') return true
  const restricted = status === 'restricted'
  await quietly('the message could not be shown', async () => {
    const openIt = await deps.ask(restricted ? words.restricted ?? words.refused : words.refused, !restricted, words.title)
    if (openIt && !restricted) await deps.open(words.settings)
  })
  return false
}

/** Whether Snap may start a capture (macAllowed, Screen Recording). */
export const screenCaptureAllowed = (deps: MacPermissionDeps): Promise<boolean> => macAllowed('screen', deps)

/** The app's notice, on the app window when there is one. */
export async function macNotice(win: BrowserWindow | null, title: string, detail: string, buttons: string[]): Promise<number> {
  const options = { type: 'info' as const, message: title, detail, buttons, defaultId: 0, cancelId: buttons.length - 1, noLink: true }
  const parent = win && !win.isDestroyed() ? win : null
  return (parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options)).response
}

/** The system behind a kind's dialogs: the message, and System Settings. */
export function macDialogs(win: BrowserWindow | null): Pick<MacPermissionDeps, 'ask' | 'open'> {
  return {
    ask: async (message, canOpen, title) => (await macNotice(win, title, message, canOpen ? ['Open System Settings', 'Not now'] : ['OK'])) === 0 && canOpen,
    open: (url) => shell.openExternal(url),
  }
}

/** Whether `dir` is in a place macOS guards: the Desktop, Documents and
 *  Downloads folders of `home`, and any disk under /Volumes. */
export function guardedFolder(dir: string, home: string): boolean {
  if (!dir) return false
  const full = path.posix.resolve(dir === '~' || dir.startsWith('~/') ? home + dir.slice(1) : dir).toLowerCase()
  if (full.startsWith('/volumes/')) return true
  return ['desktop', 'documents', 'downloads'].some((name) => {
    const guarded = `${home.toLowerCase()}/${name}`
    return full === guarded || full.startsWith(`${guarded}/`)
  })
}

/** Whether `host` is a machine on the local network, as far as its name says:
 *  a private or link address, a `.local` name or a name with no dot. */
export function localNetworkHost(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, '')
  if (isIPv4(h)) {
    const [a, b] = h.split('.').map(Number)
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
  }
  if (isIPv6(h)) return /^(fe[89ab]|f[cd])/.test(h)
  if (h === '' || h === 'localhost') return false
  return h.endsWith('.local') || !h.includes('.')
}

/* Which notices have been said, so each is said once: a small file of its own
 * in the app's data folder, and held in memory where the file cannot be written. */
const saidNow = new Set<MacKind>()
let refusedFolderShown = false
const marksFile = (): string => path.join(app.getPath('userData'), 'mac-notices.json')

async function marks(): Promise<Partial<Record<MacKind, boolean>>> {
  try {
    const parsed = JSON.parse(await fs.readFile(marksFile(), 'utf8')) as unknown
    return parsed && typeof parsed === 'object' ? parsed as Partial<Record<MacKind, boolean>> : {}
  } catch {
    return {}
  }
}

async function wasSaid(kind: MacKind): Promise<boolean> {
  return saidNow.has(kind) || (await marks())[kind] === true
}

async function noteSaid(kind: MacKind): Promise<void> {
  saidNow.add(kind)
  try {
    await fs.writeFile(marksFile(), JSON.stringify({ ...await marks(), [kind]: true }))
  } catch (err) {
    logWarn(`[mac-permission] ${kind}: that its notice was said could not be kept (${errorName(err)})`)
  }
}

/* One flow of a kind at a time, so tabs that start together share one notice. */
const turns = new Map<MacKind, Promise<unknown>>()
function inTurn(kind: MacKind, run: () => Promise<unknown>): Promise<void> {
  const next = (turns.get(kind) ?? Promise.resolve()).then(run).then(() => undefined, (err) => { logWarn(`[mac-permission] ${kind}: ${errorName(err)}`) })
  turns.set(kind, next)
  return next
}

/** Before the app works in `dir` on this computer. On a Mac, and for a folder
 *  macOS guards: says so the first time, then opens the folder, which is when
 *  macOS asks; a refusal says Refused, once a run. Null where there is
 *  nothing to wait for. */
export function beforeFolder(dir: string | undefined, win: BrowserWindow | null): Promise<void> | null {
  if (process.platform !== 'darwin' || typeof dir !== 'string' || !guardedFolder(dir, os.homedir())) return null
  const full = dir === '~' || dir.startsWith('~/') ? os.homedir() + dir.slice(1) : dir
  const opens = async (): Promise<string> => {
    try {
      await (await fs.opendir(full)).close()
      return 'granted'
    } catch (err) {
      // macOS's refusal is EPERM; a folder's own rights are EACCES, which this says nothing about.
      return (err as NodeJS.ErrnoException).code === 'EPERM' ? 'denied' : 'unknown'
    }
  }
  const dialogs = macDialogs(win)
  return inTurn('folder', () => macAllowed('folder', {
    platform: 'darwin',
    status: async () => (await wasSaid('folder')) ? opens() : 'not-determined',
    tell: async (message, title) => {
      await noteSaid('folder')
      await macNotice(win, title, message, ['Continue'])
    },
    prompt: async () => {},
    ask: async (message, canOpen, title) => {
      if (refusedFolderShown) return false
      refusedFolderShown = true
      return dialogs.ask(message, canOpen, title)
    },
    open: dialogs.open,
  }))
}

/** Before the app reaches `host` at the user's own press. On a Mac, and for a
 *  machine on the local network: says so the first time. macOS's answer for
 *  the local network cannot be read, so nothing is said after it. Null where
 *  there is nothing to wait for. */
export function beforeLocalNetwork(host: unknown, win: BrowserWindow | null): Promise<void> | null {
  if (process.platform !== 'darwin' || typeof host !== 'string' || !localNetworkHost(host)) return null
  return inTurn('network', () => macAllowed('network', {
    platform: 'darwin',
    status: async () => (await wasSaid('network')) ? 'unknown' : 'not-determined',
    tell: async (message, title) => {
      await noteSaid('network')
      await macNotice(win, title, message, ['Continue'])
    },
    prompt: async () => {},
    ...macDialogs(win),
  }))
}

/** For tests: forget what was said in this run (the file stays). */
export function forgetMacNoticesForTest(): void {
  saidNow.clear()
  refusedFolderShown = false
  turns.clear()
}
