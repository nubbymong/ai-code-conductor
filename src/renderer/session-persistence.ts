import { useSessionStore, type Session } from './stores/sessionStore'
import { useAccountGateStore } from './stores/accountGateStore'
import { useSettingsStore } from './stores/settingsStore'
import { useDetachedRemotesStore, sanitizeRestoredDetachedRemotes, DETACHED_REMOTES_MAX } from './stores/detachedRemotesStore'
import { useCommandBarStore } from './stores/commandBarStore'
import type { SessionState, SavedSession } from './types/electron'
import { migrateColorRecords } from './utils/migrateIdentityColors'
import { markSessionForResumePicker } from './utils/resumePicker'
import { markFreshConversation, startsNewConversation } from './utils/freshConversation'
import { shouldPredetermineRestoredAccount } from './utils/sessionLaunch'
import { buildDetachedRemote } from './utils/detachedRemotes'
import { isConfigLaunchBlocked } from './hooks/useLaunchConfig'
import { keptOnMachine } from '../shared/ssh-persistent'
import { unavailableAssistantOf, unknownAssistantOf } from '../shared/providers/ids'
import { CODEX_PERMISSION_PRESETS } from '../shared/types'
import { tryGetRendererProvider } from './providers/core'
import { compareVersions, releaseLine } from '../shared/version-order'
import { handoverOutcomesFrom, type HandoverTab } from '../shared/update-handover'

/**
 * An entry of an assistant this version does not have goes back as it was read. A tab of it that cannot open changes only its name and
 * colour here. A Terminal only one is a terminal, so what this version writes of it goes over the entry, and what it does not know stays.
 */
function asWritten(s: Session, own: SavedSession): SavedSession {
  const read = s.savedAsRead
  if (!read) return own
  if (unavailableAssistantOf(s) !== undefined) return { ...read, customName: s.customName, color: s.color, identityColorKey: s.identityColorKey, legacyColor: s.legacyColor }
  // The assistant's own fields are never written by a version that does not have it, and a tab's connection settings do not change after the
  // restore, so they stay as read.
  const { claudeOptions: _options, providerAccountId: _account, sshConfig: _connection, ...rest } = own
  return { ...read, ...rest }
}

// Serialize the current sessionStore into the shape the main process persists.
// Previously lived inline in App.tsx but the GitHub per-session config save
// path needs it too: main's GITHUB_SESSION_CONFIG_UPDATE handler looks sessions
// up in session-state.json, which is only written on graceful close. Fresh
// sessions would fail with "not-found". Callers now flush via session.save
// before invoking session-scoped IPC to keep the on-disk view in sync.
export function buildSessionState(): SessionState {
  const state = useSessionStore.getState()
  // A transient tab (commandTerminal: a confirmed install command) is never
  // saved: restoring it would run that command again at the next launch, with
  // nobody asked. Nor is it saved as the active session.
  const kept = state.sessions.filter((s) => !s.transient)
  const activeKept = kept.some((s) => s.id === state.activeSessionId)
  const sessions: SavedSession[] = kept.map((s) => asWritten(s, {
    id: s.id,
    configId: s.configId,
    kind: s.kind,
    // `askPrompt` is deliberately absent. This map is an ALLOWLIST, and that
    // omission is the whole mechanism keeping an Ask Conductor question off
    // disk: adding it here would write the user's typed question into
    // session-state.json AND re-submit it on the next launch.
    label: s.label,
    customName: s.customName,
    workingDirectory: s.workingDirectory,
    color: s.color,
    identityColorKey: s.identityColorKey,
    legacyColor: s.legacyColor,
    sessionType: s.sessionType,
    shellOnly: s.shellOnly,
    terminalOptions: s.terminalOptions,
    partnerTerminalPath: s.partnerTerminalPath,
    partnerElevated: s.partnerElevated,
    sshConfig: s.sshConfig
      ? {
          host: s.sshConfig.host,
          port: s.sshConfig.port,
          username: s.sshConfig.username,
          remotePath: s.sshConfig.remotePath,
          hasPassword: s.sshConfig.hasPassword,
          postCommand: s.sshConfig.postCommand,
          hasSudoPassword: s.sshConfig.hasSudoPassword,
          runtime: s.sshConfig.runtime,
          containerRef: s.sshConfig.containerRef,
          detachable: s.sshConfig.detachable,
          remoteOs: s.sshConfig.remoteOs,
        }
      : undefined,
    // 2.1.3-beta.19 section 1.2: the tab's session is kept by the session
    // helper (written at the start that went through it; absent otherwise,
    // so a tab saved before beta.19 reads as tmux).
    ...(s.sessionType === 'ssh' && s.remoteVia === 'helper' ? { remoteVia: 'helper' as const, ...(s.remoteDid ? { remoteDid: s.remoteDid } : {}) } : {}),
    // 2.1.3-beta.44: its conversation is copied here, so a restored tab shows it while its machine is away.
    ...(s.remoteConversations ? { remoteConversations: true as const } : {}),
    machineName: s.machineName,
    githubIntegration: s.githubIntegration,
    // v1.5: provider-shape persistence. Codex sessions (P2.8+) carry
    // provider='codex' + codexOptions; Claude sessions stay on the legacy
    // top-level fields packed into claudeOptions below.
    provider: s.provider ?? 'claude',
    profileId: s.profileId,
    // T8b (bug #5): persist the exact conversation so app-relaunch resumes it.
    // Sync pass-through of whatever is on the store record; enrichWithResumeTargets
    // (the async caller) refreshes these from the live binder before save.
    // Once the spawn has taken a restored target the record
    // carries none, and main's session:save keeps the session's conversation
    // when a lookup fails, while session-log indexing is on
    // (session-resume-enrich.ts has the rules). The renderer keeps no copy
    // of its own: one would be stale after /clear or /resume inside the tab.
    resumeUuid: s.resumeUuid,
    resumeCwd: s.resumeCwd,
    ...(s.alwaysNewConversation ? { alwaysNewConversation: true } : {}),
    claudeOptions: (s.provider ?? 'claude') === 'claude' ? {
      model: s.model || undefined,
      legacyVersion: s.legacyVersion,
      agentIds: s.agentIds,
      effortLevel: s.effortLevel,
      disableAutoMemory: s.disableAutoMemory,
      enableCodexReview: s.enableCodexReview ? true : undefined,
      // #397 Group 4: round-trip these so a restored session keeps its permission
      // mode and extra CLI args (previously dropped on save, so relaunch lost them).
      permissionMode: s.permissionMode,
      extraArgs: s.extraArgs,
      // rc.14 review F14: the per-session indexing opt-out. Restore reads it
      // from here and the run-registration gate treats a missing value as
      // enabled, so dropping it on save indexed a session the user excluded.
      loggingEnabled: s.loggingEnabled,
    } : undefined,
    codexOptions: s.codexOptions,
    ...(s.launchedCodexPreset ? { launchedCodexPreset: s.launchedCodexPreset } : {}),
    ...(s.launchedCliVersion ? { launchedCliVersion: s.launchedCliVersion } : {}),
    ...(s.fullAccessGiven === undefined ? {} : { fullAccessGiven: s.fullAccessGiven }),
    // WP2: a reopened Codex session keeps the account it ran under. The
    // account id only: a launch acknowledgement is never saved, so the
    // reopened session asks again if its account needs one.
    providerAccountId: s.provider === 'codex' ? s.providerAccountId : undefined,
  }))
  // P3.5 (a C item): while the Resume sessions window is unanswered, the saved set it
  // offers stays in the file, before the tabs open now (each tab once, as it
  // is now), so a tab launched meanwhile never overwrites a choice the user
  // has not made yet.
  const offered = unansweredRestore ? unansweredRestore.sessions.filter((s) => !sessions.some((k) => k.id === s.id)) : []
  return {
    sessions: [...offered, ...sessions],
    activeSessionId: activeKept ? state.activeSessionId : (kept[kept.length - 1]?.id ?? unansweredRestore?.activeSessionId ?? null),
    savedAt: Date.now(),
    // SSH Persistent (Phase 1): fold the left-running registry into the same
    // persisted file so a detached remote survives an app restart. Main round-
    // trips this untouched (only `sessions` is migrated on load).
    detachedRemotes: useDetachedRemotesStore.getState().entries,
  }
}

/** The saved set the Resume sessions window offers while it is unanswered (P3.5, a C
 *  item): App keeps it in step with its pendingRestore, and clears it the
 *  moment the window is answered. Every write of the session file keeps it
 *  (buildSessionState). */
let unansweredRestore: SessionState | null = null
export function setUnansweredRestore(state: SessionState | null): void {
  unansweredRestore = state && Array.isArray(state.sessions) && state.sessions.length > 0 ? state : null
}

/**
 * Best-effort flush of the current session state to disk NOW, without waiting for
 * the ~1s debounced autosave. Used by the SSH Persistent paths (Leave running /
 * End remote / Resume) so a registry change is durable immediately even if the
 * app closes in the debounce window. Never throws — the choice still lives in the
 * store for this run if the write fails (preload absent, main refused, etc.).
 */
export async function persistSessionState(): Promise<void> {
  try {
    await window.electronAPI?.session?.save(buildSessionState())
  } catch {
    /* best-effort: the debounced autosave rewrites on the next session-set change */
  }
}

/**
 * rc.14 review F9: the left-running registry must outlive the
 * attached session set. Three exits used to `session.clear()` the whole file --
 * the zero-tab close, "Don't open" on the Resume sessions window, "Don't save" on the
 * close dialog -- and took the Left running entries with it, although the
 * remote work they point at is still running; the next launch of that config
 * then started NEW work instead of reattaching. With a non-empty registry this
 * writes a state with NO sessions and the registry; with an empty one it clears
 * as before. Either way the discarded sessions cannot come back: the saved set
 * is empty, so the exit-time flush re-asserts nothing.
 */
export async function persistDetachedOnlyOrClear(): Promise<'saved' | 'cleared'> {
  const detachedRemotes = useDetachedRemotesStore.getState().entries
  if (detachedRemotes.length === 0) {
    await window.electronAPI?.session?.clear()
    return 'cleared'
  }
  await window.electronAPI?.session?.save({ sessions: [], activeSessionId: null, savedAt: Date.now(), detachedRemotes })
  return 'saved'
}

/**
 * Hydrate the left-running registry from a saved state on its own, for the boot
 * paths that restore NO attached sessions (nothing saved, or the user declined
 * the Resume sessions window). Returns how many entries the store holds afterwards, so
 * the caller can tell whether there is a card to save. The cards' own state
 * is main's (it reads them from each save and looks at their machines); the
 * window asks no machine anything. Same sanitising hydrate the restore path
 * uses.
 */
export function hydrateDetachedFromSavedState(saved: Pick<SessionState, 'detachedRemotes'> | null | undefined): number {
  const entries = saved?.detachedRemotes
  if (!Array.isArray(entries) || entries.length === 0) return 0
  useDetachedRemotesStore.getState().hydrate(entries)
  return useDetachedRemotesStore.getState().entries.length
}

/** How long the save step of a close or an update waits for the conversations of all its tabs together (WAIT42 PR 5). */
export const SAVE_RESUME_LIMIT_MS = 2000

/**
 * T8b (bug #5): build the persisted session state AND enrich each live Claude
 * session with its exact-conversation resume target (resumeUuid/resumeCwd) so an
 * app-relaunch resumes the SAME conversation, not the newest in the cwd's folder.
 *
 * buildSessionState() is sync (used by several call sites); this async wrapper is
 * the choke point for the save-and-quit / autosave paths where we can afford one
 * IPC round-trip per session. Fully fail-safe: any session whose target can't be
 * resolved keeps whatever was already on the record (typically undefined). Main's
 * session:save then gives it the conversation of its last exact bind this run,
 * else, while session-log indexing and the hooks are on, the conversation it was
 * last saved with (session-resume-enrich.ts has the rules).
 * Non-Claude / shell-only sessions are skipped (the binder only tracks Claude
 * transcripts).
 */
export async function buildSessionStateWithResumeTargets(): Promise<SessionState> {
  const state = buildSessionState()
  const api = window.electronAPI?.logsdb
  if (!api?.getResumeTarget) return state
  // 2.1.3-beta.42 (WAIT42 PR 5): ONE limit for all tabs together. Main answers from the live binding and, without one, asks the
  // logging process, whose own limit is 15 s: a process that does not answer would hold a close or an update that long behind a
  // cover that says nothing. A tab that missed the limit leaves its conversation out: main's session:save gives it the one of its
  // last bind, and the next start reads its stored record again (session-resume-enrich.ts, session-restore-newest.ts). An answer
  // after the limit is dropped, so the state handed on does not change under whoever is saving it.
  let open = true
  let limit: ReturnType<typeof setTimeout> | undefined
  const answers = Promise.all(
    state.sessions.map(async (saved) => {
      if (saved.shellOnly) return
      if ((saved.provider ?? 'claude') !== 'claude') return
      try {
        const target = await api.getResumeTarget(saved.id)
        if (open && target && target.uuid && target.cwd) {
          saved.resumeUuid = target.uuid
          saved.resumeCwd = target.cwd
        }
      } catch {
        // best-effort: leave whatever was already on the record
      }
    }),
  )
  try {
    await Promise.race([answers, new Promise<void>((resolve) => { limit = setTimeout(resolve, SAVE_RESUME_LIMIT_MS) })])
  } finally {
    open = false
    if (limit !== undefined) clearTimeout(limit)
  }
  return state
}

/**
 * Persist a session's chosen account (profileId) to disk IMMEDIATELY.
 *
 * The pre-spawn account gate and the mid-session switch both pin profileId in
 * the in-memory store, but session-state.json was previously only written on a
 * graceful close. A CRASH therefore dropped the per-session account, so the next
 * launch re-defaulted the gate to the primary profile instead of the account the
 * user last used for that session (the exact symptom seen after the OOM crash).
 * Flushing eagerly here makes the choice crash-durable: on restore the gate
 * pre-selects the persisted session.profileId. updateSession runs synchronously
 * BEFORE the await, so callers that immediately read the store / respawn still
 * see the new id; the disk flush is best-effort and never blocks the spawn.
 */
/**
 * Mark every relaunch-restored session as predetermined in the account gate so
 * its respawn continues under the SAME account it was closed on, skipping the
 * pre-spawn AccountLaunchGate re-prompt (issue #76).
 *
 * The relaunch account is already determined -- it is the persisted
 * session.profileId -- exactly like an in-session Restart/Recover/Switch, all of
 * which call markPredetermined for the same reason. Without this, every restored
 * multi-account (>=2 profiles) session re-pops the picker on each launch and does
 * not auto-continue under its account; a relaunched session could even come back
 * on a different account than it left.
 *
 * Must be called BEFORE the store restore that mounts the TerminalViews, so the
 * flag is set before each spawn effect reads consumePredetermined(). The flag is
 * consumed only on the gate-eligible path, so it is a harmless no-op for
 * single-account / shell-only / Codex / SSH restores.
 *
 * #446: the caller (App restore) now runs this CONDITIONALLY —
 * `shouldPredetermineRestoredAccount(settings.resumeAccountMode)`. It is the
 * default ('auto-last'); under 'ask' the caller skips it so the gate opens per
 * restored session. This function itself is unchanged: it always marks what it
 * is given.
 */
export function markRestoredSessionsPredetermined(sessionIds: string[]): void {
  const gate = useAccountGateStore.getState()
  for (const id of sessionIds) gate.markPredetermined(id)
}

export async function persistLastUsedAccount(
  sessionId: string,
  profileId: string | undefined,
  opts: { recordMostRecent?: boolean } = {},
): Promise<void> {
  useSessionStore.getState().updateSession(sessionId, { profileId })
  // Record it as the GLOBAL last-used account so the launch gate can offer it as
  // a one-click "Most recent" default for the next new session. Only a real
  // choice updates it (never clear it back to undefined). Best-effort persist.
  // O9: `recordMostRecent: false` pins the session only. The caller passes it
  // when a resumed session is confirmed on its OWN account: that is not a new
  // choice, and in a multi-session resume it would make "Most recent" just
  // whichever session happened to be answered last.
  if (profileId && opts.recordMostRecent !== false) {
    // updateSettings returns a Promise: attach .catch (a bare try/catch would
    // not see an async rejection and it would surface as unhandled).
    try {
      void useSettingsStore.getState().updateSettings({ lastUsedAccountId: profileId }).catch(() => { /* non-fatal */ })
    } catch { /* non-fatal (synchronous set() failure) */ }
  }
  try {
    await window.electronAPI.session.save(buildSessionState())
  } catch {
    /* best-effort: the choice still lives in the store for this run */
  }
}

/**
 * P3.6 (row 22): pin the registry account a session of an account-attributed
 * provider (Codex) now runs under, as persistLastUsedAccount pins a Claude
 * profile, and flush it to disk eagerly so a crash cannot lose the switch.
 * The store update is synchronous, before any respawn reads it.
 */
export async function persistSessionProviderAccount(sessionId: string, providerAccountId: string | undefined): Promise<void> {
  useSessionStore.getState().updateSession(sessionId, { providerAccountId })
  try {
    await window.electronAPI.session.save(buildSessionState())
  } catch {
    /* best-effort: the choice still lives in the store for this run */
  }
}

/**
 * rc.15 review R7: what boot does with the saved file. The
 * left-running registry is hydrated for BOTH startup shapes -- with attached
 * cards (the Resume sessions window follows) and without -- BEFORE the Resume sessions window
 * is decided. It used to be hydrated only inside the attached-session restore,
 * so a boot that showed the window had an empty live registry until the user
 * answered, and a close in that window (see closeWithNoSessions) cleared the
 * file with the remotes in it. Returns the saved state when there are cards to
 * offer (the caller shows the window), null otherwise.
 */
export async function loadSavedStateAtStartup(deps: {
  load: () => Promise<SessionState | null>
  reconcile: () => void
}): Promise<SessionState | null> {
  const savedState = await deps.load()
  hydrateDetachedFromSavedState(savedState)
  if (savedState && savedState.sessions.length > 0) return savedState
  // Nothing to restore: every per-session tool hide from the last run is for a
  // session that no longer exists. (The restore path sweeps after it knows
  // which sessions came back.)
  deps.reconcile()
  return null
}

/**
 * The saved set Save sessions on the UPDATE dialog writes,
 * marked as saved for an update by `version` (the app's own). Only that save
 * marks it: a quit's Save, the autosave and every other write build a set
 * without the mark (buildSessionState), so a later write drops it.
 */
export function markSavedForUpdate(state: SessionState, version: string): SessionState {
  // #877: the tabs whose card shows a status now are marked: after the update their cards have it again before they count as back (lib/restore-run-app.ts).
  const shown = new Set(useSessionStore.getState().sessions.filter((s) => s.contextPercent != null).map((s) => s.id))
  return { ...state, sessions: state.sessions.map((s) => (shown.has(s.id) ? { ...s, hadStatus: true } : s)), savedForUpdate: { fromVersion: version } }
}

/**
 * How this start offers the saved set. `atOnce` when it
 * was saved for an app update (markSavedForUpdate) by a version older than
 * this one (`currentVersion`): the start that follows that update reopens it
 * with no Resume sessions window, each tab on the account it was on (App's
 * restoring turn, restoreSavedSessions' `afterUpdate`). Anything else
 * (a quit's save, a crash's autosave, the same version starting again, an
 * older one, a mark that does not read) is offered as before. `offer` never
 * carries the mark, and the start that reads it writes the offer back at
 * once (dropUpdateMarkOnDisk), so a later start asks as before. A set with
 * no mark is offered as it is (the same object).
 */
export function restoreOfferAtStart(saved: SessionState, currentVersion: string): { offer: SessionState; atOnce: boolean } {
  if (saved.savedForUpdate === undefined) return { offer: saved, atOnce: false }
  const { savedForUpdate, ...offer } = saved
  const from = savedForUpdate !== null && typeof savedForUpdate === 'object' ? (savedForUpdate as { fromVersion?: unknown }).fromVersion : undefined
  // compareVersions reads a version that does not parse as the oldest there
  // is, so the mark's own version must parse before it is compared.
  const atOnce = typeof from === 'string' && releaseLine(from) !== null && releaseLine(currentVersion) !== null && compareVersions(currentVersion, from) > 0
  return { offer, atOnce }
}

/**
 * The update's mark is used up by the start that reads it.
 * When the saved set carried one (`offer`, from restoreOfferAtStart, is then
 * not `saved`), the offer is written back as it is, without the mark, at
 * once: before any page of the boot chain, and long before the restore saves.
 * A quit then (closeWithNoSessions leaves the file alone while the restore is
 * still to come) or a crash leaves a set the next start asks about with the
 * Resume sessions window, whatever version starts. Best effort: a write that fails
 * leaves the file as it was, and the restore's own save drops the mark.
 */
export async function dropUpdateMarkOnDisk(saved: SessionState, offer: SessionState): Promise<void> {
  if (offer === saved) return
  try {
    await window.electronAPI?.session?.save(offer)
  } catch {
    /* best-effort: the restore's own save writes the set without the mark */
  }
}

/** What main is told of a tab a restore brings back (restoredTabsSignal):
 *  a saved tab, or the store's record restored from it. */
interface TabComingBack {
  readonly id: string
  readonly sessionType?: 'local' | 'ssh'
  readonly shellOnly?: boolean
  readonly workingDirectory?: string
  readonly sshConfig?: { readonly detachable?: boolean }
  readonly remoteVia?: 'helper'
  readonly configId?: string
  readonly provider?: string
}

/**
 * The tabs a restore brings back, as main is told of them (pty:tabsRestored).
 * A tab not on screen starts (and takes over a session an
 * update kept for it) only once it is shown, so that session waits for it
 * with no time limit till then. B1d: a local agent tab with the folder its
 * launch is configured in (as its view passes it to pty.spawn), for the
 * canvas roots that session is served its Conductor tools with meanwhile.
 * Main refuses a list with a folder over 4096 characters, so one longer is
 * left out (none is real). 2.1.3-beta.40 (lane LEG39, PR 6): an SSH tab names
 * nothing but its id; the config id an unmarked SSH Persistent tab used to
 * carry (`tmuxConfigId`) was read only by the old path and went with it.
 * The same list for a saved tab and for the record restored from it.
 */
export function restoredTabsSignal(tabs: ReadonlyArray<TabComingBack>): Array<{ id: string; cwd?: string }> {
  return tabs.map((s) => ({
    id: s.id,
    ...(s.sessionType === 'local' && !s.shellOnly && s.workingDirectory && s.workingDirectory.length <= 4096 ? { cwd: s.workingDirectory } : {}),
  }))
}

/**
 * Fix round 4: the start after an update the user chose
 * Save sessions for (restoreOfferAtStart's `atOnce`) restores the saved set
 * with nothing asked at the restoring turn, after every page that decides how
 * a session starts (2.1.3-beta.42; the release notes come after the sessions
 * now). At its startup load main is told now which tabs come
 * back (pty:tabsComingBack, their ids alone), so a session the update kept
 * for one of them waits for its tab with no time limit from the load on,
 * however long those pages stay open. That is all it does (fix round 5): the
 * tabs are not in the store yet, so main serves nothing for them (their hook
 * events and status lines would reach no tab) until the restore's own
 * pty:tabsRestored (restoredTabsSignal), sent once the store holds them. A tab
 * that is then not restored after all is closed in main
 * (closeTabsNotRestored). Never throws.
 */
export function tellMainTabsComingBack(offer: SessionState): void {
  try {
    window.electronAPI.pty?.tabsComingBack?.(offer.sessions.map((s) => s.id))
  } catch {
    /* each kept session keeps its time limit until the restore says so */
  }
}

/**
 * 2.1.3-beta.38 (crash recovery phase 3, "Sessions outlive the app"): how this
 * start brings the saved set back. `offer` and `atOnce` are
 * restoreOfferAtStart's. After a run that did not quit, main keeps each local
 * agent session whose holder still runs for its tab, as after an update, and
 * answers it `kept` (update:restoreOutcomes, asked for the local tabs alone, so
 * no machine is reached): those tabs are `live`, restored at the restoring
 * turn with nothing asked, each on its own account (App's
 * resumeLive, restoreSavedSessions' `afterUpdate`), and main is told now that
 * they come back (tellMainTabsComingBack), before any page of the boot chain.
 * The Resume sessions window then offers the rest (splitRestoreOffer). `live` is null
 * when none is: a start after a normal quit has none kept (main answers
 * nothing), so the window offers the whole set as before. After an update the
 * user chose Save sessions for (`atOnce`) the whole set is restored at once as
 * before, and nothing is asked here. Never throws: an answer that does not
 * come or does not read keeps nothing live.
 *
 * 2.1.3-beta.45: `afterUpdate` (the pages of an update are due) makes it `atOnce` also for a set with no mark, as an
 * older version writes none.
 *
 * Fix round 1: each local agent tab is asked, an Ask Conductor tab too (its
 * session is held and kept as any agent session's), each named `atStart`, so
 * main answers it kept only after a crash, never right after an update (whose
 * set saved without the Save sessions mark is offered by the window, with
 * its 5-minute limit, as before). `stopped`: the tabs main answers stopped
 * (a session the last run held that ended before this start); they stay in
 * the window's offer, and once Resume brings them back the restore notice
 * says so (lib/update-handover.ts reportCrashRestore). Null when none is.
 */
export async function restorePlanAtStart(saved: SessionState, currentVersion: string, afterUpdate = false): Promise<{ offer: SessionState; atOnce: boolean; live: ReadonlySet<string> | null; stopped: ReadonlySet<string> | null }> {
  const marked = restoreOfferAtStart(saved, currentVersion)
  const { offer } = marked
  // 2.1.3-beta.45: after an update the sessions that ran come back with nothing asked, also where the version that
  // saved them wrote no mark.
  const atOnce = marked.atOnce || afterUpdate
  if (atOnce) {
    tellMainTabsComingBack(offer)
    return { offer, atOnce, live: null, stopped: null }
  }
  const said = await liveTabsAtStart(offer)
  const live = offer.sessions.filter((s) => said.kept.has(s.id))
  const stopped = said.stopped.size > 0 ? said.stopped : null
  if (live.length === 0) return { offer, atOnce, live: null, stopped }
  tellMainTabsComingBack({ ...offer, sessions: live })
  return { offer, atOnce, live: new Set(live.map((s) => s.id)), stopped }
}

/** 2.1.3-beta.38: the offer as the live tabs restored at once (`live`) and
 *  the rest the Resume sessions window offers (`rest`; null: none left). */
export interface RestoreParts {
  live: SessionState
  rest: SessionState | null
}
export function splitRestoreOffer(offer: SessionState, live: ReadonlySet<string>): RestoreParts {
  const rest = offer.sessions.filter((s) => !live.has(s.id))
  return { live: { ...offer, sessions: offer.sessions.filter((s) => live.has(s.id)) }, rest: rest.length > 0 ? { ...offer, sessions: rest } : null }
}

/**
 * 2.1.3-beta.43 (WAIT42 PR 8, #825): what the Resume sessions window's answer leaves. Each session of the offer that is not chosen goes by its own
 * rule (closeDeclinedTabs: a tab of this computer is closed in main, one its machine keeps gets a left-running entry); one in `ended`, which its
 * machine answered it no longer holds, gets no entry. Returns the state to restore, the chosen sessions alone with the left-running list as it now
 * stands, so the restore keeps the entries made here; null when none is chosen (Don't open). The front tab falls to the first chosen one, unless the
 * saved front is chosen or open already. The caller clears the offer first (setUnansweredRestore(null)). Nothing here saves.
 */
export function applyResumeChoice(offer: SessionState, chosen: ReadonlySet<string>, ended: ReadonlySet<string>, now: number = Date.now()): SessionState | null {
  hydrateDetachedFromSavedState(offer)
  const { live: kept, rest } = splitRestoreOffer(offer, chosen)
  if (rest) closeDeclinedTabs({ ...rest, sessions: rest.sessions.filter((s) => !ended.has(s.id)) }, now)
  if (kept.sessions.length === 0) return null
  const front = offer.activeSessionId
  const stands = front === null || chosen.has(front) || useSessionStore.getState().sessions.some((s) => s.id === front)
  return { ...kept, activeSessionId: stands ? front : kept.sessions[0].id, detachedRemotes: useDetachedRemotesStore.getState().entries }
}

/** The saved local agent tabs main answers `kept`, and those it answers
 *  `stopped` (restorePlanAtStart). Only an agent session is kept after a
 *  crash, an Ask Conductor tab's too, so a Terminal only tab and an SSH tab
 *  are not asked (no machine is reached at the load). Each is named
 *  `atStart`: main answers it only after a crash, never right after an
 *  update. Nothing on any failure. */
async function liveTabsAtStart(offer: SessionState): Promise<{ kept: Set<string>; stopped: Set<string> }> {
  const none = { kept: new Set<string>(), stopped: new Set<string>() }
  const tabs: HandoverTab[] = offer.sessions
    .filter((s) => s.sessionType !== 'ssh' && s.shellOnly !== true && unavailableAssistantOf(s) === undefined)
    .map((s) => ({ id: s.id, where: 'local', terminal: false, atStart: true, ...(s.provider ? { provider: s.provider } : {}) }))
  const ask = window.electronAPI?.update?.restoreOutcomes
  if (tabs.length === 0 || typeof ask !== 'function') return none
  try {
    const outcomes = handoverOutcomesFrom(await ask(tabs), new Set(tabs.map((t) => t.id)))
    return {
      kept: new Set(outcomes.filter((o) => o.outcome === 'kept').map((o) => o.id)),
      stopped: new Set(outcomes.filter((o) => o.outcome === 'stopped').map((o) => o.id)),
    }
  } catch {
    return none
  }
}

/**
 * 2.1.3-beta.38 (fix round 1): the Resume sessions window's Don't open, for the
 * offer it declined. Each local tab of it that is not open now is closed in
 * main, as a closed tab is (closeTabsNotRestored: pty:kill), so a session
 * main kept for it after a crash ends now rather than waiting with no limit
 * for a tab that never comes (its answer at the load did not come, so the
 * prompt offered it). A start that kept none closes nothing that runs. An
 * SSH tab is not closed: main keeps none of them, and its machine's
 * left-running entry is the registry's.
 *
 * 2.1.3-beta.42 (lane WAIT42, PR 1): there was no such entry, because only
 * Leave running makes one, so a remote session its machine keeps
 * (shared/ssh-persistent.ts keptOnMachine) ran on with nothing in the app
 * pointing at it. Each such tab that is not open now gets the entry Leave
 * running makes of it (buildDetachedRemote), so the section for left-running
 * sessions offers it and the file keeps it. Any other SSH tab gets none: the
 * registry would record it as a tmux session, and the app knows of none
 * there. An entry already there for the same session is replaced, not
 * doubled. The caller hydrates the saved registry first, then calls this,
 * then counts and saves. Nothing here ends, starts or attaches a remote
 * session (a local tab's session main kept ends, as above). Never throws.
 */
export function closeDeclinedTabs(declined: SessionState | null | undefined, now: number = Date.now()): void {
  const sessions = declined?.sessions
  if (!Array.isArray(sessions)) return
  closeTabsNotRestored(sessions.filter((s) => s?.sessionType !== 'ssh'))
  keepDeclinedRemotes(sessions, now)
}

/** #852: a saved tab's yes or no of full access, as its harness reads the record. */
function restoredRightsOf(saved: SavedSession): { fullAccessGiven?: boolean } {
  return (saved.provider && tryGetRendererProvider(saved.provider)?.restoredRights?.(saved)) || {}
}

/** The entries closeDeclinedTabs adds, one for each declined tab its machine
 *  keeps and that is not open now. An entry the registry would not accept at
 *  the next start (sanitizeRestoredDetachedRemotes: a saved file can say
 *  anything) is not added, and the registry never grows past its bound. */
function keepDeclinedRemotes(sessions: ReadonlyArray<SavedSession | null | undefined>, now: number): void {
  for (const s of sessions) {
    try {
      if (!s || typeof s.id !== 'string' || !keptOnMachine(s)) continue
      if (useSessionStore.getState().getSession(s.id)) continue
      // Its card says what the tab would have come back with.
      const entry = buildDetachedRemote({ ...s, ...restoredRightsOf(s) }, now)
      if (!entry || sanitizeRestoredDetachedRemotes([entry]).length === 0) continue
      const registry = useDetachedRemotesStore.getState()
      if (registry.entries.length >= DETACHED_REMOTES_MAX && !registry.entries.some((e) => e.sessionId === entry.sessionId)) continue
      registry.add(entry)
    } catch {
      /* a saved tab that does not read gets no entry; the rest do */
    }
  }
}

/**
 * The Resume sessions window's Don't open: the set it offered is dropped. 2.1.3-beta.38
 * (a fix of its own): a tab open now (one restored live at once, or one
 * launched while the window was up) is saved, not cleared with the rest, so a
 * crash from here still brings it back; with none open, as before
 * (persistDetachedOnlyOrClear). The caller clears the offer first
 * (setUnansweredRestore(null)), so the save keeps none of it.
 */
export async function persistAfterDontOpen(): Promise<'saved' | 'cleared'> {
  if (!useSessionStore.getState().sessions.some((s) => !s.transient)) return persistDetachedOnlyOrClear()
  await window.electronAPI?.session?.save(buildSessionState())
  return 'saved'
}

/** Fix round 4: an after-update restore that did not
 *  land. Main heard at the startup load that these tabs come back
 *  (tellMainTabsComingBack), which took the time limit off the sessions the
 *  update kept for them. Each tab not in the store is closed in main, as a
 *  closed tab is (pty:kill), so the session kept for it ends now rather than
 *  waiting for a tab that never comes, as its time limit ended it before. */
function closeTabsNotRestored(tabs: unknown): void {
  if (!Array.isArray(tabs)) return
  for (const t of tabs as ReadonlyArray<{ id?: unknown } | null>) {
    try {
      const id = t?.id
      if (typeof id === 'string' && !useSessionStore.getState().getSession(id)) window.electronAPI.pty?.kill?.(id)
    } catch {
      /* a quit ends it */
    }
  }
}

/**
 * The zero-session close (no dialog). rc.15 review R7: while the Resume sessions window
 * is still unanswered the saved file holds the cards AND the remotes the user
 * has not decided about -- the live session set is empty only because the
 * decision is pending -- so the file is left exactly as it is and the next boot
 * asks again with everything intact. Otherwise, as before: the pending autosave
 * is cancelled and the file keeps only the left-running registry (or is cleared).
 * The window is allowed to close whatever happens.
 */
export async function closeWithNoSessions(deps: {
  restorePromptPending: boolean
  cancelAutosave: () => void
  flush: () => Promise<void>
  allowClose: () => void
}): Promise<'left-untouched' | 'saved' | 'cleared'> {
  deps.cancelAutosave()
  let outcome: 'left-untouched' | 'saved' | 'cleared' = 'left-untouched'
  try {
    await deps.flush()
    if (!deps.restorePromptPending) outcome = await persistDetachedOnlyOrClear()
  } catch {
    /* best-effort: the empty store still yields no card next launch */
  } finally {
    deps.allowClose()
  }
  return outcome
}

/** What a Close all leaves in the file: the left-running registry, and, while the Resume sessions window is unanswered (a tab can be open under it
 *  after a crash), the sessions it offers that are not open: the Close all ends none of them, so the next start asks again (2.1.3-beta.43, #825). */
async function persistAfterDiscard(): Promise<'saved' | 'cleared'> {
  const offer = unansweredRestore
  const open = new Set(useSessionStore.getState().sessions.map((s) => s.id))
  const offered = offer ? offer.sessions.filter((s) => !open.has(s.id)) : []
  if (!offer || offered.length === 0) return persistDetachedOnlyOrClear()
  await window.electronAPI?.session?.save({ ...offer, sessions: offered, savedAt: Date.now(), detachedRemotes: useDetachedRemotesStore.getState().entries })
  return 'saved'
}

/**
 * The close dialog's "Close sessions" / "Don't save" path. rc.15 review R6:
 * the dialog says the sessions will be closed, and
 * on macOS the window closing does not quit the app -- so the sessions are
 * ENDED here, the way Save ends them (session.gracefulExit: a session the app
 * started a CLI in gets its exit keys, tmux-persistent remotes detach, every other
 * terminal is closed), before the window is allowed to go.
 * Main's window-all-closed then sweeps any straggler. A teardown error never
 * strands the close. Returns false when the close itself failed (the caller
 * leaves the closing state).
 */
export async function discardAndClose(deps: {
  isUpdate: boolean
  flush: () => Promise<void>
  cancelAutosave: () => void
  gracefulExit: () => Promise<unknown>
  installAndRestart: () => Promise<unknown>
  allowClose: () => void
}): Promise<boolean> {
  try {
    await deps.flush()
    // #397 round-2: kill any pending debounced autosave first, so it cannot fire
    // after the clear and rewrite the set the user just chose to discard.
    deps.cancelAutosave()
    // rc.14 review F9: "Don't save" discards the cards, not the remotes left
    // running on their hosts -- those stay in the file on their own; and what
    // the Resume sessions window still offers was not answered, so it stays.
    await persistAfterDiscard()
    console.log('[App] Open sessions discarded (left-running registry and an unanswered offer kept)')
    if (deps.isUpdate) {
      await deps.installAndRestart()
      return true
    }
    try {
      await deps.gracefulExit()
      console.log('[App] Sessions closed')
    } catch (err) {
      console.error('[App] Closing the sessions failed; closing the window anyway:', err)
    }
    deps.allowClose()
    return true
  } catch (err) {
    console.error('[App] Error during close:', err)
    if (!deps.isUpdate) deps.allowClose()
    return false
  }
}

export interface RestoreSavedSessionsDeps {
  /** The restore after an app update the user chose Save
   *  sessions for (restoreOfferAtStart's `atOnce`): every tab carries on on
   *  the account it was on, whatever Resuming sessions says. Main was told
   *  at the startup load which tabs come back (tellMainTabsComingBack), so
   *  if this restore does not land, a tab it did not bring back is closed in
   *  main. */
  afterUpdate?: boolean
  /** 2.1.3-beta.38 (fix round 1): the saved order of the whole offer, for a
   *  restore in two steps (the live tabs after a crash, then the rest): the
   *  store keeps the tabs it names in that order (sessionStore
   *  restoreSessions). */
  order?: ReadonlyArray<string>
  /** 2.1.3-beta.42 (#825): the restored tabs are in the store and only the write of the restored set is left. The run that
   *  brings them back begins here (restoreForRun), not once the write has answered: a write that does not answer must not
   *  hold the window. Not called when the restore fails before this point. */
  onTabsIn?: () => void
}

// Restore saved sessions on startup. Lifted out of App.tsx (2.1.1) as a pure
// move: the one component-scope value it read, restoreUnsettledRef, is passed
// as the ref OBJECT so the write at the end still lands on the live ref.
export async function restoreSavedSessions(
  savedState: SessionState,
  restoreUnsettledRef: { current: boolean },
  deps: RestoreSavedSessionsDeps,
): Promise<boolean> {
  try {
    console.log(`[App] Restoring ${savedState.sessions.length} sessions...`)

    // Idempotent session colour migration (no guard). The restore SAVES the live
    // set right after this (#397 -- the clear that used to sit there left a gap
    // where a crash lost everything), so migrated keys reach disk immediately.
    // Still safe to recompute each launch: it is a no-op once keyed, raw `color` is
    // always preserved, and the notice guard below prevents re-notifying.
    const { records: migratedSaved, summary: sessionSummary } = migrateColorRecords(savedState.sessions || [])
    console.log('[colourMigration] sessions', sessionSummary)

    const restoredSessions: Session[] = migratedSaved.map((saved: SavedSession) => {
      // v1.5 provider-shape: read Claude fields from claudeOptions, fall back to
      // legacy top-level fields for un-migrated files (belt-and-braces).
      const claude = saved.claudeOptions
      return {
        id: saved.id,
        configId: saved.configId,
        // Without this an Ask Conductor session comes back as an ordinary
        // config-less session: plain tab dot, loose in the project list, no
        // dock. Same silent-drop class as the loggingEnabled / detachable bugs.
        kind: saved.kind,
        label: saved.label,
        customName: saved.customName,
        workingDirectory: saved.workingDirectory,
        model: claude?.model ?? saved.model ?? '',
        color: saved.color,
        identityColorKey: saved.identityColorKey,
        legacyColor: saved.legacyColor,
        sessionType: saved.sessionType,
        shellOnly: saved.shellOnly,
        terminalOptions: saved.terminalOptions,
        partnerTerminalPath: saved.partnerTerminalPath,
        partnerElevated: saved.partnerElevated,
        sshConfig: saved.sshConfig,
        // 2.1.3-beta.19: the mark comes back, so the tab attaches to its kept session.
        ...(saved.sessionType === 'ssh' && saved.remoteVia === 'helper' ? { remoteVia: 'helper' as const, ...(typeof saved.remoteDid === 'string' ? { remoteDid: saved.remoteDid } : {}) } : {}),
        ...(saved.remoteConversations === true ? { remoteConversations: true as const } : {}),
        legacyVersion: claude?.legacyVersion ?? saved.legacyVersion,
        agentIds: claude?.agentIds ?? saved.agentIds,
        effortLevel: claude?.effortLevel ?? saved.effortLevel,
        disableAutoMemory: claude?.disableAutoMemory ?? saved.disableAutoMemory,
        enableCodexReview: claude?.enableCodexReview,
        // P3.12: a Codex session's opt-out rides in its codexOptions.
        loggingEnabled: saved.provider === 'codex' ? saved.codexOptions?.loggingEnabled : claude?.loggingEnabled,
        // #397 Group 4: these were dropped on save+restore, so a restored session
        // came back with the wrong permission mode / without its extra CLI args.
        permissionMode: claude?.permissionMode,
        extraArgs: claude?.extraArgs,
        machineName: saved.machineName,
        githubIntegration: saved.githubIntegration,
        status: 'idle' as const,
        createdAt: Date.now(),
        provider: saved.provider,
        profileId: saved.profileId,
        // T8b (bug #5): carry the persisted exact-conversation resume target so
        // TerminalView passes `resume:{uuid,cwd}` through pty.spawn on relaunch.
        resumeUuid: saved.resumeUuid,
        resumeCwd: saved.resumeCwd,
        ...(saved.alwaysNewConversation === true ? { alwaysNewConversation: true } : {}),
        codexOptions: saved.codexOptions,
        // #877: the status this tab's card showed when the app let go of it for an update.
        ...(saved.hadStatus === true ? { hadStatus: true } : {}),
        ...(saved.launchedCodexPreset && CODEX_PERMISSION_PRESETS.includes(saved.launchedCodexPreset) ? { launchedCodexPreset: saved.launchedCodexPreset } : {}),
        // #847: a version's own shape only; a start anew says its own over it.
        ...(typeof saved.launchedCliVersion === 'string' && /^\d{1,6}\.\d{1,6}\.\d{1,6}[0-9A-Za-z.+-]{0,32}$/.test(saved.launchedCliVersion) ? { launchedCliVersion: saved.launchedCliVersion } : {}),
        ...restoredRightsOf(saved),
        providerAccountId: saved.provider === 'codex' && typeof saved.providerAccountId === 'string' ? saved.providerAccountId : undefined,
        // Its provider cannot launch now (off, or Codex not set up: the launch
        // rule): main will start nothing for it, so it is Not started from
        // the restore on, and never counts as its config running before its
        // tab is first viewed (a tab starts on first view). Its view checks
        // the Multi Spawn rule before it tries (TerminalView), so a session
        // that CAN launch keeps counting from the restore as before.
        ...(isConfigLaunchBlocked({ provider: saved.provider ?? 'claude', shellOnly: saved.shellOnly }) ? { neverStarted: true } : {}),
        ...(unknownAssistantOf(saved.provider) !== undefined ? { savedAsRead: saved } : {}),
      }
    })

    for (const session of restoredSessions) {
      // Both providers support a resume picker. For Codex, the picker script
      // may not be deployed yet on first boot -- buildCodexSpawn falls back
      // to direct codex spawn in that case (see src/main/providers/codex/spawn.ts).
      // T8b (bug #5): when a persisted exact-conversation target exists, the
      // spawn resumes THAT conversation directly (cwd-overridden) -- so the
      // resume PICKER is only the fallback for sessions WITHOUT a persisted uuid.
      const hasExactResume = !!(session.resumeUuid && session.resumeCwd)
      // A config that starts a new conversation each time: the tab that comes
      // back opens no list, and once it really starts it begins one, whatever
      // it was saved on. A session found still running is attached to and keeps
      // its conversation.
      if (unavailableAssistantOf(session) === undefined && startsNewConversation(session)) {
        markFreshConversation(session.id, 'when-started')
        continue
      }
      if (!session.shellOnly && session.sessionType === 'local' && !hasExactResume && unavailableAssistantOf(session) === undefined) {
        markSessionForResumePicker(session.id)
      }
    }

    // Relaunch continues each session under the account it was closed on
    // (issue #76): the account is already determined (persisted profileId),
    // so — like in-session Restart/Recover/Switch — mark the restored sessions
    // predetermined BEFORE the store restore mounts their TerminalViews, so
    // each spawn skips the pre-spawn AccountLaunchGate and respawns under its
    // saved account. #446: this is the DEFAULT ('auto-last'); under 'ask' the
    // marking is skipped so the picker opens per restored session
    // (pre-selecting that saved account). With <2 profiles the gate is inert
    // regardless, so the branch only bites a genuine multi-account user.
    // Mark them RESTORED regardless of mode (#446): "was restored" is a
    // property of the session, and it is what lets a cancelled resume-gate
    // keep the session rather than discard it. Only the predetermined mark
    // (which SKIPS the gate) is mode-conditional. The
    // restore after an update the user chose Save sessions for skips it in
    // either mode: each tab carries on on its own account.
    const restoredIds = restoredSessions.map((s) => s.id)
    useAccountGateStore.getState().markRestored(restoredIds)
    if (shouldPredetermineRestoredAccount(useSettingsStore.getState().settings.resumeAccountMode, { afterUpdate: deps.afterUpdate === true })) {
      markRestoredSessionsPredetermined(restoredIds)
    }

    useSessionStore.getState().restoreSessions(restoredSessions, savedState.activeSessionId, deps.order)
    // Main is told which tabs came back (restoredTabsSignal
    // says what of each), now that the store holds them: a session an update
    // kept for one is served from a few seconds on, and what it says reaches
    // its tab. After an update the user chose Save sessions for, main heard
    // the ids at the startup load (tellMainTabsComingBack),
    // which only took the time limit off; this still arms the serving.
    try { window.electronAPI.pty?.tabsRestored?.(restoredTabsSignal(restoredSessions)) } catch { /* each kept session keeps its time limit */ }
    // SSH Persistent (Phase 1): rehydrate the left-running registry from the
    // same persisted file BEFORE the save below (which folds it back in via
    // buildSessionState). App-restart restore is otherwise UNCHANGED — the
    // sessions that were open reattach by keeping their id; the registry
    // feeds the resume surface + the amber re-attachable counter. A config
    // launch always starts new; from 2.1.3-beta.19 main reads the registry's
    // tmux entries at an SSH Persistent launch only to pick its path, and from
    // 2.1.3-beta.39 only for the tab's own session id (a Re-attach, or a tab
    // that is in it: remote-helper/index.ts sessionLeftUnderTmux).
    useDetachedRemotesStore.getState().hydrate(savedState.detachedRemotes)
    // 2.1.3-beta.42 (REACH41 PR 5): nothing is asked of any host here. Main reads the cards from its own saved state (the same file) and
    // settles them with each machine's one owner of the tries; the window hears what it says (stores/reachStore.ts).
    // Per-session "hide this tool" entries key on session ids, which persist
    // across restarts; drop the ones whose session did not come back (ADR-018 M3).
    useCommandBarStore.getState().reconcile(useSessionStore.getState().sessions.map((s) => s.id))
    // #397 Group 4: previously session.clear() unlinked the file here and relied on
    // the ~1s debounced autosave to rewrite it -- a crash in that window lost every
    // session. Instead persist the restored (live) set immediately so the on-disk
    // copy is always current, with no empty gap. main enriches on save, and the
    // restored resumeUuid/resumeCwd are still on the records (TerminalView clears
    // them only at spawn), so the exact-resume targets are preserved.
    deps.onTabsIn?.()
    try {
      await window.electronAPI.session.save(buildSessionState())
    } catch {
      /* best-effort: the debounced autosave rewrites on the next session-set change */
    }

    if (sessionSummary.changed > 0) {
      const s = useSettingsStore.getState()
      if (!s.settings.colourMigrationNoticeDismissed && !s.settings.colourMigrationNoticePending) {
        s.updateSettings({ colourMigrationNoticePending: true })
      }
    }

    console.log('[App] Sessions restored')
    // ADR-009 (Lens C, R7): the restore landed -- the saved file is now
    // represented by the live set, so a later zero-session close may clear it.
    restoreUnsettledRef.current = false
    return true
  } catch (err) {
    console.error('[App] Failed to restore sessions:', err)
    // The restore did NOT land: leave restoreUnsettledRef set so a close now
    // keeps the saved file rather than clearing it under an empty live set.
    // Fix round 4: after an update, main heard at the
    // startup load that these tabs come back; one that did not is closed.
    if (deps.afterUpdate === true) closeTabsNotRestored(savedState.sessions)
    return false
  }
}

/**
 * restoreSavedSessions for a run (2.1.3-beta.42, #825). `tabsIn` settles as soon as the restored tabs are in the store (true), or with the
 * restore's own answer when it ends before that (false: it failed). `landed` is the restore's own answer, after the write. The two differ
 * only in when: restoreUnsettledRef is cleared as before, once the write step is over.
 */
export function restoreForRun(
  savedState: SessionState,
  restoreUnsettledRef: { current: boolean },
  deps: RestoreSavedSessionsDeps,
): { tabsIn: Promise<boolean>; landed: Promise<boolean> } {
  let settle: (ok: boolean) => void = () => {}
  const tabsIn = new Promise<boolean>((resolve) => { settle = resolve })
  const landed = restoreSavedSessions(savedState, restoreUnsettledRef, { ...deps, onTabsIn: () => settle(true) })
  // The first answer stands: this one is for a restore that ended before its tabs were in.
  void landed.then(settle, () => settle(false))
  return { tabsIn, landed }
}
