/**
 * logging-service.ts — module-level lifecycle owner for the SQLite logging stack
 * (Logs v2: the transcript-indexing worker).
 *
 * Encapsulates the LogSupervisor (owns the forked transcripts worker) and the
 * transcript binder, so neither index.ts nor pty-manager.ts constructs them. The
 * binder is made at every start: it is what tells main which conversation a tab
 * is on. The log service is made only when Logging is on. index.ts calls
 * initLogging() once at boot and shutdownLogging() on quit; pty-manager calls
 * getLogSupervisor()?.runStart/runEnd per spawn/exit.
 *
 * The old byte-capture wiring (makeCapture/getLogCapture) is GONE — the worker
 * tails transcript files itself, so there is no hot-path capture in main (the
 * old capture/log-db/log-worker stack was removed in the deletion sweep).
 *
 * IMPORTANT import-graph rule: this module imports ONLY the supervisor, the
 * worker FORK helper, and readConfig. It must NEVER import `./transcripts-db`
 * or `./transcripts-worker` — those load better-sqlite3, which lives ONLY in
 * the forked worker (out/main/transcripts-worker.js). Pulling either in here
 * would drag the native dep into the main-process bundle.
 *
 * No default export (project convention).
 */
import { LogSupervisor } from './log-supervisor'
import { forkTranscriptsWorker } from './fork-transcripts-worker'
import { makeTranscriptBinder } from './transcript-binder'
import type { TranscriptBinder } from './transcript-binder'
import { readConfig } from '../config-manager'
import { logInfo } from '../debug-logger'
import { getRememberedName, forgetSessionName, writeNameSidecar, nodeNameSidecarDeps, writeRealmNameSidecar, nodeRealmNameFs } from './session-name-sidecar'
import { makeCodexLogBinder, setCodexLogBinder } from './codex-log-binder'
import { notIndexedSnapshot, setNotIndexedListener } from './indexing-gaps'
import { savedKeepDays } from '../../shared/logs-retention'

// Module-level singleton. Null until initLogging() runs, and stays null when
// logging is disabled (no fork, no worker, no native dep loaded).
let _supervisor: LogSupervisor | null = null
// The transcript binder (Logs v2, Task 8): the single debounced sink both
// discovery sources feed (hooks gateway + statusline watcher). Null only before
// initLogging() and after quit.
let _binder: TranscriptBinder | null = null
// LOGSDEL40: the index's own path, kept ONLY for a start that took the Logging-off return below. While it is set the run is dark: no log
// service exists or will, so main may measure and delete the index files itself (closed-index.ts). It is never set when a service was
// built or a start failed (a worker may then hold the file), and it is cleared at quit.
let _closedIndex: string | null = null

/**
 * The app's one transcript binder. Its doors into the log service (bind, durable
 * record, name file, its own log lines) reach it only while there is one. With
 * none (Logging off at start, or a start that failed) each does nothing, and the
 * binder only tells main that a tab moved, so session-state.json follows a
 * /clear or /resume all the same.
 */
function makeAppBinder(onConversationMoved: ((sessionId: string) => void) | undefined): TranscriptBinder {
  // Uses Task-3 canonicalize + the real ~/.claude/projects heuristic binder
  // (defaults inside makeTranscriptBinder). Diagnostics flow to the main app.log
  // via the injected logInfo (paths only) so first-/resumed-session bind failures
  // are visible after the fact.
  return makeTranscriptBinder({
    supervisor: { bindTranscript: (sessionId, path, confidence, sourceVersion) => { _supervisor?.bindTranscript(sessionId, path, confidence, sourceVersion) } },
    log: (msg) => { if (_supervisor) logInfo(msg) },
    // #480: `persist` writes the durable session->conversation record on every
    // exact bind. The start reads it back (session:load,
    // session-restore-newest.ts) and takes it over the saved tab state when
    // that is behind it; Save and close reads it when a tab has no live exact bind
    // (resume-handlers.ts).
    persist: (sessionId, path, uuid) => { _supervisor?.persistSessionConversation(sessionId, path, uuid) },
    // #536: when the exact transcript path becomes known, flush any CCC name that
    // was set for this session (e.g. renamed before the bind) to its sidecar, then
    // RETIRE the pending entry. Retiring here (a) stops the name bleeding onto the
    // next conversation this card binds after a /clear rotates the uuid, and
    // (b) bounds the registry — a later rename writes directly via the now-known
    // exact path and needs no pending entry.
    // And the session state is saved at once, so a hard
    // stop after a /clear or /resume restores the tab on its new conversation.
    onExactBind: (sessionId, path) => {
      try {
        if (_supervisor) {
          const name = getRememberedName(sessionId)
          if (name) writeNameSidecar(path, name, nodeNameSidecarDeps)
          forgetSessionName(sessionId)
        }
      } finally {
        if (onConversationMoved) {
          try {
            onConversationMoved(sessionId)
          } catch (err) {
            logInfo(`[session-state] the save on a conversation move of ${sessionId} failed: ${(err as Error)?.message ?? err}`)
          }
        }
      }
    },
  })
}

/**
 * Boot the logging stack. The binder is made first, whatever Logging says. Then
 * `loggingEnabled` is read from the 'settings' config with default-true semantics
 * (off only when explicitly false). When DISABLED nothing more is built: no
 * worker is forked and the native dep is never loaded. When ENABLED it forks the
 * transcripts worker and starts the supervisor (the worker closes dangling runs
 * + resumes transcript tails itself on open).
 *
 * Idempotent-safe: a second call while already initialised is a no-op. A run that started with Logging off stays dark: turning
 * Logging on later, or a second call, builds nothing until the app restarts (LOGSDEL40: the index files may be being deleted).
 */
export function initLogging(opts: {
  emit: (channel: string, payload: unknown) => void
  dbPath: string
  /** Told the session id of every committed exact bind
   *  that moved a session to another conversation (a /clear or /resume
   *  rebind, or a run's first bind; never a repeat of the same path), so main
   *  saves the session state at once (session-durability.ts persistOnMove).
   *  A throw never reaches the binder. */
  onConversationMoved?: (sessionId: string) => void
}): void {
  if (_supervisor || _closedIndex !== null) return   // already initialised, or dark for this run — do not double-fork
  _binder ??= makeAppBinder(opts.onConversationMoved)
  const settings = readConfig<{ loggingEnabled?: boolean; loggingKeepDays?: unknown }>('settings') ?? {}
  if (settings.loggingEnabled === false) {   // explicitly disabled → stay dark, and say where the index is, for Size and Delete all
    _closedIndex = opts.dbPath
    return
  }
  const sup = new LogSupervisor({
    forkChild: forkTranscriptsWorker,
    dbPath: opts.dbPath,
    emit: opts.emit,
    // P3.12 (Y1): the worker starts with every not-indexed window, and is told
    // of each change.
    notIndexedSnapshot,
  })
  setNotIndexedListener((update) => sup.notIndexedWindows(update))
  // LOGS40 PR 4: the age Keep for saved: kept by the supervisor, sent to the worker at its ready (and at every restart's).
  sup.setRetention(savedKeepDays(settings))
  sup.start()   // forks the worker; it reconciles dangling runs itself on open
  _supervisor = sup
  // P3.12 (rows 31, 32): a Codex session's rollout claims become its run's
  // binds, and its exact claim carries the name file, as Claude's binder does
  // for Claude's exact sources. Never through Claude's binder (its
  // canonicalise, heuristic scan and resume record are Claude's).
  setCodexLogBinder(makeCodexLogBinder({
    supervisor: sup,
    writeName: (rolloutPath, sessionsDir, name) => { writeRealmNameSidecar(rolloutPath, sessionsDir, name, nodeRealmNameFs) },
    rememberedName: getRememberedName,
    forgetName: forgetSessionName,
    log: logInfo,
  }))
}

/**
 * LOGS40 PR 4: the age Keep for saved in Settings (1 year, 90 or 30 days; none, or a value that is none of
 * those, is Forever) is given to the log worker, which deletes the conversations older than it in steps. Called
 * when the settings are saved (index.ts onSettingsSaved); the start gives it in initLogging. A no-op while logging is
 * off (no supervisor): nothing indexes, so nothing is kept or deleted.
 */
export function applyLogRetention(): void {
  const sup = _supervisor
  if (!sup) return
  sup.setRetention(savedKeepDays(readConfig<{ loggingKeepDays?: unknown }>('settings') ?? {}))
}

/**
 * LOGSDEL40: the path of the index while this run started with Logging off (no log service, and none until the app restarts), or null.
 * The only way main learns the path for Size and Delete all with no service: the renderer never sends one.
 */
export function closedLogIndex(): string | null {
  return _closedIndex
}

/** The supervisor, for run lifecycle + diagnostics + the read path. Null when disabled. */
export function getLogSupervisor(): LogSupervisor | null {
  return _supervisor
}

/** The transcript binder (discovery sink), Logging on or off; null before
 *  initLogging and after quit. To ask whether Logging is on, ask
 *  getLogSupervisor(). T8b reads
 *  `getTranscriptBinder()?.getLatestTranscriptPath(sessionId)` to resume. */
export function getTranscriptBinder(): TranscriptBinder | null {
  return _binder
}

/**
 * Tear down on quit: best-effort graceful worker close + kill. Safe to call
 * when never initialised / disabled — the ref is null.
 */
export function shutdownLogging(): void {
  setNotIndexedListener(null)
  _supervisor?.shutdown()
  _supervisor = null
  _binder = null
  _closedIndex = null
  setCodexLogBinder(null)
}

/** Test seam: reset module state so each test starts clean. Not used in production. */
export function _resetLoggingForTest(): void {
  _supervisor = null
  _binder = null
  _closedIndex = null
  setCodexLogBinder(null)
}
