/**
 * account-web-handlers.ts — IPC seam for the per-account claude.ai web session (#216).
 *
 * Result envelopes rather than thrown rejections, for the same reason as the
 * desktop-import seam: the renderer shows these errors verbatim, and a rejected
 * `invoke` arrives as an opaque "Error invoking remote method".
 *
 * Every profileId is zod-validated HERE against the same shape the partition
 * builder enforces, so a malformed one is refused at the boundary rather than
 * deep inside a path or partition name.
 *
 * No default export (project convention).
 */

import { ipcMain } from 'electron'
import type { BrowserWindow } from 'electron'
import { z } from 'zod'
import { IPC } from '../../shared/ipc-channels'
import { PROFILE_ID_RE, isWebSessionAccountId, webPartitionForProfile } from '../../shared/account-web-session'
import { logError, logWarn } from '../debug-logger'
import { appWindowSender } from './trusted-sender'
import { getDataDirectory } from '../data-paths'
import { cancelSignIn, clearWebSession, detectAuthBrowsers, discardSignInRun, getSignInState, runSignIn } from '../account-web/sign-in'
import {
  claudeWebStoreIsNewer,
  getAuthBrowser,
  getAuthMethod,
  getWebSignInMode,
  removeWebSession,
  saveWebSession,
  setAuthBrowser,
  setAuthMethod,
  setWebSignInMode,
  viewFor,
  NEWER_WEB_STORE_REASON,
} from '../account-web/session-store'
import { flushPartitionCookies } from '../account-web/flush-cookies'
import { refreshClaudeWebExpiry } from '../account-web/web-session-expiry'
import { readClaudeCliAuth, claudeAuthCommand } from '../account-web/claude-cli-auth'
import type { ClaudeCliAuthStatus } from '../account-web/claude-cli-auth'
import { providerProbeRefusal } from '../provider-launch-gate'
import { closeArtifacts, openArtifacts } from '../account-web/artifacts'
import { openSignInLink } from '../account-web/sign-in-link'
import { setWindowsOver } from '../account-web/window-place'
import { noteWebSignedIn } from '../account-web/signed-in'
import { keyStoreThenAccount } from '../account-web/key-store-wait'
import { listProfiles } from '../account-profiles'
import {
  captureAccountPane,
  closeAccountPane,
  closeAccountPanesForProfile,
  getAccountPaneState,
  openAccountPane,
  reloadAccountPane,
  setAccountPaneBounds,
  setAccountPaneVisible,
} from '../account-web/account-pane'
import { closeWebview } from '../webview-manager'

type Err = { ok: false; error: string }

function fail(scope: string, err: unknown): Err {
  const error = (err as Error)?.message ?? String(err)
  logError(`[account-web] ${scope}: ${error}`)
  return { ok: false, error }
}

const profileIdSchema = z.string().regex(PROFILE_ID_RE)

/** True when the id names a real account. Shape-validation is not enough for
 *  the handlers that MATERIALISE a partition or persist a settings row (#439
 *  adversarial): a shape-valid but unknown id would mint an unbounded, never-
 *  GC'd `persist:claude-web-*` partition (or an unbounded settings row) that no
 *  UI can see or clear. */
function isKnownProfile(profileId: string): boolean {
  try {
    return listProfiles().some((p) => p.id === profileId)
  } catch {
    return false
  }
}

/** What a handler answers for an account that is not listed now, else null. */
function goneAccountRefusal(profileId: string): string | null {
  return isKnownProfile(profileId) ? null : 'unknown account'
}

/** What a request from anywhere but the app window is answered. */
const NOT_APP_WINDOW: Err = { ok: false, error: 'refused: not the app window' }

export function registerAccountWebHandlers(getWindow: () => BrowserWindow | null): void {
  // Every handler here answers only the app's own window, its main frame
  // (trusted-sender.ts), checked first; a refusal is answered, logged once
  // without the request, and does nothing else.
  const trusted = appWindowSender(getWindow)
  // The windows these handlers open stand over the app's own.
  setWindowsOver(getWindow)
  const refused = (scope: string): Err => {
    logWarn(`[account-web] ${scope} refused: not the app window`)
    return NOT_APP_WINDOW
  }

  /** Both halves of an account's auth in one payload — the UI shows them together. */
  // Web-session status on its own.
  //
  // ACCOUNT_WEB_STATUS awaits readClaudeCliAuth() -- a `claude auth status`
  // subprocess that can take seconds -- before it returns anything, including
  // the web view, which is a synchronous local JSON read. Anything that only
  // needs "does this account have a claude.ai session" was therefore paying for
  // the CLI probe: the sidebar context menu renders "Open artifacts" disabled
  // until the answer arrives, so on an account whose status was not already
  // cached the item was dead at the moment the user clicked it, with no window
  // and no log line. Split so the cheap question gets a cheap answer.
  //
  // Both status reads first bring the saved expiry up to the partition's live
  // session cookie (web-session-expiry.ts: metadata only, bounded, never
  // throws): the record is written once at sign-in and claude.ai renews the
  // cookie, so the saved date alone read "expired" over a working session.
  // Only a record that reads expired waits for that check (a partition cookie
  // read, up to LIVE_EXPIRY_READ_BOUND_MS); any other answers from the local
  // JSON read alone, and its check runs on behind the answer.
  //
  // The reply also carries the account's saved sign-in settings (the CLI's
  // sign-in flow, the SSO browser, and the web sign-in mode it chose before
  // that choice was one for every account), so the Accounts page names them
  // on an account's line without running `claude auth status` to learn a
  // setting. Each is a read of the same local
  // JSON.
  ipcMain.handle(IPC.ACCOUNT_WEB_WEB_STATUS, async (e, profileId: unknown) => {
    if (!trusted(e)) return refused('webStatus')
    try {
      const id = profileIdSchema.parse(profileId)
      await refreshClaudeWebExpiry(id)
      return { ok: true, web: viewFor(id), authMethod: getAuthMethod(id), authBrowser: getAuthBrowser(id), webSignInMode: getWebSignInMode(id) }
    } catch (err) {
      return fail('webStatus', err)
    }
  })

  ipcMain.handle(IPC.ACCOUNT_WEB_STATUS, async (e, profileId: unknown) => {
    if (!trusted(e)) return refused('status')
    try {
      const id = profileIdSchema.parse(profileId)
      // Started first and awaited after the CLI probe, so any wait on it (a
      // record that reads expired) overlaps the probe when the probe runs.
      const expiry = refreshClaudeWebExpiry(id)
      // WP2: `claude auth status` runs the Claude CLI (and can rotate the
      // account's refresh token), so it does not run while Claude Code is
      // switched off: the answer says why instead, and the panel shows it.
      const off = providerProbeRefusal('claude')
      const cli: ClaudeCliAuthStatus = off ? { authenticated: false, notChecked: off.message } : await readClaudeCliAuth(id)
      const authMethod = getAuthMethod(id)
      await expiry
      return {
        ok: true,
        web: viewFor(id),
        cli,
        authMethod,
        authBrowser: getAuthBrowser(id),
        webSignInMode: getWebSignInMode(id),
        // Which drivable browsers are actually installed (#439): the Settings
        // picker renders only when there is a genuine choice.
        detectedBrowsers: detectAuthBrowsers(),
        // Built from the account's OWN setting and its reported address, so the
        // command shown is the one that will actually work for this account.
        authCommand: claudeAuthCommand(authMethod, cli.email),
      }
    } catch (err) {
      return fail('status', err)
    }
  })

  ipcMain.handle(IPC.ACCOUNT_WEB_SIGN_IN, async (e, profileId: unknown) => {
    if (!trusted(e)) return refused('signIn')
    try {
      const id = profileIdSchema.parse(profileId)
      // A record store written by a newer build cannot take this sign-in's
      // record: refused up front, with the reason, before any window opens.
      if (claudeWebStoreIsNewer()) return { ok: false, error: NEWER_WEB_STORE_REASON }
      // No window opens on the account's store until the key store has answered, and the account is still there.
      const refusal = await keyStoreThenAccount(webPartitionForProfile(id), () => goneAccountRefusal(id))
      if (refusal !== null) return { ok: false, error: refusal }
      const state = await runSignIn({
        profileId: id,
        dataDir: getDataDirectory(),
        // The ACCOUNT's method + browser, read here rather than inside the
        // sign-in: the store is the one authority on what this account chose.
        // `method` routes the flow — 'sso' uses the system browser, everything
        // else signs in in-app (no debug port; see sign-in.ts).
        method: getAuthMethod(id),
        browser: getAuthBrowser(id),
      })
      if (state.phase === 'done' && state.session && !saveWebSession(state.session)) {
        // A finished sign-in is kept only with its record: one whose record
        // cannot be written is cleared, and the run reads failed.
        const error = 'The sign-in finished, but it could not be recorded, so it was cleared. Try again.'
        discardSignInRun(id, error)
        try { await clearWebSession(id) } catch (err) { logError(`[account-web] could not clear an unrecorded sign-in for ${id}: ${(err as Error)?.message ?? err}`) }
        return { ok: true, state: { phase: 'failed', profileId: id, error } }
      }
      if (state.phase === 'done' && state.session) {
        flushPartitionCookies(webPartitionForProfile(id), id)
        noteWebSignedIn({ profileId: id }, state.session.accountEmail)
      }
      return { ok: true, state }
    } catch (err) {
      return fail('signIn', err)
    }
  })

  /** Polled by the UI while a sign-in is in flight — it is a human-paced flow. */
  ipcMain.handle(IPC.ACCOUNT_WEB_SIGN_IN_STATE, async (e) => {
    if (!trusted(e)) return refused('signInState')
    try {
      return { ok: true, state: getSignInState() }
    } catch (err) {
      return fail('signInState', err)
    }
  })

  ipcMain.handle(IPC.ACCOUNT_WEB_CANCEL, async (e, profileId: unknown) => {
    if (!trusted(e)) return refused('cancel')
    try {
      // SCOPED, AND THE ID IS REQUIRED HERE. The cancel flag is module-global,
      // so an unscoped cancel from one account's row aborted whichever sign-in
      // happened to be running. Leaving `undefined` acceptable at the boundary
      // would have left that exact cross-account cancel reachable from the
      // renderer — the only place it was ever reachable from. Main-process
      // callers that genuinely want "cancel whatever is running" (shutdown) call
      // cancelSignIn() directly and do not come through here.
      cancelSignIn(profileIdSchema.parse(profileId))
      return { ok: true }
    } catch (err) {
      return fail('cancel', err)
    }
  })

  ipcMain.handle(IPC.ACCOUNT_WEB_SIGN_OUT, async (e, profileId: unknown) => {
    if (!trusted(e)) return refused('signOut')
    try {
      const id = profileIdSchema.parse(profileId)
      // Close the window FIRST: it is holding the session being revoked, and if
      // clearWebSession rejects, an open window on that account is the worst
      // outcome. Then drop the cookies, then the record — a crash between the
      // last two leaves no usable session with a record claiming otherwise.
      // The pane's account surfaces hold the same session — same rule (#439).
      closeArtifacts(id)
      closeAccountPanesForProfile(id)
      await clearWebSession(id)
      removeWebSession(id)
      return { ok: true }
    } catch (err) {
      return fail('signOut', err)
    }
  })

  ipcMain.handle(IPC.ACCOUNT_WEB_SET_AUTH_METHOD, async (e, args: unknown) => {
    if (!trusted(e)) return refused('setAuthMethod')
    try {
      // The method is validated against the CLI's actual choices, not accepted
      // as a string: it becomes a `--flag` on a command shown to a human.
      const { profileId, method } = z
        .object({ profileId: profileIdSchema, method: z.enum(['claudeai', 'sso', 'console']) })
        .parse(args)
      if (!isKnownProfile(profileId)) return { ok: false, error: 'unknown account' }
      setAuthMethod(profileId, method)
      return { ok: true }
    } catch (err) {
      return fail('setAuthMethod', err)
    }
  })

  ipcMain.handle(IPC.ACCOUNT_WEB_SET_AUTH_BROWSER, async (e, args: unknown) => {
    if (!trusted(e)) return refused('setAuthBrowser')
    try {
      // Enumerated, not accepted as a string: this value picks which executable
      // the sign-in spawns, so the boundary refuses anything else outright rather
      // than letting it reach the launcher.
      const { profileId, browser } = z
        .object({ profileId: profileIdSchema, browser: z.enum(['chrome', 'edge']) })
        .parse(args)
      if (!isKnownProfile(profileId)) return { ok: false, error: 'unknown account' }
      setAuthBrowser(profileId, browser)
      return { ok: true }
    } catch (err) {
      return fail('setAuthBrowser', err)
    }
  })

  ipcMain.handle(IPC.ACCOUNT_WEB_OPEN_ARTIFACTS, async (e, profileId: unknown) => {
    if (!trusted(e)) return refused('openArtifacts')
    try {
      const id = profileIdSchema.parse(profileId)
      const refusal = await keyStoreThenAccount(webPartitionForProfile(id), () => goneAccountRefusal(id))
      if (refusal !== null) return { ok: false, error: refusal }
      // Parented on the app window itself, never on the window a request came from.
      const res = openArtifacts(id, getWindow() ?? undefined)
      return res.ok ? { ok: true } : { ok: false, error: res.error ?? 'could not open artifacts' }
    } catch (err) {
      return fail('openArtifacts', err)
    }
  })

  // Plan 2.1.3-beta.32, L9.3: a link a sign-in tab's terminal shows. The
  // CLI's sign-in address opens in the account's own window (its partition,
  // never another account's). The account must be one this computer holds
  // before a partition is touched (an unknown id would mint a partition
  // nothing owns). The address is never logged: its query carries one-time
  // values and the e-mail. The account's window is the app window's child, as
  // the artifacts window is. The account's own sign-in method goes with it
  // (the store is the one authority on it): an SSO account's address does
  // not take that window.
  //
  // The sign-in guard (owner, 12 Dec 2026): every other sign-in link the app
  // opens comes here too, and opens in a private window of the default
  // browser, else the normal browser with one short reason
  // (sign-in-link.ts openSignInLink). The request names a Claude account
  // profile (`profileId`: a sign-in tab on another machine; with `local`, a
  // sign-in tab on this computer) or an account the provider registry holds
  // (`accountId`: its sign-in tab on another machine, or its device sign-in
  // on this computer), never both and nothing else. A registry account and a
  // sign-in tab on this computer never touch a Claude partition: their links
  // go to a private window. Same trust check as every handler here.
  const signInLinkUrl = z.string().min(1).max(8192)
  const signInLinkRequest = z.union([
    z.object({ profileId: profileIdSchema, url: signInLinkUrl }).strict(),
    z.object({ profileId: profileIdSchema, url: signInLinkUrl, local: z.literal(true) }).strict(),
    z.object({ accountId: z.string().max(80).refine((v) => isWebSessionAccountId(v)), url: signInLinkUrl }).strict(),
  ])
  ipcMain.handle(IPC.ACCOUNT_WEB_OPEN_SIGN_IN_LINK, async (e, args: unknown) => {
    if (!trusted(e)) return refused('openSignInLink')
    let req: z.infer<typeof signInLinkRequest>
    try {
      req = signInLinkRequest.parse(args)
    } catch {
      // Not the error's text: a parse error can quote the request.
      logError('[account-web] openSignInLink: refused a request that did not parse')
      return { ok: false, error: 'invalid request' }
    }
    try {
      if ('accountId' in req) return await openSignInLink(req.accountId, req.url, { known: false, kind: 'registry' })
      if ('local' in req) return await openSignInLink(req.profileId, req.url, { known: false, kind: 'local' })
      const known = isKnownProfile(req.profileId)
      return await openSignInLink(req.profileId, req.url, { known, parent: getWindow() ?? undefined, ...(known ? { method: getAuthMethod(req.profileId) } : {}) })
    } catch {
      logError('[account-web] openSignInLink: the link did not open')
      return { ok: false, error: 'the link did not open' }
    }
  })

  ipcMain.handle(IPC.ACCOUNT_WEB_SET_SIGN_IN_MODE, async (e, args: unknown) => {
    if (!trusted(e)) return refused('setSignInMode')
    try {
      // Enumerated at the boundary like the sibling settings: this value routes
      // a credential flow, so it does not get to be arbitrary.
      const { profileId, mode } = z
        .object({ profileId: profileIdSchema, mode: z.enum(['auto', 'internal-pane']) })
        .parse(args)
      if (!isKnownProfile(profileId)) return { ok: false, error: 'unknown account' }
      setWebSignInMode(profileId, mode)
      return { ok: true }
    } catch (err) {
      return fail('setSignInMode', err)
    }
  })

  // ---- the pane's account surface (#439/#475) --------------------------------
  // Session ids become nothing on-disk here (the PARTITION is the account's,
  // named from the validated profile id), but the same strict charset keeps the
  // registry keys and log lines clean, and profileId is re-validated inside
  // webPartitionForProfile as well — two gates for the string that names the
  // cookie-jar boundary.
  const sessionIdSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/)
  const boundsSchema = z.object({
    x: z.number().int().min(0).max(20000),
    y: z.number().int().min(0).max(20000),
    width: z.number().int().min(1).max(20000),
    height: z.number().int().min(1).max(20000),
  })

  ipcMain.handle(IPC.ACCOUNT_WEB_PANE_OPEN, async (e, args: unknown) => {
    if (!trusted(e)) return refused('paneOpen')
    try {
      const { sessionId, profileId, bounds, forSignIn } = z
        .object({ sessionId: sessionIdSchema, profileId: profileIdSchema, bounds: boundsSchema, forSignIn: z.unknown().optional() })
        .parse(args)
      // A real account only: opening the surface for an unknown id would
      // materialise a partition with no owner and no cleanup path (#439).
      if (!isKnownProfile(profileId)) return { ok: false, error: 'unknown account' }
      // Attached to the app window itself, never to the window a request came from.
      const win = getWindow()
      if (!win || win.isDestroyed()) return { ok: false, error: 'no window' }
      // MUTUAL EXCLUSION: the ordinary pane view and the account view share one
      // rectangle and must never both be attached (#439). The ordinary view is
      // an arbitrary-URL surface; it goes first.
      closeWebview(sessionId)
      return openAccountPane(win, sessionId, profileId, bounds, forSignIn === true)
    } catch (err) {
      return fail('paneOpen', err)
    }
  })

  ipcMain.handle(IPC.ACCOUNT_WEB_PANE_CLOSE, async (e, sessionId: unknown) => {
    if (!trusted(e)) return refused('paneClose')
    try {
      return { ok: true, closed: closeAccountPane(sessionIdSchema.parse(sessionId)) }
    } catch (err) {
      return fail('paneClose', err)
    }
  })

  ipcMain.handle(IPC.ACCOUNT_WEB_PANE_BOUNDS, async (e, args: unknown) => {
    if (!trusted(e)) return refused('paneBounds')
    try {
      const { sessionId, bounds } = z.object({ sessionId: sessionIdSchema, bounds: boundsSchema }).parse(args)
      setAccountPaneBounds(sessionId, bounds)
      return { ok: true }
    } catch (err) {
      return fail('paneBounds', err)
    }
  })

  ipcMain.handle(IPC.ACCOUNT_WEB_PANE_VISIBLE, async (e, args: unknown) => {
    if (!trusted(e)) return refused('paneVisible')
    try {
      const { sessionId, visible } = z.object({ sessionId: sessionIdSchema, visible: z.boolean() }).parse(args)
      setAccountPaneVisible(sessionId, visible)
      return { ok: true }
    } catch (err) {
      return fail('paneVisible', err)
    }
  })

  ipcMain.handle(IPC.ACCOUNT_WEB_PANE_RELOAD, async (e, sessionId: unknown) => {
    if (!trusted(e)) return refused('paneReload')
    try {
      reloadAccountPane(sessionIdSchema.parse(sessionId))
      return { ok: true }
    } catch (err) {
      return fail('paneReload', err)
    }
  })

  // #501: a still image of the session's own account view, for the renderer to
  // show in its place while a menu is open over the pane. The same answer
  // rule as every pane control here: the app window's main frame only.
  ipcMain.handle(IPC.ACCOUNT_WEB_PANE_CAPTURE, async (e, sessionId: unknown) => {
    if (!trusted(e)) return refused('paneCapture')
    try {
      return { ok: true, image: await captureAccountPane(sessionIdSchema.parse(sessionId)) }
    } catch (err) {
      return fail('paneCapture', err)
    }
  })

  ipcMain.handle(IPC.ACCOUNT_WEB_PANE_GET_STATE, async (e, sessionId: unknown) => {
    if (!trusted(e)) return refused('paneGetState')
    try {
      return { ok: true, state: getAccountPaneState(sessionIdSchema.parse(sessionId)) }
    } catch (err) {
      return fail('paneGetState', err)
    }
  })
}
