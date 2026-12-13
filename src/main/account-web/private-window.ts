/**
 * private-window.ts - a sign-in link opens in a PRIVATE window of the user's
 * default browser (owner, 12 Dec 2026: sign-in links open in a private
 * window, and the app checks that the signed-in identity is the intended
 * account).
 *
 * WHY. A sign-in page takes the session the browser already holds: in the
 * normal window, a sign-in meant for account B can quietly finish as account
 * A. A private window starts with no session of its own, so the sign-in asks
 * who is signing in.
 *
 * Its limits, said where they are decided: private windows of one browser
 * share one session while any of them is open, so two sign-ins at once in
 * private windows of one browser can still meet; and a policy can switch
 * private mode off, in which case the browser opens a normal window. The
 * identity check at the end of a Claude sign-in (account-auth-info.ts
 * signedInAsOther) is the guard behind both; ADR-043, Decision 4, says
 * which sign-ins that check covers.
 *
 * TWO PARTS.
 *   - Pure (privateWindowCommand, privateWindowArgs, browserFamilyOf): from
 *     the system and the default browser's handler (its program or bundle
 *     path on Windows and macOS, its desktop file's name on Linux) to the
 *     browser's own program and its private switch, or a fall-back with one
 *     short reason. Chrome, Chromium and Brave take --incognito, Edge
 *     --inprivate, Firefox -private-window. Safari has no such switch; an
 *     unknown browser, a program that is not there, and a link that is not
 *     https fall back too.
 *   - Thin (openPrivateWindow, privateWindowCommandNow): asks Electron for
 *     the default handler of https (getApplicationInfoForProtocol on Windows
 *     and macOS, getApplicationNameForProtocol on Linux), then starts the
 *     browser's own program with child_process.spawn: no shell, the switch
 *     then the link as one whole last argument, detached, nothing piped.
 *
 * SECURITY NOTES (the app starts an external program with a link):
 *   - https links only, parsed and normalised (safeExternalHttpsHref) and
 *     then held to a plain shape (no space, no quote, no control
 *     character), so the link is one argument that cannot read as a switch:
 *     it always starts `https:`.
 *   - No shell, ever: spawn with shell false, so nothing in the link is
 *     read by a command interpreter.
 *   - The program is the one the default https handler already names (the
 *     program shell.openExternal would start for the same link), checked by
 *     its file name against the family's own program name and for its
 *     presence; on Linux it comes from a fixed list of install paths
 *     (browser-paths.ts getLinuxPrivateBrowserPaths), the desktop file's
 *     name only picking the family. So nothing here can start a program
 *     the normal open would not have started.
 *   - Logs name the browser family and the outcome, never the link (a
 *     sign-in link carries one-time values and may carry an email).
 *
 * No default export (project convention).
 */

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { safeExternalHttpsHref } from '../../shared/safe-url'
import { getLinuxPrivateBrowserPaths, type PrivateWindowBrowser } from '../browser-paths'
import { logInfo, logWarn } from '../debug-logger'

/** A browser family the default handler can name. Safari has no private switch. */
export type BrowserFamily = PrivateWindowBrowser | 'safari'

/** Each family's private-window switch. */
export const PRIVATE_SWITCH: Readonly<Record<PrivateWindowBrowser, string>> = Object.freeze({
  chrome: '--incognito',
  chromium: '--incognito',
  brave: '--incognito',
  edge: '--inprivate',
  firefox: '-private-window',
})

/** The fall-back's reasons: one short line each, shown as a hover. */
export const PRIVATE_WINDOW_REASONS = Object.freeze({
  notKnown: 'default browser not known',
  notFound: 'browser program not found',
  notStarted: 'private window did not start',
  notHttps: 'not an https link',
  noSwitch: (name: string): string => `${name} has no private window switch`,
})

/** The default https handler, as Electron reports it. */
export interface DefaultBrowser {
  /** Windows and macOS: the handler's path (the program, or the .app bundle on macOS). */
  path?: string
  /** Linux: the handler's desktop file name (`firefox.desktop`). */
  desktop?: string
}

/** A private window's command: the program and its switch, or why there is none. */
export type PrivateWindowCommand =
  | { ok: true; family: PrivateWindowBrowser; program: string; flag: string }
  | { ok: false; reason: string }

/** Windows: each family's program file name. */
const WINDOWS_EXE: Readonly<Record<string, PrivateWindowBrowser>> = Object.freeze({
  'chrome.exe': 'chrome',
  'msedge.exe': 'edge',
  'brave.exe': 'brave',
  'firefox.exe': 'firefox',
})

/** macOS: each family's bundle name (without .app) and its program inside Contents/MacOS. */
const MAC_BUNDLES: ReadonlyArray<{ bundle: string; family: BrowserFamily; exe: string }> = Object.freeze([
  { bundle: 'Google Chrome', family: 'chrome', exe: 'Google Chrome' },
  { bundle: 'Chromium', family: 'chromium', exe: 'Chromium' },
  { bundle: 'Microsoft Edge', family: 'edge', exe: 'Microsoft Edge' },
  { bundle: 'Brave Browser', family: 'brave', exe: 'Brave Browser' },
  { bundle: 'Firefox', family: 'firefox', exe: 'firefox' },
  { bundle: 'Safari', family: 'safari', exe: 'Safari' },
])

/** Linux: the desktop file names (without .desktop) of each family, deb, rpm, snap and flatpak alike. */
const LINUX_DESKTOP: ReadonlyArray<[RegExp, PrivateWindowBrowser]> = Object.freeze([
  [/^(google-chrome(-stable)?|com\.google\.chrome)$/, 'chrome'],
  [/^(chromium(-browser)?|chromium_chromium|org\.chromium\.chromium)$/, 'chromium'],
  [/^(microsoft-edge(-stable)?|com\.microsoft\.edge)$/, 'edge'],
  [/^(brave-browser(-stable)?|brave_brave|com\.brave\.browser)$/, 'brave'],
  [/^(firefox(-esr)?|firefox_firefox|org\.mozilla\.firefox)$/, 'firefox'],
])

/** The name a fall-back's reason gives a family. */
const FAMILY_NAME: Readonly<Record<BrowserFamily, string>> = Object.freeze({
  chrome: 'Chrome', chromium: 'Chromium', edge: 'Edge', brave: 'Brave', firefox: 'Firefox', safari: 'Safari',
})

/** A path's last part on either system's separators. */
function baseName(p: string): string {
  const parts = p.split(/[\\/]/)
  return parts[parts.length - 1] ?? ''
}

/**
 * PURE: the family the default handler names, with the program to start
 * where the handler is a path (Windows, macOS), or null when it is no family
 * this knows.
 */
export function browserFamilyOf(system: NodeJS.Platform, handler: DefaultBrowser | null | undefined): { family: BrowserFamily; program?: string } | null {
  if (!handler) return null
  if (system === 'linux') {
    const name = typeof handler.desktop === 'string' ? handler.desktop.trim().toLowerCase().replace(/\.desktop$/, '') : ''
    const hit = LINUX_DESKTOP.find(([re]) => re.test(name))
    return hit ? { family: hit[1] } : null
  }
  const p = typeof handler.path === 'string' ? handler.path.trim() : ''
  if (!p) return null
  if (system === 'win32') {
    if (!path.win32.isAbsolute(p) || p.startsWith('\\\\')) return null
    const family = WINDOWS_EXE[baseName(p).toLowerCase()]
    return family ? { family, program: p } : null
  }
  if (system === 'darwin') {
    if (!p.startsWith('/')) return null
    // The bundle (`/Applications/Google Chrome.app`), or its program inside it.
    const m = /^(.*\/([^/]+)\.app)(?:\/Contents\/MacOS\/([^/]+))?\/?$/.exec(p)
    if (!m) return null
    const entry = MAC_BUNDLES.find((b) => b.bundle === m[2])
    if (!entry) return null
    if (m[3] !== undefined && m[3] !== entry.exe) return null
    return { family: entry.family, program: `${m[1]}/Contents/MacOS/${entry.exe}` }
  }
  return null
}

/**
 * PURE: the private window's program and switch for the default browser, or
 * a fall-back with its reason. `exists` says whether a program is there.
 */
export function privateWindowCommand(system: NodeJS.Platform, handler: DefaultBrowser | null | undefined, exists: (p: string) => boolean): PrivateWindowCommand {
  const known = browserFamilyOf(system, handler)
  if (!known) return { ok: false, reason: PRIVATE_WINDOW_REASONS.notKnown }
  if (known.family === 'safari') return { ok: false, reason: PRIVATE_WINDOW_REASONS.noSwitch(FAMILY_NAME.safari) }
  const family = known.family
  let program: string | undefined
  if (system === 'linux') program = getLinuxPrivateBrowserPaths(family).find((p) => safeExists(exists, p))
  else if (known.program !== undefined && safeExists(exists, known.program)) program = known.program
  if (!program) return { ok: false, reason: PRIVATE_WINDOW_REASONS.notFound }
  return { ok: true, family, program, flag: PRIVATE_SWITCH[family] }
}

function safeExists(exists: (p: string) => boolean, p: string): boolean {
  try { return exists(p) === true } catch { return false }
}

/** A link the private window takes: https, normalised, one plain argument. */
export function privateWindowHref(url: unknown): string | null {
  const href = safeExternalHttpsHref(url)
  if (!href) return null
  // Normalised already; held to a plain shape too, so it is one argument
  // whatever the system's own quoting does: no space, quote or control
  // character, and it starts `https:`, so it never reads as a switch.
  return /^https:\/\/[^\s"'`\u0000-\u001f\u007f]+$/.test(href) ? href : null
}

/** PURE: the arguments a private window starts with: the switch, then the link, whole and last. */
export function privateWindowArgs(cmd: { flag: string }, url: unknown): string[] | null {
  const href = privateWindowHref(url)
  if (!href) return null
  if (!Object.values(PRIVATE_SWITCH).includes(cmd.flag)) return null
  return [cmd.flag, href]
}

/** What the thin part asks of its surroundings (tests give their own). */
export interface PrivateWindowDeps {
  platform?: NodeJS.Platform
  exists?: (p: string) => boolean
  /** The default https handler; absent: Electron's. */
  defaultBrowser?: (system: NodeJS.Platform) => Promise<DefaultBrowser | null>
  spawn?: typeof spawn
}

/** Electron's answer for the default https handler, or null when it has none. */
async function electronDefaultBrowser(system: NodeJS.Platform): Promise<DefaultBrowser | null> {
  try {
    if (system === 'linux') {
      const desktop = app.getApplicationNameForProtocol('https://')
      return typeof desktop === 'string' && desktop ? { desktop } : null
    }
    if (system === 'win32' || system === 'darwin') {
      const info = await app.getApplicationInfoForProtocol('https://')
      return info && typeof info.path === 'string' && info.path ? { path: info.path } : null
    }
  } catch { /* no handler, or none this system can name */ }
  return null
}

/** The private window's command for the default browser now (the thin lookup). */
export async function privateWindowCommandNow(deps: PrivateWindowDeps = {}): Promise<PrivateWindowCommand> {
  const system = deps.platform ?? process.platform
  let handler: DefaultBrowser | null = null
  try { handler = await (deps.defaultBrowser ?? electronDefaultBrowser)(system) } catch { handler = null }
  return privateWindowCommand(system, handler, deps.exists ?? existsSync)
}

/** How long a start may take to say it started or failed before it is taken as started. */
const START_BOUND_MS = 5_000

/**
 * Open `url` in a private window of the default browser. Answers whether it
 * started, or why not (the caller then opens the normal browser). Never
 * throws; never logs the link.
 */
export async function openPrivateWindow(url: unknown, deps: PrivateWindowDeps = {}): Promise<{ ok: true; family: PrivateWindowBrowser } | { ok: false; reason: string }> {
  if (!privateWindowHref(url)) return { ok: false, reason: PRIVATE_WINDOW_REASONS.notHttps }
  const cmd = await privateWindowCommandNow(deps)
  if (!cmd.ok) {
    logInfo(`[account-web] no private window: ${cmd.reason}`)
    return cmd
  }
  const args = privateWindowArgs(cmd, url)
  if (!args) return { ok: false, reason: PRIVATE_WINDOW_REASONS.notHttps }
  const start = deps.spawn ?? spawn
  return new Promise((resolve) => {
    let settled = false
    const done = (r: { ok: true; family: PrivateWindowBrowser } | { ok: false; reason: string }): void => {
      if (settled) return
      settled = true
      clearTimeout(bound)
      if (r.ok) logInfo(`[account-web] a sign-in link opened in a private window (${cmd.family})`)
      else logWarn(`[account-web] the private window (${cmd.family}) did not start; the normal browser opens the link`)
      resolve(r)
    }
    const bound = setTimeout(() => done({ ok: true, family: cmd.family }), START_BOUND_MS)
    try {
      const child = start(cmd.program, args, { shell: false, detached: true, stdio: 'ignore', windowsHide: false })
      child.once('error', () => done({ ok: false, reason: PRIVATE_WINDOW_REASONS.notStarted }))
      child.once('spawn', () => {
        try { child.unref() } catch { /* it runs on its own either way */ }
        done({ ok: true, family: cmd.family })
      })
    } catch {
      done({ ok: false, reason: PRIVATE_WINDOW_REASONS.notStarted })
    }
  })
}
