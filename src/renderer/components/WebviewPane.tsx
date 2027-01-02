import React, { useEffect, useRef, useState, lazy, Suspense, useCallback } from 'react'
import { useWebviewStore } from '../stores/webviewStore'
import { useBrowserStore } from '../stores/browserStore'
import { useSessionStore } from '../stores/sessionStore'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { useNativePaneCover } from '../stores/paneOcclusionStore'
import { tabToastBand, useTabToastUp } from './TabToast'
import { useProviderAccountsStore, accountDisplayName } from '../stores/providerAccountsStore'
import { claudeWebActionProfileId, codexWebActionAccountId, reportsAnotherAccount } from '../lib/claude-web-targets'
import { useCodexWebStore } from '../stores/codexWebStore'
import { useAccountAuthStore } from '../stores/accountAuthStore'
import { normaliseBrowserInput, shortUrlLabel } from '../../shared/browser-url'
import { tabOwnAddressOnAMachine } from '../utils/ownAddress'
import { TOAST_WORDS } from '../lib/tab-toast-words'
import heroUrl from '../assets/aicc-browser-http.svg'
import { WaitEdge } from './ui/Waiting'
import { askKeyStore } from '../lib/key-store'
import { CLOSED_PAGE_WORDS, type KeptPage, type KeyStoreState } from '../../shared/browser-store'

const ExcalidrawModal = lazy(() => import('./ExcalidrawModal'))

/** How long a menu waits for the pane's still image before the pane hides
 *  without one (#501): any longer and the menu sits behind the view. */
const STILL_CAPTURE_BUDGET_MS = 150
/** How long the still image stays under the returning view. Main re-attaches
 *  the view before it answers, but its first frame back can take a moment;
 *  the image underneath covers that moment instead of a blank. */
const STILL_RELEASE_DELAY_MS = 100

/**
 * Decode a still image off screen before it goes into the page (#501). A pane
 * photo is a multi-megabyte data URL on a large or hi-DPI pane, and the browser
 * decodes an image the first time it paints it: put straight into the page, the
 * decode can take longer than the round trip that detaches the native view, and
 * the placeholder shows empty for a frame or more in between. Decoded first, the
 * image paints the moment it is in the page. Resolves with the image, or null
 * when it cannot be decoded; a browser with no ahead-of-time decode is trusted
 * to have it ready.
 */
function decodeStill(src: string): Promise<string | null> {
  const probe = new Image()
  probe.src = src
  if (typeof probe.decode !== 'function') return Promise.resolve(src)
  return probe.decode().then(() => src, () => null)
}

interface Props {
  sessionId: string
  /**
   * Whether this session is currently the active session tab. When false
   * the parent's container has display:none, but the WebContentsView is
   * still attached to the BrowserWindow's contentView and would draw
   * over the active session. We toggle it via setVisible IPC instead of
   * relying on bounds=0 (which has flicker + reliability issues).
   *
   * Session-level ONLY. Whether something else is on top of the session area
   * -- a page tab such as Settings, a dialog -- comes from
   * `paneOcclusionStore`; the two are folded into `shown` below.
   */
  isActive: boolean
}

type Bounds = { x: number; y: number; width: number; height: number }

const Icon = {
  back: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 18l-6-6 6-6" /></svg>,
  forward: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9 18l6-6-6-6" /></svg>,
  reload: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></svg>,
  home: <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden><path d="M2 7l6-5 6 5M3.5 6.5V14h9V6.5" /></svg>,
  external: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>,
  lock: <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>,
  globe: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></svg>,
  star: (filled: boolean) => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden>
      <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
    </svg>
  ),
  close: <svg width="8" height="8" viewBox="0 0 8 8" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden><line x1="1" y1="1" x2="7" y2="7" /><line x1="7" y1="1" x2="1" y2="7" /></svg>,
}

const toolBtn = 'px-1.5 py-0.5 text-xs rounded focus-ring transition-colors disabled:opacity-35 disabled:cursor-default'
const toolBtnIdle = 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-raised)]'

/**
 * The session's browser pane (item 26). A pane of its own, beside the
 * partner terminal: address bar, history, a home page per session, saved
 * favourites, and a way out to the real browser. A command can still point
 * it at a page ("watch for a page", "open a page") -- a convenience, not the
 * only door in.
 *
 * The page pixels are drawn by the main process via a WebContentsView, NOT
 * inside this React tree -- we reserve the rectangle and stream its bounds
 * so the view tracks the placeholder on resize. Native views paint above
 * all HTML, which is why the favourites bar is a ROW that pushes the page
 * down rather than a menu that would drop over (and under) it.
 */
export default function WebviewPane({ sessionId, isActive }: Props) {
  const state = useWebviewStore((s) => s.bySessionId[sessionId])
  const setOpen = useWebviewStore((s) => s.setOpen)
  const navigate = useWebviewStore((s) => s.navigate)
  const setPage = useWebviewStore((s) => s.setPage)
  const setHomeUrl = useWebviewStore((s) => s.setHomeUrl)
  const clearPage = useWebviewStore((s) => s.clearPage)

  const configId = useSessionStore((s) => s.sessions.find((x) => x.id === sessionId)?.configId)
  // The account behind the pane's claude.ai surface (#475): the session's own
  // profile, else the primary — the same resolution the Artifacts tool uses.
  // Only a local, non-shell Claude session has an account to speak of: in a
  // Codex session the primary fallback offered ANOTHER account's claude.ai (the
  // #216 fallback; P3.6 V5), as the session menu's items did (P4.6, row 58).
  const paneAccountApplicable = useSessionStore((s) => {
    const sess = s.sessions.find((x) => x.id === sessionId)
    return !!sess && !sess.shellOnly && sess.sessionType === 'local' && (sess.provider ?? 'claude') === 'claude'
  })
  const sessionProfileId = useSessionStore((s) => s.sessions.find((x) => x.id === sessionId)?.profileId)
  const primaryProfileId = useAccountProfilesStore((s) => s.profiles.find((p) => p.isPrimary)?.id)
  const sessionOwnAccountId = paneAccountApplicable ? (sessionProfileId ?? primaryProfileId) : undefined
  // None while the session reports another account's email (#910): its surface
  // would be left over at once.
  const sessionOwnAccountEmail = useAccountProfilesStore((s) => s.profiles.find((x) => x.id === sessionOwnAccountId)?.accountEmail)
  const paneAccountOfAnother = useSessionStore((s) => reportsAnotherAccount(s.sessions.find((x) => x.id === sessionId), sessionOwnAccountEmail))
  const paneAccountId = paneAccountOfAnother ? undefined : sessionOwnAccountId
  const paneAccountLabel = useAccountProfilesStore((s) => {
    const p = paneAccountId ? s.profiles.find((x) => x.id === paneAccountId) : undefined
    return p?.name || p?.accountEmail || null
  })
  // WP2 PR 4, P4.6 (row 58): a local Codex session's own account gets the
  // chatgpt.com entry instead (codexWebActionAccountId: the account the
  // session runs under, never a Claude profile, never an archived account).
  const sessionProvider = useSessionStore((s) => s.sessions.find((x) => x.id === sessionId)?.provider)
  const sessionShellOnly = useSessionStore((s) => !!s.sessions.find((x) => x.id === sessionId)?.shellOnly)
  const sessionKind = useSessionStore((s) => s.sessions.find((x) => x.id === sessionId)?.sessionType)
  const sessionProviderAccountId = useSessionStore((s) => s.sessions.find((x) => x.id === sessionId)?.providerAccountId)
  const accountsSnapshot = useProviderAccountsStore((s) => s.snapshot)
  const codexPaneAccountId = codexWebActionAccountId(
    { provider: sessionProvider, shellOnly: sessionShellOnly, sessionType: sessionKind, providerAccountId: sessionProviderAccountId },
    accountsSnapshot,
  )
  const codexPaneAccount = codexPaneAccountId ? accountsSnapshot?.accounts.find((a) => a.id === codexPaneAccountId) : undefined
  const codexPaneAccountLabel = codexPaneAccount ? accountDisplayName(accountsSnapshot, codexPaneAccount) : null
  // While the account's chatgpt.com records were written by a newer version of
  // the app the entry is inert: the start page shows why instead.
  const codexPaneUnavailable = useCodexWebStore((s) => (codexPaneAccountId ? s.byAccount[codexPaneAccountId]?.unavailable ?? null : null))
  useEffect(() => {
    if (codexPaneAccountId) void useCodexWebStore.getState().refresh(codexPaneAccountId)
  }, [codexPaneAccountId])
  const openAccountPane = useWebviewStore((s) => s.openAccountPane)
  const openCodexAccountPane = useWebviewStore((s) => s.openCodexAccountPane)
  const closeAccountPaneStore = useWebviewStore((s) => s.closeAccountPane)
  const endAccountPane = useWebviewStore((s) => s.endAccountPane)
  const setAccountPaneState = useWebviewStore((s) => s.setAccountPaneState)
  // The account this session's own surface belongs to. A surface of another
  // account is left from before the session changed account (#910): it is never
  // drawn, and it ends. So is one whose account's email is not the one the
  // session reports. Not known yet: it stays.
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const claudeSurfaceId = useSessionStore((s) => claudeWebActionProfileId(s.sessions.find((x) => x.id === sessionId), primaryProfileId, profiles))
  const ownSurfaceId = state?.accountPane?.accountId !== undefined ? codexPaneAccountId : claudeSurfaceId
  const surfaceId = state?.accountPane?.accountId ?? state?.accountPane?.profileId
  const surfaceEmail = profiles.find((p) => p.id === state?.accountPane?.profileId)?.accountEmail
  const surfaceOfAnother = useSessionStore((s) => reportsAnotherAccount(s.sessions.find((x) => x.id === sessionId), surfaceEmail))
  // Where two of the app's accounts have the email a session on another machine
  // reports, the one it was started on is its own too.
  const surfaceStartedOn = useSessionStore((s) => {
    const sess = s.sessions.find((x) => x.id === sessionId)
    return !!surfaceEmail && sess?.sessionType === 'ssh' && sess.profileId === surfaceId && !!(sess.accountEmail || sess.sshRemoteAccount)
  })
  const surfaceLeftOver = !!surfaceId && (surfaceOfAnother || (!!ownSurfaceId && surfaceId !== ownSurfaceId && !surfaceStartedOn))
  /** The account surface to draw. */
  const accountMode = surfaceLeftOver ? null : state?.accountPane ?? null
  const favourites = useBrowserStore((s) => s.favourites)
  const persistedHome = useBrowserStore((s) => s.homeFor(configId))
  const toggleFavourite = useBrowserStore((s) => s.toggleFavourite)
  const removeFavourite = useBrowserStore((s) => s.removeFavourite)
  const setConfigHome = useBrowserStore((s) => s.setHome)

  const containerRef = useRef<HTMLDivElement>(null)
  const addressRef = useRef<HTMLInputElement>(null)
  const tryOpenRef = useRef<(() => void) | null>(null)
  /** True once main has a WebContentsView for this session. */
  const viewReadyRef = useRef(false)
  /** Whether the view is painting right now, as far as this pane has told main: set when
   *  a view opens and each time a show or hide goes out. A menu photographs the view only
   *  when it was painting just before; a view a dialog or a page tab already hid is a
   *  1x1 speck in main, and its photo would be stretched over the placeholder. */
  const viewShownRef = useRef(false)
  const [frozenImage, setFrozenImage] = useState<string | null>(null)
  const [showFavourites, setShowFavourites] = useState(false)
  const [address, setAddress] = useState('')
  const [addressEditing, setAddressEditing] = useState(false)
  const [addressError, setAddressError] = useState<string | null>(null)
  /** P4.6 (row 58): why main refused the chatgpt.com view (the session no
   *  longer runs under that account, say), shown on the start page. */
  const [codexOpenError, setCodexOpenError] = useState<string | null>(null)

  const currentUrl = state?.currentUrl ?? null
  const page = state?.page ?? null
  const shownUrl = page?.url || currentUrl || ''
  // A session-scoped home wins over the config's; either is "home".
  const home = state?.homeUrl ?? persistedHome
  const isFav = !!shownUrl && favourites.some((f) => f.url === shownUrl)

  // May the native view paint? The session must be the active tab AND nothing
  // may be on top of the session area: a page tab (Settings, Tokenomics, ...),
  // a dialog, a menu -- `paneOcclusionStore`. Native views ignore CSS
  // stacking, so this one flag is what parks an open and what hides a view.
  const cover = useNativePaneCover()
  const shown = isActive && cover === 'none'
  // Only menus or popovers are over the session area (#501): the view steps
  // aside behind a still image of itself, so the page does not blank out
  // beside the menu. A dialog or a page tab keeps the plain hide.
  const menuOver = isActive && cover === 'menu'
  /** The still image standing in for the hidden view, and which view it shows. */
  const [still, setStill] = useState<{ image: string; mode: 'page' | 'account' } | null>(null)
  const stillRef = useRef(still)
  useEffect(() => { stillRef.current = still }, [still])
  /** This menu's capture has settled (an image, or none in time): the view may hide. */
  const [menuStillSettled, setMenuStillSettled] = useState(false)
  // While the capture is in flight (at most STILL_CAPTURE_BUDGET_MS) the view
  // keeps painting, so the image and the hide land together.
  const holdForStill = menuOver && !menuStillSettled
  const stillReleaseTimerRef = useRef<number | null>(null)
  /** Mirrors `menuOver` for the callbacks below, which outlive the render that made them. */
  const menuOverRef = useRef(menuOver)
  useEffect(() => { menuOverRef.current = menuOver }, [menuOver])
  /** The view is back over the image: drop the image a moment later. */
  const releaseStill = useCallback(() => {
    // Another menu opened while the view was coming back: the view is hidden for it
    // again, and the image standing in the placeholder is that menu's, not the last one's.
    if (menuOverRef.current) return
    if (stillReleaseTimerRef.current !== null) window.clearTimeout(stillReleaseTimerRef.current)
    stillReleaseTimerRef.current = window.setTimeout(() => {
      stillReleaseTimerRef.current = null
      if (menuOverRef.current) return
      setStill(null)
    }, STILL_RELEASE_DELAY_MS)
  }, [])
  useEffect(() => () => {
    if (stillReleaseTimerRef.current !== null) window.clearTimeout(stillReleaseTimerRef.current)
  }, [])
  // A dialog or a page tab took over, or the session went to the back: the
  // pane hides plainly there, as it always has, and keeps no picture.
  useEffect(() => {
    if (cover === 'full' || !isActive) setStill(null)
  }, [cover, isActive])

  // Track latest `shown` in a ref so the bounds-reporting helpers and the
  // rAF retry loop can read it without re-firing the lifecycle effect on
  // session switch or occlusion change.
  const shownRef = useRef(shown)
  useEffect(() => { shownRef.current = shown }, [shown])

  // Keep the address bar showing where the page IS, unless the user is
  // typing in it.
  useEffect(() => {
    if (!addressEditing) setAddress(shownUrl)
  }, [shownUrl, addressEditing])

  // Navigation state from main: the real URL (after redirects), title,
  // history flags, loading. One subscription per pane; filter by session.
  useEffect(() => {
    return window.electronAPI.webview.onNavigated((st) => {
      if (st.sessionId === sessionId) setPage(st)
    })
  }, [sessionId, setPage])

  // The pane opened on its start page but this session has a home: go there.
  // NOT after an explicit Clear (#481) — the user asked for the start page,
  // and auto-homing would make the Clear button a no-op for anyone with a home.
  useEffect(() => {
    // Nor under an account surface: that is not a pane opened blank.
    if (state?.isOpen && !currentUrl && home && !state.atStartPage && !state.accountPane) navigate(sessionId, home)
  }, [state?.isOpen, currentUrl, home, sessionId, navigate, state?.atStartPage, state?.accountPane])

  // Lane L19, review MAJOR of fix round 1: the native view
  // paints above the tab's toast, so while one is up the view gives back the
  // band it rises into (TabToast tabToastBand). Read through a ref, so
  // measure stays the same function (the view's lifecycle effects key on it:
  // a new one would close and open the view again); the two bounds effects
  // key on toastUp, so the rise and the fall each send the bounds at once.
  const toastUp = useTabToastUp(sessionId)
  const toastUpRef = useRef(toastUp)
  toastUpRef.current = toastUp
  const measure = useCallback((): Bounds | null => {
    const el = containerRef.current
    if (!el) return null
    const rect = el.getBoundingClientRect()
    let bottom = rect.top + rect.height
    const band = toastUpRef.current ? tabToastBand(sessionId) : null
    if (band && band.left < rect.left + rect.width && band.right > rect.left && band.top < bottom && band.bottom > rect.top) {
      bottom = Math.max(rect.top + 1, band.top)
    }
    return {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(bottom - rect.top),
    }
  }, [sessionId])

  // This computer's key store is asked before the pane shows a page (never for the start page, nor for a
  // session that is not on screen). The view effects below wait for its answer.
  const asked = accountMode
  const keptPage: KeptPage = !asked ? { sessionId } : asked.accountId !== undefined ? { accountId: asked.accountId } : { profileId: asked.profileId }
  const keyStore = useKeyStore(keptPage, !!state?.isOpen && shown && (!!asked || !!currentUrl))
  const storeOpenRef = useRef(keyStore.answer === 'open')
  storeOpenRef.current = keyStore.answer === 'open'
  const keyClosed = keyStore.answer === null || keyStore.answer === 'open' ? null : keyStore.answer
  const emptyingRef = useRef(false)
  // Start again empties this one page's store, unopened, then asks about the page anew.
  const startAgain = (): void => {
    if (emptyingRef.current) return
    emptyingRef.current = true
    void emptyStore(keptPage).finally(() => { emptyingRef.current = false; keyStore.retry() })
  }

  // Before the view effects: at a mount they already find it gone. The page
  // the pane showed before it comes back through the same path as elsewhere.
  useEffect(() => {
    if (!surfaceLeftOver) return
    endAccountPane(sessionId)
    queueMicrotask(() => tryOpenRef.current?.())
  }, [surfaceLeftOver, sessionId, endAccountPane])

  // ── View lifecycle ────────────────────────────────────────────────────
  // ONE WebContentsView per pane mount, created lazily the first time there
  // is a URL to show and destroyed on unmount. Navigation after that goes
  // through `webview.navigate` so history survives -- the previous pane tore
  // the view down and rebuilt it on every URL change, which is why Back
  // never had anywhere to go.
  useEffect(() => {
    let cancelled = false
    let rafId: number | null = null
    let openInFlight = false

    const tryOpen = () => {
      if (cancelled || viewReadyRef.current || openInFlight || !storeOpenRef.current) return
      const st = useWebviewStore.getState().bySessionId[sessionId]
      // The account surface owns the rectangle (#439): the ordinary view must
      // not be (re)created underneath it. Exit restores via this same path.
      if (st?.accountPane) return
      const url = st?.currentUrl
      if (!url) return
      if (!shownRef.current) return // parked; retried when the pane may show
      const b = measure()
      if (!b || b.width < 1 || b.height < 1) {
        rafId = requestAnimationFrame(tryOpen)
        return
      }
      openInFlight = true
      window.electronAPI.webview.open(sessionId, url, b).then((ok) => {
        openInFlight = false
        if (cancelled) return
        if (ok) {
          // The URL may have moved on while the IPC was in flight.
          const latest = useWebviewStore.getState().bySessionId[sessionId]?.currentUrl
          if (!latest) {
            // Cleared while the open was in flight (#481): destroy the view this
            // round trip just created and stay unready — the blank start page is
            // what the user asked for, and the native view would paint over it.
            viewReadyRef.current = false
            void window.electronAPI.webview.close(sessionId).catch(() => { /* noop */ })
            return
          }
          viewReadyRef.current = true
          viewShownRef.current = shownRef.current
          // Occlusion that arrived DURING the round trip: main attaches the
          // view on create, and a hide sent before the view existed was a
          // no-op there -- so a Settings tab clicked mid-open would end up
          // under the view. Re-send the hide now that the view is registered.
          if (!shownRef.current) window.electronAPI.webview.setVisible(sessionId, false).catch(() => { /* noop */ })
          // Clear-then-navigate inside this one round trip: the view this open
          // created was destroyed by the Clear, so the compensating navigate
          // fails — fall back to a fresh open instead of discarding the result.
          if (latest !== url) {
            void window.electronAPI.webview.navigate(sessionId, latest).then((navOk) => {
              if (!navOk) { viewReadyRef.current = false; tryOpenRef.current?.() }
            }).catch(() => { /* noop */ })
          }
        } else {
          setOpen(sessionId, false)
        }
      }).catch(() => {
        openInFlight = false
        if (!cancelled) setOpen(sessionId, false)
      })
    }
    tryOpenRef.current = tryOpen
    tryOpen()

    return () => {
      cancelled = true
      if (rafId !== null) cancelAnimationFrame(rafId)
      tryOpenRef.current = null
      viewReadyRef.current = false
      window.electronAPI.webview.close(sessionId).catch(() => { /* noop */ })
    }
  }, [sessionId, measure, setOpen])

  // React to the requested URL: navigate the existing view, or create one.
  // Keyed on navSeq as well as the url: asking for the SAME page again must
  // still go there (the page may have moved on via Back or a link).
  const navSeq = state?.navSeq ?? 0
  useEffect(() => {
    if (!currentUrl) return
    if (!viewReadyRef.current) { tryOpenRef.current?.(); return }
    window.electronAPI.webview.navigate(sessionId, currentUrl).then((ok) => {
      if (!ok) {
        // Main has no view for us after all (it was closed under us) --
        // fall back to creating one.
        viewReadyRef.current = false
        tryOpenRef.current?.()
      }
    }).catch(() => { /* noop */ })
  }, [sessionId, currentUrl, navSeq])

  // When `shown` flips true after the lifecycle parked tryOpen (the session
  // was inactive at mount, or a page tab / overlay was on top), re-trigger
  // the open.
  useEffect(() => {
    if (shown) tryOpenRef.current?.()
  }, [shown])

  // ── Account surface lifecycle (#439/#475) ─────────────────────────────
  // While `accountPane` is set the rectangle belongs to the claude.ai view on
  // the ACCOUNT's partition. Entering closes the ordinary view; leaving closes
  // the account view and restores the ordinary one through the same tryOpen
  // path a fresh mount uses.
  // The surface's account: a Claude profile id, or (P4.6) a Codex account id.
  // `accountModeKey` names both the service and the account, so a switch
  // between the two services re-runs the lifecycle below.
  const accountModeCodex = accountMode?.service === 'codex'
  const accountModeId = accountMode ? (accountMode.service === 'codex' ? accountMode.accountId : accountMode.profileId) : null
  const accountModeKey = accountModeId ? `${accountModeCodex ? 'codex' : 'claude'}:${accountModeId}` : null
  const signInAsked = accountMode?.signInAsked
  const accountReadyRef = useRef(false)
  const accountTryOpenRef = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (!accountModeKey || !accountModeId) return
    viewReadyRef.current = false
    void window.electronAPI.webview.close(sessionId).catch(() => { /* noop */ })
    // A stale freeze overlay would pin the account view invisible (the
    // visibility effect hides the native view while a freeze is up) with no
    // modal on screen to dismiss — the freeze belonged to the ordinary view.
    setFrozenImage(null)
    // Likewise a menu's still image of the ordinary view (#501).
    setStill(null)

    // Same older-preload tolerance as the Artifacts tool's accountWeb?. calls.
    // A Codex account's view opens through its own registry-checked channel;
    // every other pane control is accountWeb's (session-keyed, shared).
    const paneApi = window.electronAPI.accountWeb
    const codexApi = window.electronAPI.codexWeb
    const openView = accountModeCodex
      ? (typeof codexApi?.paneOpen === 'function'
          ? (b: Bounds) => codexApi.paneOpen({ sessionId, accountId: accountModeId, bounds: b })
          : null)
      // A sign-in asked for is used up here: this one open tells main of it.
      : (b: Bounds) => paneApi.paneOpen({ sessionId, profileId: accountModeId, bounds: b, ...(useWebviewStore.getState().takeSignInAsk(sessionId) ? { forSignIn: true } : {}) })
    if (typeof paneApi?.paneOpen !== 'function' || !openView) {
      closeAccountPaneStore(sessionId)
      // The ordinary view was just closed above; bring it back once the store
      // update has cleared accountPane (tryOpen's guard reads the store live).
      queueMicrotask(() => tryOpenRef.current?.())
      return
    }

    let cancelled = false
    let rafId: number | null = null
    let inFlight = false
    const tryOpenAccount = () => {
      // A view that is open is opened again only to tell it of a sign-in asked for since (#910).
      const asked = !!useWebviewStore.getState().bySessionId[sessionId]?.accountPane?.signInAsked
      if (cancelled || (accountReadyRef.current && !asked) || inFlight || !storeOpenRef.current) return
      if (!shownRef.current) return // parked; retried when the pane may show
      const b = measure()
      if (!b || b.width < 1 || b.height < 1) {
        rafId = requestAnimationFrame(tryOpenAccount)
        return
      }
      inFlight = true
      openView(b)
        .then((r) => {
          inFlight = false
          if (cancelled) return
          if (r.ok) {
            accountReadyRef.current = true
            viewShownRef.current = shownRef.current
            // Same mid-open race as the ordinary view: a hide sent before main
            // registered this view was a no-op, so re-send it if the pane may
            // no longer show.
            if (!shownRef.current) void paneApi.paneVisible?.({ sessionId, visible: false }).catch(() => { /* noop */ })
            // Seed the strip with whatever main already knows (a partition that
            // is signed in shows its dot immediately, not on the next push).
            void paneApi.paneGetState(sessionId).then((s) => {
              if (!cancelled && s.ok && s.state) setAccountPaneState(s.state)
            }).catch(() => { /* strip stays pending */ })
            // One asked for while this open was on its way.
            tryOpenAccount()
          } else if (accountReadyRef.current) {
            // One that is open stays, also where main could not take the ask; one asked for meanwhile goes now.
            tryOpenAccount()
          } else {
            if (accountModeCodex) setCodexOpenError(typeof r.error === 'string' && r.error ? r.error : 'chatgpt.com could not open for this session.')
            closeAccountPaneStore(sessionId)
          }
        })
        .catch(() => {
          inFlight = false
          if (cancelled) return
          if (accountReadyRef.current) { tryOpenAccount(); return }
          if (accountModeCodex) setCodexOpenError('chatgpt.com could not open for this session.')
          closeAccountPaneStore(sessionId)
        })
    }
    accountTryOpenRef.current = tryOpenAccount
    tryOpenAccount()

    return () => {
      cancelled = true
      if (rafId !== null) cancelAnimationFrame(rafId)
      accountTryOpenRef.current = null
      accountReadyRef.current = false
      void paneApi.paneClose(sessionId).catch(() => { /* noop */ })
      // Mode exit: bring the ordinary view back (its guard no-ops on unmount,
      // where the store still carries accountPane).
      tryOpenRef.current?.()
    }
    // accountModeKey carries the service and the id (accountModeCodex and
    // accountModeId are derived from it within this render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, accountModeKey, measure, closeAccountPaneStore, setAccountPaneState])

  // Parked opens go ahead once the key store has answered.
  useEffect(() => {
    if (keyStore.answer !== 'open') return
    tryOpenRef.current?.()
    accountTryOpenRef.current?.()
  }, [keyStore.answer])

  // Parked account open retries when the pane may show again, and an open view is told of a sign-in asked of it.
  useEffect(() => {
    if (shown) accountTryOpenRef.current?.()
  }, [shown, signInAsked])

  // Live auth pushes for the strip (sign-in completing inside the pane).
  useEffect(() => {
    return window.electronAPI.accountWeb?.onPaneState?.((st) => {
      if (st.sessionId !== sessionId) return
      setAccountPaneState(st)
      // The account may be active again by it (#910).
      if (st.signInDone && st.profileId) void useAccountProfilesStore.getState().hydrate()
    })
  }, [sessionId, setAccountPaneState])

  // Main force-closed the surface (sign-out, account delete, a crash, or the
  // session no longer runs under the account): leave account mode so the strip
  // does not keep painting "signed in" over nothing, and show main's reason,
  // when it gave one, on the start page.
  useEffect(() => {
    return window.electronAPI.accountWeb?.onPaneClosed?.((e) => {
      if (e.sessionId !== sessionId) return
      if (typeof e.reason === 'string' && e.reason) setCodexOpenError(e.reason.slice(0, 300))
      closeAccountPaneStore(sessionId)
    })
  }, [sessionId, closeAccountPaneStore])

  // Bounds + visibility for the account view — same mechanics as the ordinary
  // view; native views ignore CSS.
  useEffect(() => {
    if (!shown || !accountModeKey) return
    const el = containerRef.current
    if (!el) return
    let last: { x: number; y: number; width: number; height: number } | null = null
    const report = (force = false) => {
      if (!accountReadyRef.current) return
      const next = measure()
      if (!next || next.width < 1 || next.height < 1) return
      if (!force && last && last.x === next.x && last.y === next.y && last.width === next.width && last.height === next.height) return
      last = next
      void window.electronAPI.accountWeb?.paneBounds?.({ sessionId, bounds: next }).catch(() => { /* noop */ })
    }
    const ro = new ResizeObserver(() => report(true))
    ro.observe(el)
    const onResize = () => report(true)
    window.addEventListener('resize', onResize)
    const tick = window.setInterval(() => report(false), 500)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', onResize)
      window.clearInterval(tick)
    }
  }, [sessionId, shown, accountModeKey, measure, toastUp])

  useEffect(() => {
    if (!state?.isOpen || !accountModeKey) return
    if (holdForStill) return // a menu's still image is on its way; the hide waits for it
    const visible = shown && !frozenImage
    // Back from behind a menu's still image: bounds first (main left the hidden
    // view at 1x1), then the view, then the image goes.
    const restoring = visible && stillRef.current?.mode === 'account'
    viewShownRef.current = visible
    const paneApi = window.electronAPI.accountWeb
    if (restoring && accountReadyRef.current) {
      const b = measure()
      if (b && b.width >= 1 && b.height >= 1) void paneApi?.paneBounds?.({ sessionId, bounds: b }).catch(() => { /* noop */ })
    }
    void paneApi?.paneVisible?.({ sessionId, visible })
      .then(() => { if (restoring) releaseStill() })
      .catch(() => { if (restoring) releaseStill() })
  }, [sessionId, shown, state?.isOpen, accountModeKey, frozenImage, holdForStill, measure, releaseStill])

  // ── Menus over the pane (#501) ────────────────────────────────────────
  // A menu or popover opened over the session area (the sidebar's session
  // menu beside the artifacts pane, say): photograph the view, put the photo
  // in the placeholder, and only then hide the view, so the menu draws over a
  // picture of the page instead of being cut off behind the live view or
  // blanking it. A capture that fails, or takes longer than
  // STILL_CAPTURE_BUDGET_MS, hides without the photo rather than keep the menu
  // behind the view any longer; a photo that arrives after that is dropped.
  useEffect(() => {
    if (!menuOver || !state?.isOpen) return
    // A new menu: a release still pending from the last one must not take
    // this one's image away.
    if (stillReleaseTimerRef.current !== null) {
      window.clearTimeout(stillReleaseTimerRef.current)
      stillReleaseTimerRef.current = null
    }
    const mode: 'page' | 'account' = accountModeKey ? 'account' : 'page'
    let settled = false
    let timer: number | null = null
    const settle = (image: string | null) => {
      if (settled) return
      settled = true
      if (timer !== null) window.clearTimeout(timer)
      setStill(image ? { image, mode } : null)
      setMenuStillSettled(true)
    }
    timer = window.setTimeout(() => settle(null), STILL_CAPTURE_BUDGET_MS)
    const capture = (): Promise<string | null> => {
      // Not painting just before this menu (a dialog or a page tab hid it): nothing to photograph.
      if (!viewShownRef.current) return Promise.resolve(null)
      if (mode === 'account') {
        // Older preloads have no account capture: hide without the image.
        const paneCapture = window.electronAPI.accountWeb?.paneCapture
        if (!accountReadyRef.current || typeof paneCapture !== 'function') return Promise.resolve(null)
        return paneCapture(sessionId).then((r) => (r && r.ok && typeof r.image === 'string' && r.image ? r.image : null))
      }
      if (!viewReadyRef.current) return Promise.resolve(null)
      return window.electronAPI.webview.capture(sessionId)
    }
    try {
      capture()
        .then((image) => (typeof image === 'string' && image ? decodeStill(image) : null))
        .then(settle, () => settle(null))
    } catch {
      settle(null)
    }
    return () => {
      settled = true
      if (timer !== null) window.clearTimeout(timer)
      setMenuStillSettled(false)
    }
  }, [menuOver, state?.isOpen, sessionId, accountModeKey])

  // ── Bounds tracking ───────────────────────────────────────────────────
  // ResizeObserver + window resize for real size changes, plus a 500 ms
  // safety-net tick for parent-flex shifts (sidebar collapse, GitHub panel)
  // that fire neither. Only sends when the rect actually changed.
  useEffect(() => {
    if (!shown || !currentUrl) return
    const el = containerRef.current
    if (!el) return
    let last: Bounds | null = null
    const report = (force = false) => {
      if (!viewReadyRef.current) return
      const next = measure()
      if (!next || next.width < 1 || next.height < 1) return
      if (!force && last && last.x === next.x && last.y === next.y && last.width === next.width && last.height === next.height) return
      last = next
      window.electronAPI.webview.setBounds(sessionId, next).catch(() => { /* noop */ })
    }
    const ro = new ResizeObserver(() => report(true))
    ro.observe(el)
    const onResize = () => report(true)
    window.addEventListener('resize', onResize)
    const tick = window.setInterval(() => report(false), 500)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', onResize)
      window.clearInterval(tick)
    }
    // showFavourites changes the placeholder's height; the observer catches it.
    // frozenImage in the deps: the freeze modal is fixed-inset (no ResizeObserver
    // fire) and shrinks the native view to 1x1 on hide, so a re-measure must run
    // when it clears or the pane comes back at 1x1.
  }, [sessionId, shown, currentUrl, measure, frozenImage, toastUp])

  // Show/hide on session-active and occlusion changes. Without this, the
  // WebContentsView from an inactive session keeps drawing over the active
  // session's content (display:none on the React parent doesn't reach the
  // native view layer), and a view whose session IS active paints over any
  // page tab or dialog on top of it. While the freeze-annotate modal is up we
  // ALSO force the live view hidden — native WebContentsView always paints
  // above HTML. Under a menu alone, the hide waits for the still image (#501).
  useEffect(() => {
    if (!state?.isOpen || !currentUrl) return
    if (holdForStill) return // a menu's still image is on its way; the hide waits for it
    const visible = shown && !frozenImage
    // Back from behind a menu's still image: bounds first (main left the hidden
    // view at 1x1), then the view, then the image goes.
    const restoring = visible && stillRef.current?.mode === 'page'
    viewShownRef.current = visible
    if (restoring && viewReadyRef.current) {
      const b = measure()
      if (b && b.width >= 1 && b.height >= 1) window.electronAPI.webview.setBounds(sessionId, b).catch(() => { /* noop */ })
    }
    window.electronAPI.webview.setVisible(sessionId, visible)
      .then(() => { if (restoring) releaseStill() })
      .catch(() => { if (restoring) releaseStill() })
  }, [sessionId, shown, state?.isOpen, currentUrl, frozenImage, holdForStill, measure, releaseStill])

  if (!state || !state.isOpen) return null

  // ── Account surface (#439/#475): claude.ai as this session's account ──
  if (state.accountPane) {
    const account = state.accountPane
    const authed = account.authed
    const authDot = authed === true ? 'var(--status-success)' : authed === false ? 'var(--status-warning)' : 'var(--text-muted)'
    const authWord = authed === true
      ? (account.email ? `signed in as ${account.email}` : 'signed in')
      : authed === false ? 'not signed in — sign in below, once' : null
    // P4.6 (row 58): a Codex account's surface is chatgpt.com, and its
    // signed-out line names the service.
    const accountIsCodex = account.service === 'codex'
    const serviceLabel = accountIsCodex ? 'chatgpt.com' : 'claude.ai'
    const shownAuthWord = accountIsCodex && authed === false ? 'not signed in. Sign in to chatgpt.com below, once' : authWord
    return (
      <div className="flex-1 flex flex-col min-h-0 bg-[var(--surface-stage)] relative" data-testid="browser-pane">
        <div className="relative flex items-center gap-2 px-2 py-1 border-b border-[var(--border-subtle)] bg-[var(--surface-chrome)] shrink-0 z-10" data-testid="account-pane-strip">
          <span className="text-[var(--brand)] shrink-0">{Icon.globe}</span>
          <span className="text-xs font-medium text-[var(--text-primary)] shrink-0" data-testid="account-pane-service">{serviceLabel}</span>
          <span className="flex items-center gap-1.5 min-w-0 flex-1">
            <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: authDot }} aria-hidden />
            <span className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }} data-testid="account-pane-auth">{shownAuthWord ?? (keyClosed ? null : <WaitEdge word="checking" appearAfterMs={0} testId="account-pane-checking-wait" />)}</span>
            {page?.loading && <span className="text-[10px] shrink-0"><WaitEdge word="loading" testId="account-pane-loading-wait" /></span>}
          </span>
          <button onClick={() => { void window.electronAPI.accountWeb?.paneReload?.(sessionId) }} className={`${toolBtn} ${toolBtnIdle}`} title="Reload" aria-label="Reload" data-testid="account-pane-reload">{Icon.reload}</button>
          <button
            onClick={() => closeAccountPaneStore(sessionId)}
            className="px-2 py-0.5 text-xs rounded border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors"
            title="Back to the ordinary browser"
            data-testid="account-pane-back"
          >
            Back to browser
          </button>
          <button
            onClick={() => { closeAccountPaneStore(sessionId); setOpen(sessionId, false) }}
            className="px-2 py-0.5 text-xs rounded border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors"
            title="Back to the terminal"
            data-testid="account-pane-close"
          >
            Close
          </button>
        </div>
        {/* Placeholder rectangle for the account WebContentsView; holds the
            view's still image while a menu is over it (#501). */}
        <div ref={containerRef} className="flex-1 min-h-0 bg-[var(--surface-stage)] relative" data-testid="account-pane-viewport">
          {still?.mode === 'account' && <PaneStill src={still.image} />}
          {keyClosed && <KeyStoreClosed stands={keyClosed} onRetry={keyStore.retry} onStartAgain={startAgain} />}
        </div>
        {/* Same always-reachable escape hatch as the ordinary view. */}
        <button
          onClick={() => { closeAccountPaneStore(sessionId); setOpen(sessionId, false) }}
          className="absolute right-2 bottom-2 z-20 px-2 py-1 text-[11px] rounded-full bg-[var(--status-danger)] text-[var(--ob-on)] shadow-lg hover:brightness-110 transition-colors"
          title="Force-close the browser pane"
        >
          ✕ back to terminal
        </button>
      </div>
    )
  }

  // ── Actions ───────────────────────────────────────────────────────────
  const go = (raw: string) => {
    const result = normaliseBrowserInput(raw)
    if (!result.ok) { setAddressError(result.error); return }
    // D11 (PARI42 PR 7): an address of this computer's own is not one a tab on another machine can show; say so where the user typed it.
    if (tabOwnAddressOnAMachine(sessionId, result.url)) { setAddressError(TOAST_WORDS.linkOtherMachine); return }
    setAddressError(null)
    setAddressEditing(false)
    addressRef.current?.blur()
    navigate(sessionId, result.url)
  }
  const handleAddressKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); go(address) }
    else if (e.key === 'Escape') {
      // Revert and leave the field. Stop here: the app-level Esc handler
      // closes the whole pane, and cancelling an edit is not that.
      e.preventDefault(); e.stopPropagation()
      setAddress(shownUrl); setAddressError(null); setAddressEditing(false)
      addressRef.current?.blur()
    }
  }
  const handleReload = () => { void window.electronAPI.webview.reload(sessionId) }
  const handleClear = () => {
    // Destroy the native view FIRST: it paints above every HTML layer, so with
    // it alive the start page would render underneath and never be seen. The
    // ready flag drops with it; the next navigate recreates a fresh view (the
    // same path the unmount cleanup + reopen uses).
    viewReadyRef.current = false
    void window.electronAPI.webview.close(sessionId).catch(() => { /* noop */ })
    clearPage(sessionId)
  }
  const handleFreeze = async () => {
    const image = await window.electronAPI.webview.capture(sessionId)
    if (image) setFrozenImage(image)
  }
  const handleClose = () => setOpen(sessionId, false)
  const handleOpenExternal = () => { if (shownUrl) void window.electronAPI.webview.openExternal(shownUrl) }
  const handleStar = () => { if (shownUrl) toggleFavourite(shownUrl, page?.title ?? '') }
  const handleHome = () => { if (home) navigate(sessionId, home) }
  const handleSetHome = () => {
    if (!shownUrl) return
    if (configId) setConfigHome(configId, shownUrl)
    else setHomeUrl(sessionId, shownUrl)
  }
  const handleClearHome = () => {
    if (configId && persistedHome) setConfigHome(configId, null)
    setHomeUrl(sessionId, null)
  }

  const status = state.status
  const watchPill = status === 'available'
    ? {
        text: 'responding',
        cls: 'text-[var(--status-success)] border-[color-mix(in_srgb,var(--status-success)_40%,transparent)] bg-[color-mix(in_srgb,var(--status-success)_10%,transparent)]',
        dot: 'bg-[var(--status-success)]',
      }
    : status === 'pending'
      ? {
          // The wait itself is the part's (the pill's word and the line along the nav row's lower edge), drawn at once: the watch is known to be waiting.
          text: null,
          cls: 'text-[var(--status-info)] border-[color-mix(in_srgb,var(--status-info)_40%,transparent)] bg-[color-mix(in_srgb,var(--status-info)_10%,transparent)]',
          dot: 'bg-[var(--status-info)]',
        }
      : status === 'failed'
        ? {
            text: 'no answer',
            cls: 'text-[var(--status-danger)] border-[color-mix(in_srgb,var(--status-danger)_40%,transparent)] bg-[color-mix(in_srgb,var(--status-danger)_10%,transparent)]',
            dot: 'bg-[var(--status-danger)]',
          }
        : null

  const isHttps = shownUrl.startsWith('https:')
  const atHome = !!home && shownUrl === home

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[var(--surface-stage)] relative" data-testid="browser-pane">
      {/* Nav row: history, address, watch state, open-externally, favourites, freeze, close. */}
      <div className="relative flex items-center gap-1 px-2 py-1 border-b border-[var(--border-subtle)] bg-[var(--surface-chrome)] shrink-0 z-10" data-testid="browser-nav">
        {/* Icon-only controls carry aria-labels: `title` alone is not a
            reliable accessible name. */}
        <button onClick={() => window.electronAPI.webview.navBack(sessionId)} disabled={!page?.canGoBack} className={`${toolBtn} ${toolBtnIdle}`} title="Back" aria-label="Back" data-testid="browser-back">{Icon.back}</button>
        <button onClick={() => window.electronAPI.webview.navForward(sessionId)} disabled={!page?.canGoForward} className={`${toolBtn} ${toolBtnIdle}`} title="Forward" aria-label="Forward" data-testid="browser-forward">{Icon.forward}</button>
        <button onClick={handleReload} disabled={!currentUrl} className={`${toolBtn} ${toolBtnIdle}`} title="Hard refresh" aria-label="Hard refresh" data-testid="browser-reload">{Icon.reload}</button>
        <button
          onClick={handleHome}
          disabled={!home}
          className={`${toolBtn} ${atHome ? 'text-[var(--brand)]' : toolBtnIdle}`}
          title={home ? `Home: ${home}` : 'No home page yet — open the favourites bar to set one'}
          aria-label={home ? `Home: ${home}` : 'Home (none set yet)'}
          data-testid="browser-home"
        >
          {Icon.home}
        </button>

        <div className="flex-1 min-w-0 flex flex-col">
          <div
            className={`flex items-center gap-1.5 px-2 h-6 rounded border bg-[var(--surface-panel)] ${addressError ? 'border-[var(--status-danger)]' : 'border-[var(--border-subtle)] focus-within:border-[var(--brand)]'}`}
          >
            <span className={`shrink-0 ${isHttps ? 'text-[var(--status-success)]' : 'text-[var(--text-secondary)]'}`} title={isHttps ? 'https' : shownUrl ? 'http — not encrypted' : ''}>
              {shownUrl ? Icon.lock : Icon.globe}
            </span>
            <input
              ref={addressRef}
              type="text"
              value={address}
              onChange={(e) => { setAddress(e.target.value); if (addressError) setAddressError(null) }}
              onFocus={() => setAddressEditing(true)}
              onBlur={() => { setAddressEditing(false); setAddress(shownUrl) }}
              onKeyDown={handleAddressKey}
              placeholder="Type an address — localhost:5173, example.com"
              spellCheck={false}
              autoComplete="off"
              className="flex-1 min-w-0 bg-transparent outline-none font-mono text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              aria-label="Address"
              aria-invalid={!!addressError}
              data-testid="browser-address"
            />
            {page?.loading && <span className="text-[10px] shrink-0"><WaitEdge word="loading" testId="browser-loading-wait" /></span>}
          </div>
          {addressError && <div className="text-[10px] text-[var(--status-danger)] mt-0.5 px-1" role="alert" data-testid="browser-address-error">{addressError}</div>}
        </div>

        {watchPill && (
          <span className={`flex items-center gap-1 px-1.5 h-5 rounded-full border text-[10px] shrink-0 ${watchPill.cls}`} title={state.watchUrl ? `Watching ${state.watchUrl}` : undefined} data-testid="browser-watch">
            <span className={`inline-block w-1.5 h-1.5 rounded-full ${watchPill.dot}`} aria-hidden />
            {watchPill.text ?? <WaitEdge word="waiting for the page" appearAfterMs={0} testId="browser-watch-wait" />}
          </span>
        )}

        <button onClick={handleStar} disabled={!shownUrl} className={`${toolBtn} ${isFav ? 'text-[var(--status-warning)]' : toolBtnIdle}`} title={isFav ? 'Remove from favourites' : 'Save to favourites'} aria-label={isFav ? 'Remove from favourites' : 'Save to favourites'} aria-pressed={isFav} data-testid="browser-star">{Icon.star(isFav)}</button>
        <button
          onClick={() => setShowFavourites((v) => !v)}
          className={`${toolBtn} ${showFavourites ? 'text-[var(--text-primary)] bg-[var(--surface-panel)]' : toolBtnIdle} text-[11px]`}
          title={showFavourites ? 'Hide the favourites bar' : 'Show the favourites bar'}
          aria-expanded={showFavourites}
          data-testid="browser-favourites-toggle"
        >
          Favourites{favourites.length > 0 ? ` ${favourites.length}` : ''}
        </button>
        <button onClick={handleOpenExternal} disabled={!shownUrl} className={`${toolBtn} ${toolBtnIdle}`} title="Open in your real browser" aria-label="Open in your real browser" data-testid="browser-open-external">{Icon.external}</button>
        <div className="w-px h-4 bg-[var(--border-strong)] mx-0.5" />
        {/* Clear (#481): back to the start page without closing the pane. The
            only other way off a page was Close — which hides the whole pane. */}
        <button onClick={handleClear} disabled={!currentUrl} className="px-2 py-0.5 text-xs rounded border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors disabled:opacity-35" title="Clear the page — back to the start page" data-testid="browser-clear">Clear</button>
        <button data-testid="browser-freeze" onClick={handleFreeze} disabled={!currentUrl} className="px-2 py-0.5 text-xs rounded border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors disabled:opacity-35" title="Freeze + annotate with Excalidraw">Freeze</button>
        <button onClick={handleClose} className="px-2 py-0.5 text-xs rounded border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors" title="Back to the terminal" data-testid="browser-close">Close</button>
      </div>

      {/* Favourites bar -- a ROW, so it pushes the native view down instead
          of dropping a menu over it that the view would paint on top of. */}
      {showFavourites && (
        <div className="flex items-center gap-1 px-2 py-1 border-b border-[var(--border-subtle)] bg-[var(--surface-chrome)] shrink-0 overflow-x-auto" data-testid="browser-favourites-bar">
          {favourites.length === 0 && (
            <span className="text-[10px] text-[var(--text-muted)]">No favourites yet — press the star on a page you want to keep.</span>
          )}
          {favourites.map((f) => (
            <span key={f.id} className="group inline-flex items-center gap-1 pl-2 pr-1 h-5 rounded border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] shrink-0" title={f.url}>
              <button onClick={() => navigate(sessionId, f.url)} className="truncate max-w-[180px] focus-ring" data-testid="browser-favourite">{f.title || shortUrlLabel(f.url)}</button>
              <button onClick={() => removeFavourite(f.id)} className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[var(--text-secondary)] hover:text-[var(--status-danger)] px-0.5" aria-label={`Remove favourite ${f.title || shortUrlLabel(f.url)}`}>{Icon.close}</button>
            </span>
          ))}
          <span className="flex-1" />
          {home ? (
            <span className="inline-flex items-center gap-1 pl-1.5 pr-1 h-5 rounded border border-[var(--border-subtle)] text-[10px] text-[var(--text-secondary)] shrink-0" title={home} data-testid="browser-home-chip">
              {Icon.home}
              <span className="truncate max-w-[160px]">Home: {shortUrlLabel(home)}</span>
              {!atHome && shownUrl && (
                <button onClick={handleSetHome} className="ml-1 text-[var(--brand)] hover:underline" data-testid="browser-set-home">use this page</button>
              )}
              <button onClick={handleClearHome} className="text-[var(--text-secondary)] hover:text-[var(--status-danger)] px-0.5" aria-label="Clear home page">{Icon.close}</button>
            </span>
          ) : (
            <button onClick={handleSetHome} disabled={!shownUrl} className={`${toolBtn} ${toolBtnIdle} text-[10px] flex items-center gap-1 shrink-0`} title={configId ? 'Sessions from this config will open the browser here' : 'This session will open the browser here'} data-testid="browser-set-home">
              {Icon.home} Set as home
            </button>
          )}
        </div>
      )}

      {currentUrl ? (
        // Placeholder for the WebContentsView — the main process attaches a
        // real Chrome view at this rectangle. We just reserve space, and hold
        // the view's still image while a menu is over it (#501).
        <div ref={containerRef} className="flex-1 min-h-0 bg-[var(--surface-stage)] relative" data-testid="browser-viewport">
          {still?.mode === 'page' && <PaneStill src={still.image} />}
          {keyClosed && <KeyStoreClosed stands={keyClosed} onRetry={keyStore.retry} onStartAgain={startAgain} />}
        </div>
      ) : (
        <StartPage
          favourites={favourites}
          home={home}
          onGo={go}
          onOpenFavourite={(url) => navigate(sessionId, url)}
          onRemoveFavourite={removeFavourite}
          error={addressError}
          accountLabel={paneAccountId ? paneAccountLabel : null}
          onOpenAccount={paneAccountId ? () => openAccountPane(sessionId, paneAccountId) : undefined}
          codexAccountLabel={codexPaneAccountId ? codexPaneAccountLabel : null}
          onOpenCodexAccount={codexPaneAccountId && !codexPaneUnavailable ? () => { setCodexOpenError(null); openCodexAccountPane(sessionId, codexPaneAccountId) } : undefined}
          codexError={codexPaneAccountId ? codexOpenError : null}
          codexUnavailable={codexPaneAccountId ? codexPaneUnavailable : null}
        />
      )}

      {/* Always-visible escape hatch overlay. The native WebContentsView
          draws on top of any HTML below the toolbar, so if anything goes
          wrong with bounds the user can still get out from here. Pinned
          bottom-right with a high z-index — the native view can't cover it
          because it's outside the placeholder bounds. */}
      {currentUrl && (
        <button
          onClick={handleClose}
          className="absolute right-2 bottom-2 z-20 px-2 py-1 text-[11px] rounded-full bg-[var(--status-danger)] text-[var(--ob-on)] shadow-lg hover:brightness-110 transition-colors"
          title="Force-close the browser pane"
        >
          ✕ back to terminal
        </button>
      )}
      {frozenImage && (
        <Suspense fallback={null}>
          <ExcalidrawModal backgroundImage={frozenImage} onClose={() => setFrozenImage(null)} />
        </Suspense>
      )}
    </div>
  )
}

/**
 * The pane's still image (#501): a photo of the native view, shown in its
 * placeholder while a menu is over the pane and the view itself is hidden.
 * Decorative, and never in the way of a click.
 */
function PaneStill({ src }: { src: string }) {
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      draggable={false}
      className="absolute inset-0 w-full h-full pointer-events-none select-none"
      data-testid="browser-pane-still"
    />
  )
}

/**
 * The key store's answer for the page on show: asked when it is first needed,
 * and again at Try again. null until the first answer; a yes is not asked again
 * for the same page.
 */
function useKeyStore(page: KeptPage, needed: boolean): { answer: KeyStoreState | null; retry: () => void } {
  const key = JSON.stringify(page)
  const [held, setHeld] = useState<{ key: string; stands: KeyStoreState } | null>(null)
  const answer = typeof window.electronAPI.webview?.askKeyStore !== 'function' ? 'open' : held?.key === key ? held.stands : null
  const [asks, setAsks] = useState(0)
  useEffect(() => {
    if (!needed || answer === 'open') return
    let live = true
    void askKeyStore(page).then((stands) => { if (live) setHeld({ key, stands }) })
    return () => { live = false }
    // `answer` is not a reason to ask: a closed door is asked again only when the page is needed anew, or at Try again.
    // `page` is `key`'s own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needed, asks, key])
  return { answer, retry: () => setAsks((n) => n + 1) }
}

/** Empty one page's store: the account's sign-out, or the tab's own profile. */
async function emptyStore(page: KeptPage): Promise<void> {
  try {
    if ('sessionId' in page) await window.electronAPI.webview.forget(page.sessionId)
    else if ('profileId' in page) {
      await window.electronAPI.accountWeb.signOut(page.profileId)
      await useAccountAuthStore.getState().refreshWeb(page.profileId)
    } else await useCodexWebStore.getState().signOut(page.accountId)
  } catch { /* the page is asked about again, and says how it stands */ }
}

/** In the place where the page would be, while the door is closed. A refusal holds for the run: no button. */
function KeyStoreClosed({ stands, onRetry, onStartAgain }: { stands: Exclude<KeyStoreState, 'open'>; onRetry: () => void; onStartAgain: () => void }) {
  const button = "px-3 py-1 text-xs rounded border border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors"
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center" data-testid="browser-store-closed">
      <p className="text-[12px] leading-5 max-w-[420px] text-[var(--text-secondary)]">{CLOSED_PAGE_WORDS[stands]}</p>
      {stands === 'waiting' && <button type="button" onClick={onRetry} className={button} data-testid="browser-store-retry">Try again</button>}
      {(stands === 'other-kind' || stands === 'nothing-kept') && <button type="button" onClick={onStartAgain} className={button} data-testid="browser-store-start-again">Start again</button>}
    </div>
  )
}

/**
 * What the pane shows before it has a page: a place to type, the home page
 * if there is one, the favourites, and a line on the other doors in. Nothing
 * native is drawn here, so this is plain HTML and can be anything.
 */
function StartPage(props: {
  favourites: { id: string; url: string; title: string }[]
  home: string | null
  onGo: (raw: string) => void
  onOpenFavourite: (url: string) => void
  onRemoveFavourite: (id: string) => void
  error: string | null
  /** #475: the session's account name, when the claude.ai entry applies. */
  accountLabel?: string | null
  /** #475: open the pane's account surface. Absent hides the entry. */
  onOpenAccount?: () => void
  /** P4.6 (row 58): a Codex session's account name, for the chatgpt.com entry. */
  codexAccountLabel?: string | null
  /** P4.6: open the Codex account's chatgpt.com surface. Absent hides the entry. */
  onOpenCodexAccount?: () => void
  /** P4.6: why the last open was refused, shown under the entry. */
  codexError?: string | null
  /** P4.6: why the chatgpt.com entry is not offered (the account's records were
   *  written by a newer version of the app), shown in its place. */
  codexUnavailable?: string | null
}) {
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => { inputRef.current?.focus() }, [])
  return (
    <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center px-6 py-8" data-testid="browser-start">
      <div className="w-full max-w-[520px]">
        {/* Masthead, the Agent Canvas treatment: brand art in relief beside a
            gradient wordmark. The clipped gradient also settles the old defect
            here for good — an element-level h2 colour rule cannot beat
            `background-clip: text` the way it beat the utility colour. */}
        <div className="bsp-masthead" data-testid="browser-start-masthead">
          <img className="bsp-mast-art" src={heroUrl} alt="" aria-hidden="true" data-testid="browser-start-masthead-art" />
          <h2 className="bsp-mast-word m-0">Browser</h2>
        </div>
        <p className="text-xs text-[var(--text-secondary)] mb-4">A page of your own, in the terminal&apos;s place. Type an address, or pick a favourite.</p>
        <form
          onSubmit={(e) => { e.preventDefault(); props.onGo(value) }}
          className="flex items-center gap-2"
        >
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="localhost:5173, example.com, https://…"
            spellCheck={false}
            autoComplete="off"
            className={`flex-1 min-w-0 px-3 h-8 bg-[var(--surface-panel)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] text-sm rounded border outline-none font-mono ${props.error ? 'border-[var(--status-danger)]' : 'border-[var(--border-subtle)] focus:border-[var(--brand)]'}`}
            aria-label="Address"
            data-testid="browser-start-address"
          />
          <button type="submit" className="px-3 h-8 text-sm bg-[var(--brand)] text-[var(--text-on-brand)] rounded hover:brightness-110 focus-ring" data-testid="browser-start-go">Open</button>
        </form>
        {props.error && <p className="mt-1 text-[11px] text-[var(--status-danger)]" role="alert">{props.error}</p>}

        {/* #475: the baked-in claude.ai entry — the account's artifacts, on the
            account's own signed-in partition, hosted right here in the pane. */}
        {props.onOpenAccount && (
          <button
            onClick={props.onOpenAccount}
            className="mt-4 w-full flex items-center gap-2 px-3 py-2 rounded border text-left focus-ring transition-colors"
            style={{
              borderColor: 'color-mix(in srgb, var(--brand) 42%, transparent)',
              background: 'color-mix(in srgb, var(--brand) 10%, transparent)',
            }}
            data-testid="browser-start-claudeai"
          >
            <span className="text-[var(--brand)]">{Icon.globe}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-[var(--text-primary)] truncate">claude.ai — your artifacts</span>
              <span className="block text-[10px] text-[var(--text-muted)] truncate">
                {props.accountLabel ? `As ${props.accountLabel} — signed in once, stays signed in` : 'This session’s account — signed in once, stays signed in'}
              </span>
            </span>
            <span className="ml-auto text-[10px] text-[var(--text-muted)] shrink-0">pinned</span>
          </button>
        )}

        {/* P4.6 (row 58): a Codex session's own account on chatgpt.com, on the
            account's own partition, hosted right here in the pane. */}
        {props.onOpenCodexAccount && (
          <button
            onClick={props.onOpenCodexAccount}
            className="mt-4 w-full flex items-center gap-2 px-3 py-2 rounded border text-left focus-ring transition-colors"
            style={{
              borderColor: 'color-mix(in srgb, var(--brand) 42%, transparent)',
              background: 'color-mix(in srgb, var(--brand) 10%, transparent)',
            }}
            data-testid="browser-start-chatgpt"
          >
            <span className="text-[var(--brand)]">{Icon.globe}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-[var(--text-primary)] truncate">chatgpt.com</span>
              <span className="block text-[10px] text-[var(--text-muted)] truncate">
                {props.codexAccountLabel ? `As ${props.codexAccountLabel}. Signed in once, stays signed in` : "This session's account. Signed in once, stays signed in"}
              </span>
            </span>
            <span className="ml-auto text-[10px] text-[var(--text-muted)] shrink-0">pinned</span>
          </button>
        )}
        {props.codexUnavailable && (
          <p className="mt-4 text-[11px] text-[var(--text-muted)]" data-testid="browser-start-chatgpt-unavailable">{`chatgpt.com: ${props.codexUnavailable}`}</p>
        )}
        {props.onOpenCodexAccount && props.codexError && (
          <p className="mt-1 text-[11px] text-[var(--status-danger)]" role="alert" data-testid="browser-start-chatgpt-error">{props.codexError}</p>
        )}

        {props.home && (
          <button
            onClick={() => props.onOpenFavourite(props.home!)}
            className="mt-4 w-full flex items-center gap-2 px-3 py-2 rounded border border-[var(--border-subtle)] bg-[var(--surface-panel)] hover:border-[var(--border-strong)] text-left focus-ring"
            data-testid="browser-start-home"
          >
            <span className="text-[var(--brand)]">{Icon.home}</span>
            <span className="text-xs text-[var(--text-primary)] truncate">{shortUrlLabel(props.home)}</span>
            <span className="ml-auto text-[10px] text-[var(--text-muted)]">home</span>
          </button>
        )}

        {props.favourites.length > 0 && (
          <div className="mt-4">
            <div className="text-[10px] uppercase tracking-wide text-[var(--text-muted)] mb-1.5">Favourites</div>
            <div className="flex flex-col gap-1">
              {props.favourites.map((f) => (
                <div key={f.id} className="group flex items-center gap-2 px-3 py-1.5 rounded border border-[var(--border-subtle)] bg-[var(--surface-panel)] hover:border-[var(--border-strong)]" title={f.url}>
                  <button onClick={() => props.onOpenFavourite(f.url)} className="flex-1 min-w-0 text-left focus-ring" data-testid="browser-start-favourite">
                    <div className="text-xs text-[var(--text-primary)] truncate">{f.title || shortUrlLabel(f.url)}</div>
                    {f.title && <div className="text-[10px] text-[var(--text-muted)] truncate font-mono">{shortUrlLabel(f.url)}</div>}
                  </button>
                  <button onClick={() => props.onRemoveFavourite(f.id)} className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-[var(--text-secondary)] hover:text-[var(--status-danger)] px-1" aria-label={`Remove favourite ${f.title || shortUrlLabel(f.url)}`}>{Icon.close}</button>
                </div>
              ))}
            </div>
          </div>
        )}

        <p className="mt-6 text-[10px] text-[var(--text-muted)] leading-relaxed">
          A command button can point the browser at a page too: tick <span className="text-[var(--text-primary)]">Watch for a page</span> on a
          command that starts a server, or make an <span className="text-[var(--text-primary)]">Open a page</span> button. Pages open here in a
          sandbox with every permission off; for anything that needs more, use <span className="text-[var(--text-primary)]">open in your real browser</span>.
        </p>
      </div>
    </div>
  )
}
