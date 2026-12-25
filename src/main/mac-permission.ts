/**
 * What the app says before macOS asks, and after macOS has refused, for Snap,
 * a folder macOS guards and a machine on the local network: one flow, its kind
 * a value, everything it touches a parameter. Off macOS it does nothing.
 * Not claimed: that a missing Screen Recording permission made Snap close the
 * app on a Mac; the guard is a defence whatever the cause.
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

/** What Snap says when the permission is not granted. */
export const SCREEN_RECORDING_NEEDED_MESSAGE =
  'Snap needs permission to record your screen, and this app does not have it yet. Open System Settings, Privacy and Security, Screen Recording, switch on AI Code Conductor, then quit and reopen the app and press Snap again.'
/** What Snap says when an administrator's policy blocks the permission. */
export const SCREEN_RECORDING_RESTRICTED_MESSAGE =
  'Snap cannot record your screen because a policy on this Mac blocks it. Ask whoever manages this Mac to allow Screen Recording for AI Code Conductor.'
export const FOLDER_BEFORE_MESSAGE = 'macOS may ask whether AI Code Conductor can open this folder. Choose Allow so that a session can work in it.'
export const FOLDER_REFUSED_MESSAGE = 'AI Code Conductor cannot open this folder. In System Settings, Privacy and Security, Files and Folders, switch it on for AI Code Conductor.'
export const NETWORK_BEFORE_MESSAGE = 'macOS may ask whether AI Code Conductor can use your local network. Choose Allow to reach a machine on it.'

interface KindWords {
  /** Said before macOS asks; none where macOS's own question stands alone. */
  before?: { title: string; message: string }
  /** Said once macOS has refused; none where its answer cannot be read. */
  refused?: { title: string; message: string; settings: string }
  /** Where a policy blocks it, so there is nothing to switch on. */
  restricted?: string
}

const KINDS: Record<MacKind, KindWords> = {
  screen: {
    refused: { title: 'Snap needs Screen Recording permission', message: SCREEN_RECORDING_NEEDED_MESSAGE, settings: SCREEN_RECORDING_SETTINGS_URL },
    restricted: SCREEN_RECORDING_RESTRICTED_MESSAGE,
  },
  folder: {
    before: { title: 'macOS may ask about this folder', message: FOLDER_BEFORE_MESSAGE },
    refused: { title: 'Refused', message: FOLDER_REFUSED_MESSAGE, settings: FILES_SETTINGS_URL },
  },
  network: { before: { title: 'macOS may ask about your network', message: NETWORK_BEFORE_MESSAGE } },
}

export interface MacPermissionDeps {
  platform: NodeJS.Platform
  /** The system's answer: 'granted', 'denied', 'not-determined', 'restricted' or 'unknown'. */
  status: () => string | Promise<string>
  /** Shows the notice said before macOS asks. */
  tell?: (message: string, title: string) => Promise<void>
  /** Shows `message` and asks whether to open System Settings; true when the user chose to. When
   *  `canOpen` is false there is nothing to open and the message is shown with an OK only. */
  ask?: (message: string, canOpen: boolean, title: string) => Promise<boolean>
  /** Opens the pane of System Settings. */
  open?: (url: string) => Promise<void> | void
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
  const { before, refused, restricted } = KINDS[kind]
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
  if (status === 'not-determined' && before) {
    await quietly('the notice could not be shown', () => deps.tell?.(before.message, before.title))
    await quietly('the request could not be made', () => deps.prompt())
    status = await read()
  } else if (status === 'denied' && !before) {
    await quietly('the request could not be made', async () => {
      await deps.prompt()
      await (deps.settle ?? defaultSettle)(PROMPT_SETTLE_MS)
    })
    status = await read()
  }
  if (status !== 'denied' && status !== 'restricted') return true
  const policy = status === 'restricted'
  await quietly('the message could not be shown', async () => {
    if (!refused) return
    const openIt = await deps.ask?.(policy ? restricted ?? refused.message : refused.message, !policy, refused.title)
    if (openIt && !policy) await deps.open?.(refused.settings)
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
export function macDialogs(win: BrowserWindow | null): Required<Pick<MacPermissionDeps, 'ask' | 'open'>> {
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

/* Which notices have been said, so each is said once: a small file of its own,
 * and memory where it cannot be written. macOS keeps its answers for each Mac
 * and each user, so the mark belongs beside this installation and not in the
 * data folder, which can move. */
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

/* The notice on the screen, by kind: starts that come together share it, and only it. */
const showing = new Map<MacKind, Promise<void>>()

/** Whether a kind's notice is still to be seen through: not said yet, or on the screen. */
async function noticeDue(kind: MacKind): Promise<boolean> {
  const said = await wasSaid(kind)
  return showing.has(kind) || !said
}

/** Shows a kind's notice once; noteSaid marks it at once, so another call joins it. */
function sayOnce(kind: MacKind, win: BrowserWindow | null, title: string, message: string): Promise<void> {
  if (!saidNow.has(kind)) {
    showing.set(kind, noteSaid(kind).then(async () => { await macNotice(win, title, message, ['Continue']) }).finally(() => showing.delete(kind)))
  }
  return showing.get(kind) ?? Promise.resolve()
}

/** How long a start waits for its folder to open before it goes ahead. */
const FOLDER_OPEN_BOUND_MS = 5_000

/** Opens `full`, which is when macOS asks, and answers as macOS did. */
function opensFolder(full: string): Promise<string> {
  return new Promise((resolve) => {
    const bound = setTimeout(() => {
      logWarn('[mac-permission] folder: no answer in time, so the start goes ahead')
      resolve('unknown')
    }, FOLDER_OPEN_BOUND_MS)
    void fs.opendir(full)
      .then(async (dir) => { await dir.close(); return 'granted' })
      // macOS's refusal is EPERM; a folder's own rights are EACCES, which this says nothing about.
      .catch((err: NodeJS.ErrnoException) => (err.code === 'EPERM' ? 'denied' : 'unknown'))
      .then((answer) => { clearTimeout(bound); resolve(answer) })
  })
}

/** Before the app works in `dir` on this computer. On a Mac, and for a folder
 *  macOS guards: says so the first time, then opens the folder; a refusal says
 *  Refused, once a run. Null where there is nothing to wait for. */
export function beforeFolder(dir: string | undefined, win: BrowserWindow | null): Promise<void> | null {
  if (process.platform !== 'darwin' || typeof dir !== 'string' || !guardedFolder(dir, os.homedir())) return null
  const full = dir === '~' || dir.startsWith('~/') ? os.homedir() + dir.slice(1) : dir
  const dialogs = macDialogs(win)
  return macAllowed('folder', {
    platform: 'darwin',
    status: async () => (await noticeDue('folder')) ? 'not-determined' : opensFolder(full),
    tell: (message, title) => sayOnce('folder', win, title, message),
    prompt: async () => {},
    ask: async (message, canOpen, title) => {
      if (refusedFolderShown) return false
      refusedFolderShown = true
      return dialogs.ask(message, canOpen, title)
    },
    open: dialogs.open,
  }).then(() => {})
}

/** Before the app reaches `host` at the user's own press. On a Mac, and for a
 *  machine on the local network: says so the first time. macOS's answer for
 *  the local network cannot be read, so nothing is said after it. Null where
 *  there is nothing to wait for. */
export function beforeLocalNetwork(host: unknown, win: BrowserWindow | null): Promise<void> | null {
  if (process.platform !== 'darwin' || typeof host !== 'string' || !localNetworkHost(host)) return null
  return macAllowed('network', {
    platform: 'darwin',
    status: async () => (await noticeDue('network')) ? 'not-determined' : 'unknown',
    tell: (message, title) => sayOnce('network', win, title, message),
    prompt: async () => {},
  }).then(() => {})
}

/** For tests: forget what was said in this run (the file stays). */
export function forgetMacNoticesForTest(): void {
  saidNow.clear()
  refusedFolderShown = false
  showing.clear()
}
