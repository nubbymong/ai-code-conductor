/**
 * transcript-binder.ts — the single debounced sink that both transcript
 * discovery sources feed (Logs v2, Task 8 / spec F2).
 *
 * Two sources call `notifyTranscriptPath(sessionId, rawPath)`:
 *   1. The hooks gateway (earliest + exact): lifts `transcript_path` from every
 *      hook POST (incl. SessionStart) BEFORE redaction.
 *   2. The statusline bridge (continuous + exact): the per-session status JSON
 *      now carries `transcriptPath`, fanned out by the status fan-out (session-signals/status.ts).
 *
 * Both are "exact" sources. Per session this module:
 *   - debounces rapid duplicate notifications (coalesce a burst into one bind);
 *   - canonicalizes the path (Task 3 — rewrites profile fake-HOME junctions /
 *     retired account-homes paths to the real ~/.claude/projects) and drops
 *     non-transcript paths (canonicalize -> null);
 *   - dedupes against the path it has already bound for the session (no churn);
 *   - calls `supervisor.bindTranscript(sessionId, canonicalPath, 'exact')`;
 *   - REBINDS when the same session later reports a DIFFERENT path (the /clear
 *     rotation case — the worker stores `ord+1` + a clear divider).
 *
 * Heuristic fallback (spec F14, bind-once): pty-manager calls
 * `registerRun(sessionId, searchDir, startedAtMs)` at spawn (searchDir null for
 * a run the log service does not index: nothing is searched). If no exact bind has
 * arrived `heuristicDelayMs` (~20 s) later, the Task-3 heuristic binder scans
 * the project dir for the newest matching JSONL and, if found, binds it with
 * confidence 'heuristic'. An EXACT bind always supersedes a heuristic one: a
 * later exact notification rebinds even for a session that already had a
 * heuristic bind (and cancels a still-pending heuristic timer).
 *
 * `getLatestTranscriptPath(sessionId)` exposes the latest canonical path per
 * session for T8b (respawn with `--resume <uuid>`).
 *
 * No Electron imports — pure node + injected deps, so it unit-tests without any
 * Electron ABI. No default export (project convention).
 */
import { canonicalizeTranscriptPath, makeHeuristicBinder, UUID_RE } from './transcript-discovery'
import type { DiscoveryBinding } from './transcript-discovery'

/** The minimal supervisor surface the binder needs (LogSupervisor satisfies it). */
export interface TranscriptBinderSupervisor {
  bindTranscript(sessionId: string, path: string, confidence: 'exact' | 'heuristic', sourceVersion?: string): void
}

/** The heuristic-binder surface (makeHeuristicBinder() satisfies it). */
export interface TranscriptHeuristicBinder {
  bindOnce(sessionId: string, cwd: string, startedAtMs: number, excludeUuids?: ReadonlySet<string>): DiscoveryBinding | null
  /**
   * Drop the heuristic binder's permanent per-sessionId success cache so the
   * next bindOnce rescans. endRun calls this so a reused sessionId (in-session
   * restart) binds fresh on the heuristic path, not the stale prior path.
   */
  forget(sessionId: string): void
}

export interface TranscriptBinderDeps {
  supervisor: TranscriptBinderSupervisor
  /** Defaults to Task 3's canonicalizeTranscriptPath. Returns null for non-transcript paths. */
  canonicalize?: (p: string) => string | null
  /** Defaults to a fresh makeHeuristicBinder() over the real ~/.claude/projects. */
  heuristicBinder?: TranscriptHeuristicBinder
  /** Injectable timer (tests). Defaults to global setTimeout (returns an opaque handle). */
  setTimer?: (cb: () => void, ms: number) => unknown
  /** Injectable timer-clear (tests). Defaults to global clearTimeout. */
  clearTimer?: (handle: unknown) => void
  /** Coalesce window for rapid duplicate notifications. Default 250 ms. */
  debounceMs?: number
  /** Heuristic fallback delay after registerRun with no exact bind. Default 20 000 ms. */
  heuristicDelayMs?: number
  /**
   * How many ADDITIONAL heuristic attempts to schedule after the first one
   * comes back empty (the transcript file may not exist yet for a freshly
   * spawned / slow-starting session). The first fire happens at
   * `heuristicDelayMs`; each empty result re-arms the same timer up to this
   * many more times (default 3 → ~80 s total coverage). Stops once bound or
   * the cap is reached. 0 disables retries (single-shot, legacy behaviour).
   */
  heuristicRetryCap?: number
  /**
   * Concise diagnostics sink (paths only, no message content). Injected so the
   * binder stays pure / Electron-free: production wires the real `logInfo` when
   * constructing the binder; tests pass a spy. Defaults to a no-op.
   */
  log?: (msg: string) => void
  /**
   * #480: durable session→conversation sink. Called on every committed EXACT
   * bind with the canonical transcript path + its conversation uuid, so the
   * mapping survives an app restart / crash independently of the in-memory
   * state. Fire-and-forget; the binder stays pure (the supervisor forwards it to
   * the transcripts.db worker). Defaults to a no-op.
   */
  persist?: (sessionId: string, canonicalPath: string, uuid: string) => void
  /**
   * #536: fired on every committed EXACT bind with the canonical transcript
   * path, so a name remembered for this session (before its transcript was
   * known) can be written to the `<uuid>.ccc-name.json` sidecar the moment the
   * path becomes available. Fire-and-forget; keeps the binder pure. No-op default.
   * Not fired for a repeat of the path already bound (the dedupe in
   * commitExact), so the session state is saved from here
   * only when a session moved (logging-service.ts).
   */
  onExactBind?: (sessionId: string, canonicalPath: string) => void
}

const DEFAULT_DEBOUNCE_MS = 250
const DEFAULT_HEURISTIC_DELAY_MS = 20_000
const DEFAULT_HEURISTIC_RETRY_CAP = 3

/** Per-session binder state. */
interface SessionState {
  /** The canonical path currently bound (null until first successful bind). */
  boundPath: string | null
  /** The confidence of the current bind. */
  boundConfidence: 'exact' | 'heuristic' | null
  /** Debounce timer for a pending exact notification + its target raw path. */
  debounceHandle: unknown | null
  pendingRaw: string | null
  /** Whether the pending path is where the run was started, not a report from it. */
  pendingFromLaunch: boolean
  /** Heuristic fallback timer (cleared once an exact bind lands or the run ends). */
  heuristicHandle: unknown | null
  /** How many MORE heuristic attempts remain (re-armed on an empty result). */
  heuristicRetriesLeft: number
  /** The cwd + startedAt captured at registerRun, reused by heuristic retries. */
  heuristicCwd: string | null
  heuristicStartedAtMs: number
  /** #480: the conversation uuid this session currently owns (exact bind only),
   *  used to release the ownership reservation on rebind / endRun. */
  ownedUuid: string | null
}

export interface TranscriptBinder {
  /** A discovery source reports a transcript path for a session (exact).
   *  `from` 'launch': the conversation the run was started on (pty-manager's
   *  resume-bind), which is no report from the session. */
  notifyTranscriptPath(sessionId: string, rawPath: string, from?: 'launch'): void
  /** pty-manager: a run started. Its bind state starts afresh, and with a folder
   *  to search the heuristic fallback timer is armed; null for a run the log
   *  service does not index, for which nothing is searched. `reportsMoves`
   *  false: nothing this run was given can report a move to another
   *  conversation (no hooks of the gateway, no status line of the app). */
  registerRun(sessionId: string, searchDir: string | null, startedAtMs: number, reportsMoves?: boolean): void
  /**
   * True while main cannot know which conversation the session is on: its
   * latest run was given nothing that reports a move, and nothing has reported
   * since. Such a session is saved with no conversation and starts on the
   * resume list: the one it was started on may be one it has left.
   */
  conversationUnknown(sessionId: string): boolean
  /** pty-manager: a run ended — cancel timers + clear per-session bind state
   *  (the last exact bind is kept: getLastExactResumeTarget). */
  endRun(sessionId: string): void
  /** Latest canonical transcript path bound for the session, or null. (T8b)
   *  Null while conversationUnknown, whatever the bind's confidence: a file
   *  found by search is no proof of where the tab is, and no resume takes it.
   *  `use` 'name' (a label, never a resume) reads it all the same. */
  getLatestTranscriptPath(sessionId: string, use?: 'name'): string | null
  /**
   * #480: the canonical transcript path bound for the session ONLY when the bind
   * is EXACT (authenticated hook / statusline). Returns null for a heuristic
   * bind or no bind. Restart resume uses THIS — never a heuristic guess — so a
   * shared-folder scan can no longer resume a sibling card's conversation. A
   * null here means "start fresh", which is safer than resuming a stranger.
   * Null too while conversationUnknown, except for `use` 'name': the tab's
   * name is written beside the transcript it is bound to all the same.
   */
  getExactResumeTarget(sessionId: string, use?: 'name'): string | null
  /**
   * The canonical path of the session's latest committed
   * EXACT bind this app run, or null when it has had none. Unlike
   * getExactResumeTarget it is kept when the run ends (endRun: the CLI
   * exited or crashed, the tab still open) and when a new run starts
   * (registerRun: a Restart), so main's session save still knows which
   * conversation the session was last on, including one it moved to with
   * /clear or /resume that no save has seen yet.
   */
  getLastExactResumeTarget(sessionId: string): string | null
  /**
   * Drop the last exact bind of every session not in
   * `open`, the sessions main's latest session save holds. A session no save
   * holds any more was closed.
   */
  retainLastExact(open: ReadonlySet<string>): void
  /**
   * The session whose live run owns the conversation (its
   * exact bind, the one-owner rule below), or null when no live session does.
   * The conversation id is matched whatever its case. A launch asks it before
   * it resumes a conversation, so a second tab never starts on a conversation
   * another tab is live on (restart-resume-target.ts resumableTarget).
   */
  liveOwnerOf(uuid: string): string | null
}

export function makeTranscriptBinder(deps: TranscriptBinderDeps): TranscriptBinder {
  const supervisor = deps.supervisor
  const canonicalize = deps.canonicalize ?? canonicalizeTranscriptPath
  const heuristicBinder = deps.heuristicBinder ?? makeHeuristicBinder()
  const setTimer = deps.setTimer ?? ((cb: () => void, ms: number) => setTimeout(cb, ms))
  const clearTimer = deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>))
  const debounceMs = deps.debounceMs ?? DEFAULT_DEBOUNCE_MS
  const heuristicDelayMs = deps.heuristicDelayMs ?? DEFAULT_HEURISTIC_DELAY_MS
  const heuristicRetryCap = deps.heuristicRetryCap ?? DEFAULT_HEURISTIC_RETRY_CAP
  const log = deps.log ?? (() => { /* no-op */ })
  const persist = deps.persist ?? (() => { /* no-op */ })
  const onExactBind = deps.onExactBind ?? (() => { /* no-op */ })

  const sessions = new Map<string, SessionState>()

  // Each session's latest committed exact bind this app
  // run. Not part of SessionState: endRun leaves it alone, and so does the
  // registerRun of a run that reports its moves. null: the latest run was given
  // nothing that reports a move and nothing has reported since
  // (conversationUnknown). retainLastExact (a session closed) removes an entry.
  const lastExact = new Map<string, string | null>()

  // #480: reverse index conversation-uuid -> owning sessionId, for EXACT binds
  // only. Enforces "one conversation belongs to at most one live session": an
  // exact bind that would steal a uuid already held by a DIFFERENT live session
  // is refused, and the heuristic scan is told to skip every uuid in here that
  // belongs to another session.
  const uuidOwners = new Map<string, string>()

  /** Extract the conversation uuid (transcript basename stem) from a canonical
   *  path, or null when the stem is not a uuid. */
  function uuidFromPath(canonicalPath: string): string | null {
    const slash = Math.max(canonicalPath.lastIndexOf('/'), canonicalPath.lastIndexOf('\\'))
    const base = slash >= 0 ? canonicalPath.slice(slash + 1) : canonicalPath
    const stem = base.endsWith('.jsonl') ? base.slice(0, -'.jsonl'.length) : base
    return UUID_RE.test(stem) ? stem : null
  }

  /** Release the uuid this session currently owns (if any) from the reverse
   *  index, but only when the index still points at THIS session. */
  function releaseOwnership(sessionId: string, s: SessionState): void {
    if (s.ownedUuid && uuidOwners.get(s.ownedUuid) === sessionId) {
      uuidOwners.delete(s.ownedUuid)
    }
    s.ownedUuid = null
  }

  /** The set of uuids EXACT-owned by sessions OTHER than `sessionId` — passed to
   *  the heuristic scan so it never binds a sibling's conversation. */
  function uuidsOwnedByOthers(sessionId: string): ReadonlySet<string> {
    const out = new Set<string>()
    for (const [uuid, owner] of uuidOwners) {
      if (owner !== sessionId) out.add(uuid)
    }
    return out
  }

  function getOrCreate(sessionId: string): SessionState {
    let s = sessions.get(sessionId)
    if (!s) {
      s = {
        boundPath: null, boundConfidence: null, debounceHandle: null, pendingRaw: null, pendingFromLaunch: false,
        heuristicHandle: null, heuristicRetriesLeft: 0, heuristicCwd: null, heuristicStartedAtMs: 0,
        ownedUuid: null,
      }
      sessions.set(sessionId, s)
    }
    return s
  }

  /** Cancel a pending heuristic fallback timer for the session + stop retries
   *  (idempotent). */
  function cancelHeuristic(s: SessionState): void {
    if (s.heuristicHandle !== null) {
      clearTimer(s.heuristicHandle)
      s.heuristicHandle = null
    }
    s.heuristicRetriesLeft = 0
  }

  /** One heuristic attempt for the session. Re-arms itself (up to the retry cap)
   *  when the scan comes back empty so a slow-starting / freshly-spawned session
   *  whose transcript file does not exist at the first ~20s fire still binds on a
   *  later sweep. Never downgrades an exact bind. */
  function fireHeuristic(sessionId: string): void {
    const cur = sessions.get(sessionId)
    if (!cur) return
    cur.heuristicHandle = null
    // An exact bind may have arrived during the window — never downgrade.
    if (cur.boundConfidence === 'exact') return
    const cwd = cur.heuristicCwd
    if (cwd === null) return
    // #480: exclude conversations already exact-owned by other live sessions so
    // the newest-file scan cannot claim a sibling card's transcript.
    const binding = heuristicBinder.bindOnce(sessionId, cwd, cur.heuristicStartedAtMs, uuidsOwnedByOthers(sessionId))
    if (!binding) {
      // Nothing found yet. Re-arm another attempt if retries remain; a later exact
      // notification can still bind in the meantime.
      log(`[binder] heuristic fired sid=${sessionId} result=null retriesLeft=${cur.heuristicRetriesLeft}`)
      if (cur.heuristicRetriesLeft > 0) {
        cur.heuristicRetriesLeft -= 1
        cur.heuristicHandle = setTimer(() => fireHeuristic(sessionId), heuristicDelayMs)
      }
      return
    }
    // Don't re-emit an identical heuristic bind.
    if (cur.boundPath === binding.path && cur.boundConfidence === 'heuristic') {
      log(`[binder] heuristic fired sid=${sessionId} result=found(dedup) path=${binding.path}`)
      return
    }
    cur.boundPath = binding.path
    cur.boundConfidence = 'heuristic'
    supervisor.bindTranscript(sessionId, binding.path, 'heuristic')
    log(`[binder] heuristic fired sid=${sessionId} result=found path=${binding.path}`)
  }

  /** Apply an exact bind for a session once the debounce settles. */
  function commitExact(sessionId: string): void {
    const s = sessions.get(sessionId)
    if (!s) return
    s.debounceHandle = null
    const raw = s.pendingRaw
    s.pendingRaw = null
    if (!raw) return

    const canonical = canonicalize(raw)
    if (!canonical) {
      log(`[binder] canonicalize-null sid=${sessionId} rawPath=${raw}`)
      return   // non-transcript path — ignore
    }

    // #480 ownership guard: a conversation belongs to at most one LIVE session.
    // If another still-live session already owns this uuid, refuse the bind
    // rather than steal it — this is exactly the same-cwd cross that resumed a
    // sibling card's conversation. `sessions.has(owner)` gates on "still live"
    // so a released uuid (previous owner ended) is freely re-claimable.
    //
    // Checked BEFORE cancelHeuristic (adversarial round 1): a refused bind must
    // NOT disarm this session's heuristic fallback — otherwise a transient uuid
    // collision would leave the loser with neither an exact nor a heuristic bind
    // and its transcript would never be tailed.
    const uuid = uuidFromPath(canonical)
    if (uuid) {
      const owner = uuidOwners.get(uuid)
      if (owner && owner !== sessionId && sessions.has(owner)) {
        log(`[binder] exact bind REFUSED sid=${sessionId} uuid=${uuid} ownedBy=${owner}`)
        return
      }
    }

    // An exact source always wins. Cancel any still-pending heuristic fallback (and
    // its retries) so it can't later re-bind on top of the exact path.
    cancelHeuristic(s)

    // Where the run was started, from a run with nothing to report a move, is no
    // evidence of where it is now. It is bound and owned like any other, and
    // neither kept as the session's last bind nor recorded.
    const unknown = lastExact.get(sessionId) === null
    const startedOnly = unknown && s.pendingFromLaunch

    // Recorded before the dedupe, so a repeat of the bound
    // path (every hook and status line tick) puts back an entry a save
    // dropped while the session was briefly missing from it.
    if (!startedOnly) lastExact.set(sessionId, canonical)

    // Dedupe: identical path already bound at the SAME confidence -> no churn.
    // (A heuristic-confidence prior bind to the same path is still upgraded to
    // exact below, so we only short-circuit when confidence also matches.) The
    // first report of the conversation a run was started on is not a repeat.
    if (s.boundPath === canonical && s.boundConfidence === 'exact' && (!unknown || startedOnly)) return

    // Release a different uuid this session previously owned (e.g. /clear rotated
    // the conversation) before claiming the new one.
    if (s.ownedUuid && s.ownedUuid !== uuid) releaseOwnership(sessionId, s)

    s.boundPath = canonical
    s.boundConfidence = 'exact'
    if (uuid) {
      uuidOwners.set(uuid, sessionId)
      s.ownedUuid = uuid
      // The conversation is this session's now. Another
      // session's kept last exact bind of it (its CLI exited with the tab
      // still open, then this tab took the conversation with /resume) no
      // longer says which conversation that tab is on, so main's save stops
      // giving it this one: one conversation, one tab.
      for (const [other, p] of lastExact) {
        if (other !== sessionId && p !== null && uuidFromPath(p)?.toLowerCase() === uuid.toLowerCase()) lastExact.delete(other)
      }
    }
    supervisor.bindTranscript(sessionId, canonical, 'exact')
    // #480: durable record, keyed by sessionId, of the exact conversation. The
    // start prefers it over session-state.json when that file is behind it
    // (session-restore-newest.ts has the rules).
    if (uuid && !startedOnly) persist(sessionId, canonical, uuid)
    // #536: the transcript path is now known — write any pending CCC name sidecar.
    onExactBind(sessionId, canonical)
    log(`[binder] exact bind committed sid=${sessionId} path=${canonical}`)
    if (startedOnly) log(`[binder] sid=${sessionId} conversation=${uuid} is only where it was started, and nothing reports a move: not kept for a resume`)
  }

  return {
    notifyTranscriptPath(sessionId: string, rawPath: string, from?: 'launch'): void {
      if (!rawPath || typeof rawPath !== 'string') return
      const s = getOrCreate(sessionId)
      // Coalesce a burst: latest raw path wins; reset the debounce window.
      s.pendingRaw = rawPath
      s.pendingFromLaunch = from === 'launch'
      if (s.debounceHandle !== null) clearTimer(s.debounceHandle)
      s.debounceHandle = setTimer(() => commitExact(sessionId), debounceMs)
    },

    registerRun(sessionId: string, searchDir: string | null, startedAtMs: number, reportsMoves = true): void {
      const s = getOrCreate(sessionId)
      // What the last run was on says nothing about a run that will report no move.
      if (!reportsMoves) lastExact.set(sessionId, null)
      else if (lastExact.get(sessionId) === null) lastExact.delete(sessionId)
      // A new run for the same sessionId (restart / respawn into the same transcript)
      // must bind its OWN transcript row — dedupe must NOT carry across runs. Reset the
      // bind state so the next notifyTranscriptPath / heuristic fires commitExact /
      // bindTranscript again even for the identical path.
      s.boundPath = null
      s.boundConfidence = null
      // Also clear any pending debounce: a leftover debounce from the previous run
      // would commit stale state and block the fresh bind.
      if (s.debounceHandle !== null) {
        clearTimer(s.debounceHandle)
        s.debounceHandle = null
        s.pendingRaw = null
      }
      // Re-arm a fresh heuristic fallback timer (clear any stale one first).
      cancelHeuristic(s)
      s.heuristicCwd = searchDir
      s.heuristicStartedAtMs = startedAtMs
      if (searchDir === null) {
        log(`[binder] registerRun sid=${sessionId} (not indexed: nothing is searched)`)
        return
      }
      s.heuristicRetriesLeft = heuristicRetryCap
      s.heuristicHandle = setTimer(() => fireHeuristic(sessionId), heuristicDelayMs)
      log(`[binder] registerRun sid=${sessionId} cwd=${searchDir}`)
    },

    endRun(sessionId: string): void {
      // Forget the heuristic binder's permanent success cache REGARDLESS of
      // whether we have local SessionState — the cache is keyed by sessionId and
      // outlives this binder's per-session state. Without this, a reused
      // sessionId (in-session restart) would get run #1's stale heuristic path
      // back from the cache instead of rescanning. (Idempotent / no-op if unset.)
      heuristicBinder.forget(sessionId)
      const s = sessions.get(sessionId)
      if (!s) return
      if (s.debounceHandle !== null) clearTimer(s.debounceHandle)
      cancelHeuristic(s)
      // #480: release the conversation-uuid reservation so the same conversation
      // can be re-owned by whichever session resumes it next (handoff / restart).
      releaseOwnership(sessionId, s)
      // Drop ALL per-session state so a reused sessionId (restart) binds fresh
      // rather than being deduped against a stale prior bind. Combined with the
      // heuristicBinder.forget above, "bind fresh on restart" now holds for both
      // the exact and heuristic paths.
      sessions.delete(sessionId)
    },

    getLatestTranscriptPath(sessionId: string, use?: 'name'): string | null {
      const s = sessions.get(sessionId)
      if (!s) return null
      return use !== 'name' && lastExact.get(sessionId) === null ? null : s.boundPath
    },

    getExactResumeTarget(sessionId: string, use?: 'name'): string | null {
      const s = sessions.get(sessionId)
      if (!s || s.boundConfidence !== 'exact') return null
      return use !== 'name' && lastExact.get(sessionId) === null ? null : s.boundPath
    },

    conversationUnknown(sessionId: string): boolean {
      return lastExact.get(sessionId) === null
    },

    getLastExactResumeTarget(sessionId: string): string | null {
      return lastExact.get(sessionId) ?? null
    },

    retainLastExact(open: ReadonlySet<string>): void {
      for (const [id, p] of [...lastExact]) {
        // A live run with nothing to report a move stays marked, in a save or not:
        // no later tick would mark it again.
        if (!open.has(id) && !(p === null && sessions.has(id))) lastExact.delete(id)
      }
    },

    liveOwnerOf(uuid: string): string | null {
      if (typeof uuid !== 'string' || !uuid) return null
      const wanted = uuid.toLowerCase()
      for (const [owned, owner] of uuidOwners) {
        if (owned.toLowerCase() === wanted && sessions.has(owner)) return owner
      }
      return null
    },
  }
}
