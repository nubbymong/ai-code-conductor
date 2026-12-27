/**
 * What the app says before macOS asks, and after macOS has refused, for Snap,
 * a folder macOS guards and a machine on the local network: one flow, its kind
 * a value, everything it touches a parameter. Off macOS it does nothing.
 * Not claimed: that a missing Screen Recording permission made Snap close the
 * app on a Mac; the guard is a defence whatever the cause.
 */
import { app, desktopCapturer, dialog, shell, systemPreferences, type BrowserWindow } from 'electron'
import { promises as fs } from 'fs'
import { isIPv4, isIPv6 } from 'net'
import * as os from 'os'
import * as path from 'path'
import { logWarn } from './debug-logger'
import { APP_NAME, MAC_FILE_NAME } from '../shared/app-name'

export type MacKind = 'screen' | 'folder' | 'network'

export const SCREEN_RECORDING_SETTINGS_URL = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
export const FILES_SETTINGS_URL = 'x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders'

/* The app is named by its own name; a sentence that sends a person to a list in System Settings names it as that list
 * may still show it (shared/app-name.ts). */
export const SCREEN_RECORDING_BEFORE_MESSAGE =
  `macOS may ask whether ${APP_NAME} can record your screen. Choose Open System Settings, switch it on, then quit and reopen the app. Snap needs it to take a picture.`
export const SCREEN_RECORDING_NEEDED_MESSAGE =
  `Snap needs permission to record your screen, and this app does not have it yet. Open System Settings, Privacy and Security, Screen Recording, switch on ${MAC_FILE_NAME}, then quit and reopen the app and press Snap again.`
export const SCREEN_RECORDING_RESTRICTED_MESSAGE =
  `Snap cannot record your screen because a policy on this Mac blocks it. Ask whoever manages this Mac to allow Screen Recording for ${MAC_FILE_NAME}.`
export const FOLDER_BEFORE_MESSAGE = `macOS may ask whether ${APP_NAME} can open this folder. Choose Allow so that a session can work in it.`
export const FOLDER_REFUSED_MESSAGE = `${APP_NAME} cannot open this folder. In System Settings, Privacy and Security, Files and Folders, switch it on for ${MAC_FILE_NAME}.`
export const NETWORK_BEFORE_MESSAGE = `macOS may ask whether ${APP_NAME} can use your local network. Choose Allow to reach a machine on it.`

/* Said before macOS asks, once it has refused (none where its answer cannot be read), and where a policy blocks it.
 * `askedApart`: macOS asks in a window of its own and does not wait for the answer, so the press that asked ends
 * there, and a refusal gets one more request, which puts the app in macOS's list. */
interface KindWords { before?: { title: string; message: string }; refused?: { title: string; message: string; settings: string }; restricted?: string; askedApart?: true }

const KINDS: Record<MacKind, KindWords> = {
  screen: {
    askedApart: true,
    before: { title: 'macOS may ask about your screen', message: SCREEN_RECORDING_BEFORE_MESSAGE },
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
  /** 'granted', 'denied', 'not-determined', 'restricted' or 'unknown'. */
  status: () => string | Promise<string>
  tell?: (message: string, title: string) => Promise<void>
  /** True when the user chose to open System Settings; with `canOpen` false it only says `message`. */
  ask?: (message: string, canOpen: boolean, title: string) => Promise<boolean>
  open?: (url: string) => Promise<void> | void
  /** Makes one small request so macOS asks its own question, or lists the app. */
  prompt: () => Promise<void>
  /** The wait after the request, so macOS can show its own prompt; a real timer by default. */
  settle?: (ms: number) => Promise<void>
}

export const PROMPT_SETTLE_MS = 500
const defaultSettle = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const errorName = (err: unknown): string => (err instanceof Error ? err.name : 'error')

/** Whether the app may go on: false on a refusal that stands, which gets the message and the
 *  page of System Settings, and while a question macOS does not wait for has just been asked.
 *  A failed read stops nothing, and it never throws. */
export async function macAllowed(kind: MacKind, deps: MacPermissionDeps): Promise<boolean> {
  if (deps.platform !== 'darwin') return true
  const { before, refused, restricted, askedApart } = KINDS[kind]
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
    // Nothing is put over macOS's own question.
    if (askedApart && (status === 'denied' || status === 'not-determined')) return false
  } else if (status === 'denied' && askedApart) {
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

export const screenCaptureAllowed = (deps: MacPermissionDeps): Promise<boolean> => macAllowed('screen', deps)

export async function macNotice(win: BrowserWindow | null, title: string, detail: string, buttons: string[]): Promise<number> {
  const options = { type: 'info' as const, message: title, detail, buttons, defaultId: 0, cancelId: buttons.length - 1, noLink: true }
  const parent = win && !win.isDestroyed() ? win : null
  return (parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options)).response
}

export function macDialogs(win: BrowserWindow | null): Required<Pick<MacPermissionDeps, 'ask' | 'open'>> {
  return {
    ask: async (message, canOpen, title) => (await macNotice(win, title, message, canOpen ? ['Open System Settings', 'Not now'] : ['OK'])) === 0 && canOpen,
    open: (url) => shell.openExternal(url),
  }
}

/** A place macOS guards: Desktop, Documents and Downloads of `home`, and any disk under /Volumes. */
export function guardedFolder(dir: string, home: string): boolean {
  if (!dir) return false
  const full = path.posix.resolve(dir === '~' || dir.startsWith('~/') ? home + dir.slice(1) : dir).toLowerCase()
  if (full.startsWith('/volumes/')) return true
  return ['desktop', 'documents', 'downloads'].some((name) => {
    const guarded = `${home.toLowerCase()}/${name}`
    return full === guarded || full.startsWith(`${guarded}/`)
  })
}

/** On the local network by its name: a private or link address, a `.local` name or a name with no dot. */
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

// Each notice is said once. macOS keeps its answers for each Mac and each user, so the mark stays beside this installation, not in the movable data folder.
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
  if (!saidNow.has(kind) && (await marks())[kind] === true) saidNow.add(kind)
  return saidNow.has(kind)
}

/* The marks are written one after another: each write adds its own to what the one before it left. */
let marksWritten: Promise<void> = Promise.resolve()

function noteSaid(kind: MacKind): Promise<void> {
  saidNow.add(kind)
  marksWritten = marksWritten.then(async () => {
    try {
      await fs.writeFile(marksFile(), JSON.stringify({ ...await marks(), [kind]: true }))
    } catch (err) {
      logWarn(`[mac-permission] ${kind}: that its notice was said could not be kept (${errorName(err)})`)
    }
  })
  return marksWritten
}

/* The notice on the screen, by kind: starts that come together share it, and only it. */
const showing = new Map<MacKind, Promise<void>>()

/** Not said yet, or still on the screen. */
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

const FOLDER_OPEN_BOUND_MS = 5_000
/** On the start that has just said the notice macOS asks its question, and a person answers it. */
const FOLDER_ASKED_BOUND_MS = 60_000

/** Opens `full`, which is when macOS asks, and answers as macOS did. */
function opensFolder(full: string, boundMs: number): Promise<string> {
  return new Promise((resolve) => {
    const bound = setTimeout(() => {
      logWarn('[mac-permission] folder: no answer in time, so the start goes ahead')
      resolve('unknown')
    }, boundMs)
    void fs.opendir(full)
      .then(async (dir) => { await dir.close(); return 'granted' })
      // macOS's refusal is EPERM; a folder's own rights are EACCES, which this says nothing about.
      .catch((err: NodeJS.ErrnoException) => (err.code === 'EPERM' ? 'denied' : 'unknown'))
      .then((answer) => { clearTimeout(bound); resolve(answer) })
  })
}

/** Before the app works in a guarded folder on a Mac: the notice once, then the folder is
 *  opened; a refusal says Refused, once a run. Null where there is nothing to wait for. */
export function beforeFolder(dir: string | undefined, win: BrowserWindow | null): Promise<void> | null {
  if (process.platform !== 'darwin' || typeof dir !== 'string' || !guardedFolder(dir, os.homedir())) return null
  const full = dir === '~' || dir.startsWith('~/') ? os.homedir() + dir.slice(1) : dir
  const dialogs = macDialogs(win)
  let boundMs = FOLDER_OPEN_BOUND_MS
  return macAllowed('folder', {
    platform: 'darwin',
    status: async () => (await noticeDue('folder')) ? 'not-determined' : opensFolder(full, boundMs),
    tell: (message, title) => { if (!saidNow.has('folder')) boundMs = FOLDER_ASKED_BOUND_MS; return sayOnce('folder', win, title, message) },
    prompt: async () => {},
    ask: async (message, canOpen, title) => {
      if (refusedFolderShown) return false
      refusedFolderShown = true
      return dialogs.ask(message, canOpen, title)
    },
    open: dialogs.open,
  }).then(() => {})
}

/** Before the user's own press reaches a machine on the local network from a Mac: the notice
 *  once. macOS's answer cannot be read, so nothing is said after it. Null as above. */
export function beforeLocalNetwork(host: unknown, win: BrowserWindow | null): Promise<void> | null {
  if (process.platform !== 'darwin' || typeof host !== 'string' || !localNetworkHost(host)) return null
  if (saidNow.has('network') && !showing.has('network')) return null
  return macAllowed('network', {
    platform: 'darwin',
    status: async () => (await noticeDue('network')) ? 'not-determined' : 'unknown',
    tell: (message, title) => sayOnce('network', win, title, message),
    prompt: async () => {},
  }).then(() => {})
}

/** What the setup's permissions page shows of Screen Recording. macOS cannot tell a refusal from a question nobody
 *  answered, so `asked` is this installation's own mark, the same one the notice leaves. */
export type ScreenPermission = 'allowed' | 'none' | 'asked' | 'blocked'

export interface ScreenPermissionDeps {
  platform: NodeJS.Platform
  status: () => string | Promise<string>
  /** Makes one small request so macOS asks its own question, or lists the app. */
  prompt: () => Promise<void>
  open: (url: string) => Promise<void> | void
  asked: () => Promise<boolean>
  noteAsked: () => Promise<void>
}

export function realScreenDeps(): ScreenPermissionDeps {
  return {
    platform: process.platform,
    status: () => systemPreferences.getMediaAccessStatus('screen'),
    prompt: async () => { await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }) },
    open: (url) => shell.openExternal(url),
    asked: () => wasSaid('screen'),
    noteAsked: () => noteSaid('screen'),
  }
}

/** Snap's reading of Screen Recording. macOS cannot tell a refusal from a question nobody answered, so until the words
 *  before it were said here (at a Snap, or by the permissions page's Allow) it reads as not asked. */
export function snapScreenDeps(win: BrowserWindow | null): MacPermissionDeps {
  const real = realScreenDeps()
  return {
    platform: real.platform,
    status: async () => {
      const now = await real.status()
      if (now !== 'denied' && now !== 'not-determined') return now
      if (await noticeDue('screen')) return 'not-determined'
      // Asked, and macOS has not decided: the capture itself may bring its question.
      return now === 'not-determined' ? 'unknown' : now
    },
    tell: (message, title) => sayOnce('screen', win, title, message),
    ...macDialogs(win),
    prompt: real.prompt,
  }
}

export async function screenPermission(deps: ScreenPermissionDeps): Promise<ScreenPermission> {
  if (deps.platform !== 'darwin') return 'allowed'
  let status = 'unknown'
  try { status = await deps.status() } catch (err) { logWarn(`[mac-permission] screen: the permission could not be read (${errorName(err)})`) }
  if (status === 'granted') return 'allowed'
  if (status === 'restricted') return 'blocked'
  return (await deps.asked()) ? 'asked' : 'none'
}

/** The page's Allow: macOS is asked once, and the mark is kept before it is, so a start that follows knows. */
export async function askScreenPermission(deps: ScreenPermissionDeps): Promise<ScreenPermission> {
  const now = await screenPermission(deps)
  if (now !== 'none') return now
  await deps.noteAsked()
  try { await deps.prompt() } catch (err) { logWarn(`[mac-permission] screen: the request could not be made (${errorName(err)})`) }
  return screenPermission(deps)
}

export async function openScreenSettings(deps: ScreenPermissionDeps): Promise<void> {
  if (deps.platform !== 'darwin') return
  await deps.open(SCREEN_RECORDING_SETTINGS_URL)
}

export function forgetMacNoticesForTest(): void {
  saidNow.clear()
  refusedFolderShown = false
  showing.clear()
}
