/**
 * The release table (planning #307 phase 3; plan S2.5.1): what ending a run
 * lets go of, as named rows in ONE ordered table.
 *
 * Today's teardown order is written by hand and some of it is a security rule
 * (a token goes before its process is killed; the registrations go before the
 * Watchdog stops). So the table does not release "in reverse order of
 * registration": its rows sit in the order the code made these calls before
 * the table existed, and a walk runs them in that order.
 *
 * Ending a run is one point in four blocks, walked in this order by
 * pty-manager.ts's endRun:
 *  - kill head (T2): before the kill;
 *  - kill: the process is killed and stops being its session's;
 *  - cleanup (T3): what the run held, by session id. Walked AGAIN at the
 *    session's end, at T3's old place (pty-manager.ts finishSession), and by a
 *    local spawn that fails after its process started. The second walk does
 *    real work (keystrokes buffered after the kill, a status file a dying CLI
 *    wrote), so it is not deduplicated (plan 2.3: only S2.9 may, row by row);
 *  - kill tail (T4): the tab's SSH state, with its keep rule. A natural exit
 *    never reaches it, so the SSH targets outlive a transient drop.
 *
 * Every row is a call by session id, as before: no keys, no dedupe. Each row
 * is written once, in pty-manager.ts, which owns the stores most rows clear;
 * the calls record there is typed by this table, so a row with no release, or
 * a release with no row, does not compile.
 *
 * A throw in a row of a WALK reaches the caller and stops the rows after it,
 * exactly as the inline teardown did (rows that never throw keep their own
 * try). Making each walked row its own try would change what a throw does, so
 * it is not done there. A Scope has no such history (nothing in the app holds
 * one yet), so each of its releases is its own try, logged by row name, and the
 * rest are still let go of (plan 2.3).
 *
 * Imports only the main log at run time, and names no provider.
 */
import { logError } from '../debug-logger'

/** The table, in order. A block's rows are contiguous; the blocks come in the
 *  order kill head, kill, cleanup, kill tail. */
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
  /** A plain shell's hold on its account profile (#48). */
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
] as const

type Row = (typeof RELEASE_ROWS)[number]
export type RowName = Row['row']
export type Block = Row['block']
type RowsOf<B extends Block> = Extract<Row, { readonly block: B }>['row']

/** The cleanup rows: each a call by session id. */
export type CleanupCalls = { readonly [R in RowsOf<'cleanup'>]: (sessionId: string) => void }

/** The other rows of a run's end: each a call with what endRun read first. */
export type RunEndCalls<E> = { readonly [R in RowsOf<Exclude<Block, 'cleanup'>>]: (end: E) => void }

/** The end of a run: every row of the table, in its order, once. */
export function walkRunEnd<E extends { readonly id: string }>(rows: RunEndCalls<E>, cleanup: CleanupCalls, end: E): void {
  for (const r of RELEASE_ROWS) {
    if (r.block === 'cleanup') cleanup[r.row](end.id)
    else rows[r.row](end)
  }
}

/** The cleanup block alone, in its order, once: the session's end walks it
 *  again at T3's place. */
export function walkCleanup(cleanup: CleanupCalls, sessionId: string): void {
  for (const r of RELEASE_ROWS) if (r.block === 'cleanup') cleanup[r.row](sessionId)
}

/** What one owner holds, by row, let go of in the table's order (plan 2.3).
 *  S2.5.2 gives the session and the tab one each, and S2.9's acquire sites
 *  add to them; the rows of a run's end above stay fixed calls until then. */
export interface Scope {
  /** Hold `release` under `row`. False, and `release` runs at once (in its
   *  own try, as each release is), when the scope was already let go of: a
   *  late acquisition never outlives it. */
  add(row: RowName, release: () => void): boolean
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
function letGo(row: RowName, release: () => void): void {
  try {
    release()
  } catch (err) {
    logError(`[release-table] Scope release of row ${row} threw: ${(err as Error)?.message ?? err}`)
  }
}

export function createScope(): Scope {
  const byRow = new Map<RowName, Array<() => void>>()
  let released = false
  return {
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
