/**
 * sign-in-link.ts - a sign-in tab's sign-in address opens in the ACCOUNT'S
 * own browser window (plan 2.1.3-beta.32, lane L9.3).
 *
 * WHY. A sign-in tab runs the CLI's own sign-in for one account on a machine
 * (remote-helper/index.ts signInPty), and the CLI prints an address on
 * claude.ai to finish it in a browser, with the account's e-mail as its
 * `login_hint`. claude.ai ignores that hint while the browser holds a session
 * for another account, so in the system browser a sign-in for account B
 * silently became account A (the owner's report on beta.31).
 *
 * WHAT. The address opens in a window on the account's own partition
 * (`persist:claude-web-<profileId>`, webPartitionForProfile): the same jar
 * its claude.ai web sign-in, its artifacts window and its pane view use, and
 * no other account's. claude.ai there is signed in as that account, or asks
 * for a sign-in that no other account's session can take over. The CLI's
 * code-paste step works as in any browser: the page that shows the code is
 * https, and the user copies it into the tab. Only that address takes this
 * window: any other link, an SSO account's address (an embedded window cannot
 * finish a managed workstation's SSO: signInLinkFitsAccountWindow), and an
 * address the window cannot take now (an account this computer does not
 * hold, a session being cleared), and a link of an account the provider
 * registry holds, goes to a PRIVATE window of the default browser
 * (private-window.ts; the owner's sign-in direction of 12 Dec 2026), or to
 * the normal browser with one short reason where no private window can open.
 *
 * SECURITY NOTES (this window rides a credential partition):
 *   - Only an address on claude.ai (https, its default port) whose path is
 *     the sign-in's own (`/oauth/authorize`) is ever loaded here: a remote
 *     machine's output chooses the address, so nothing else of it reaches the
 *     account's partition (isClaudeSignInHref).
 *   - The window is sandboxed, context-isolated, no preload, no node, no
 *     webview; every permission is denied but one, a clipboard WRITE from an
 *     https page on Anthropic's own sites, for the code page's Copy button
 *     (signInWindowMayUse, granted to this window's webContents only through
 *     the partition's one handler: partition-permissions.ts); downloads are
 *     blocked on the partition; a page cannot hold the window open (its
 *     beforeunload).
 *   - It is an auth flow, as the in-app sign-in window is: a top-level https
 *     navigation is allowed (claude.ai may hop to an identity provider and
 *     back, and the code page is on another Anthropic host); anything else is
 *     blocked. Popups are denied.
 *   - It is destroyed when the account's web session is cleared (sign-out, an
 *     account deleted, the start sweep: claude-web-wiring.ts), and is never
 *     opened while that clear runs. It is destroyed too when the sign-in it
 *     served ends signed in (remote-sign-in-done.ts), and it is the app
 *     window's child, so it never outlives the app's window.
 *   - Logs name the account id and the host only: the address's query holds
 *     one-time values and the account's e-mail.
 *   - Nothing here reads a cookie or a token, and nothing crosses to the
 *     renderer but `{ ok, via }` or a refusal.
 *
 * No default export (project convention).
 */

import { BrowserWindow, shell } from 'electron'
import { logError, logInfo } from '../debug-logger'
import { webPartitionForProfile, type CliAuthMethod } from '../../shared/account-web-session'
import { safeExternalHttpsHref } from '../../shared/safe-url'
import { blockPartitionDownloads, diagHost, toChromeUserAgent } from './in-app-sign-in'
import { allowPartitionPermissions, denyPartitionPermissions } from './partition-permissions'
import { isClaudeWebClearing, WEB_SESSION_CLEARING_REASON } from './sign-in'
import { openPrivateWindow, PRIVATE_WINDOW_REASONS } from './private-window'
import { keptPartition, keyDoorOpen, openKeyStore } from '../browser-store/door'
import { keepInPlace, signInOverTheApp } from './window-place'

/** The hosts the CLI's sign-in address is on (fact F11: `claude.ai`). */
const SIGN_IN_HOSTS = new Set(['claude.ai', 'www.claude.ai'])
/** The sign-in address's path (F11, and the owner's report on #550). */
export const CLAUDE_SIGN_IN_PATH = '/oauth/authorize'

/**
 * PURE: is this the CLI's sign-in address on claude.ai? https, claude.ai (or
 * www.claude.ai, a trailing dot allowed), its default port, no user or
 * password part, and the path `/oauth/authorize` (a trailing slash allowed).
 */
export function isClaudeSignInHref(href: string): boolean {
  let u: URL
  try { u = new URL(href) } catch { return false }
  if (u.protocol !== 'https:' || u.port !== '' || u.username !== '' || u.password !== '') return false
  if (!SIGN_IN_HOSTS.has(u.hostname.toLowerCase().replace(/\.$/, ''))) return false
  return u.pathname.replace(/\/$/, '') === CLAUDE_SIGN_IN_PATH
}

/** PURE: may the window follow this top-level navigation? https only (the in-app sign-in window's rule). */
export function signInLinkNavAllowed(url: string): boolean {
  try { return new URL(url).protocol === 'https:' } catch { return false }
}

/** The sites the sign-in's own pages are on: claude.ai (the address), and
 *  the code page's host (platform.claude.com; console.anthropic.com before). */
const ANTHROPIC_SITES = ['claude.ai', 'claude.com', 'anthropic.com']

/**
 * PURE: the one permission the sign-in window is granted. The CLI's code page
 * shows the code with a Copy button (navigator.clipboard.writeText, the
 * `clipboard-sanitized-write` permission), and the code is what the user
 * pastes into the sign-in tab. Only that permission, only from an https page
 * on one of Anthropic's own sites at its default port: an identity provider's
 * page, or anything else the window was sent to, is granted nothing. Reading
 * the clipboard is never granted.
 */
export function signInWindowMayUse(permission: string, url: string): boolean {
  if (permission !== 'clipboard-sanitized-write') return false
  let u: URL
  try { u = new URL(url) } catch { return false }
  if (u.protocol !== 'https:' || u.port !== '' || u.username !== '' || u.password !== '') return false
  const host = u.hostname.toLowerCase().replace(/\.$/, '')
  return ANTHROPIC_SITES.some((site) => host === site || host.endsWith(`.${site}`))
}

/** An Electron load error's code (`ERR_ABORTED -3`), never its message (it carries the address). */
function loadErrorCode(err: unknown): string {
  const code = (err as { code?: unknown })?.code
  const errno = (err as { errno?: unknown })?.errno
  const c = typeof code === 'string' && /^[A-Z0-9_]{1,40}$/.test(code) ? code : 'error'
  return typeof errno === 'number' && Number.isInteger(errno) ? `${c} ${errno}` : c
}

/** One window per account: two accounts never share one. */
const windows = new Map<string, BrowserWindow>()

function load(win: BrowserWindow, profileId: string, href: string): void {
  const failed = (err: unknown): void => {
    logError(`[account-web] the sign-in window of ${profileId} could not load ${diagHost(href)} (${loadErrorCode(err)})`)
  }
  try {
    void Promise.resolve(win.loadURL(href)).catch(failed)
  } catch (err) {
    failed(err)
  }
}

/**
 * Open (or reuse) the account's sign-in window on `href`, which the caller
 * has checked with isClaudeSignInHref. Refused for an id that names no
 * partition, and while the account's web session is being cleared.
 * `parent`: the app's window. The sign-in window is its child, as the
 * artifacts window is, so it goes when the app's window goes and never keeps
 * the app running after it (window-close-coordinator.ts waits for
 * window-all-closed on Windows).
 */
export function openSignInLinkWindow(profileId: string, href: string, parent?: BrowserWindow): { ok: true } | { ok: false; error: string } {
  let partition: string
  try {
    partition = webPartitionForProfile(profileId)
  } catch (err) {
    return { ok: false, error: (err as Error)?.message ?? 'invalid account' }
  }
  if (isClaudeWebClearing(profileId)) return { ok: false, error: WEB_SESSION_CLEARING_REASON }

  const existing = windows.get(profileId)
  if (existing && !existing.isDestroyed()) {
    load(existing, profileId, href)
    try { existing.show(); existing.focus() } catch { /* shown or not, it loads */ }
    logInfo(`[account-web] the sign-in address of ${profileId} opened in its own window again`)
    return { ok: true }
  }

  let win: BrowserWindow
  const at = signInOverTheApp(1000, 820)
  try {
    win = new BrowserWindow({
      ...at,
      title: 'Sign in',
      autoHideMenuBar: true,
      ...(parent && !parent.isDestroyed() ? { parent } : {}),
      webPreferences: {
        ...keptPartition(partition),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
      },
    })
  } catch (err) {
    return { ok: false, error: (err as Error)?.message ?? 'the window did not open' }
  }
  windows.set(profileId, win)
  // The code page's Copy button: this window, and only it, may write the
  // clipboard from Anthropic's own https pages (signInWindowMayUse). Granted
  // by its webContents' id, through the partition's one handler, so no other
  // surface opening on the account later takes it away; gone with the window.
  const wcId = (win.webContents as { id?: unknown }).id
  const forgetGrant = typeof wcId === 'number' ? allowPartitionPermissions(wcId, signInWindowMayUse) : () => {}
  win.on('closed', () => {
    forgetGrant()
    if (windows.get(profileId) === win) windows.delete(profileId)
  })
  try {
    keepInPlace(win, at)
    const ses = win.webContents.session
    // claude.ai flags Electron's own user agent; the in-app sign-in window
    // shows it a plain Chrome one, and so does this one.
    try { ses.setUserAgent(toChromeUserAgent(ses.getUserAgent())) } catch { /* non-fatal */ }
    // Every window on an account's partition goes through the one permission
    // handler, which denies every request but the clipboard write each of three
    // surfaces holds a grant for by its own id: this window (its code page's
    // Copy), the artifacts window and the claude.ai pane view (a claude.ai
    // page's Copy; partition-permissions.ts). The sign-in windows are granted
    // nothing. Downloads are blocked.
    denyPartitionPermissions(ses)
    blockPartitionDownloads(ses, 'account-web')
    win.webContents.on('will-prevent-unload', (e: { preventDefault: () => void }) => { e.preventDefault() })
    const guard = (e: { preventDefault: () => void }, url: string): void => {
      if (!signInLinkNavAllowed(url)) e.preventDefault()
    }
    win.webContents.on('will-navigate', guard)
    win.webContents.on('will-redirect', guard)
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  } catch (err) {
    // A window whose hardening did not all go on is not left on the partition.
    closeSignInLinkWindow(profileId)
    return { ok: false, error: (err as Error)?.message ?? 'the window did not open' }
  }
  load(win, profileId, href)
  logInfo(`[account-web] the sign-in address of ${profileId} opened in its own window (${diagHost(href)})`)
  return { ok: true }
}

/** Where a sign-in link went: the account's own window, a private window of
 *  the default browser, or the normal browser (with the one short reason a
 *  private window was not used). */
export type SignInLinkResult =
  | { ok: true; via: 'account' | 'private' }
  | { ok: true; via: 'system'; reason: string }
  | { ok: false; error: string }

/** How a sign-in link may open (the handler of ACCOUNT_WEB_OPEN_SIGN_IN_LINK decides it). */
export interface SignInLinkOptions {
  /** The account is one this computer holds: only then is its partition touched. */
  known: boolean
  /** The app's window, the account window's parent (openSignInLinkWindow). */
  parent?: BrowserWindow
  /** The account's sign-in method (session-store getAuthMethod; absent: the
   *  default, a Claude subscription). See signInLinkFitsAccountWindow. */
  method?: CliAuthMethod
  /** Whose link it is: a Claude account profile's sign-in tab on another
   *  machine (the default); an account the provider registry holds, which has
   *  no window of its own here; or a sign-in tab on this computer, whose
   *  links never take the account's window (its CLI may send the sign-in back
   *  to this computer over http, which that window refuses). The last two go
   *  to a private window or the normal browser. */
  kind?: 'profile' | 'registry' | 'local'
}

/**
 * PURE: may the sign-in address of an account that signs in with `method`
 * open in the account's own window? Not for SSO: an embedded window loads no
 * browser extension and has no OS identity, so a managed workstation's SSO
 * login cannot finish there (browser-launch.ts, #209/#216), which is why the
 * app's own claude.ai sign-in sends an SSO account to the user's browser
 * (sign-in.ts, its ROUTE). Its address opens in the system browser, as it did
 * before L9.3.
 */
export function signInLinkFitsAccountWindow(method: CliAuthMethod | undefined): boolean {
  return method !== 'sso'
}

/**
 * A sign-in link the app opens (ACCOUNT_WEB_OPEN_SIGN_IN_LINK). https only.
 * In this order:
 *   1. the CLI's sign-in address of a Claude account this computer holds
 *     (`known`) that does not sign in with SSO, from a sign-in tab on another
 *     machine (kind `profile`, the default), opens in that account's own
 *     window (its partition, never another account's);
 *   2. anything else (any other link, an SSO account's address, an address
 *     that window cannot take now, a registry account's link, any link of a
 *     sign-in tab on this computer) opens in a private window of the default
 *     browser (private-window.ts), so the browser's session for another
 *     account does not take the sign-in;
 *   3. where no private window can open, the normal browser, and the answer
 *     carries the one short reason.
 * The link is never logged: its query holds one-time values.
 */
export async function openSignInLink(accountId: string, url: unknown, opts: SignInLinkOptions): Promise<SignInLinkResult> {
  const href = safeExternalHttpsHref(url)
  if (!href) return { ok: false, error: 'not an https address' }
  if ((opts.kind ?? 'profile') === 'profile' && opts.known && isClaudeSignInHref(href)) {
    if (!signInLinkFitsAccountWindow(opts.method)) {
      logInfo(`[account-web] the sign-in address of ${accountId} goes to a private window: its account signs in with SSO`)
    } else {
      // The account's own window opens its kept store; closed, the link goes on to a private window.
      let partition = ''
      try { partition = webPartitionForProfile(accountId) } catch { /* the window says why */ }
      if (!keyDoorOpen(partition)) await openKeyStore(partition || undefined)
      const r = openSignInLinkWindow(accountId, href, opts.parent)
      if (r.ok) return { ok: true, via: 'account' }
      logInfo(`[account-web] the sign-in address of ${accountId} goes to a private window: its own window did not open (${r.error})`)
    }
  }
  let reason: string
  try {
    const p = await openPrivateWindow(href)
    if (p.ok) return { ok: true, via: 'private' }
    reason = p.reason
  } catch {
    reason = PRIVATE_WINDOW_REASONS.notStarted
  }
  logInfo(`[account-web] a sign-in link of ${accountId} went to the normal browser (${reason})`)
  void Promise.resolve(shell.openExternal(href)).catch((err) => {
    logError(`[account-web] the system browser did not take ${diagHost(href)} (${loadErrorCode(err)})`)
  })
  return { ok: true, via: 'system', reason }
}

/**
 * Destroy the account's sign-in window: its web session is being cleared
 * (claude-web-wiring.ts), or its sign-in on another machine ended signed in
 * or had its tab closed (remote-sign-in-done.ts), so it has nothing left to
 * show. destroy(), not close(): a page cannot veto it. Idempotent.
 */
export function closeSignInLinkWindow(profileId: string): void {
  const w = windows.get(profileId)
  windows.delete(profileId)
  try {
    if (w && !w.isDestroyed()) w.destroy()
  } catch { /* already gone */ }
}

/** Tests only: forget every window. */
export function _resetSignInLinkWindowsForTest(): void {
  windows.clear()
}
