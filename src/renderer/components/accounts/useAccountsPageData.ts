// What the Accounts page shows, read from the app.
// The loading half of the Account usage page, which this page replaces,
// lifted as a hook with its behaviour unchanged:
//  - Claude Code's account list, each account's credential state and last
//    known reading (local reads), then the usage stream; the page shows what
//    main holds (#509), and while it is on screen it takes main's figures
//    again every HELD_REREAD_MS; it asks for a reading only through Refresh,
//    on one account whose reading is more than 6 hours old or says No reading
//    since reset (refreshUsage; main decides whether to read:
//    account-usage.ts readUsageOnAsk);
//  - Codex's accounts from the registry, their usage streamed from main, the
//    stream stopped when the page closes, reloaded on window focus at most
//    every FOCUS_REFRESH_MS, and one account read again when the registry
//    changes it;
//  - what the page last showed is kept while the app runs, so the next
//    opening draws at once; lines are placed once the readings settle, or
//    once none has arrived for SETTLE_CAP_MS.
// Added for the page: each profile's claude.ai web session and its saved
// sign-in settings (accountWeb.webStatus: a local read, no CLI run), read
// again when a sign-in in an in-app pane lands; while a claude.ai sign-in
// runs, its phase every second (what the line says, with Cancel); each Codex
// account's chatgpt.com session (the codexWeb store); the tabs running on
// each account, and Settings' reconcile of a profile whose sign-in finished
// after its add-account poll gave up. Nothing here reads a machine itself:
// 2.1.3-beta.32 (#540) the bar's Machines row takes the machines and their
// last reads the app already holds (hostAccountsStore, read again when the
// page is shown: main answers from what it holds, no exec), and the sign-in
// tabs open now.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ProfileAuthInfo } from '../../../shared/account-auth'
import type { AccountProfile } from '../../../shared/account-types'
import { isWebSessionAccountId, isWebSignInMode, type AccountWebSession, type AuthBrowser, type CliAuthMethod, type WebSignInMode } from '../../../shared/account-web-session'
import type { AccountsSnapshot, ProviderAccountUsageView, ProviderId } from '../../../shared/providers'
import type { AccountUsage, UsageRefreshResult } from '../../../shared/usage-types'
import { useClaudeOff } from '../../lib/claudeOff'
import { usesCodex } from '../../onboarding/provider-choice'
import { useSettingsStore } from '../../stores/settingsStore'
import { useSessionsBesidesFigures } from '../../lib/sessionsOn'
import { useAccountProfilesStore } from '../../stores/accountProfilesStore'
import { useCodexWebStore } from '../../stores/codexWebStore'
import { useHostAccountsStore } from '../../stores/hostAccountsStore'
import { usePageKeep, useSurfaceOnScreen } from '../../stores/paneOcclusionStore'
import {
  claudeSessionsOnProfile, managedListProviders, providerView, selectProviderAccounts, sessionTitle, useProviderAccountsStore,
  type AccountSessionFacts,
} from '../../stores/providerAccountsStore'
import { sessionProviderAccount } from '../../utils/accountChip'
import { sessionMachine } from '../../utils/hostAccounts'
import type { AccountMachinesData } from './machineRows'
import { PROFILES_PROVIDER } from './ledger'
import { accountContextOf, accountViewsOf } from '../../../shared/account-views'
import { useAccountSessions, type AccountTab } from './useAccountSessions'
import { refreshUsageBridge } from './accountsApi'
import { refreshKeyOf, type AccountKey, type AccountsPageData, type WebSignInRun } from './model'

/** The registry provider whose usage main streams to the page (Codex's). */
const STREAMED_PROVIDER: ProviderId = 'codex'

/** A window focus reloads the page's Codex views at most this often. */
export const FOCUS_REFRESH_MS = 60_000
/** Review F8: once no reading has arrived for
 *  this long while a stream still runs, the lines are placed by what has
 *  arrived, so one stream that never ends cannot hold every line's place. */
export const SETTLE_CAP_MS = 20_000
/** #509: how often the page, while it is on screen, takes main's figures
 *  again (an open session's newest reading, a background check's): a read of
 *  what main holds, never a request to Anthropic. A page tab kept open behind
 *  another tab takes none, and takes them once as soon as it is shown again. */
export const HELD_REREAD_MS = 10_000
/** While a claude.ai sign-in runs, its phase is read this often (it is
 *  human-paced: SSO, MFA). */
export const WEB_SIGN_IN_POLL_MS = 1_000
/** The account list failed to load: what the page says (the old page's words). */
export const LOAD_ERROR_LINE = 'The page tries again by itself.'
/** In the registry-change bookkeeping: the stream read this account, before
 *  its sign-in state was known here. */
const READ_BY_STREAM = 'read-by-stream'

/** What the page last showed, kept while the app runs (never saved). Claude
 *  Code's part is dropped while Claude Code is off, and Codex's while it is
 *  off, so nothing of a switched-off provider is shown from here. */
interface PageMemory {
  profiles: AccountProfile[] | null
  auth: Record<string, ProfileAuthInfo>
  usage: Record<string, AccountUsage>
  lastOkAt: Record<string, number>
  views: Record<string, ProviderAccountUsageView>
  web: Record<string, AccountWebSession | null>
  cliAuthMethod: Record<string, CliAuthMethod>
  authBrowser: Record<string, AuthBrowser>
  webSignInMode: Record<string, WebSignInMode>
}
const empty = (): PageMemory => ({ profiles: null, auth: {}, usage: {}, lastOkAt: {}, views: {}, web: {}, cliAuthMethod: {}, authBrowser: {}, webSignInMode: {} })
const memory: PageMemory = empty()

/** Forget what the page last showed: the next opening starts from nothing. */
export function forgetAccountsPageData(): void {
  Object.assign(memory, empty())
}

/** 2.1.3-beta.33 (#550): what the page last showed, read only, for the
 *  Switch Account menu and dialog, which list the same figures without a
 *  reading of their own. Empty until the page has been shown this run. */
export type AccountsPageShown = Readonly<Pick<PageMemory, 'profiles' | 'auth' | 'usage' | 'lastOkAt' | 'views'>>
export function accountsPageShown(): AccountsPageShown {
  return { profiles: memory.profiles, auth: memory.auth, usage: memory.usage, lastOkAt: memory.lastOkAt, views: memory.views }
}

/** The tabs running on each account now: by title, and as the merge's tab
 *  source (useAccountSessions), with their ids. 2.1.3-beta.33 (#550): the
 *  page's own rule, exported so the Switch Account list counts In use as
 *  the page does. */
export function accountTabs(
  profiles: readonly AccountProfile[] | null,
  sessions: readonly AccountTabSession[],
  snapshot: AccountsSnapshot | null,
): { running: Record<string, string[]>; tabs: AccountTab[] } {
  const out: Record<string, string[]> = {}
  const list: AccountTab[] = []
  const primaryId = (profiles ?? []).find((p) => p.isPrimary)?.id
  for (const p of profiles ?? []) {
    const on = claudeSessionsOnProfile(sessions, p.id, primaryId)
    if (on.length) out[`${PROFILES_PROVIDER}:${p.id}`] = on.map(sessionTitle)
    for (const s of on) list.push({ sessionId: s.id, providerId: PROFILES_PROVIDER, accountId: p.id, title: sessionTitle(s) })
  }
  const registry = new Set(managedListProviders(snapshot).map((p) => p.providerId))
  for (const s of sessions) {
    if (s.shellOnly || s.ptyExited || s.neverStarted) continue
    const a = sessionProviderAccount(s, snapshot)
    if (!a || !registry.has(a.providerId)) continue
    const key = `${a.providerId}:${a.id}`
    ;(out[key] ??= []).push(sessionTitle(s))
    list.push({ sessionId: s.id, providerId: a.providerId, accountId: a.id, title: sessionTitle(s) })
  }
  // Every other live tab (an SSH tab: the page names accounts for This
  // computer's tabs only), with no account: the merge takes the one the
  // app's record names for it (useAccountSessions tabsWithRecord), so an
  // account used over SSH has its pill, its band and its Running line.
  const listed = new Set(list.map((t) => t.sessionId))
  for (const s of sessions) {
    if (s.shellOnly || s.ptyExited || s.neverStarted || listed.has(s.id)) continue
    list.push({ sessionId: s.id, providerId: s.provider ?? PROFILES_PROVIDER, accountId: '', title: sessionTitle(s) })
  }
  return { running: out, tabs: list }
}

/** A tab as accountTabs reads it. */
type AccountTabSession = AccountSessionFacts & { providerAccountId?: string; sessionType?: 'local' | 'ssh' }

const withId = (set: ReadonlySet<string>, id: string): Set<string> => new Set(set).add(id)

/** The page's input, and what its actions need to bring a line up to date. */
export interface AccountsPageSource {
  data: Omit<AccountsPageData, 'now'>
  /** One profile's figure again from main (after a sign-in again). */
  refreshProfile: (profileId: string) => Promise<void>
  /** Refresh: one account's usage read now in main; its answer merged as
   *  any other reading. Main's answer, or null when none came. */
  refreshUsage: (key: AccountKey) => Promise<UsageRefreshResult | null>
  /** One account's web session again (after a web sign-in or sign-out). */
  refreshWeb: (key: AccountKey) => Promise<void>
  /** The account list again (Try again; after a change to the list). */
  reload: () => void
  /** A claude.ai sign-in for this profile has started: its phase is read
   *  while it runs. Main runs one at a time, so a second never takes the
   *  first one's place (main refuses it). */
  trackWebSignIn: (profileId: string) => void
  /** That profile's claude.ai sign-in ended: it stops being followed. Another
   *  profile's still running is left as it is. */
  clearWebSignIn: (profileId: string) => void
}

export function useAccountsPageData(): AccountsPageSource {
  // D5: with Claude Code switched off the page reads nothing of it.
  const claudeOff = useClaudeOff()
  // Codex has lines only once it is answered on.
  const codexOn = useSettingsStore((s) => usesCodex(s.settings))
  const savedViews = useSettingsStore((s) => s.settings.accountViews)
  const savedContext = useSettingsStore((s) => s.settings.accountContext)
  const accountViews = useMemo(() => accountViewsOf(savedViews), [savedViews])
  const context = useMemo(() => accountContextOf(savedContext, accountViews), [savedContext, accountViews])
  const colourOverrides = useSettingsStore((s) => s.settings.accountColourOverrides)
  const signInOpenTarget = useSettingsStore((s) => s.settings.signInOpenTarget)
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const streamedAccounts = useMemo(() => selectProviderAccounts(snapshot, STREAMED_PROVIDER), [snapshot])
  const sessions = useSessionsBesidesFigures()
  const codexWeb = useCodexWebStore((s) => s.byAccount)
  const codexWebSigningIn = useCodexWebStore((s) => s.signingIn)

  const [profiles, setProfiles] = useState<AccountProfile[] | null>(() => (claudeOff ? null : memory.profiles))
  const [usage, setUsage] = useState<Record<string, AccountUsage>>(() => (claudeOff ? {} : memory.usage))
  const [auth, setAuth] = useState<Record<string, ProfileAuthInfo>>(() => (claudeOff ? {} : memory.auth))
  const [lastOkAt, setLastOkAt] = useState<Record<string, number>>(() => (claudeOff ? {} : memory.lastOkAt))
  const [web, setWeb] = useState<Record<string, AccountWebSession | null>>(() => (claudeOff ? {} : memory.web))
  const [webUnread, setWebUnread] = useState<ReadonlySet<string>>(() => new Set())
  const [cliAuthMethod, setCliAuthMethod] = useState<Record<string, CliAuthMethod>>(() => (claudeOff ? {} : memory.cliAuthMethod))
  const [authBrowser, setAuthBrowser] = useState<Record<string, AuthBrowser>>(() => (claudeOff ? {} : memory.authBrowser))
  const [webSignInMode, setWebSignInMode] = useState<Record<string, WebSignInMode>>(() => (claudeOff ? {} : memory.webSignInMode))
  const [webSignIn, setWebSignIn] = useState<WebSignInRun | null>(null)
  // A claude.ai sign-in the page is following (its phase, main's notice) is
  // unfinished: its page is pinned, not closed, when another page opens.
  usePageKeep(webSignIn !== null)
  // True while a stream is in flight: a line with no reading yet is pending
  // while it streams, and "couldn't load" once it has settled.
  const [streaming, setStreaming] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [views, setViews] = useState<Record<string, ProviderAccountUsageView>>(() => (codexOn ? memory.views : {}))
  const [codexStreaming, setCodexStreaming] = useState(codexOn)
  // Main answered that Codex is off (switched off in between): no lines.
  const [codexStreamOff, setCodexStreamOff] = useState(false)
  // Generation guards, one per provider: a newer load supersedes one in
  // flight, so a late result from the earlier stream is ignored.
  const claudeGen = useRef(0)
  const codexGen = useRef(0)
  // A Claude Code load is under way: the quiet re-read waits for it.
  const claudeInFlight = useRef(false)
  // The Codex accounts (and each one's sign-in state) as of the last stream
  // or registry change handled, so a change after it reads that account again.
  const codexSeen = useRef<Map<string, string>>(new Map())
  const streamedRef = useRef(streamedAccounts)
  streamedRef.current = streamedAccounts

  const loadClaude = useCallback(async (opts: { quiet?: boolean } = {}) => {
    const gen = ++claudeGen.current
    if (claudeOff) {
      setUsage({}); setAuth({}); setLastOkAt({}); setProfiles([]); setWeb({}); setCliAuthMethod({}); setAuthBrowser({}); setWebSignInMode({})
      setLoadError(false)
      setStreaming(false)
      return
    }
    claudeInFlight.current = true
    if (!opts.quiet) setStreaming(true)
    setLoadError(false)
    try {
      const [profs, authList, last] = await Promise.all([
        window.electronAPI.accountProfiles.list(),
        // A quiet re-read does not log the duplicate warning again (#509).
        (opts.quiet ? window.electronAPI.accountProfiles.authInfo({ quiet: true }) : window.electronAPI.accountProfiles.authInfo()).catch(() => [] as ProfileAuthInfo[]),
        // #445: each profile's last known figure, kept in main (no network,
        // no credential read), so every line is drawn at once.
        Promise.resolve()
          .then(() => window.electronAPI.accountUsage.lastKnown?.() ?? [])
          .catch(() => [] as AccountUsage[]),
      ])
      if (claudeGen.current !== gen) return
      setProfiles(profs)
      setAuth(Object.fromEntries(authList.map((a) => [a.profileId, a])))
      const known = (Array.isArray(last) ? last : []).filter((u): u is AccountUsage =>
        !!u && typeof u.profileId === 'string' && u.status === 'ok' && Array.isArray(u.buckets) && typeof u.fetchedAt === 'number')
      if (known.length > 0) {
        setUsage((prev) => {
          const next = { ...prev }
          for (const u of known) if (!next[u.profileId]) next[u.profileId] = u
          return next
        })
        setLastOkAt((prev) => {
          const next = { ...prev }
          for (const u of known) if (u.buckets.length > 0 && !((next[u.profileId] ?? -Infinity) >= u.fetchedAt)) next[u.profileId] = u.fetchedAt
          return next
        })
      }
      // Each account's usage streams in as it resolves (plan P3).
      await window.electronAPI.accountUsage.fetchAllStream((u) => {
        if (claudeGen.current !== gen) return
        setUsage((prev) => ({ ...prev, [u.profileId]: u }))
        if (u.status === 'ok' && u.buckets.length > 0) setLastOkAt((prev) => ({ ...prev, [u.profileId]: u.fetchedAt }))
      })
    } catch {
      // A rejected list or stream must not leave the page animating.
      if (claudeGen.current === gen) { setLoadError(true); setProfiles((prev) => prev ?? []) }
    } finally {
      if (claudeGen.current === gen) {
        setStreaming(false)
        claudeInFlight.current = false
      }
    }
  }, [claudeOff])

  // #509: the stream starts no Codex usage read; it shows what main holds
  // (a read is asked for only through Refresh: refreshUsage).
  const loadCodex = useCallback(async () => {
    const gen = ++codexGen.current
    setCodexStreamOff(false)
    codexSeen.current = new Map(streamedRef.current.map((a) => [a.id, a.lastKnownAuthState]))
    if (!codexOn) { setViews({}); setCodexStreaming(false); return }
    setCodexStreaming(true)
    try {
      const api = window.electronAPI?.providerAccounts
      if (!api?.usageStream) return
      const r = await api.usageStream(STREAMED_PROVIDER, (view) => {
        if (codexGen.current !== gen || !view || typeof view.accountId !== 'string') return
        if (!codexSeen.current.has(view.accountId)) codexSeen.current.set(view.accountId, READ_BY_STREAM)
        setViews((prev) => ({ ...prev, [view.accountId]: view }))
      })
      if (codexGen.current === gen && r && r.ok === true && r.provider === 'off') setCodexStreamOff(true)
    } catch {
      // A failed stream leaves the unresolved lines to read again, one each.
    } finally {
      if (codexGen.current === gen) setCodexStreaming(false)
    }
  }, [codexOn])

  useEffect(() => { void loadClaude() }, [loadClaude])
  useEffect(() => { void loadCodex() }, [loadCodex])
  // #509: main's figures again, quietly, while the page is on screen; a page
  // tab kept behind another takes none, and takes them once when shown again.
  const onScreen = useSurfaceOnScreen()
  const shownBefore = useRef(onScreen)
  useEffect(() => {
    const wasShown = shownBefore.current
    shownBefore.current = onScreen
    if (claudeOff || !onScreen) return
    if (!wasShown && !claudeInFlight.current) void loadClaude({ quiet: true })
    const timer = setInterval(() => { if (!claudeInFlight.current) void loadClaude({ quiet: true }) }, HELD_REREAD_MS)
    return () => clearInterval(timer)
  }, [claudeOff, loadClaude, onScreen])
  // Usage track MP8: the page closing stops its Codex stream in main.
  useEffect(() => () => {
    try { void window.electronAPI?.providerAccounts?.usageStreamStop?.(STREAMED_PROVIDER)?.catch(() => {}) } catch { /* the page is going anyway */ }
  }, [])
  // Coming back to the window reloads Codex, quietly, at most once per
  // FOCUS_REFRESH_MS. Claude Code's figures are main's, taken again above.
  const lastFocusLoad = useRef(Date.now())
  useEffect(() => {
    const onFocus = () => {
      const t = Date.now()
      if (t - lastFocusLoad.current < FOCUS_REFRESH_MS) return
      lastFocusLoad.current = t
      void loadCodex()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [loadCodex])

  // One account's figure again from main (after a sign-in again), never a
  // request to Anthropic (#509).
  const refreshProfile = useCallback(async (profileId: string) => {
    try {
      const one = await window.electronAPI.accountUsage.fetchOne(profileId)
      if (one) {
        setUsage((prev) => ({ ...prev, [profileId]: one }))
        if (one.status === 'ok' && one.buckets.length > 0) setLastOkAt((prev) => ({ ...prev, [profileId]: one.fetchedAt }))
      }
    } catch { /* the line keeps what it had */ }
  }, [])

  // Refresh (owner, 12 Dec 2026): one account read now in main, which
  // decides whether to; its answer merged as refreshProfile merges one.
  const [refreshing, setRefreshing] = useState<ReadonlySet<string>>(() => new Set())
  const refreshUsage = useCallback(async (key: AccountKey): Promise<UsageRefreshResult | null> => {
    const k = refreshKeyOf(key)
    setRefreshing((prev) => withId(prev, k))
    try {
      const bridge = refreshUsageBridge()
      const r = bridge ? await bridge({ source: key.source, id: key.id }) : null
      if (r && r.ok === true) {
        const one = r.usage
        if (key.source === 'profile' && one) {
          setUsage((prev) => ({ ...prev, [key.id]: one }))
          if (one.status === 'ok' && one.buckets.length > 0) setLastOkAt((prev) => ({ ...prev, [key.id]: one.fetchedAt }))
        }
        const view = r.view
        if (key.source === 'registry' && view) setViews((prev) => ({ ...prev, [key.id]: view }))
      }
      return r ?? null
    } catch {
      return null
    } finally {
      setRefreshing((prev) => { if (!prev.has(k)) return prev; const next = new Set(prev); next.delete(k); return next })
    }
  }, [])

  // An account the registry changed shows what main holds for it again.
  const refreshCodexOne = useCallback(async (accountId: string) => {
    try {
      const r = await window.electronAPI.providerAccounts.usageOne(accountId)
      if (r && r.ok === true && r.usage) setViews((prev) => ({ ...prev, [accountId]: r.usage }))
    } catch { /* the line keeps what it had */ }
  }, [])

  // The registry changed after the stream: an account added since, or one
  // whose sign-in state changed, reads again, that account alone. A parked
  // account reads nothing.
  useEffect(() => {
    if (!codexOn || codexStreaming) return
    const seen = codexSeen.current
    for (const a of streamedAccounts) {
      if (a.lifecycle === 'inactive') continue
      const before = seen.get(a.id)
      if (before === READ_BY_STREAM) continue
      if (before === undefined || before !== a.lastKnownAuthState) void refreshCodexOne(a.id)
    }
    codexSeen.current = new Map(streamedAccounts.map((a) => [a.id, a.lastKnownAuthState]))
  }, [streamedAccounts, codexOn, codexStreaming, refreshCodexOne])

  // Each profile's claude.ai web session and saved sign-in flow: a local
  // read, once per account the page has not read yet.
  const readProfileWeb = useCallback(async (profileId: string) => {
    try {
      const r = await window.electronAPI.accountWeb.webStatus(profileId)
      if (r && r.ok) {
        setWeb((prev) => ({ ...prev, [profileId]: (r.web ?? null) as AccountWebSession | null }))
        const method = r.authMethod
        if (method) setCliAuthMethod((prev) => ({ ...prev, [profileId]: method }))
        const browser = r.authBrowser
        if (browser) setAuthBrowser((prev) => ({ ...prev, [profileId]: browser }))
        const mode = r.webSignInMode
        if (isWebSignInMode(mode)) setWebSignInMode((prev) => ({ ...prev, [profileId]: mode }))
        setWebUnread((prev) => { if (!prev.has(profileId)) return prev; const next = new Set(prev); next.delete(profileId); return next })
      } else {
        setWebUnread((prev) => withId(prev, profileId))
      }
    } catch {
      setWebUnread((prev) => withId(prev, profileId))
    }
  }, [])
  const profileIds = (profiles ?? []).map((p) => p.id).join('\n')
  useEffect(() => {
    if (claudeOff || !profileIds) return
    for (const id of profileIds.split('\n')) void readProfileWeb(id)
  }, [claudeOff, profileIds, readProfileWeb])
  // A sign-in in a session's browser pane (#439) finishes outside the page:
  // main says when an account's pane is signed in, and its line reads again.
  useEffect(() => {
    if (claudeOff) return
    const off = window.electronAPI.accountWeb?.onPaneState?.((st) => {
      if (!st || typeof st.profileId !== 'string') return
      if (st.authed === true) void readProfileWeb(st.profileId)
      // The account may be active again by it (#910).
      if (st.signInDone) void loadClaude()
    })
    return () => { if (typeof off === 'function') off() }
  }, [claudeOff, readProfileWeb])

  // While a claude.ai sign-in runs: its phase and main's live notice (a
  // browser check in progress), read every WEB_SIGN_IN_POLL_MS.
  const webSignInFor = webSignIn?.profileId ?? null
  useEffect(() => {
    if (!webSignInFor) return
    let stopped = false
    const t = setInterval(() => {
      void Promise.resolve()
        .then(() => window.electronAPI.accountWeb.signInState())
        .then((r) => {
          if (stopped || !r || !r.ok) return
          const notice = typeof r.state?.notice === 'string' && r.state.notice ? r.state.notice : undefined
          setWebSignIn((prev) => (prev && prev.profileId === webSignInFor ? { profileId: webSignInFor, phase: String(r.state?.phase ?? prev.phase), ...(notice ? { notice } : {}) } : prev))
        })
        .catch(() => { /* the next read tries again */ })
    }, WEB_SIGN_IN_POLL_MS)
    return () => { stopped = true; clearInterval(t) }
  }, [webSignInFor])
  const trackWebSignIn = useCallback((profileId: string) => {
    setWebSignIn((prev) => (prev && prev.profileId !== profileId ? prev : { profileId, phase: 'launching' }))
  }, [])
  const clearWebSignIn = useCallback((profileId: string) => {
    setWebSignIn((prev) => (prev?.profileId === profileId ? null : prev))
  }, [])

  // Each Codex account's chatgpt.com session, as its Settings row read it;
  // a sign-in main is still running shows again.
  const enabledStreamed = !!providerView(snapshot, STREAMED_PROVIDER)?.enabled
  const webIds = streamedAccounts.filter((a) => isWebSessionAccountId(a.id)).map((a) => a.id).join('\n')
  useEffect(() => {
    if (!codexOn || !enabledStreamed || !webIds) return
    for (const id of webIds.split('\n')) void useCodexWebStore.getState().refresh(id)
  }, [codexOn, enabledStreamed, webIds])
  useEffect(() => { if (codexOn) void useCodexWebStore.getState().restore() }, [codexOn])

  // On open, reconcile any profile whose setup is unfinished (Settings,
  // Accounts did the same): the sign-in may have finished after the add
  // account poll's window, so its own sign-in file is read again.
  useEffect(() => {
    if (claudeOff) return
    let cancelled = false
    void (async () => {
      const incomplete = useAccountProfilesStore.getState().profiles.filter((p) => !p.accountEmail)
      if (incomplete.length === 0) return
      let found = false
      for (const p of incomplete) {
        try {
          const res = await window.electronAPI.accountProfiles?.refreshIdentity?.(p.id)
          if (res && res.email) found = true
        } catch { /* best effort */ }
      }
      if (found && !cancelled) {
        await useAccountProfilesStore.getState().hydrate()
        if (!cancelled) void loadClaude({ quiet: true })
      }
    })()
    return () => { cancelled = true }
  }, [claudeOff, loadClaude])

  // Keep what the page shows for its next opening.
  useEffect(() => {
    memory.profiles = claudeOff ? null : profiles
    memory.usage = claudeOff ? {} : usage
    memory.auth = claudeOff ? {} : auth
    memory.lastOkAt = claudeOff ? {} : lastOkAt
    memory.web = claudeOff ? {} : web
    memory.cliAuthMethod = claudeOff ? {} : cliAuthMethod
    memory.authBrowser = claudeOff ? {} : authBrowser
    memory.webSignInMode = claudeOff ? {} : webSignInMode
  }, [claudeOff, profiles, usage, auth, lastOkAt, web, cliAuthMethod, authBrowser, webSignInMode])
  useEffect(() => { memory.views = codexOn ? views : {} }, [codexOn, views])

  // Settle, then place: every stream finished, or none has delivered for
  // SETTLE_CAP_MS (each reading that arrives starts the wait again).
  const claudeSettled = claudeOff || (profiles !== null && !streaming)
  const settled = claudeSettled && !codexStreaming
  const [stalled, setStalled] = useState(false)
  useEffect(() => {
    setStalled(false)
    if (settled) return
    const t = setTimeout(() => setStalled(true), SETTLE_CAP_MS)
    return () => clearTimeout(t)
  }, [settled, usage, views])

  // The tabs running on each account now: by title, and (2.1.3-beta.31,
  // #534) as the merge's tab source, with their ids.
  const { running, tabs } = useMemo(() => accountTabs(profiles, sessions, snapshot), [profiles, sessions, snapshot])
  const merged = useAccountSessions(tabs)

  // 2.1.3-beta.32 (#540): the machines, their last reads and the sign-in tabs
  // open now, for the bar's Machines row; read again each time it is shown.
  const hostMachines = useHostAccountsStore((s) => s.machines)
  const hostReads = useHostAccountsStore((s) => s.byProvider)
  useEffect(() => { if (onScreen) void useHostAccountsStore.getState().load({ force: true }) }, [onScreen])
  const machines = useMemo((): AccountMachinesData => {
    const signingIn: AccountMachinesData['signingIn'][number][] = []
    for (const s of sessions) {
      if (!s.remoteAccountSignIn || s.ptyExited) continue
      const m = sessionMachine(s, hostMachines)
      const accountId = s.providerAccountId ?? s.profileId
      if (m && accountId) signingIn.push({ did: m.did, providerId: s.provider ?? PROFILES_PROVIDER, accountId })
    }
    return { machines: hostMachines, reads: hostReads, signingIn }
  }, [sessions, hostMachines, hostReads])

  const refreshWeb = useCallback(async (key: AccountKey) => {
    if (key.source === 'profile') await readProfileWeb(key.id)
    else await useCodexWebStore.getState().refresh(key.id)
  }, [readProfileWeb])
  const reload = useCallback(() => { void loadClaude() }, [loadClaude])

  const registryOn = codexOn && !codexStreamOff
  const data: Omit<AccountsPageData, 'now'> = {
    platform: (window.electronPlatform as AccountsPageData['platform']) ?? 'win32',
    profiles: {
      on: !claudeOff,
      list: claudeOff ? [] : profiles,
      loadError: loadError ? LOAD_ERROR_LINE : null,
      auth,
      usage,
      lastOkAt,
      web,
      webUnread: [...webUnread],
      cliAuthMethod,
      authBrowser,
      webSignInMode,
      signInOpenTarget: signInOpenTarget === 'window' || signInOpenTarget === 'pane' ? signInOpenTarget : null,
      webSignIn: claudeOff ? null : webSignIn,
      colourOverrides,
    },
    registry: {
      on: registryOn,
      usage: registryOn ? views : {},
      web: registryOn ? codexWeb : {},
      webSigningIn: registryOn ? codexWebSigningIn : null,
    },
    accounts: snapshot,
    running,
    reading: (!claudeOff && streaming) || codexStreaming,
    settled: settled || stalled,
    sessions: merged.sessions,
    machineNames: merged.machineNames,
    machines,
    views: accountViews,
    context,
    refreshing,
  }
  return { data, refreshProfile, refreshUsage, refreshWeb, reload, trackWebSignIn, clearWebSignIn }
}
