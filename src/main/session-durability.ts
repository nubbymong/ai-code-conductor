/**
 * session-durability.ts — the cross-exit durability core for session-state (#397).
 *
 * Holds the last-known ENRICHED session state and the save / flush / clear logic
 * that index.ts wires to the `session:save` IPC and the process-exit hooks (the
 * instance composed in app-session-durability.ts). Kept
 * out of index.ts so it is unit-testable without the Electron main entry (the
 * adversarial-review lens that found the cache was untestable, and F1 — the exit
 * flush resurrecting an intentionally-cleared set — lived here unseen).
 *
 * Dependency-injected: `save` is session-state.saveSessionState (which honours the
 * read-failure latch and refuses when appropriate), `enrichDeps` reaches the live
 * transcript binder. Pure logic otherwise; one instance per app.
 */
import type { SessionState, SessionStateCleared } from './session-state'
import { enrichSessionStateWithResumeTargets, type ResumeEnrichDeps } from './session-resume-enrich'

export interface DurabilityDeps {
  /** Binder-backed enrichment (lazily reads getTranscriptBinder each call). */
  enrichDeps: ResumeEnrichDeps
  /** session-state.saveSessionState — returns false when the latch refuses. */
  save: (state: SessionState) => boolean
  /** 2.1.3-beta.34 (freeze tracking, stall fix): session-state's
   *  saveSessionStateDurable, the same save with its disk flush off the main
   *  thread, one at a time; 'superseded' when a synchronous write that landed
   *  (it holds the cached state, this one or newer) or a clear came after it
   *  was asked for. Absent: saveEnrichedDurable saves through `save`. */
  saveDurable?: (state: SessionState) => Promise<boolean | 'superseded'>
  /** session-state.loadSessionState: the `session:load` path. */
  load?: () => SessionState | null
  /** Fixer 11: session-state.clearSessionState, the `session:clear` path's
   *  removal of the saved file and its .bak, with what it removed. None: the
   *  clear counts as failed. */
  clear?: () => SessionStateCleared
  /** P3.6: main's own records read back from the loaded state (the
   *  conversations whose claim was not certain; pty-manager), before any
   *  restored session respawns. Handed null when nothing was saved. A throw
   *  never fails the load. */
  readBack?: (state: SessionState | null) => void
  /** aicc_planning#104: told the ids of the sessions each save holds, so the
   *  last exact bind main keeps for a session no save holds any more (it was
   *  closed) is dropped (the transcript binder's retainLastExact). A throw
   *  never fails the save. */
  retainSessions?: (open: ReadonlySet<string>) => void
  /** aicc_planning#466: the `session:load` step's second half, handed the
   *  loaded state before any restored tab spawns: each Claude tab takes its
   *  durable conversation record when the saved file is behind it
   *  (session-restore-newest.ts has the rules). Absent: the state as loaded. */
  preferNewer?: (state: SessionState) => Promise<SessionState | null>
  /** aicc_planning#466: main's clock, for the state's resumeTargetsAt (the
   *  conversation records' times come from the same clock). Default Date.now. */
  now?: () => number
  log?: (msg: string) => void
}

export interface SessionDurability {
  /** Enrich (from the binder) + cache + persist. The single `session:save` path.
   *  Like every write main makes (the save on a move, the exit flush), it
   *  stamps the state's resumeTargetsAt with main's time just before the
   *  binder is read (aicc_planning#466). */
  saveEnriched: (state: SessionState) => boolean
  /** 2.1.3-beta.34 (freeze tracking, stall fix): saveEnriched for the
   *  renderer's session:save, its disk flush off the main thread (deps
   *  saveDurable). The state is enriched and cached at once, as saveEnriched
   *  does, so the exit flush and a move see it; true once it, or a newer
   *  state, is on the disk, or once a clear the user made after it discarded
   *  it (superseded: that write or clear decided what a clear still owed
   *  needs). False when the save failed or was refused. */
  saveEnrichedDurable: (state: SessionState) => Promise<boolean>
  /** The single `session:load` path: the saved state, and main's own records
   *  in it read back (P3.6: the uncertain claims). Null when none. While a
   *  clear this run has left the discarded set on disk, the clear is retried
   *  first, and if the set is still there the load answers as the clear would
   *  have: null, the file unread. */
  load: () => SessionState | null
  /** aicc_planning#466: the `session:load` IPC. load(), then each Claude
   *  tab's newer conversation record taken (deps.preferNewer), before any
   *  restored tab spawns, so the first spawn resumes it and its resume bind
   *  cannot write the older conversation over the record. Never rejects: when
   *  that step fails, load()'s state as it is. */
  loadNewest: () => Promise<SessionState | null>
  /** aicc_planning#466: an exact bind moved a tab to another conversation
   *  (/clear, /resume, or its first bind). Re-stamps the cached state from the
   *  binder, as the exit flush does, and writes it when any tab's conversation
   *  in it changed, so a hard stop after the move restores the tab on it.
   *  Writes nothing before the first save this run or after a clear (no cached
   *  state), or when no conversation changed (a repeat of the same bind).
   *  Nothing either for a tab the cached state does not hold (a tab opened
   *  since the last save, or one never saved): its own save holds it, and a
   *  move of a tab no save holds is no reason to rewrite the others. A move
   *  whose new transcript cannot be read yet (Claude Code writes it at the
   *  first message) is saved with no target for that tab and the conversation
   *  it is bound to (pendingResumeUuid, session-resume-enrich.ts); the next
   *  start takes its conversation record for that conversation once the
   *  transcript is there (loadNewest), even after a later save of the tab
   *  list. The state's savedAt (the tab list's own save time) is left as it
   *  was; its resumeTargetsAt is stamped, as at every write main makes, so a
   *  record the write already reflects never counts as newer than the file
   *  at the next start. True when written. Never throws. */
  persistOnMove: (sessionId: string) => boolean
  /** Re-enrich the cached state and persist it on an exit path. No-op until a
   *  state has been saved this run; honest about a latch refusal. Never throws.
   *  After a clear (and no save since): main's running times only (P3.7),
   *  once the clear has removed every copy of the set (retried here first). */
  flushOnExit: (reason: string) => void
  /** The single `session:clear` path (fixer 11): remove the saved file and
   *  its .bak (deps.clear), then drop the cache whatever that did, so no exit
   *  flush writes the discarded set back (F1; before fixer 11, a clear that
   *  failed left the cache, and the flush wrote the set back). True when the
   *  saved file is cleared. Never throws. A clear that leaves a copy of the
   *  set on disk is retried at each later save, exit flush and load until it
   *  removes every copy; a save that succeeds ends that (the owner's
   *  2026-10-04 answer). session-state remembers it across a restart (PR 4
   *  review C-S1). A clear the read-failure latch refused is none of this
   *  (C-Q1): nothing is retried and the load still reads the file. */
  clear: () => boolean
  /** clear()'s internal step, kept on the interface as a test seam (fixer 12):
   *  callers clear through clear(), never this alone. Drop the cache after a
   *  clear so the exit flush cannot resurrect a set the
   *  user intentionally discarded (F1). Main's running times are not the set:
   *  they are written back on their own (P3.7, keepRunningTimes).
   *  `bakRemoved` (fixer 10, ADR-009 C2; required since fixer 11): true only
   *  when no copy of the discarded set is left on disk (the file and its .bak
   *  both removed). Otherwise nothing is written until a retry of the clear
   *  removes every copy (then the running times are kept, as here) or the
   *  next save, at the clear or at any exit flush; anything but true counts
   *  as a copy left. */
  noteCleared: (bakRemoved: boolean) => void
  /** Test-only: read the cached state. */
  peek: () => SessionState | null
}

export function createSessionDurability(deps: DurabilityDeps): SessionDurability {
  let last: SessionState | null = null
  /** P3.7: a clear this run, and no save since. */
  let cleared = false
  /** Fixer 10 (ADR-009 C2): that clear left a copy of the discarded set on
   *  disk (its .bak; fixer 11: or the file itself). Since the owner's
   *  2026-10-04 answer, until a retry of the clear removes every copy or a
   *  save succeeds (the saved state replaces the set): retryClear. */
  let bakLeft = false
  const log = deps.log ?? (() => {})
  const now = deps.now ?? (() => Date.now())

  function saveEnriched(state: SessionState): boolean {
    return persist(state, 'save')
  }

  async function saveEnrichedDurable(state: SessionState): Promise<boolean> {
    if (!deps.saveDurable) return saveEnriched(state)
    const enriched = enrichForSave(state)
    const r = await deps.saveDurable(enriched)
    if (r === 'superseded') return true
    if (r) bakLeft = false
    else if (bakLeft) retryClear('save')
    return r
  }

  function persist(state: SessionState, why: string): boolean {
    return write(enrichForSave(state), why)
  }

  /** Enrich, stamp and cache a state about to be saved. */
  function enrichForSave(state: SessionState): SessionState {
    cleared = false
    // aicc_planning#466: taken before the binder is read, so every bind this
    // write reflects was committed at or before it (resumeTargetsAt).
    const at = now()
    // aicc_planning#104: a session whose lookup gives no target carries the one
    // it had in the state saved before (never after a clear: `last` is null
    // then), and only while it names the conversation the session's live or
    // last exact bind does (session-resume-enrich.ts).
    const enriched = enrichSessionStateWithResumeTargets(state, deps.enrichDeps, last)
    enriched.resumeTargetsAt = at
    last = enriched
    retainOpenSessions(enriched)
    return enriched
  }

  function write(state: SessionState, why: string): boolean {
    const ok = deps.save(state)
    // A saved state replaces the discarded set: no clear is owed any more. A
    // save that failed left the file as it was, the set still in it.
    if (ok) bakLeft = false
    else if (bakLeft) retryClear(why)
    return ok
  }

  /** Each session's conversation in the state (its target, or the one it is
   *  bound to with no transcript yet), to tell whether a re-stamp changed one. */
  function conversationsOf(state: SessionState): string {
    return JSON.stringify(state.sessions.map((s) => (s ? [s.id, s.resumeUuid ?? null, s.resumeCwd ?? null, s.pendingResumeUuid ?? null] : null)))
  }

  function persistOnMove(sessionId: string): boolean {
    const state = last
    if (!state) return false
    const why = `the move of session ${sessionId} to another conversation`
    try {
      // A tab no save holds: nothing of it is in the file to bring up to date.
      if (!Array.isArray(state.sessions) || !state.sessions.some((s) => s && s.id === sessionId)) return false
      const before = conversationsOf(state)
      // Taken before the binder is read, as at every write (persist).
      const at = now()
      // The exit flush's re-stamp, from the binder as it is now.
      enrichSessionStateWithResumeTargets(state, deps.enrichDeps, state)
      if (conversationsOf(state) === before) return false
      // aicc_planning#466: the file's targets now reflect every bind up to
      // `at`, this move's included, so at the next start an earlier record
      // of the tab (one whose later move's record was lost) does not count
      // as newer than the file. A write that fails leaves the file and the
      // time in it as they were, so this move's record still counts as newer
      // there; every later write takes its own time.
      state.resumeTargetsAt = at
      const ok = write(state, why)
      // saveSessionState answers false both when the read-failure latch
      // refuses and when the write fails; either way the file is as it was.
      log(ok
        ? `[session-state] saved on ${why}`
        : `[session-state] the save on ${why} was not written (the read-failure latch REFUSED it, or the write failed); the file on disk is as it was`)
      return ok
    } catch (err) {
      log(`[session-state] save on ${why} failed: ${(err as Error)?.message ?? err}`)
      return false
    }
  }

  /** aicc_planning#104: every renderer save holds the whole open set (less
   *  transient tabs, which are never saved), so a session it leaves out was
   *  closed and its kept last exact bind goes. Never throws. */
  function retainOpenSessions(state: SessionState): void {
    if (!deps.retainSessions) return
    try {
      const open = new Set<string>()
      for (const s of state.sessions) if (s && typeof s.id === 'string') open.add(s.id)
      deps.retainSessions(open)
    } catch (err) {
      log(`[session-state] the closed sessions' last binds could not be dropped: ${(err as Error)?.message ?? err}`)
    }
  }

  // Re-enriches from the (still-live) binder and persists on EVERY exit path. It is
  // NOT deduped across hooks: an exit-flush dedup latch (removed in round-3) had to
  // be reset per-exit, but powerMonitor 'suspend' is not an exit and poisoned it, so
  // a later real exit skipped re-enrichment and dropped a now-available resume
  // target to the picker. The cost of not deduping is a few bounded head reads if
  // two exit hooks fire in one teardown (SIGTERM→before-quit) — negligible, and
  // saveSessionState's atomic write is idempotent — so correctness wins over it.
  function flushOnExit(reason: string): void {
    if (!last) {
      if (cleared && bakLeft) retryClear(`exit flush on ${reason}`)
      if (cleared && !bakLeft) keepRunningTimes(`exit flush on ${reason}`)
      return
    }
    try {
      const ok = persist(last, `exit flush on ${reason}`)
      log(ok
        ? `[session-state] durable flush on ${reason}`
        : `[session-state] durable flush on ${reason} was not written (the read-failure latch REFUSED it, or the write failed); the file on disk is as it was`)
    } catch (err) {
      log(`[session-state] durable flush on ${reason} failed: ${(err as Error)?.message ?? err}`)
    }
  }

  /**
   * P3.7 (row 36; fixer 9 A1, the VM gate 6 FAIL): a clear discards the
   * session set, never main's own record kept with it, each conversation's
   * running time (conversation-running-time.ts). Claude Code keeps its
   * Duration in the conversation's own transcript (a cost-state entry its CLI
   * restores when it resumes), which no choice about the app's tabs removes;
   * where the CLI records none (P3.1), main keeps it, saved only in this
   * file. So after a clear ("Close sessions", "Don't open", the window closed
   * with no tabs), and at each exit flush until the next save (a run settles
   * as its process ends, after the clear), it is written back on its own: a
   * state with no sessions (no Resume prompt, nothing of the discarded set)
   * and main's list, never the renderer's. None kept: nothing is written, the
   * file stays cleared, as before. Not while the clear left a copy of the set
   * on disk (fixers 10 and 11, noteCleared). Never throws.
   */
  function keepRunningTimes(why: string): void {
    try {
      const state = enrichSessionStateWithResumeTargets({ sessions: [], activeSessionId: null, savedAt: Date.now() }, deps.enrichDeps)
      if (!Array.isArray(state.conversationRunningTimes) || state.conversationRunningTimes.length === 0) return
      const ok = deps.save(state)
      log(ok
        ? `[session-state] the conversations' running times kept on their own (${why})`
        : `[session-state] the conversations' running times were not written on ${why} (the read-failure latch REFUSED it, or the write failed); the file on disk is as it was`)
    } catch (err) {
      log(`[session-state] keeping the conversations' running times on ${why} failed: ${(err as Error)?.message ?? err}`)
    }
  }

  /**
   * Fixer 10 (ADR-009 C2, with #397 N1): a clear that left a copy of the
   * discarded set on disk keeps no running times until the next save: its
   * .bak that could not be removed (held by a scanner or a sync tool) or,
   * since fixer 11, the file itself when the clear failed or was refused. A
   * file written now would sit in front of a .bak left, and a load that finds
   * the file damaged recovers the .bak: the discarded set would come back.
   * With no file the .bak is never read; the next save copies its own state
   * over it or, when that copy fails, removes it (saveSessionState, fixer 11),
   * and only a .bak that can be neither written nor removed then is left,
   * logged. Since the owner's 2026-10-04 answer the clear itself is retried
   * at each later save, exit flush and load (retryClear); once it removes
   * every copy, the running times are kept as after a clear that succeeded.
   * If neither that nor a save comes before the app stops, the clear is
   * still owed at the next start (session-state, PR 4 review C-S1), but the
   * running times are lost, as every clear lost them before fixer 9 (A1);
   * said once, here.
   */
  function noteCleared(bakRemoved: boolean): void {
    last = null
    cleared = true
    bakLeft = bakRemoved !== true
    if (bakLeft) {
      log("[session-state] a copy of the cleared sessions is still on disk (its .bak, or the file when the clear failed), so the conversations' running times are not kept until a retry of the clear removes it or the next save (a file written in front of it could bring the cleared set back)")
      return
    }
    keepRunningTimes('clear')
  }

  /** deps.clear, its failure logged and counted as a failed clear. */
  function runClear(failed: string): SessionStateCleared {
    try {
      if (deps.clear) return deps.clear()
    } catch (err) {
      log(`[session-state] ${failed}: ${(err as Error)?.message ?? err}`)
    }
    return { ok: false, bakRemoved: false }
  }

  /**
   * The owner's 2026-10-04 answer (pre-existing since #397; ADR-009 lens C
   * O9 at the PR 3 closeout): a clear that left a copy of the discarded set
   * on disk (the session file held by a scanner, or its .bak) is retried at
   * each later save, exit flush and load until it removes every copy, so the
   * set is not offered again at the next start. A save that succeeds ends it
   * (persist). True when no clear is owed. Never throws.
   */
  function retryClear(why: string): boolean {
    if (!bakLeft) return true
    if (!deps.clear) return false
    const done = runClear(`the retried clear of the saved sessions on ${why} failed`)
    if (done.ok === true && done.bakRemoved === true) {
      bakLeft = false
      log(`[session-state] the cleared sessions are now removed from disk (the clear retried on ${why})`)
      return true
    }
    log(`[session-state] the cleared sessions are still on disk after a retry on ${why}; the clear is retried at the next save, exit flush or load`)
    return false
  }

  function clear(): boolean {
    const done = runClear('the clear of the saved sessions failed')
    if (done.refused === true) {
      // PR 4 review C-Q1: the read-failure latch refused it, so the file was
      // never read and nothing was tried. That is not a file another program
      // held: no retry is armed and the load still reads the file (the read
      // that resets the latch). The user still discarded the set, so the
      // cache goes (F1).
      last = null
      log('[session-state] the clear was refused (the last load of the saved sessions failed), so nothing was removed and nothing is retried; the saved file is kept until a load reads it')
      return false
    }
    // Fixer 11 (ADR-009 lens D round 2, finding 4): whatever the clear did,
    // the user discarded the set, so the cache goes; a copy left on disk (the
    // file, or its .bak) means nothing is written until a retry of the clear
    // removes it or the next save.
    noteCleared(done.ok === true && done.bakRemoved === true)
    return done.ok === true
  }

  function load(): SessionState | null {
    // A clear this run that left the discarded set on disk is retried first;
    // while the set is still there, the load answers as the clear would have
    // (nothing saved) and the file is not read, so the set is not offered.
    const retried = bakLeft
    const owed = bakLeft && !retryClear('load')
    const state = owed ? null : deps.load ? deps.load() : null
    try {
      deps.readBack?.(state)
    } catch (err) {
      log(`[session-state] main's records in the saved state could not be read back: ${(err as Error)?.message ?? err}`)
    }
    // PR 4 review C-Q4: a retry that removed every copy here keeps the
    // running times now, as a clear that succeeded does.
    if (retried && !owed && state === null && cleared && !last) keepRunningTimes('load')
    return state
  }

  async function loadNewest(): Promise<SessionState | null> {
    const state = load()
    if (!state || !deps.preferNewer) return state
    try {
      return await deps.preferNewer(state)
    } catch (err) {
      log(`[session-state] the newer conversation records could not be applied, so every tab resumes from the saved tab state: ${(err as Error)?.message ?? err}`)
      return state
    }
  }

  return { saveEnriched, saveEnrichedDurable, flushOnExit, clear, noteCleared, load, loadNewest, persistOnMove, peek: () => last }
}
