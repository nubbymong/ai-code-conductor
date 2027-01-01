/**
 * session-resume-enrich.ts — main-side exact-conversation resume enrichment (#397).
 *
 * The renderer persists `session-state.json` from several call sites (the graceful
 * Save-&-Close, the debounced autosave, the account flush, the GitHub per-session
 * flush). Before #397 only ONE of them — Save-&-Close — enriched each session with
 * its exact-conversation resume target ({resumeUuid, resumeCwd}); every other
 * writer wrote a NON-enriched record, and the debounced autosave could even fire
 * after the enriched save and clobber it. So any non-graceful exit left a file
 * that, on the next launch, fell back to the terminal resume PICKER instead of
 * resuming the exact conversation.
 *
 * The transcript binder that knows each session's latest conversation lives in the
 * MAIN process. So enrichment belongs here, at the single `session:save` IPC choke
 * point, not spread across the renderer's writers: run it once in main and EVERY
 * writer persists a resumable record for free, and the clobber race dissolves
 * (there is no longer a non-enriched writer to clobber with).
 *
 * Pure + dependency-injected so it is unit-testable without the Electron ABI or a
 * live binder (the repo's providers/claude/launch-command / resume-picker convention).
 */
import type { SavedSession, SessionState } from './session-state'
import type { ProviderId } from '../shared/providers'
import { DEFAULT_PROVIDER_ID } from '../shared/providers/ids'

export interface ResumeEnrichDeps {
  /**
   * #480: the binder's EXACT (authenticated) transcript path for a session, or
   * null. This is the source of truth — never the heuristic newest-file scan,
   * which cross-attributes conversations among cards that share one repo folder.
   */
  getExactResumeTarget: (sessionId: string) => string | null
  /**
   * #480: the heuristic-inclusive latest path, used ONLY as the hooks-off
   * fallback (when no exact source can ever arrive).
   */
  getLatestTranscriptPath: (sessionId: string) => string | null
  /**
   * #480: is an exact bind possible (hooks enabled)? When false, fall back to the
   * heuristic path so a hooks-off user still gets a resumable record.
   */
  isExactBindSourceActive: () => boolean
  /**
   * The transcript path of the session's latest EXACT bind
   * this app run, kept after the bind itself is gone (the CLI exited or
   * crashed with the tab still open, or a Restart's next run has not bound
   * yet), or null when it has had none. Read only when the session has no
   * live bind. Absent: treated as none.
   */
  getLastExactResumeTarget?: (sessionId: string) => string | null
  /**
   * True while main cannot know which conversation the session is on
   * (transcript-binder.ts conversationUnknown): such a session is saved with
   * none. Absent: treated as false.
   */
  isConversationUnknown?: (sessionId: string) => boolean
  /** Derive {uuid, cwd} from a transcript path, or null on any failure. */
  resolveResumeTargetFromTranscript: (transcriptPath: string) => { uuid: string; cwd: string } | null
  /**
   * Whether the transcript binder records this provider's conversations
   * (SessionProvider.recordedByTranscriptBinder, asked by the tab's own
   * provider id). Only such a tab is stamped from a bind; any other is stamped
   * from getProviderResumeTarget.
   */
  recordsConversationsOf: (provider: ProviderId) => boolean
  /**
   * P3.5: the conversation a non-Claude (Codex) tab is on, as its provider
   * keeps it in main (pty-manager's kept conversation: the one its status
   * line claimed, or the one an exact resume started; 2.1.3-beta.25 phase 2,
   * for a tab on another machine: the one its hook events named there, with
   * its folder there), or null. Absent: such tabs are left as they are.
   */
  getProviderResumeTarget?: (sessionId: string) => { uuid: string; cwd: string } | null | undefined
  /**
   * A Claude tab on another machine through
   * the session helper: the conversation its hook events there named this
   * run, with its folder there (remote-helper remoteTabResumeTarget), or
   * null. No transcript of this computer binds such a tab, so it is saved
   * from this, and the next run's restore resumes it by id there. Absent:
   * such tabs are read as every other Claude tab is.
   */
  getRemoteResumeTarget?: (sessionId: string) => { uuid: string; cwd: string } | null | undefined
  /**
   * P3.6: the conversations whose claim was not certain (pty-manager), saved
   * with the state so a relaunch that resumes one keeps it from being carried
   * by a Switch account. Only those a saved session is on are written.
   */
  getUncertainProviderConversations?: () => string[]
  /**
   * P3.7: each conversation's running time, as main keeps it
   * (conversation-running-time.ts), saved with the state at every save,
   * whichever tabs are open (a closed tab's conversation can be resumed
   * later), so a session's Duration carries on across a relaunch. After a
   * clear they are written on their own (session-durability.ts, fixer 9 A1).
   */
  getConversationRunningTimes?: () => Array<{ id: string; ms: number; until: number; gaps?: Array<{ from: number; to: number }>; gapMs?: number }>
  /** Told which tab a save gave no conversation, and why. */
  log?: (msg: string) => void
}

/** A conversation id, as every resume target must carry (the spawn schema's form). */
const CONVERSATION_ID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

type ResumeTarget = { uuid: string; cwd: string }

/** A target main may carry forward: a conversation id and a directory, else null. */
function carriableTarget(uuid: unknown, cwd: unknown): ResumeTarget | null {
  return typeof uuid === 'string' && CONVERSATION_ID_RE.test(uuid) && typeof cwd === 'string' && cwd !== ''
    ? { uuid, cwd }
    : null
}

/**
 * The conversation a transcript path names, read from its file name
 * (`<uuid>.jsonl`, as resolveResumeTargetFromTranscript reads it) without
 * opening the file, or null when the name is not a conversation id.
 */
function conversationIdOfTranscript(transcriptPath: string): string | null {
  const name = transcriptPath.split(/[\\/]/).pop() ?? ''
  if (!name.endsWith('.jsonl')) return null
  const id = name.slice(0, -'.jsonl'.length)
  return CONVERSATION_ID_RE.test(id) ? id : null
}

/**
 * How a tab's conversation at this save was decided, when
 * another tab names the same one. Higher keeps it.
 */
const LIVE_BIND = 3
/** A bind this run that is not live: the last exact bind, or the hooks-off heuristic one. */
const OTHER_BIND = 2
/** No bind decided it: what the record carries, or the target it was last saved with. */
const CARRIED = 1
/** No bind decided it and it carries no target, only a bound mark (pendingResumeUuid) left on its record. */
const MARK_ONLY = 0
/** The keeper's claim, for the log (a tie goes to the first in the list). */
const WHY_KEPT: Record<number, string> = {
  [LIVE_BIND]: 'its live run is on it',
  [OTHER_BIND]: 'its last bind this run names it',
  [CARRIED]: 'it carries it as its target',
  [MARK_ONLY]: 'it is marked as bound to it',
}

/** The conversation a saved tab names: its target, else the one it is bound to with no transcript yet. */
function conversationOfTab(s: SavedSession): string | null {
  if (typeof s.resumeUuid === 'string' && s.resumeUuid) return s.resumeUuid.toLowerCase()
  if (typeof s.pendingResumeUuid === 'string' && s.pendingResumeUuid) return s.pendingResumeUuid.toLowerCase()
  return null
}

/**
 * One conversation, one tab. When two Claude tabs name one
 * conversation (an exited tab's conversation opened with /resume in another
 * tab, or a restored tab's before it started), the tab whose conversation is
 * surest keeps it: a live run's bind, then any other bind this run, then a
 * target a tab carries, then a bound mark alone; on a tie the first in the
 * list. Every other tab is saved with no conversation, so the next start
 * brings it back on the resume picker; it is never given another
 * conversation by guessing (#480). Never throws: what it cannot read is left
 * as it is.
 */
function keepOneTabPerConversation(held: Map<SavedSession, number>, log: (msg: string) => void): void {
  try {
    const keepers = new Map<string, SavedSession>()
    for (const [s, rank] of held) {
      const c = conversationOfTab(s)
      if (!c) continue
      const k = keepers.get(c)
      if (!k || (held.get(k) ?? CARRIED) < rank) keepers.set(c, s)
    }
    for (const s of held.keys()) {
      const c = conversationOfTab(s)
      const k = c ? keepers.get(c) : undefined
      if (!k || k === s) continue
      delete s.resumeUuid
      delete s.resumeCwd
      delete s.pendingResumeUuid
      log(`[session-state] save: tab ${s.id} is saved with no conversation: ${c} is tab ${k.id}'s (${WHY_KEPT[held.get(k) ?? CARRIED]}), and one conversation is never resumed by two tabs`)
    }
  } catch {
    // best-effort: the tabs as they were stamped
  }
}

/**
 * Each saved tab's target in the state saved before this one, by id, whatever its provider (a Terminal only tab has none): the
 * conversation a tab was stamped with by an earlier save. A tab left running is gone from the next save, and this is where its
 * card finds the conversation it was on.
 */
function previousTabTargets(previous: SessionState | null | undefined): Map<string, ResumeTarget> {
  const out = new Map<string, ResumeTarget>()
  try {
    if (!previous || !Array.isArray(previous.sessions)) return out
    for (const p of previous.sessions) {
      if (!p || p.shellOnly || typeof p.id !== 'string') continue
      const t = carriableTarget(p.resumeUuid, p.resumeCwd)
      if (t) out.set(p.id, t)
    }
  } catch {
    out.clear()
  }
  return out
}

/**
 * 2.1.3-beta.42 (lane REACH41, PR 5): each left-running card of a session the machine's helper keeps (mux 'helper') is stamped with
 * the conversation its session was on, as a tab is, by the same checks (a conversation id and a folder). From the tab of its id open in
 * this save (the target it was just stamped with), else the tab of that id in the state saved before (the tab was closed to leave it
 * running), else the card's own. None found: the card is saved without the two fields. A card of any other kind is left as it is.
 * Never throws.
 */
function carryTargetsToCards(state: SessionState, earlier: Map<string, ResumeTarget>): void {
  try {
    const list = state.detachedRemotes
    if (!Array.isArray(list)) return
    const open = new Map<string, SavedSession>()
    for (const s of state.sessions) if (s && !s.shellOnly && typeof s.id === 'string') open.set(s.id, s)
    for (const c of list) {
      if (!c || typeof c !== 'object' || c.mux !== 'helper' || typeof c.sessionId !== 'string') continue
      const live = open.get(c.sessionId)
      const t = (live ? carriableTarget(live.resumeUuid, live.resumeCwd) : null) ?? earlier.get(c.sessionId) ?? carriableTarget(c.resumeUuid, c.resumeCwd)
      if (t) {
        c.resumeUuid = t.uuid
        c.resumeCwd = t.cwd
      } else {
        delete c.resumeUuid
        delete c.resumeCwd
      }
    }
  } catch {
    // best-effort: the cards as they were
  }
}

/** Each Claude session's target in the state saved before this one, by id. */
function previousClaudeTargets(previous: SessionState | null | undefined, recordsConversationsOf: ResumeEnrichDeps['recordsConversationsOf']): Map<string, ResumeTarget> {
  const out = new Map<string, ResumeTarget>()
  try {
    if (!previous || !Array.isArray(previous.sessions)) return out
    for (const p of previous.sessions) {
      if (!p || p.shellOnly || !recordsConversationsOf(p.provider ?? DEFAULT_PROVIDER_ID) || typeof p.id !== 'string') continue
      const t = carriableTarget(p.resumeUuid, p.resumeCwd)
      if (t) out.set(p.id, t)
    }
  } catch {
    // Main's earlier state could not be read: nothing is carried forward.
    out.clear()
  }
  return out
}

/**
 * Enrich a SessionState IN PLACE with each Claude session's exact-conversation
 * resume target, read from the live transcript binder.
 *
 * When no lookup gives a Claude session a target, it is saved
 * with the one it CARRIES: its record's own (a restored record before its spawn
 * takes it, or the renderer's own lookup at Save and close), else the one it
 * had in `previous`, the state main saved before this one (the durability
 * core's cache). The renderer's record carries no target once the spawn has
 * taken it, so before this one failed lookup (a transcript head that could not
 * be read, a binder that had not bound yet) saved the session with none, and
 * the next launch started it fresh. Main sees every save and every bind, so a
 * session keeps the conversation it is on whichever writer saves it, a session
 * started this run included.
 *
 * The session's bind says which conversation it is on: the live bind, else
 * (the CLI exited or crashed with the tab still open, or a Restart's next run
 * has not bound yet) the last exact bind main saw for it this run
 * (getLastExactResumeTarget; the durability core drops it once no save holds
 * the session). Either is read the same way. Its head gives the target. When
 * the head cannot be read, the carried target is saved only if it is the
 * conversation the bind names by its file name; one that is not (the session
 * moved on with /clear or /resume) is dropped and the session is saved with
 * none, the resume picker at the next launch, as before #104. So no save
 * brings back a conversation the session left for one main saw it bind. (A
 * bind whose file name is not a conversation id says nothing, and is treated
 * as no bind.)
 *
 * A session saved with none that way also carries the
 * conversation its bind names (pendingResumeUuid): Claude Code writes the
 * transcript only at the first message after a /clear, and in a new tab, so
 * the head is usually unreadable right after the bind. The next start takes
 * the session's conversation record for that same conversation once its
 * transcript is there, whatever the save time says (session-restore-newest.ts),
 * so a save of the tab list before the first message no longer hides it. A
 * bind that decides the target any other way removes it; a session with no
 * bind this run keeps what its record carries (a restored record offered
 * again while the Resume sessions window is unanswered).
 *
 * A session with no exact bind this run (a restored session before its first
 * bind) is saved with what it carries: its own target, else the one it was
 * last saved with, the latter only while the hooks setting is on, so that its
 * first move would normally reach main as a bind (the binder is made with
 * Logging on or off). The setting is no proof that the hooks deliver: a
 * restored session whose hooks and status line never report can still be saved
 * with the conversation it was restored on after a move main never saw. With
 * the hooks off, a record with no target of its own is saved with none, as
 * before #104.
 *
 * Each tab is stamped alone, so two Claude tabs can come
 * out naming one conversation: an exited tab (its last exact bind, or its
 * last saved target) whose conversation another tab then opened with
 * /resume, or a restored tab not started yet (its own target) whose
 * conversation another tab opened. Both would resume it at the next start and
 * write one transcript. So after stamping, one tab keeps it
 * (keepOneTabPerConversation: a live run's bind first) and every other is
 * saved with no conversation, the resume picker at the next start; the log
 * names it. The launch keeps the same rule for a tab whose target is still on
 * the renderer's record (restart-resume-target.ts resumableTarget), and the
 * start for a file an older version wrote (session-restore-newest.ts).
 *
 * FAIL-SAFE throughout:
 *   - A session with no bind keeps what its record carries (one tab per
 *     conversation still applies).
 *   - Shell-only sessions are skipped; non-Claude (Codex) sessions never read
 *     the binder, which only tracks local Claude transcripts: P3.5 stamps them
 *     from their provider's kept conversation (getProviderResumeTarget), a
 *     conversation id only.
 *   - Never throws: a per-session failure leaves that one record unchanged.
 *
 * Returns the same object (mutated) for call-site convenience.
 */
export function enrichSessionStateWithResumeTargets(
  state: SessionState,
  deps: ResumeEnrichDeps,
  previous?: SessionState | null,
): SessionState {
  if (!state || !Array.isArray(state.sessions)) return state
  // Read before the loop: on an exit flush `previous` is this same state.
  const previousTargets = previousClaudeTargets(previous, deps.recordsConversationsOf)
  const earlierTabs = previousTabTargets(previous)
  /** Each Claude tab stamped, in list order, with how its conversation was decided. */
  const held = new Map<SavedSession, number>()
  for (const s of state.sessions) {
    try {
      if (!s || s.shellOnly) continue
      if (!deps.recordsConversationsOf(s.provider ?? DEFAULT_PROVIDER_ID)) {
        const kept = deps.getProviderResumeTarget?.(s.id)
        if (kept && typeof kept.uuid === 'string' && CONVERSATION_ID_RE.test(kept.uuid) && typeof kept.cwd === 'string' && kept.cwd) {
          s.resumeUuid = kept.uuid
          s.resumeCwd = kept.cwd
        }
        continue
      }
      // A Claude tab through the session
      // helper on another machine is on the conversation its hook events
      // there named, which no transcript of this computer binds; it is its
      // live run's, as a bind is.
      if (s.sessionType === 'ssh') {
        const remote = deps.getRemoteResumeTarget?.(s.id)
        if (remote && typeof remote.uuid === 'string' && CONVERSATION_ID_RE.test(remote.uuid) && typeof remote.cwd === 'string' && remote.cwd) {
          s.resumeUuid = remote.uuid
          s.resumeCwd = remote.cwd
          delete s.pendingResumeUuid
          held.set(s, LIVE_BIND)
          continue
        }
      }
      // What this session carries if no lookup gives it a target.
      const ownTarget = !!s.resumeUuid || !!s.resumeCwd
      const carried = ownTarget ? carriableTarget(s.resumeUuid, s.resumeCwd) : previousTargets.get(s.id) ?? null
      // #480: EXACT bind only — this must not persist a heuristic (cross-prone)
      // guess. The hooks-off fallback re-enables the heuristic only when no
      // authenticated source can arrive.
      let latest = deps.getExactResumeTarget(s.id)
      // A live run's bind is the surest a tab's conversation gets.
      const rank = latest ? LIVE_BIND : OTHER_BIND
      if (!latest && !deps.isExactBindSourceActive()) {
        latest = deps.getLatestTranscriptPath(s.id)
      }
      // No live bind (the CLI exited or crashed, or a
      // Restart's next run has not bound yet): the session's last exact bind
      // this run stands in for it and is read the same way, so neither what
      // the record carries (on an exit flush, main's own earlier target) nor
      // the target it was last saved with can bring back a conversation the
      // session left with /clear or /resume for one main saw it bind.
      if (!latest) latest = deps.getLastExactResumeTarget?.(s.id) ?? null
      // Its run was given nothing that reports a move, and nothing has: the
      // session is saved with no conversation, neither its record's own nor the
      // one it was last saved with, and the next start shows the resume list.
      if (!latest && deps.isConversationUnknown?.(s.id)) {
        delete s.resumeUuid
        delete s.resumeCwd
        delete s.pendingResumeUuid
        continue
      }
      if (latest) {
        const target = deps.resolveResumeTargetFromTranscript(latest)
        if (target && target.uuid && target.cwd) {
          s.resumeUuid = target.uuid
          s.resumeCwd = target.cwd
          delete s.pendingResumeUuid
          held.set(s, rank)
          continue
        }
        // The head could not be read, but the file name still says which
        // conversation the session is on: carry only that one.
        const bound = conversationIdOfTranscript(latest)
        if (bound) {
          if (carried && carried.uuid.toLowerCase() === bound.toLowerCase()) {
            s.resumeUuid = carried.uuid
            s.resumeCwd = carried.cwd
            delete s.pendingResumeUuid
          } else {
            delete s.resumeUuid
            delete s.resumeCwd
            // The conversation it is on, its transcript
            // not written yet; the next start takes its record for this one.
            s.pendingResumeUuid = bound
          }
          held.set(s, rank)
          continue
        }
      }
      // No exact bind this run (a restored session before its first bind), or
      // one that names no conversation: a record with a target of its own
      // keeps it as it is. One with none takes the one it was last saved with,
      // but only while the hooks setting is on, so that the session's first
      // move would normally reach main as a bind (the binder is there with
      // Logging on or off) and from then on decide above. Otherwise the record
      // keeps none, as before #104.
      if (!ownTarget && carried && deps.isExactBindSourceActive()) {
        s.resumeUuid = carried.uuid
        s.resumeCwd = carried.cwd
      }
      held.set(s, typeof s.resumeUuid === 'string' && s.resumeUuid ? CARRIED : MARK_ONLY)
    } catch {
      // best-effort: leave this record exactly as it was
    }
  }
  keepOneTabPerConversation(held, deps.log ?? (() => {}))
  carryTargetsToCards(state, earlierTabs)
  if (deps.getUncertainProviderConversations) {
    let all: string[] | null = null
    try {
      const got = deps.getUncertainProviderConversations()
      all = Array.isArray(got) ? got.filter((id): id is string => typeof id === 'string') : null
    } catch {
      // Main cannot say: the list stays as it was.
      all = null
    }
    if (all) {
      try {
        const on = new Set(state.sessions.map((s) => (s && typeof s.resumeUuid === 'string' ? s.resumeUuid.toLowerCase() : '')).filter(Boolean))
        const kept = all.filter((id) => on.has(id.toLowerCase()))
        if (kept.length) state.codexUncertainConversations = kept
        else delete state.codexUncertainConversations
      } catch {
        // The saved sessions could not be read (ADR-009 round 2, C8): main's
        // own list, whole, never what the renderer sent.
        state.codexUncertainConversations = all
      }
    }
  }
  if (deps.getConversationRunningTimes) {
    // Main's own list, never what the renderer sent: when main cannot give
    // one (its getter throws or answers with no list), none is written and
    // the renderer's is dropped. Unlike the uncertain list above, which keeps
    // the state's own copy when its getter throws.
    let times: unknown = null
    try {
      times = deps.getConversationRunningTimes()
    } catch {
      times = null
    }
    if (Array.isArray(times) && times.length) state.conversationRunningTimes = times
    else delete state.conversationRunningTimes
  }
  return state
}
