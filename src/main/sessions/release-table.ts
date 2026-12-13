/**
 * The release table (plans S2.5.1 and S2.5.2): what
 * ending a run, a process, a session and a tab lets go of, as named rows in
 * ONE ordered table.
 *
 * Today's teardown order is written by hand and some of it is a security rule
 * (a token goes before its process is killed; the registrations go before the
 * Watchdog stops). So the table does not release "in reverse order of
 * registration": its rows sit in the order the code made these calls before
 * the table existed, and a walk runs them in that order.
 *
 * Four points, each walked by its own function below:
 *  - the end of a run (S2.5.1), in four blocks, by pty-manager.ts's endRun:
 *    kill head (T2), before the kill; kill, the process is killed and stops
 *    being its session's; cleanup (T3), what the run held, by session id,
 *    walked AGAIN at the session's end (below) and by a local spawn that fails
 *    after its process started (the second walk does real work: keystrokes
 *    buffered after the kill, a status file a dying CLI wrote, so it is not
 *    deduplicated; plan 2.3: only S2.9 may, row by row); kill tail (T4), the
 *    tab's SSH state with its keep rule, never reached by a natural exit, so
 *    the SSH targets outlive a transient drop;
 *  - process gone (S2.5.2): ONE exit listener per process walks the
 *    process-gone rows in two blocks, before and after the session's end, in
 *    the order the separate listeners they replace were added (the early-exit
 *    check and the run's folder at its spawn, the session's own handler after
 *    its adoption, then at a kill the account lease and the run-ended settle,
 *    and at a quit the quit's wait). ONE grace timer per ended run walks the
 *    rows that have a grace, once; the exit that comes later finds them done;
 *  - the session's end (T5), by the rule pty-manager.ts's runExited keeps (a
 *    stale exit runs nothing; one with a start pending is parked on it):
 *    every row in T5's order, with the cleanup block walked again at T3's
 *    place, and the tab told last;
 *  - the tab's close, by the pty:kill handler's close and nothing else (a
 *    sweep ends runs, never a tab). T1 stays in that handler.
 *
 * Every row is a call by session id or by the process it waits on, as before,
 * with no dedupe. Six session-end rows are keyed (S2.6 H1, plan 2.3): what
 * they let go of lives under the session id outside a run (the binder's run,
 * the gateway token, the three files, the account capture and its watch), so
 * the run that acquires it claims it first (Scope.take, for the spawn's
 * identity, `seq`). They stay at the session's end, in its order, skipped only
 * for a key a newer run holds; and when an older run's process is gone and its
 * session goes on (a stale exit, or a parked one whose start landed), the keys
 * still its own are let go of then (walkKeys), each by the release its claim
 * gave. The third owner (a session served while its tab is not shown, files
 * kept for an update) is never a key: its doors are asked first, unchanged. Each row is written once, in pty-manager.ts (or
 * sessions/process-gone.ts for the rows a process's end needs alone); each
 * calls record is typed by this table, so a row with no release, or a release
 * with no row, does not compile.
 *
 * Each row of every walk is its own try (plan 2.3; S2.6, R1): a throw is
 * logged by the row's name and goes no further, so the rows after it still
 * run (a broken row never keeps the registrations, the Watchdog or the
 * session's end from letting go, nor the tab from being told). Before S2.6 a
 * throw stopped the rows after it and reached the caller, as the inline
 * teardown did. A Scope's releases are each their own try too.
 *
 * Imports only the main log at run time, and names no provider.
 */
import { logError } from '../debug-logger'

/** The table, in order. A block's rows are contiguous; the blocks come in the
 *  order kill head, kill, cleanup, kill tail, process gone (head), session end,
 *  session end (tail), process gone (tail), tab close. */
export const RELEASE_ROWS = [
  // Kill head (T2).
  /** An agent run's account lease (the second provider's) and its not-indexed
   *  window wait for its process to end, or for the lease's grace: a killed
   *  CLI goes on writing while it winds down, and a Switch account's carry
   *  copies what it writes (and waits for that end). */
  { row: 'windDown', block: 'kill-head' },
  /** A gateway token minted for the second provider's launch goes now, so the
   *  gateway refuses its dying process's late hooks; not one served while its
   *  tab was not shown (its take-over writes its own over it). The record that
   *  the hooks are that provider's stays until the process exits. */
  { row: 'gatewayToken', block: 'kill-head' },
  /** A CLOSE of a non-persistent SSH tab whose Claude setup was written on a
   *  host removes those files over a SEPARATE connection, fire and forget.
   *  Never on a Restart or a spawn's own kill (the next launch re-creates
   *  them), never after an End (End's command is the removal), never under
   *  tmux (Leave running keeps them). Nothing is typed into the terminal. */
  { row: 'hostFiles', block: 'kill-head' },
  // The kill.
  /** Every run, SSH or not, is killed now (a tmux-persistent run's kill
   *  detaches its tmux client; the remote survives for reattach), and stops
   *  being its session's process (`ending`). */
  { row: 'kill', block: 'kill' },
  // Cleanup (T3).
  /** A plain shell's hold on its account profile, kept for the shell's life. */
  { row: 'profileHold', block: 'cleanup' },
  /** The first part of the launch's teardown: its provider's own unbind. */
  { row: 'launchProvider', block: 'cleanup' },
  /** The Services count of the process this ends starts again, quietly (the
   *  session's own end ends the record): the next process counts from 0, as
   *  the renderer counts each terminal mount. */
  { row: 'integrityCount', block: 'cleanup' },
  /** A split SSH status sentinel's tail. */
  { row: 'statusTail', block: 'cleanup' },
  /** Every SSH sentinel line buffer of the session, all three kinds (#242 I1). */
  { row: 'sentinelBuffers', block: 'cleanup' },
  /** The run's SSH sentinel nonce, so it never reaches an unrelated later
   *  spawn of the same id (#242 F1). */
  { row: 'nonce', block: 'cleanup' },
  /** The container entry attempt's nonce (its test mirror). */
  { row: 'entryNonce', block: 'cleanup' },
  /** The channel paste queue: stop draining, drop what is pending (P1.5). */
  { row: 'pastes', block: 'cleanup' },
  /** The status file, so the watcher's poll fan-out stays bounded. */
  { row: 'statusFile', block: 'cleanup' },
  /** The background context (sub-agent depth, main transcript anchor). */
  { row: 'backgroundContext', block: 'cleanup' },
  /** A captured resume target (T8b). A respawn captures afresh BEFORE its
   *  own kill, so its capture survives this. */
  { row: 'resumeTarget', block: 'cleanup' },
  /** The launch's telemetry watcher. */
  { row: 'telemetry', block: 'cleanup' },
  /** A turn's pending idle mark goes with the run it was for (P3.10 Q1). */
  { row: 'idleMarks', block: 'cleanup' },
  /** The SSH flow controller, destroyed: a stale one keeps a closure over
   *  the old process, and a click after a Restart would write to it. */
  { row: 'sshFlow', block: 'cleanup' },
  /** The launch's registrations (MCP record, canvas roots and markers). */
  { row: 'registrations', block: 'cleanup' },
  /** SECURITY (adversarial review, FINDING 1): the Watchdog stops on EVERY
   *  walk, unconditionally, after the registrations: at every kill (the one
   *  each spawn opens with included) and not only at the session's end, which
   *  a Restart's stale exit never reaches. So a Watchdog armed for one run is
   *  gone before the next run of the id arms its own, and never sends its
   *  retry into it (a plain shell with a custom retry message would run it). */
  { row: 'watchdog', block: 'cleanup' },
  // Kill tail (T4).
  /** A close with no process left to report its end (it ended before, or a
   *  Restart's exit restarted its count and no next process started) is the
   *  session's end on the Services page now (P3.16a Q5). */
  { row: 'integrityEnd', block: 'kill-tail' },
  /** The SSH end target and setup target go, unless the setup mark is kept:
   *  a kill that is not a close, not under tmux and with no End sent keeps
   *  both, so a close or an End before the next launch writes its setup still
   *  reaches the host the files are on, with its own password. */
  { row: 'sshTargets', block: 'kill-tail' },
  /** The run was wrapped in tmux. */
  { row: 'tmuxFlag', block: 'kill-tail' },
  /** An End was sent for the session. */
  { row: 'endMark', block: 'kill-tail' },
  // Process gone, before the session's end: run by the exit of THAT process (never by session id), in the order their
  // listeners were added. Nothing here can tell an old run's exit from the new run's but the process it is on.
  /** The bundled console host's early-exit check: a process under it that ended within moments, having drawn nothing,
   *  while it was still its session's (not one the app ended), makes the next launch use the system host. Asked
   *  before the session's end drops the run. */
  { row: 'earlyExit', block: 'gone-head' },
  /** The folder an agent run works in, until its exit is reported: the help folder's rebuild waits for that exit
   *  (no grace: at its own bound it asks whether the process is gone). */
  { row: 'runFolder', block: 'gone-head' },
  /** A killed run's not-indexed window (a kill with no lease) closes when its process has ended, or at its grace.
   *  At an exit, only once the session's own exit handler is armed (it ran there). */
  { row: 'windowCloser', block: 'gone-head', grace: true },
  // The session's end (T5): at the session's own end only (a stale exit runs none; a parked one runs when its start is
  // cancelled or fails with no process). Each row is the call it was, in the order it was made.
  /** An SSH flow that still exists hears its process ended (a deliberate close destroyed it first): one that never
   *  reached its CLI offers Retry. */
  { row: 'flowExit', block: 'session-end' },
  /** The run is its session's process no more. */
  { row: 'sessionRun', block: 'session-end' },
  /** The session's meta entry. */
  { row: 'sessionMeta', block: 'session-end' },
  /** The live mark, paired with the one set where the run was adopted: a canvas it owned is ownerless, so resumable. */
  { row: 'liveMark', block: 'session-end' },
  /** The logging run (its transcript tails final-drained and retired), exited or crashed by its exit code. */
  { row: 'loggingRun', block: 'session-end' },
  /** The run's indexed mark. */
  { row: 'indexedRun', block: 'session-end' },
  /** The transcript binder's state for the session, so a reused id binds fresh. Keyed (S2.6 H1): the binder's run. */
  { row: 'transcriptBinder', block: 'session-end', keys: ['binderRun'] },
  /** The second provider's log binder's (its run's claims). */
  { row: 'logBinder', block: 'session-end' },
  /** A remembered name that was never bound. */
  { row: 'sessionName', block: 'session-end' },
  /** The Services record: a Restart's mark restarts its count quietly; any other end ends it, with its event. */
  { row: 'servicesRecord', block: 'session-end' },
  /** The gateway token and the three per-session files (each carries a token), unless an update keeps them. Keyed. */
  { row: 'launchFiles', block: 'session-end', keys: ['gatewayToken', 'launchFiles'] },
  /** The review opt-in registration. */
  { row: 'reviewSession', block: 'session-end' },
  /** The review usage record. */
  { row: 'reviewUsage', block: 'session-end' },
  // (the cleanup block, walked again here: T3's place in T5)
  /** The account capture, the watched profile read first (the watch's stop clears it). Keyed. */
  { row: 'accountCapture', block: 'session-end-tail', keys: ['accountCapture'] },
  /** The account identity watch. Keyed, with the two rows that read it. */
  { row: 'accountWatch', block: 'session-end-tail', keys: ['accountWatch'] },
  /** A token refresh in the shared profile home, backed up to the account's canonical copy (email-guarded). */
  { row: 'profileBackup', block: 'session-end-tail', keys: ['accountWatch'] },
  /** The freshest primary token, pushed back to the global home (freshest wins, email-guarded). */
  { row: 'credentialSync', block: 'session-end-tail', keys: ['accountWatch'] },
  /** The session's pinned vision browser target. */
  { row: 'vision', block: 'session-end-tail' },
  /** The canvas link state: HERE, not in the cleanup rows, because the pty:spawn handler writes it before the spawn
   *  and every spawn opens with its own kill, so the cleanup would wipe each Restart's stamps. */
  { row: 'canvasLink', block: 'session-end-tail' },
  /** The session's last effort level (S2.6, H7): a session that ends mid-turn never sends the Stop that cleared it. */
  { row: 'effort', block: 'session-end-tail' },
  /** The session's last canvas capture time (S2.6, H9): its rate limit, never let go of before. */
  { row: 'captureTime', block: 'session-end-tail' },
  /** What the session scope holds (nothing yet: S2.9's acquire sites add to it); a new one opens with the next run. */
  { row: 'sessionScope', block: 'session-end-tail' },
  /** The tab is told, last and once, through the window of the spawn that started the run (skipped when it is gone). */
  { row: 'exitNotice', block: 'session-end-tail' },
  // Process gone, after the session's end.
  /** An account lease (the second provider's) kept while its killed process wound down, or by a launch that failed
   *  after its process started: released when that process has ended, or at its grace. */
  { row: 'lease', block: 'gone-tail', grace: true },
  /** The run-ended settle a Switch account's carry waits on (true at the exit, false at the grace), with the
   *  not-indexed window it closes. */
  { row: 'runEnded', block: 'gone-tail', grace: true },
  /** A quit's wait for this process (gracefulExitPty). */
  { row: 'quitWait', block: 'gone-tail' },
  // Tab close (T1 stays in the pty:kill handler, before nothing and after this).
  /** The tab's run ends as a close: its Restart mark taken, a pending start cancelled with its parked end (or the
   *  tab told the start ended), then the end of its run with `close`. */
  { row: 'closeRun', block: 'tab-close' },
  /** What the tab scope holds (nothing yet: S2.9). The record goes once its session has ended and nothing of it is
   *  ending. */
  { row: 'tabScope', block: 'tab-close' },
] as const

type Row = (typeof RELEASE_ROWS)[number]
export type RowName = Row['row']
export type Block = Row['block']
type RowsOf<B extends Block> = Extract<Row, { readonly block: B }>['row']

/** The cleanup rows: each a call by session id. */
export type CleanupCalls = { readonly [R in RowsOf<'cleanup'>]: (sessionId: string) => void }

/** The other rows of a run's end: each a call with what endRun read first. */
export type RunEndCalls<E> = { readonly [R in RowsOf<'kill-head' | 'kill' | 'kill-tail'>]: (end: E) => void }

/** The process-gone rows: each a call with what waits on that process; `grace` when its grace passed with no exit. */
export type ProcessGoneCalls<P> = { readonly [R in RowsOf<'gone-head' | 'gone-tail'>]: (gone: P, grace: boolean) => void }

/** The session's end rows (the cleanup block is walked between them): each a call with what the end read. */
export type SessionEndCalls<E> = { readonly [R in RowsOf<'session-end' | 'session-end-tail'>]: (end: E) => void }

/** S2.6 H1: what lives under the session id outside a run, claimed by the run that acquires it, in the table's order of
 *  the keyed rows that let it go. A closed list: a key with no row does not compile. */
export const RUN_KEYS = ['binderRun', 'gatewayToken', 'launchFiles', 'accountCapture', 'accountWatch'] as const
export type RunKey = (typeof RUN_KEYS)[number]

/** The key table a scope claims through (session-directory.ts): from the claim on, the key is the spawn's (its `seq`). */
export interface KeyClaims { claim(key: RunKey, release: () => void): void }

/** The tab-close rows: each a call by the tab's id. */
export type TabCloseCalls = { readonly [R in RowsOf<'tab-close'>]: (sessionId: string) => void }

/** The rows of these blocks, in the table's order. */
function rowsOf(...blocks: Block[]): Row[] { return RELEASE_ROWS.filter((r) => blocks.includes(r.block)) }
const RUN_END = rowsOf('kill-head', 'kill', 'cleanup', 'kill-tail')
const CLEANUP = rowsOf('cleanup')
const GONE_HEAD = rowsOf('gone-head')
const GONE_TAIL = rowsOf('gone-tail')
const GRACED = RELEASE_ROWS.filter((r) => 'grace' in r && r.grace)
const SESSION_END = rowsOf('session-end')
const SESSION_END_TAIL = rowsOf('session-end-tail')
const TAB_CLOSE = rowsOf('tab-close')

/** One row of a walk, in its own try (R1): a throw is logged by the row's name and goes no further. */
function walkRow(row: string, call: () => void): void {
  try {
    call()
  } catch (err) {
    logError(`[release-table] row ${row} threw: ${(err as Error)?.message ?? err}`)
  }
}

/** The end of a run: every row of its four blocks, in the table's order, once. */
export function walkRunEnd<E extends { readonly id: string }>(rows: RunEndCalls<E>, cleanup: CleanupCalls, end: E): void {
  for (const r of RUN_END) {
    if (r.block === 'cleanup') walkRow(r.row, () => cleanup[r.row as keyof CleanupCalls](end.id))
    else walkRow(r.row, () => rows[r.row as keyof RunEndCalls<E>](end))
  }
}

/** The cleanup block alone, in its order, once: the session's end walks it
 *  again at T3's place. */
export function walkCleanup(cleanup: CleanupCalls, sessionId: string): void {
  for (const r of CLEANUP) walkRow(r.row, () => cleanup[r.row as keyof CleanupCalls](sessionId))
}

/** A process's reported exit: the head rows, then the session's end point (`sessionEnd`: it decides stale, parked or
 *  the end, and is not called for a process whose session's own exit handler is not armed), then the tail rows. */
export function walkProcessGone<P>(rows: ProcessGoneCalls<P>, sessionEnd: (gone: P) => void, gone: P): void {
  for (const r of GONE_HEAD) walkRow(r.row, () => rows[r.row as keyof ProcessGoneCalls<P>](gone, false))
  walkRow('(the session\'s end)', () => sessionEnd(gone))
  for (const r of GONE_TAIL) walkRow(r.row, () => rows[r.row as keyof ProcessGoneCalls<P>](gone, false))
}

/** A killed process's grace, passed with no exit reported: the rows that have a grace, in the table's order, once. */
export function walkGrace<P>(rows: ProcessGoneCalls<P>, gone: P): void {
  for (const r of GRACED) walkRow(r.row, () => rows[r.row as keyof ProcessGoneCalls<P>](gone, true))
}

/** The session's end: its rows in T5's order, the cleanup block walked again at T3's place between them. */
export function walkSessionEnd<E extends { readonly id: string }>(rows: SessionEndCalls<E>, cleanup: CleanupCalls, end: E): void {
  for (const r of SESSION_END) walkRow(r.row, () => rows[r.row as keyof SessionEndCalls<E>](end))
  walkCleanup(cleanup, end.id)
  for (const r of SESSION_END_TAIL) walkRow(r.row, () => rows[r.row as keyof SessionEndCalls<E>](end))
}

/** S2.6 H1: the keys an older run still holds when its process is gone and its session goes on, each let go of by the
 *  release its claim gave, in the table's order, each its own try. */
export function walkKeys(held: ReadonlyArray<readonly [RunKey, () => void]>): void {
  for (const key of RUN_KEYS) for (const [k, release] of held) if (k === key) walkRow(`key ${key}`, release)
}

/** The tab's close: its rows, in order, once. */
export function walkTabClose(rows: TabCloseCalls, sessionId: string): void {
  for (const r of TAB_CLOSE) walkRow(r.row, () => rows[r.row as keyof TabCloseCalls](sessionId))
}

/** What one owner holds, by row, let go of in the table's order (plan 2.3).
 *  The session and the tab hold one each (S2.5.2: the session directory's
 *  record), let go of at the session's end and at the tab's close; S2.9's
 *  acquire sites add to them. The rows above stay fixed calls until then. */
export interface Scope {
  /** Hold `release` under `row`. False, and `release` runs at once (in its
   *  own try, as each release is), when the scope was already let go of: a
   *  late acquisition never outlives it. */
  add(row: RowName, release: () => void): boolean
  /** S2.6 H1: claim `key` for the spawn's identity, then acquire, in one call, so an older run's end can never fall
   *  between the claim and the acquisition; `release` lets go of it when that run's process is gone and the key is
   *  still its own. False, and nothing claimed (`acquire` and then `release` run at once), when the scope was already
   *  let go of. Throws for a scope opened with no key table (the tab's). */
  take(key: RunKey, acquire: () => void, release: () => void): boolean
  /** The rows held and not let go of yet, in the table's order. */
  held(): RowName[]
  /** Let go of what is held, once: row by row in the table's order, a row's
   *  releases in the order they were added. Each release is its own try: a
   *  throw is logged by row name and the rest are still let go of, so
   *  nothing stays held (and `held()` ends empty). Never throws. */
  release(): void
}

/** One release, in its own try: a throw is logged by row name and goes no
 *  further, so the releases after it still run. */
function letGo(row: string, release: () => void): void {
  try {
    release()
  } catch (err) {
    logError(`[release-table] Scope release of row ${row} threw: ${(err as Error)?.message ?? err}`)
  }
}

export function createScope(keys?: KeyClaims): Scope {
  const byRow = new Map<RowName, Array<() => void>>()
  let released = false
  return {
    take(key, acquire, release) {
      if (!keys) throw new Error(`[release-table] key ${key} taken on a scope with no key table`)
      if (released) { acquire(); letGo(`key ${key}`, release); return false }
      keys.claim(key, release)
      acquire()
      return true
    },
    add(row, release) {
      if (released) { letGo(row, release); return false }
      const list = byRow.get(row)
      if (list) list.push(release)
      else byRow.set(row, [release])
      return true
    },
    held: () => RELEASE_ROWS.map((r) => r.row).filter((row) => byRow.has(row)),
    release() {
      if (released) return
      released = true
      for (const { row } of RELEASE_ROWS) {
        const list = byRow.get(row)
        if (!list) continue
        byRow.delete(row)
        for (const release of list) letGo(row, release)
      }
    },
  }
}
