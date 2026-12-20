import { ipcMain, BrowserWindow, type WebContents } from 'electron'
import { IPC } from '../../shared/ipc-channels'
import { setActiveSessionId } from '../active-session'
import type {
  GitHubConfig,
  RepoCache,
  RendererProfilePatch,
  ReauthResult,
  SessionGitHubIntegration,
  DeviceCodeResponse,
} from '../../shared/github-types'
import type { SavedSession } from '../../shared/types'
import {
  GitHubConfigStore,
  GitHubConfigUnreadableError,
  GitHubConfigWriteError,
} from '../github/github-config-store'
import { migrateGitHubConfig } from '../github/github-config-migrate'
import { applySettingsPatch } from '../github/github-settings-patch'
import { AuthProfileStore, pickRendererProfilePatch } from '../github/auth/auth-profile-store'
import { ghAuthStatus, ghAuthToken, defaultGhRun } from '../github/auth/gh-cli-delegate'
import { requestDeviceCode, pollForAccessToken } from '../github/auth/oauth-device-flow'
import { verifyToken, probeRepoAccess } from '../github/auth/pat-verifier'
import { scopesToCapabilities } from '../github/auth/capability-mapper'
import { detectRepoFromCwd, defaultGitRun } from '../github/session/repo-detector'
import { branchOf } from '../github/session/branch-from-head'
import { lookAtLocalGit } from '../github/session/local-git-look'
import { isGitNotAnswered } from '../github/session/git-not-answered'
import { runsElsewhere, NOT_READ } from '../github/session/runs-elsewhere'
import { validateSlug } from '../github/security/slug-validator'
import { CacheStore } from '../github/cache/cache-store'
import { EtagCache } from '../github/client/etag-cache'
import { RateLimitShield } from '../github/client/rate-limit-shield'
import { githubFetch } from '../github/client/github-fetch'
import {
  fetchPRByBranch,
  fetchPRReviews,
  fetchWorkflowRuns,
} from '../github/client/rest-fallback'
import {
  SyncOrchestrator,
  type SyncStateEvent,
} from '../github/session/sync-orchestrator'
import { NotificationsPoller } from '../github/session/notifications-poller'
import { buildSessionContext } from '../github/session/session-context-service'
import { extractFileSignals } from '../github/session/tool-call-inspector'
import { scanTranscriptMessages } from '../github/session/transcript-scanner'
import { loadSessionTranscriptEvents } from '../github/session/codex-rollout-loader'
import { emptyGitHubConfig, DEFAULT_AUTH_FEATURE_TOGGLES } from '../../shared/github-constants'
import { buildOAuthScopeString } from '../github/auth/oauth-scope'
import { reauthPlanForProfile } from '../github/auth/reauth-plan'
import { updateSessionMeta } from '../session-registry'
import { emitPrMerged } from '../channel-emitters'
import { AiUsageScheduler } from '../github/copilot-usage'
import { readConfig } from '../config-manager'
import { logWarn } from '../debug-logger'
import { appWindowSender } from './trusted-sender'
import { sendToAppWindow, setGitHubSyncStopper } from '../github/sync-lifecycle'

// Binds repo + branch into the session registry without touching the label
// that pty-manager set at spawn time. updateSessionMeta's patch type makes
// label optional, so the spread-merge preserves the spawn-set human label.
function bindGitHubMeta(id: string, repo: string, branch: string): void {
  updateSessionMeta({ id, repo, branch })
}

type LoadSessions = () => Promise<SavedSession[]>
type SaveSessions = (sessions: SavedSession[]) => Promise<void>

interface RegisterDeps {
  /** The folder github-config.json and github-cache.json live in (CONFIG). A
   *  function is asked at each use, so the files follow a CONFIG folder that
   *  moves while the app runs (first-run setup). */
  resourcesDir: string | (() => string)
  getWindow: () => BrowserWindow | null
  loadSessions: LoadSessions
  saveSessions: SaveSessions
  /** P3.12 (row 65): the rollout a Codex session's watcher holds (pty-manager),
   *  which its Session Context reads; absent = none. */
  codexRolloutFor?: (sessionId: string) => { path: string; sessionsDir: string } | null
  /** The helper's own record of the tab: true while the tab was last started
   *  through the helper (remote-helper isRemoteHelperTab), also once that start
   *  failed. With the saved session's type it says which sessions run on another
   *  machine (github/session/runs-elsewhere.ts), and those are read nowhere here. */
  isRemoteTab: (sessionId: string) => boolean
}

/** What a refused request on an `{ ok }` channel is answered. */
const NOT_APP_WINDOW = Object.freeze({ ok: false as const, error: 'not-app-window' })

/**
 * The answer to an account edit that changed nothing because of
 * github-config.json itself: the file is there but could not be read, or it
 * read and the save then failed. Either way the answer is that error's one
 * fixed sentence (github-config-store.ts), which names the file and never its
 * path, in the `{ ok }` shape, so the dialog or the settings page shows it
 * instead of an opaque rejected call. What failed is in the log, written
 * where it happened. Any other failure is raised as it always was.
 */
function refusedAnswer(err: unknown): { ok: false; error: string } {
  if (err instanceof GitHubConfigUnreadableError) {
    logWarn('[github] an account edit was refused: github-config.json could not be read')
    return { ok: false, error: err.message }
  }
  if (err instanceof GitHubConfigWriteError) {
    logWarn('[github] an account edit was not saved: the write of github-config.json failed')
    return { ok: false, error: err.message }
  }
  throw err
}

interface OAuthFlow {
  deviceCode: string
  intervalSec: number
  scope: string
  cancelled: boolean
  /** The id of the webContents whose document started the sign-in (#504). */
  owner: number
}

// Lightweight branch-only read for orchestrator registration. readLocalGitState
// runs status + stash + log + ahead/behind — far more than we need when we
// only want the current branch. The branch is read from the repository's HEAD
// file by the file thread (branch-from-head.ts, 2.1.3-beta.40), and only a case
// the file cannot answer with certainty starts a single `git rev-parse`.
async function readCurrentBranch(cwd: string | undefined): Promise<string> {
  if (!cwd) return 'main'
  try {
    // A detached HEAD has no branch — fall back to 'main' rather
    // than passing a non-branch name to the sync fetchers.
    return (await branchOf(cwd, defaultGitRun)) ?? 'main'
  } catch {
    return 'main'
  }
}

/**
 * Registers IPC handlers for all GitHub-sidebar channels. The handlers are
 * the glue between renderer calls and the main-process modules in
 * src/main/github/**.
 *
 * Data-path handlers (GITHUB_DATA_GET, GITHUB_SYNC_*) now drive a live
 * SyncOrchestrator. The remaining stubs (SESSION_CONTEXT_GET, PR_MERGE,
 * ACTIONS_RERUN, REVIEW_REPLY, NOTIF_MARK_READ) depend on section-side
 * machinery that lands in PR 3b alongside the populated panel sections.
 */
export interface GitHubHandlersHandle {
  orchestrator: SyncOrchestrator
  resolveSessionIdFromWindow: () => string | null
  setFocusedSessionResolver: (fn: () => string | null) => void
}

export function registerGitHubHandlers(deps: RegisterDeps): GitHubHandlersHandle {
  const configStore = new GitHubConfigStore(deps.resourcesDir)

  // Does this session run on another machine? Asked FIRST by every door below that
  // runs git, opens a conversation, sends a GitHub request for a session or
  // registers a sync, and answered from main's own records (runs-elsewhere.ts),
  // never from the window's word. A session that runs elsewhere is read nowhere
  // here and the door answers notRead. A session's git is read where it runs, or
  // not at all.
  // A door that has loaded the saved sessions already asks with its own list
  // (elsewhereIn); the others ask here. The helper's record is asked first, every time
  // (it is in memory and is how a tab started on a machine is caught). Only then the
  // saved type, which is read from disk (the saved file is parsed on the main thread)
  // once for each session: the Local Git read asks every 15 seconds while the panel is
  // open, and a session's type does not change after it is created. A session that is
  // not saved yet is not remembered, so it is looked up again at its next question.
  // Asking is the guard: a session that runs elsewhere is dropped from the orchestrator
  // at once, so a session enabled here and then started on a machine keeps no tick.
  const SAVED_TYPES_MAX = 512
  const savedTypeOf = new Map<string, SavedSession['sessionType']>()
  const rememberSavedType = (session: Pick<SavedSession, 'id' | 'sessionType'>): void => {
    savedTypeOf.delete(session.id)
    savedTypeOf.set(session.id, session.sessionType === 'ssh' ? 'ssh' : 'local')
    if (savedTypeOf.size > SAVED_TYPES_MAX) {
      const oldest = savedTypeOf.keys().next().value
      if (oldest !== undefined) savedTypeOf.delete(oldest)
    }
  }
  const elsewhereIn = (sessions: ReadonlyArray<Pick<SavedSession, 'id' | 'sessionType'>>, sessionId: string): boolean => {
    const away = runsElsewhere(sessionId, sessions, deps.isRemoteTab)
    const saved = sessions.find((s) => s.id === sessionId)
    if (saved) rememberSavedType(saved)
    if (away) dropSession(sessionId)
    return away
  }
  const elsewhere = async (sessionId: string): Promise<boolean> => {
    if (deps.isRemoteTab(sessionId)) {
      dropSession(sessionId)
      return true
    }
    const kept = savedTypeOf.get(sessionId)
    if (kept !== undefined) return elsewhereIn([{ id: sessionId, sessionType: kept }], sessionId)
    return elsewhereIn(await deps.loadSessions(), sessionId)
  }

  // Every change to github-config.json goes through this store's lock: the
  // account edits, the settings patch (GITHUB_CONFIG_UPDATE) and the start-up
  // migration below. A writer reads with readForWrite, so a file that is there
  // but did not read is refused and left as it is; a writer starts from the
  // defaults only when there is no file.
  const profileStore = new AuthProfileStore({
    readConfig: () => configStore.read(),
    readConfigForWrite: () => configStore.readForWrite(),
    writeConfig: (c) => configStore.write(c),
  })

  // One-shot per boot: migrate to the per-account toggle shape (spec
  // 2026-06-13 s2). Shape-detected and additive, so re-running is a no-op.
  // Fire-and-forget: the renderer's first hydrate can race this write and
  // observe the PRE-migration shape (it is not re-notified). Benign while
  // nothing renders featureDefaults/appWideToggles; the Plan 2 settings UI
  // must either tolerate the legacy shape for one frame or re-pull after
  // boot rather than assume loadConfig() always returns the migrated shape.
  // A file that did not read is left alone (the read's error is logged here).
  void (async () => {
    try {
      await profileStore.editConfig((cur) => {
        if (!cur) return null // no config yet; emptyGitHubConfig() is born migrated
        const aiUsageEnabled =
          readConfig<{ githubAiUsageEnabled?: boolean }>('settings')?.githubAiUsageEnabled === true
        const { config, changed } = migrateGitHubConfig(cur, { aiUsageEnabled })
        return changed ? config : null
      })
    } catch (err) {
      console.warn('[github] toggle migration failed (will retry next boot):', err)
    }
  })()

  const activeFlows = new Map<string, OAuthFlow>()
  /** The flows whose code GitHub has exchanged for a token, while the token is
   *  checked and the account saved: Cancel, and the window going, still reach
   *  them up to the write. A save already writing completes, as nothing is
   *  rolled back, and its poll then answers ok. */
  const savingFlows = new Map<string, OAuthFlow>()

  // A GitHub sign-in belongs to the window document that
  // started it. When that document goes (a reload or a navigation commits in
  // its main frame, an error page takes its place, its renderer crashes, or
  // its webContents is destroyed), its sign-ins are cancelled as the card's
  // Cancel cancels one: the poll stops, and a token GitHub hands over
  // meanwhile saves nothing. Main used to keep polling until the code expired
  // (about 15 minutes), and a sign-in finished in the browser then saved, or
  // replaced, an account no window had asked for any more: the card's own
  // cancel when it unmounts runs one turn after the unmount, a turn that
  // never comes when the whole renderer goes. Only navigations that COMMIT
  // count: the window's will-navigate guard stops every navigation its page
  // starts, and did-start-navigation fires before that guard, so a stopped
  // one would have cancelled a sign-in still on screen. An in-page navigation
  // keeps the document, and its sign-ins. One set of listeners per
  // webContents, taken off once none of its sign-ins is left.
  const flowOwners = new Map<number, { flows: Set<OAuthFlow>; detach: () => void }>()
  const untieFlow = (flow: OAuthFlow): void => {
    const owner = flowOwners.get(flow.owner)
    if (!owner || !owner.flows.delete(flow) || owner.flows.size > 0) return
    flowOwners.delete(flow.owner)
    owner.detach()
  }
  const cancelFlow = (flow: OAuthFlow): void => {
    flow.cancelled = true
    if (activeFlows.get(flow.deviceCode) === flow) activeFlows.delete(flow.deviceCode)
    untieFlow(flow)
  }
  /** Ties `flow` to the webContents that asked for it. False when that one is
   *  gone or its events cannot be heard: the sign-in is then not started. */
  const tieFlow = (sender: WebContents, flow: OAuthFlow): boolean => {
    const existing = flowOwners.get(sender.id)
    if (existing) {
      existing.flows.add(flow)
      return true
    }
    const flows = new Set<OAuthFlow>([flow])
    const gone = (): void => { for (const f of [...flows]) cancelFlow(f) }
    const failed = (_e: unknown, _code: number, _desc: string, _url: string, isMainFrame: boolean): void => {
      if (isMainFrame === true) gone()
    }
    const detach = (): void => {
      try { sender.removeListener('destroyed', gone) } catch { /* gone */ }
      try { sender.removeListener('render-process-gone', gone) } catch { /* gone */ }
      try { sender.removeListener('did-navigate', gone) } catch { /* gone */ }
      try { sender.removeListener('did-fail-load', failed) } catch { /* gone */ }
    }
    try {
      if (sender.isDestroyed()) return false
      sender.once('destroyed', gone)
      sender.on('render-process-gone', gone)
      sender.on('did-navigate', gone)
      sender.on('did-fail-load', failed)
    } catch {
      detach()
      return false
    }
    flowOwners.set(sender.id, { flows, detach })
    return true
  }

  // Orchestrator dependencies. The RateLimitShield and EtagCache are shared
  // across all syncs — the shield tracks per-bucket reset times regardless
  // of slug, and the etag store is keyed by `METHOD path` which is already
  // unique per endpoint/slug. Persistence of etags across restarts can come
  // later; in-memory is fine for a running session.
  const cacheStore = new CacheStore(deps.resourcesDir)
  const shield = new RateLimitShield()
  const etagStore: Record<string, string> = {}
  const etags = new EtagCache(etagStore)

  let focusedSessionResolver: () => string | null = () => null

  // Authored-profile-id by sessionId. Populated at register-time (from
  // SavedSession) so fetchers don't need to re-read session-state.json on
  // every request. Previously the fetcher path did a full disk load for
  // every GitHub API call — at 3 requests per session per sync, that was
  // 3N reads per cycle.
  const profileIdBySession = new Map<string, string>()

  async function getTokenForSession(sessionId: string): Promise<string | null> {
    const profileId = profileIdBySession.get(sessionId)
    if (profileId) {
      const t = await profileStore.getToken(profileId)
      if (t) return t
      // Explicit profile is gone (removed from store) — fall through to the
      // capability-routing path so the session keeps working instead of
      // locking into an error state until the user manually re-picks a
      // profile. Clear the stale binding so we don't keep trying.
      profileIdBySession.delete(sessionId)
    }
    // "Auto — capability routing": pick the first available profile. The UI
    // dropdown's default option promises this; the prior implementation just
    // returned null, which threw 'no-token' from makeTokenFn and flipped the
    // panel to 'error'. For now we treat any profile as usable; a future
    // enhancement could match by the specific capability a request needs.
    const cfg = await getCachedConfig()
    for (const profile of Object.values(cfg?.authProfiles ?? {})) {
      const t = await profileStore.getToken(profile.id)
      if (t) return t
    }
    return null
  }

  // tokenFn closes over a specific sessionId — orchestrator's catch turns a
  // throw into an 'error' sync state, which is the right UX when the user
  // hasn't selected an auth profile yet for this session.
  function makeTokenFn(sessionId: string) {
    return async () => {
      const t = await getTokenForSession(sessionId)
      if (!t) throw new Error('no-token')
      return t
    }
  }

  // Cache session cwds so getBranch doesn't hit disk on every sync tick.
  // Populated at register time alongside the profile id cache.
  const cwdBySession = new Map<string, string>()

  // In-memory config cache. scheduleNext() calls getConfig before every
  // timer arm — doing a disk-read + JSON parse each time was adding
  // filesystem I/O proportional to (sessions × tick rate). Invalidated
  // from the CONFIG_UPDATE handler below on every write.
  //
  // Only an answer that was READ is kept: the config, or "no file yet". A
  // file that is there but did not read is answered null and never kept as
  // "no accounts". The store holds that failed answer for a short while
  // (lookupState, FAILED_READ_HOLD_MS), so the timers that ask here (every
  // sync tick of every session, the notifications, the AI-usage meter, the
  // session-context panel's poll) do not read a file that stays unreadable
  // each time they ask; then it is read again. Any read that succeeds in
  // between, by a settings page or a save, ends the hold at once, so the
  // saved accounts are back as soon as something has read the file.
  let cachedConfig: GitHubConfig | null | undefined
  async function getCachedConfig(): Promise<GitHubConfig | null> {
    if (cachedConfig !== undefined) return cachedConfig
    const { config, readFailed } = await configStore.lookupState()
    if (!readFailed) cachedConfig = config
    return config
  }

  // A button the user pressed (re-authorize, merge, re-run, mark ready, reply,
  // sync now, refresh the meter, GitHub turned on for a session) does not
  // wait out that hold, which is there for the timers: what it looks up next
  // is read from the file now.
  const pressed = (): void => configStore.endFailedReadHold()

  // Profile-scoped notifications poller. Registered lazily as profiles with
  // the 'notifications' capability appear; unregistered on profile removal.
  // Hydrates the currently-configured profiles at handler-start time.
  // Every send these handlers make to the window goes through this one
  // guard (sync-lifecycle.ts): a sync, a poll or a meter refresh whose timer
  // fires after the window is gone, as at the end of an update, sends
  // nothing and throws nothing. A bare getWindow()?.webContents.send threw
  // "Object has been destroyed" into an unhandled rejection there.
  const send = (channel: string, payload: unknown): boolean => sendToAppWindow(deps.getWindow, channel, payload)

  const notificationsPoller = new NotificationsPoller({
    cacheStore,
    getConfig: getCachedConfig,
    getToken: (profileId) => profileStore.getToken(profileId),
    shield,
    etags,
    emitNotifications: (p) => { send(IPC.GITHUB_NOTIFICATIONS_UPDATE, p) },
  })

  async function syncNotificationsPollerToConfig(): Promise<void> {
    // Snapshot notifications-capable profile ids from config. Profile ids
    // without that capability are skipped — no endpoint access means no
    // work to do, and trying would just log RateLimit/403 noise.
    const cfg = await getCachedConfig()
    const wanted = new Set<string>()
    for (const p of Object.values(cfg?.authProfiles ?? {})) {
      if (p.capabilities.includes('notifications')) wanted.add(p.id)
    }
    notificationsPoller.syncTo(wanted)
  }

  const orchestrator = new SyncOrchestrator({
    cacheStore,
    getConfig: getCachedConfig,
    emitData: (p) => { send(IPC.GITHUB_DATA_UPDATE, p) },
    emitSyncState: (p: SyncStateEvent) => { send(IPC.GITHUB_SYNC_STATE_UPDATE, p) },
    // The tick asks the helper's own record (in memory) whether the tab has been started
    // on a machine since the session was registered. A session saved as one on a machine
    // is never registered (the doors and the start of the app), so that record is enough.
    isElsewhere: (sessionId) => {
      const away = deps.isRemoteTab(sessionId)
      if (away) forgetSession(sessionId)
      return away
    },
    getBranch: async (sessionId) => {
      // Never a git start in a folder here for a session that runs on another machine.
      if (deps.isRemoteTab(sessionId)) return null
      const cwd = cwdBySession.get(sessionId)
      if (!cwd) return null
      try {
        return await branchOf(cwd, defaultGitRun)
      } catch {
        return null
      }
    },
    fetchers: {
      pr: async (ctx) =>
        fetchPRByBranch(ctx.slug, ctx.branch, {
          tokenFn: makeTokenFn(ctx.sessionId),
          shield,
          etags,
        }),
      runs: async (ctx) =>
        fetchWorkflowRuns(ctx.slug, ctx.branch, {
          tokenFn: makeTokenFn(ctx.sessionId),
          shield,
          etags,
        }),
      reviews: async (ctx, prNumber) =>
        fetchPRReviews(ctx.slug, prNumber, {
          tokenFn: makeTokenFn(ctx.sessionId),
          shield,
          etags,
        }),
    },
  })

  /** What the handlers keep for a session besides the orchestrator's own record. */
  function forgetSession(sessionId: string): void {
    profileIdBySession.delete(sessionId)
    cwdBySession.delete(sessionId)
  }
  /** A session that runs on another machine keeps nothing here: no timer, no token
   *  profile, no folder. The orchestrator drops its own record and clears its timer. */
  function dropSession(sessionId: string): void {
    forgetSession(sessionId)
    orchestrator.unregisterSession(sessionId)
  }

  // --- AI-credits (Copilot) usage meter -------------------------------------
  // Best-effort, default-off. The scheduler refreshes the billed-usage report
  // every 60 min while enabled and pushes it over GITHUB_AI_USAGE_UPDATE. The
  // login is resolved from the FIRST available auth profile's token (the usage
  // endpoint is /users/{login}/... so we need the authenticated user's login);
  // the resolved login is cached per token so we don't re-hit /user each poll.
  // KNOWN LIMITATION (review note on adad712): multi-GitHub-account users get
  // the first profile's usage, not an "active" one — billing has no active-
  // profile concept. Revisit if/when the meter grows an account picker.
  let aiUsageLoginCache: { token: string; login: string } | null = null
  async function resolveAiUsageTarget(): Promise<
    { login: string; tokenFn: () => Promise<string> } | null
  > {
    const cfg = await getCachedConfig()
    for (const profile of Object.values(cfg?.authProfiles ?? {})) {
      const token = await profileStore.getToken(profile.id)
      if (!token) continue
      // Prefer the profile's known username; fall back to a /user probe when
      // absent (e.g. gh-cli profiles). Cache the login per token so the poll
      // loop doesn't verify on every tick.
      let login = profile.username
      if (!login) {
        if (aiUsageLoginCache?.token === token) {
          login = aiUsageLoginCache.login
        } else {
          const v = await verifyToken(token).catch(() => null)
          if (v?.username) {
            login = v.username
            aiUsageLoginCache = { token, login }
          }
        }
      }
      if (login) return { login, tokenFn: async () => token }
    }
    return null
  }

  const aiUsageScheduler = new AiUsageScheduler({
    resolve: resolveAiUsageTarget,
    // Default OFF: only enabled when the user opts in via Settings, which
    // persists githubAiUsageEnabled into the shared 'settings' config file.
    isEnabled: () =>
      readConfig<{ githubAiUsageEnabled?: boolean }>('settings')?.githubAiUsageEnabled === true,
    // The plan-cycle start for the included-credits meter (e.g. the Max upgrade
    // date). Re-read each tick so a Settings change applies on the next refresh.
    getCycleStart: () =>
      readConfig<{ copilotCreditsCycleStart?: string | null }>('settings')
        ?.copilotCreditsCycleStart ?? null,
    emit: (payload) => { send(IPC.GITHUB_AI_USAGE_UPDATE, payload) },
    logFn: (line) => logWarn(line),
  })
  // Arm the loop if the meter was already enabled at boot. start() is a no-op
  // (and clears any cache) when disabled, so this is safe unconditionally.
  aiUsageScheduler.start()

  // What the app's exit paths stop (sync-lifecycle.ts stopGitHubSync): the
  // quit teardown, and the update install and SIGTERM exits through
  // hard-exit.ts. Each stop is its own guard, so one that fails skips none of
  // the others.
  setGitHubSyncStopper(() => {
    try { orchestrator.stop() } catch { /* the exit goes ahead */ }
    try { notificationsPoller.stop() } catch { /* the exit goes ahead */ }
    try { aiUsageScheduler.dispose() } catch { /* the exit goes ahead */ }
  })

  // Every channel below answers only the app's own window, its main frame
  // (trusted-sender.ts), checked before anything else runs. A refused request
  // gets the channel's own empty or refused answer and one log line, which
  // carries no part of the request. That answer is not always the shape the
  // renderer's types declare: the app's own renderer, the only caller with
  // the bridge, never receives one.
  const trusted = appWindowSender(deps.getWindow)
  const refused = <T>(what: string, answer: T): T => {
    logWarn(`[github] ${what} refused: not the app window`)
    return answer
  }

  ipcMain.handle(IPC.GITHUB_AI_USAGE_GET, async (e, force?: boolean) => {
    if (!trusted(e)) return refused('ai usage', { report: null, status: 'error' as const, cycle: null })
    // Return the cached report + status if present, else drive a fresh fetch.
    // `force` (the popover Refresh button, a cycle-start change in Settings)
    // bypasses the cache so the user sees an up-to-date figure immediately
    // instead of waiting for the hourly tick. refresh() honors the disabled
    // state (returns null without a network call), coalesces concurrent callers,
    // and re-arms the loop if the user just enabled the meter. The status rides
    // alongside the report so the renderer can render accurate empty/action
    // states (scope-missing / no-auth) rather than a generic "no data".
    if (force || !aiUsageScheduler.getLatest()) {
      if (force) pressed()
      aiUsageScheduler.start()
      await aiUsageScheduler.refresh()
    }
    return {
      report: aiUsageScheduler.getLatest(),
      status: aiUsageScheduler.getStatus(),
      cycle: aiUsageScheduler.getLatestCycle(),
    }
  })

  // The config, or null. Asked with `{ readState: true }` (the settings pages,
  // through the bridge), the answer is `{ config, readFailed }` instead, from
  // the same one read. `readFailed` tells "no file yet" from "the file is
  // there and did not read", so a page shows the defaults as the saved
  // settings only for the first, and builds no change from them for the second.
  ipcMain.handle(IPC.GITHUB_CONFIG_GET, async (e, ask?: { readState?: unknown }) => {
    if (!trusted(e)) return refused('config read', null)
    const state = await configStore.readState()
    return ask?.readState === true ? state : state.config
  })

  ipcMain.handle(IPC.GITHUB_CONFIG_UPDATE, async (e, patch: unknown) => {
    if (!trusted(e)) return refused('config update', null)
    // Under the account writers' lock, from the file as a writer reads it: a
    // settings change cannot save over an account edit made at the same
    // moment (or be saved over by one), and it starts from defaults only when
    // there is no file yet. A file that is there but did not read rejects this
    // call with GitHubConfigUnreadableError, and a save that failed with
    // GitHubConfigWriteError; the file is left as it is either way. This
    // channel answers the config itself, so it has no `{ ok }` shape to refuse
    // with: the rejection carries the error's fixed sentence and nothing else.
    //
    // Only the settings are taken from the patch, each sub-map key by key
    // (github-settings-patch.ts). A patch with no setting in it saves nothing
    // and is answered the config as it is.
    let answer: GitHubConfig = emptyGitHubConfig()
    const written = await profileStore.editConfig((cur) => {
      const current = cur ?? emptyGitHubConfig()
      const next = applySettingsPatch(current, patch)
      answer = next ?? current
      return next
    })
    if (written) cachedConfig = written
    return answer
  })

  ipcMain.handle(
    IPC.GITHUB_PROFILE_ADD_PAT,
    async (
      e,
      input: {
        kind: 'pat-classic' | 'pat-fine-grained'
        label: string
        rawToken: string
        allowedRepos?: string[]
      },
    ) => {
      if (!trusted(e)) return refused('profile add', NOT_APP_WINDOW)
      const v = await verifyToken(input.rawToken).catch(() => null)
      if (!v) return { ok: false, error: 'Invalid token' }
      const caps = scopesToCapabilities(
        input.kind === 'pat-fine-grained' ? 'fine-grained' : 'classic',
        v.scopes,
      )
      let allowed: string[] | undefined
      if (input.kind === 'pat-fine-grained' && input.allowedRepos) {
        allowed = []
        for (const slug of input.allowedRepos) {
          if (!validateSlug(slug)) continue
          if (await probeRepoAccess(input.rawToken, slug)) allowed.push(slug)
        }
      }
      let id: string
      try {
        id = await profileStore.addProfile({
          kind: input.kind,
          label: input.label,
          username: v.username,
          avatarUrl: v.avatarUrl,
          scopes: v.scopes,
          capabilities: caps,
          allowedRepos: allowed,
          rawToken: input.rawToken,
          expiresAt: v.expiresAt,
          expiryObservable: !!v.expiresAt,
        })
      } catch (err) {
        return refusedAnswer(err)
      }
      cachedConfig = undefined
      void syncNotificationsPollerToConfig()
      return { ok: true, id }
    },
  )

  ipcMain.handle(IPC.GITHUB_PROFILE_ADOPT_GHCLI, async (e, username: string) => {
    if (!trusted(e)) return refused('profile adopt', NOT_APP_WINDOW)
    try {
      await ghAuthToken(username, defaultGhRun())
    } catch {
      return { ok: false, error: 'gh auth token failed' }
    }
    let id: string
    try {
      id = await profileStore.addProfile({
        kind: 'gh-cli',
        label: username,
        username,
        scopes: [],
        capabilities: [
          'pulls',
          'issues',
          'contents',
          'statuses',
          'checks',
          'actions',
          'notifications',
        ],
        ghCliUsername: username,
        expiryObservable: false,
      })
    } catch (err) {
      return refusedAnswer(err)
    }
    cachedConfig = undefined
    void syncNotificationsPollerToConfig()
    return { ok: true, id }
  })

  ipcMain.handle(IPC.GITHUB_PROFILE_REMOVE, async (e, id: string) => {
    if (!trusted(e)) return refused('profile remove', NOT_APP_WINDOW)
    try {
      await profileStore.removeProfile(id)
    } catch (err) {
      // Nothing was removed, so nothing below (the session bindings) is touched.
      return refusedAnswer(err)
    }
    cachedConfig = undefined
    void syncNotificationsPollerToConfig()

    // Clear the in-memory session → profile-id map entries that point at the
    // removed profile. Without this, getTokenForSession looks up a now-gone
    // id and sync stays in the 'error' state even after the user adds a
    // replacement profile. The auto-routing fallback in getTokenForSession
    // handles the post-clear state transparently.
    for (const [sid, pid] of profileIdBySession) {
      if (pid === id) profileIdBySession.delete(sid)
    }

    // Persist the same cleanup into session-state.json so a restart doesn't
    // re-hydrate the stale binding. Scan all sessions, null any
    // authProfileId matching the removed id, write back only if something
    // actually changed.
    try {
      const sessions = await deps.loadSessions()
      let changed = false
      const patched = sessions.map((s) => {
        if (s.githubIntegration?.authProfileId === id) {
          changed = true
          return {
            ...s,
            githubIntegration: { ...s.githubIntegration, authProfileId: undefined },
          }
        }
        return s
      })
      if (changed) await deps.saveSessions(patched)
    } catch {
      // A loadSessions failure here shouldn't block the profile removal
      // that already succeeded; the in-memory cleanup above is still valid
      // and auto-routing will pick the new profile on the next sync tick.
    }

    // Nudge the renderer to refresh: sending a dummy slug-agnostic sync state
    // would be noisy; instead, let the next scheduled tick emit a fresh state.

    return { ok: true }
  })

  ipcMain.handle(IPC.GITHUB_PROFILE_RENAME, async (e, id: string, label: string) => {
    if (!trusted(e)) return refused('profile rename', NOT_APP_WINDOW)
    try {
      await profileStore.updateProfile(id, { label })
    } catch (err) {
      return refusedAnswer(err)
    }
    return { ok: true }
  })

  // Generic profile patch — the safe write path for per-account fields (e.g.
  // featureToggles). Routes through profileStore.updateProfile, which whitelists
  // patchable fields and strips immutable ones (id, kind, tokenCiphertext,
  // createdAt, ghCliUsername) even if a caller bypasses the type. This is the
  // ROUTING-RULE path: per-profile toggle writes go here, NEVER through
  // GITHUB_CONFIG_UPDATE, which carries the settings only and takes no
  // account from a patch (github-settings-patch.ts).
  //
  // Boundary narrowing (review F1): the renderer may ONLY assert label +
  // featureToggles. Auth-system fields (scopes/capabilities/expiry/verification
  // timestamps) are derived from token verification in main; pickRendererProfilePatch
  // drops everything else so a compromised/buggy renderer can't forge them here.
  ipcMain.handle(
    IPC.GITHUB_PROFILE_UPDATE,
    async (e, id: string, patch: RendererProfilePatch) => {
    if (!trusted(e)) return refused('profile update', NOT_APP_WINDOW)
    try {
      await profileStore.updateProfile(id, pickRendererProfilePatch(patch ?? {}))
    } catch (err) {
      return refusedAnswer(err)
    }
    // The cached config snapshot now holds a stale profile; force a re-read on
    // the next consumer so feature-gating sees the new toggles immediately.
    cachedConfig = undefined
    void syncNotificationsPollerToConfig()
    return { ok: true }
    },
  )

  ipcMain.handle(IPC.GITHUB_PROFILE_TEST, async (e, id: string) => {
    if (!trusted(e)) return refused('profile test', NOT_APP_WINDOW)
    const token = await profileStore.getToken(id)
    if (!token) return { ok: false, error: 'no-token' }
    try {
      const v = await verifyToken(token)
      return v ? { ok: true, ...v } : { ok: false, error: 'invalid' }
    } catch {
      return { ok: false, error: 'transient' }
    }
  })

  ipcMain.handle(
    IPC.GITHUB_OAUTH_START,
    async (
      e,
      mode: 'public' | 'private',
      opts?: { extraScopes?: string[]; includeUserScope?: boolean },
    ) => {
    if (!trusted(e)) return refused('sign-in start', null)
    // Default sign-in scopes are UNCHANGED. `extraScopes` is the general path —
    // the per-profile re-auth flow passes a computed scope union (e.g. `user`,
    // which unlocks the billing /ai_credit endpoint) so the broadened scopes are
    // requested only when the user explicitly re-authorizes. `includeUserScope`
    // is the preserved back-compat alias mapping to `['user']`. The pure
    // buildOAuthScopeString unions + dedupes against the mode's base.
    const extras = opts?.extraScopes ?? (opts?.includeUserScope ? ['user'] : [])
    const scope = buildOAuthScopeString(mode, extras)
    const resp = await startFlow(e.sender, scope)
    // The window that asked went while GitHub answered: no sign-in is left.
    if (!resp) return null
    return {
      flowId: resp.device_code,
      userCode: resp.user_code,
      verificationUri: resp.verification_uri,
      expiresIn: resp.expires_in,
      interval: resp.interval,
    }
    },
  )

  ipcMain.handle(IPC.GITHUB_OAUTH_POLL, async (e, flowId: string) => {
    if (!trusted(e)) return refused('sign-in poll', NOT_APP_WINDOW)
    const flow = activeFlows.get(flowId)
    if (!flow) return { ok: false, error: 'not-found' }
    try {
      const r = await pollForAccessToken(
        flow.deviceCode,
        flow.intervalSec,
        undefined,
        () => flow.cancelled,
      )
      if (r.access_token) {
        // The device code is spent once it has been exchanged for a token, so
        // the flow is over whatever happens to the account below. Cancel, and
        // the window going, still reach it while its token is checked
        // (savingFlows); a save already writing completes.
        activeFlows.delete(flowId)
        savingFlows.set(flowId, flow)
        try {
          return await saveSignIn(flow, r.access_token)
        } finally {
          savingFlows.delete(flowId)
          untieFlow(flow)
        }
      }
      if (r.error === 'cancelled') {
        cancelFlow(flow)
        return { ok: false, error: 'cancelled' }
      }
      return { ok: false, error: 'pending' }
    } catch (err) {
      // github-config.json did not read, or the save failed, while the account
      // was being saved: the dialog shows that sentence as it stands. That
      // flow was ended above (its code is spent), so nothing more is done.
      if (err instanceof GitHubConfigUnreadableError || err instanceof GitHubConfigWriteError) {
        return refusedAnswer(err)
      }
      // The poll itself failed (the code expired, the user denied it, GitHub
      // answered with an error): the flow is over, and the card asks once per
      // flow. It no longer stays in activeFlows, and its window's listeners go
      // with its last sign-in, as for a Cancel (#504).
      cancelFlow(flow)
      return { ok: false, error: String(err) }
    }
  })

  /** The account a sign-in's token belongs to, checked and saved. #504: a
   *  sign-in cancelled while its code was exchanged, or while its token is
   *  checked (Cancel, or the window that started it going), saves nothing,
   *  and its token is dropped unused. A cancel that comes once the account is
   *  being written cannot stop that write: it completes. */
  async function saveSignIn(flow: OAuthFlow, token: string): Promise<{ ok: true; profileId: string } | { ok: false; error: string }> {
    if (flow.cancelled) return { ok: false, error: 'cancelled' }
    const v = await verifyToken(token).catch(() => null)
    if (flow.cancelled) return { ok: false, error: 'cancelled' }
    if (!v) return { ok: false, error: 'verify-failed' }
    const caps = scopesToCapabilities('oauth', v.scopes)
    // Signing in to the SAME GitHub account must replace, not duplicate
    // (review catch on 8026a72): the AI-usage re-auth flow would otherwise
    // leave the old narrow-scope token in the store, and first-profile
    // consumers could pick it on next launch, silently reverting the
    // meter to scope-missing. ProfilePatch can't carry a token, so the
    // store adds the fresh profile, carries the old account's per-account
    // featureToggles onto it (review F5 — a re-auth must NOT reset toggles
    // to the master defaults the fresh profile is seeded with) and removes
    // every OTHER oauth profile with this username, all in ONE read and
    // ONE write: a refusal means nothing was written.
    const id = await profileStore.addProfile(
      {
        kind: 'oauth',
        label: v.username,
        username: v.username,
        avatarUrl: v.avatarUrl,
        scopes: v.scopes,
        capabilities: caps,
        rawToken: token,
        expiryObservable: false,
      },
      { replaceSameAccount: true },
    )
    cachedConfig = undefined
    void syncNotificationsPollerToConfig()
    return { ok: true, profileId: id }
  }

  ipcMain.handle(IPC.GITHUB_OAUTH_CANCEL, async (e, flowId: string) => {
    if (!trusted(e)) return refused('sign-in cancel', NOT_APP_WINDOW)
    const f = activeFlows.get(flowId) ?? savingFlows.get(flowId)
    if (f) cancelFlow(f)
    return { ok: true }
  })

  /** A device code from GitHub for `scope`, as a sign-in of `sender`'s
   *  document (#504): tied to it BEFORE the request, so a document that goes
   *  while GitHub answers leaves no sign-in behind. Null when the sign-in
   *  could not be tied (the webContents is gone), or its document went
   *  meanwhile. A request that fails throws, as before. */
  async function startFlow(sender: WebContents, scope: string): Promise<DeviceCodeResponse | null> {
    const flow: OAuthFlow = { deviceCode: '', intervalSec: 0, scope, cancelled: false, owner: sender.id }
    if (!tieFlow(sender, flow)) return null
    let resp: DeviceCodeResponse
    try {
      resp = await requestDeviceCode(scope)
    } catch (err) {
      untieFlow(flow)
      throw err
    }
    if (flow.cancelled) return null
    flow.deviceCode = resp.device_code
    flow.intervalSec = resp.interval
    activeFlows.set(resp.device_code, flow)
    return resp
  }

  ipcMain.handle(IPC.GITHUB_REAUTH_PROFILE, async (e, profileId: string): Promise<ReauthResult> => {
    if (!trusted(e)) return refused('reauth', NOT_APP_WINDOW)
    pressed()
    const cfg = await getCachedConfig()
    const profile = cfg?.authProfiles?.[profileId]
    if (!profile) return { ok: false, error: 'not-found' }
    // featureDefaults may be sparse on hand-edited/old configs — layer the
    // constant underneath (same layering the store's feature-toggle writes use).
    const defaults = { ...DEFAULT_AUTH_FEATURE_TOGGLES, ...(cfg?.featureDefaults ?? {}) }
    const plan = reauthPlanForProfile(profile, defaults)
    if (plan.kind === 'oauth') {
      const scope = buildOAuthScopeString(plan.mode, plan.scopes)
      const resp = await startFlow(e.sender, scope)
      // The window that asked went while GitHub answered: no sign-in is left.
      if (!resp) return { ok: false, error: 'cancelled' }
      return {
        ok: true,
        plan,
        flow: {
          flowId: resp.device_code,
          userCode: resp.user_code,
          verificationUri: resp.verification_uri,
          expiresIn: resp.expires_in,
          interval: resp.interval,
        },
      }
    }
    return { ok: true, plan }
  })

  ipcMain.handle(IPC.GITHUB_GHCLI_DETECT, async (e) => {
    if (!trusted(e)) return refused('gh detect', { ok: false, users: [] as string[] })
    const users = await ghAuthStatus(defaultGhRun())
    return { ok: true, users }
  })

  // The detection and the Local Git read take the session's id beside its folder: the
  // folder alone cannot say whose it is. A call that names no session is not from a
  // session's panel and is refused. A session main's records do not know (a fresh
  // local one, not saved yet) runs here and is read as before.
  ipcMain.handle(IPC.GITHUB_REPO_DETECT, async (e, cwd: string, sessionId: string) => {
    if (!trusted(e)) return refused('repo detect', { ok: false, slug: null })
    if (typeof sessionId !== 'string' || sessionId === '') return { ok: false, slug: null }
    if (await elsewhere(sessionId)) return { ok: true, slug: null, ...NOT_READ }
    const slug = await detectRepoFromCwd(cwd, defaultGitRun())
    return { ok: true, slug }
  })

  ipcMain.handle(
    IPC.GITHUB_SESSION_CONFIG_UPDATE,
    async (e, sessionId: string, patch: Partial<SessionGitHubIntegration>) => {
      if (!trusted(e)) return refused('session config update', NOT_APP_WINDOW)
      const sessions = await deps.loadSessions()
      const idx = sessions.findIndex((s) => s.id === sessionId)
      if (idx < 0) return { ok: false, error: 'not-found' }
      const current: SessionGitHubIntegration = sessions[idx].githubIntegration ?? {
        enabled: false,
        autoDetected: false,
      }
      const merged: SessionGitHubIntegration = { ...current, ...patch }
      sessions[idx] = { ...sessions[idx], githubIntegration: merged }
      await deps.saveSessions(sessions)
      // A repository the user set by hand stays saved for a session that runs on
      // another machine, but it is not synced: the sync asks for the session's
      // branch, which is read where the session runs. Such a session is never
      // registered here.
      const away = elsewhereIn(sessions, sessionId)
      // Register or refresh the orchestrator's view of this session. On
      // disable/slug-clear, unregister so its timer doesn't keep firing.
      // registerSession already clears any prior timer for this id, so no
      // explicit unregister-then-register dance.
      if (merged.enabled && merged.repoSlug && !away) {
        const branch = await readCurrentBranch(sessions[idx].workingDirectory)
        if (merged.authProfileId) profileIdBySession.set(sessionId, merged.authProfileId)
        else profileIdBySession.delete(sessionId)
        if (sessions[idx].workingDirectory) {
          cwdBySession.set(sessionId, sessions[idx].workingDirectory)
        }
        // Registering starts the session's first sync at once, and that sync
        // is what the user just asked for.
        pressed()
        orchestrator.registerSession({
          sessionId,
          slug: merged.repoSlug,
          branch,
          integration: merged,
        })
        bindGitHubMeta(sessionId, merged.repoSlug, branch)
        // If the user had this session focused before enabling integration,
        // setFocus was a no-op because the session wasn't registered yet.
        // Replay pending focus now so interval tiering (active vs bg) kicks
        // in without needing another tab switch.
        if (focusedSessionResolver() === sessionId) {
          orchestrator.setFocus(sessionId, true)
        }
      } else {
        profileIdBySession.delete(sessionId)
        cwdBySession.delete(sessionId)
        orchestrator.unregisterSession(sessionId)
      }
      return away ? { ok: true, ...NOT_READ } : { ok: true }
    },
  )

  ipcMain.handle(IPC.GITHUB_LOCALGIT_GET, async (e, cwd: string, sessionId: string) => {
    if (!trusted(e)) return refused('local git read', { ok: false, state: null })
    if (typeof sessionId !== 'string' || sessionId === '') return { ok: false, state: null }
    if (await elsewhere(sessionId)) return { ok: true, state: null, ...NOT_READ }
    try {
      const state = await lookAtLocalGit(cwd, defaultGitRun())
      return { ok: true, state }
    } catch (err) {
      // git said nothing: its thread did not answer in time. That is not "no repository": the section
      // keeps the state it had (the renderer reads ok: false as no news), and asks again at its next poll.
      if (isGitNotAnswered(err)) return { ok: false, state: null }
      throw err
    }
  })

  ipcMain.handle(IPC.GITHUB_DATA_GET, async (e, slug: string) => {
    if (!trusted(e)) return refused('data read', { ok: false, data: null })
    const c = await cacheStore.load()
    const data: RepoCache | null = c.repos[slug] ?? null
    return { ok: true, data }
  })

  ipcMain.handle(IPC.GITHUB_SYNC_NOW, async (e, sessionId: string) => {
    if (!trusted(e)) return refused('sync', NOT_APP_WINDOW)
    // Renderer may hit this before the orchestrator saw the session (e.g.
    // restart before restore completes, or renderer-first enable). Look up
    // the current integration and auto-register so manual refresh always
    // works rather than silently no-op'ing.
    const sessions = await deps.loadSessions()
    // Nothing is read or registered for a session that runs on another machine.
    if (elsewhereIn(sessions, sessionId)) return { ok: false, error: 'not-read', ...NOT_READ }
    const session = sessions.find((s) => s.id === sessionId)
    const integration = session?.githubIntegration
    if (integration?.enabled && integration.repoSlug) {
      const branch = await readCurrentBranch(session?.workingDirectory)
      if (integration.authProfileId) profileIdBySession.set(sessionId, integration.authProfileId)
      if (session?.workingDirectory) cwdBySession.set(sessionId, session.workingDirectory)
      orchestrator.registerSession({
        sessionId,
        slug: integration.repoSlug,
        branch,
        integration,
      })
      bindGitHubMeta(sessionId, integration.repoSlug, branch)
      if (focusedSessionResolver() === sessionId) {
        orchestrator.setFocus(sessionId, true)
      }
    }
    pressed()
    await orchestrator.syncNow(sessionId)
    return { ok: true }
  })

  ipcMain.handle(IPC.GITHUB_SYNC_FOCUSED_NOW, async (e) => {
    if (!trusted(e)) return refused('focused sync', NOT_APP_WINDOW)
    const id = focusedSessionResolver()
    if (!id) return { ok: false, error: 'no-focused-session' }
    // Mirror SYNC_NOW: auto-register if the session has integration but
    // isn't tracked yet. Without this, the Settings > Sync button would
    // silently no-op when the focused session hadn't been sync-ed yet.
    const sessions = await deps.loadSessions()
    if (elsewhereIn(sessions, id)) return { ok: false, error: 'not-read', ...NOT_READ }
    const session = sessions.find((s) => s.id === id)
    const integration = session?.githubIntegration
    if (!integration?.enabled || !integration.repoSlug) {
      return { ok: false, error: 'not-enabled' }
    }
    const branch = await readCurrentBranch(session?.workingDirectory)
    if (integration.authProfileId) profileIdBySession.set(id, integration.authProfileId)
    if (session?.workingDirectory) cwdBySession.set(id, session.workingDirectory)
    orchestrator.registerSession({
      sessionId: id,
      slug: integration.repoSlug,
      branch,
      integration,
    })
    bindGitHubMeta(id, integration.repoSlug, branch)
    orchestrator.setFocus(id, true)
    pressed()
    await orchestrator.syncNow(id)
    return { ok: true }
  })

  // Renderer pushes the active session id on every tab switch. We also use
  // this value as the focused-session resolver so SYNC_FOCUSED_NOW resolves
  // correctly without needing a separate session-state round-trip.
  ipcMain.on(IPC.GITHUB_FOCUS_CHANGED, (e, sessionId: string | null) => {
    if (!trusted(e)) return refused('focus change', undefined)
    // Mirror the viewed-session id into the shared tracker so focus-aware
    // main-side features can tell which session the user is currently viewing.
    setActiveSessionId(sessionId)
    const prev = focusedSessionResolver()
    focusedSessionResolver = () => sessionId
    if (prev && prev !== sessionId) orchestrator.setFocus(prev, false)
    if (sessionId) orchestrator.setFocus(sessionId, true)
  })

  ipcMain.handle(IPC.GITHUB_SYNC_PAUSE, async (e) => {
    if (!trusted(e)) return refused('sync pause', NOT_APP_WINDOW)
    orchestrator.pause()
    // Also pause the notifications poller so "Pause sync" is a complete
    // network-silence. Previously the orchestrator paused but the
    // notifications timer kept ticking, which both violated the user's
    // explicit pause and consumed rate-limit budget for nothing.
    notificationsPoller.pause()
    return { ok: true }
  })

  ipcMain.handle(IPC.GITHUB_SYNC_RESUME, async (e) => {
    if (!trusted(e)) return refused('sync resume', NOT_APP_WINDOW)
    orchestrator.resume()
    notificationsPoller.resume()
    return { ok: true }
  })

  ipcMain.handle(IPC.GITHUB_SESSION_CONTEXT_GET, async (e, sessionId: string) => {
    if (!trusted(e)) return refused('session context', { ok: false, data: null })
    const sessions = await deps.loadSessions()
    if (elsewhereIn(sessions, sessionId)) return { ok: true, data: null, ...NOT_READ }
    const session = sessions.find((s) => s.id === sessionId)
    const integration = session?.githubIntegration
    // Validate slug shape before interpolating into REST paths (enrichIssue,
    // below). session-state.json is author-trusted but has been machine-
    // round-tripped; a corrupted or hand-edited slug could otherwise build
    // an arbitrary API URL.
    if (!integration?.repoSlug || !validateSlug(integration.repoSlug)) {
      return { ok: true, data: null }
    }

    // Transcript scanning is opt-in per spec §10 — default off. Tool-call
    // signals (recent files edited via Read/Edit/Bash) come from a
    // separate, narrower inspector that never reads message bodies.
    const cfg = await getCachedConfig()
    // P3.12 (row 65): a Codex session's own rollout (the one its watcher
    // holds, in its realm), else Claude's project folder, as before.
    const events = await loadSessionTranscriptEvents(session, deps.codexRolloutFor ?? (() => null))
    // P3.12 round 1 (A4): the paths relative to the session's folder, so a
    // file named relative and absolute is listed once.
    const recentFiles = extractFileSignals(events.toolCalls, session?.workingDirectory)
    const transcriptRefs = cfg?.transcriptScanningOptIn
      ? scanTranscriptMessages(events.messages)
      : []
    const branchName = await readCurrentBranch(session?.workingDirectory)
    const repoSlug = integration.repoSlug

    // PR bodyRefs are pre-scanned by the orchestrator at sync time (see
    // mapPR in sync-orchestrator.ts) so reading them here is a one-off
    // cache load. An empty or missing cache entry yields [] which keeps
    // the Session Context priority algorithm well-defined.
    const cacheSnap = await cacheStore.load()
    const prBodyRefs = cacheSnap.repos[repoSlug]?.pr?.bodyRefs ?? []

    const ctx = await buildSessionContext({
      branchName,
      transcriptRefs,
      prBodyRefs,
      recentFiles,
      sessionRepo: repoSlug,
      enrichIssue: async (repo, n) => {
        try {
          const r = await githubFetch(`/repos/${repo}/issues/${n}`, {
            tokenFn: makeTokenFn(sessionId),
            shield,
            etags,
          })
          if (!r.ok) return null
          const j = (await r.json()) as {
            title?: string
            state?: 'open' | 'closed'
            assignee?: { login?: string } | null
          }
          return {
            title: j.title,
            state: j.state,
            assignee: j.assignee?.login,
          }
        } catch {
          return null
        }
      },
    })
    // P3.12 round 1 (A4): the heading of the recent files names the
    // session's own assistant.
    return { ok: true, data: { ...ctx, assistant: session?.provider === 'codex' ? 'codex' : 'claude' } }
  })

  // Helper: resolve a token for an action IPC. Every action needs a token
  // scoped to SOMETHING — the focused session for merge / rerun / reply, or
  // a specific profile id for notification mark-read. Missing token falls
  // back to error:'no-token' so the renderer surfaces the auth gap. Each of
  // these is a button the user pressed, so the session's token is looked up
  // from the file now (pressed), not from a failed read that is being held.
  function tokenFnForSession(sessionId: string) {
    const tokenFn = makeTokenFn(sessionId)
    return async () => {
      pressed()
      return tokenFn()
    }
  }

  function tokenFnForProfile(profileId: string) {
    return async () => {
      const t = await profileStore.getToken(profileId)
      if (!t) throw new Error('no-token')
      return t
    }
  }

  ipcMain.handle(
    IPC.GITHUB_ACTIONS_RERUN,
    async (e, slug: string, runId: number) => {
      if (!trusted(e)) return refused('actions rerun', NOT_APP_WINDOW)
      if (!validateSlug(slug)) return { ok: false, error: 'invalid-slug' }
      // Fail fast on non-finite IDs — GitHub returns HTML error pages for
      // malformed paths which the shield-aware fetch would then parse as
      // a generic HTTP failure. Validating here gives a clearer error.
      if (!Number.isFinite(runId) || runId <= 0) {
        return { ok: false, error: 'invalid-run-id' }
      }
      const id = focusedSessionResolver()
      if (!id) return { ok: false, error: 'no-focused-session' }
      // A button of the panel acts with the focused session's token: for a session
      // that runs on another machine no request is sent from here.
      if (await elsewhere(id)) return { ok: false, error: 'not-read', ...NOT_READ }
      try {
        // rerun-failed-jobs re-runs only the failed jobs from the run, which
        // is the action users click 'Re-run' for 99% of the time. Use /rerun
        // (full re-run) instead if we later want a separate control.
        const r = await githubFetch(
          `/repos/${slug}/actions/runs/${runId}/rerun-failed-jobs`,
          { tokenFn: tokenFnForSession(id), shield, etags, method: 'POST' },
        )
        return r.ok
          ? { ok: true }
          : { ok: false, error: `http-${r.status}` }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    },
  )

  ipcMain.handle(
    IPC.GITHUB_PR_MERGE,
    async (
      e,
      slug: string,
      prNumber: number,
      method: 'merge' | 'squash' | 'rebase',
    ) => {
      if (!trusted(e)) return refused('pr merge', NOT_APP_WINDOW)
      if (!validateSlug(slug)) return { ok: false, error: 'invalid-slug' }
      if (!['merge', 'squash', 'rebase'].includes(method)) {
        return { ok: false, error: 'invalid-method' }
      }
      if (!Number.isFinite(prNumber) || prNumber <= 0) {
        return { ok: false, error: 'invalid-pr-number' }
      }
      const id = focusedSessionResolver()
      if (!id) return { ok: false, error: 'no-focused-session' }
      // A button of the panel acts with the focused session's token: for a session
      // that runs on another machine no request is sent from here.
      if (await elsewhere(id)) return { ok: false, error: 'not-read', ...NOT_READ }
      try {
        const r = await githubFetch(`/repos/${slug}/pulls/${prNumber}/merge`, {
          tokenFn: tokenFnForSession(id),
          shield,
          etags,
          method: 'PUT',
          body: { merge_method: method },
        })
        if (r.ok) {
          // Emit the pr:merged internal event so the rules engine (PR Cascade)
          // can notify sessions on dependent branches. Best-effort: a channels
          // emit must never break the merge response.
          try {
            // base branch not returned by the merge endpoint; defaults to main
            // (custom non-main base targeting is a v1.5.11 follow-up)
            emitPrMerged({ repo: slug, number: prNumber, branch: 'main' })
          } catch { /* channels emit is best-effort */ }
          return { ok: true }
        }
        return { ok: false, error: `http-${r.status}` }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    },
  )

  ipcMain.handle(
    IPC.GITHUB_PR_READY,
    async (e, slug: string, prNumber: number) => {
      if (!trusted(e)) return refused('pr ready', NOT_APP_WINDOW)
      if (!validateSlug(slug)) return { ok: false, error: 'invalid-slug' }
      if (!Number.isFinite(prNumber) || prNumber <= 0) {
        return { ok: false, error: 'invalid-pr-number' }
      }
      const id = focusedSessionResolver()
      if (!id) return { ok: false, error: 'no-focused-session' }
      // A button of the panel acts with the focused session's token: for a session
      // that runs on another machine no request is sent from here.
      if (await elsewhere(id)) return { ok: false, error: 'not-read', ...NOT_READ }
      try {
        // Draft→ready canonically lives behind the GraphQL mutation
        // markPullRequestReadyForReview. First resolve the PR's GraphQL
        // node id via REST, then run the mutation.
        const prGet = await githubFetch(`/repos/${slug}/pulls/${prNumber}`, {
          tokenFn: tokenFnForSession(id),
          shield,
          etags,
        })
        if (!prGet.ok) return { ok: false, error: `http-${prGet.status}` }
        const prJson = (await prGet.json()) as { node_id?: string }
        if (!prJson.node_id) return { ok: false, error: 'no-node-id' }
        const gql = await githubFetch('/graphql', {
          tokenFn: tokenFnForSession(id),
          shield,
          etags,
          method: 'POST',
          bucket: 'graphql',
          baseUrl: 'https://api.github.com',
          body: {
            query: `mutation($id:ID!){markPullRequestReadyForReview(input:{pullRequestId:$id}){clientMutationId}}`,
            variables: { id: prJson.node_id },
          },
        })
        return gql.ok
          ? { ok: true }
          : { ok: false, error: `http-${gql.status}` }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    },
  )

  ipcMain.handle(
    IPC.GITHUB_REVIEW_REPLY,
    async (e, slug: string, threadId: string, body: string) => {
      if (!trusted(e)) return refused('review reply', NOT_APP_WINDOW)
      if (!validateSlug(slug)) return { ok: false, error: 'invalid-slug' }
      if (!body || typeof body !== 'string') return { ok: false, error: 'empty-body' }
      const id = focusedSessionResolver()
      if (!id) return { ok: false, error: 'no-focused-session' }
      // A button of the panel acts with the focused session's token: for a session
      // that runs on another machine no request is sent from here.
      if (await elsewhere(id)) return { ok: false, error: 'not-read', ...NOT_READ }
      // threadId here is the root-comment id of the review thread (the shape
      // populated by PR 3c when fetchPRReviewComments is wired in). The
      // /comments/{id}/replies endpoint posts under the same thread.
      const commentId = Number(threadId)
      if (!Number.isFinite(commentId)) return { ok: false, error: 'invalid-thread-id' }
      try {
        const r = await githubFetch(
          `/repos/${slug}/pulls/comments/${commentId}/replies`,
          {
            tokenFn: tokenFnForSession(id),
            shield,
            etags,
            method: 'POST',
            body: { body },
          },
        )
        return r.ok
          ? { ok: true }
          : { ok: false, error: `http-${r.status}` }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    },
  )

  ipcMain.handle(
    IPC.GITHUB_NOTIF_MARK_READ,
    async (e, profileId: string, threadId: string) => {
      if (!trusted(e)) return refused('notification read', NOT_APP_WINDOW)
      if (!profileId || !threadId) return { ok: false, error: 'missing-args' }
      // threadId is string-typed on the wire; reject anything other than a
      // strict positive integer to avoid path-traversal into unintended
      // endpoints. GitHub's notification thread ids are numeric.
      if (!/^[1-9]\d*$/.test(threadId)) return { ok: false, error: 'invalid-thread-id' }
      try {
        const r = await githubFetch(`/notifications/threads/${threadId}`, {
          tokenFn: tokenFnForProfile(profileId),
          shield,
          etags,
          method: 'PATCH',
        })
        return r.ok
          ? { ok: true }
          : { ok: false, error: `http-${r.status}` }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    },
  )

  // Kick off background registration for any session that already had
  // integration enabled when the app was closed. Fire-and-forget because
  // loadSessions hits disk and we don't want to block handler registration.
  void (async () => {
    try {
      const sessions = await deps.loadSessions()
      for (const s of sessions) {
        const integ = s.githubIntegration
        // A session saved as one on another machine, or whose tab is already started
        // there, is not registered: its git is read where it runs, or not at all.
        if (elsewhereIn([s], s.id)) continue
        if (integ?.enabled && integ.repoSlug) {
          const branch = await readCurrentBranch(s.workingDirectory)
          if (integ.authProfileId) profileIdBySession.set(s.id, integ.authProfileId)
          if (s.workingDirectory) cwdBySession.set(s.id, s.workingDirectory)
          orchestrator.registerSession({
            sessionId: s.id,
            slug: integ.repoSlug,
            branch,
            integration: integ,
          })
          bindGitHubMeta(s.id, integ.repoSlug, branch)
          if (focusedSessionResolver() === s.id) {
            orchestrator.setFocus(s.id, true)
          }
        }
      }
    } catch {
      // Best-effort; if session state can't be read the orchestrator stays
      // empty and syncNow / config-update will register sessions on demand.
    }
    // Hydrate notifications poller from config — runs after orchestrator
    // setup so a slow loadSessions doesn't delay notification registration.
    // Still fire-and-forget.
    try {
      await syncNotificationsPollerToConfig()
    } catch {
      // Same best-effort posture — next profile-add / config-update retries.
    }
  })()

  return {
    orchestrator,
    resolveSessionIdFromWindow: () => focusedSessionResolver(),
    setFocusedSessionResolver: (fn) => {
      focusedSessionResolver = fn
    },
  }
}
