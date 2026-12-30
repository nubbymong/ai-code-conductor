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
 *    deduplicated; plan 2.3: only S2.9 may, row by row); kill tail (T4), what a
 *    close alone ends, never reached by a natural exit (2.1.3-beta.40: the SSH
 *    targets and the tmux flag that were here went with the old SSH path);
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
 * Every row is fixed or held (S2.9). A fixed row is a call by session id or by
 * the process it waits on, as before, with no dedupe. A held row has no call:
 * the feature that takes the thing says so where it takes it (hold, below), by
 * the tab's id, with the row's one release, and the row's walk lets go of what
 * that tab holds under it, at the row's own place, and does nothing for a tab
 * that holds nothing there. A row of a thing a feature keeps per tab that
 * stays fixed says why in its `fixed`: its release is more than a let-go, or
 * must run at every walk, or has no take in the app to say so at (the rule: a
 * row whose call is in the order test's releases stays fixed). Six session-end
 * rows are keyed (S2.6 H1, plan 2.3): what
 * they let go of lives under the session id outside a run (the binder's run,
 * the gateway token, the three files, the account capture and its watch), so
 * the run that acquires it claims it first (the session directory's takeKey,
 * for the spawn's identity, `seq`, while the session's keys are open). They
 * stay at the session's end, in its order, skipped only for a key a newer run
 * holds; and when an older run's process is gone and its
 * session goes on (a stale exit, or a parked one whose start landed), the keys
 * still its own are let go of then (walkKeys), each by the release its claim
 * gave. The third owner (a session served while its tab is not shown, files
 * kept for an update) is never a key: its doors are asked first, unchanged. Each row is written once, in pty-manager.ts (or
 * sessions/process-gone.ts for the rows a process's end needs alone); each
 * calls record is typed by this table, so a row with no release, or a release
 * with no row, does not compile; nor does a call for a held row, or a hold of
 * a fixed row or of a row the table does not have.
 *
 * Each row of every walk is its own try (plan 2.3; S2.6, R1): a throw is
 * logged by the row's name and goes no further, so the rows after it still
 * run (a broken row never keeps the registrations, the Watchdog or the
 * session's end from letting go, nor the tab from being told). Before S2.6 a
 * throw stopped the rows after it and reached the caller, as the inline
 * teardown did. A held row's release is its own try the same way.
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
  // The kill.
  /** Every run is killed now, and stops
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
  {
    row: 'integrityCount', block: 'cleanup',
    fixed: 'its release restarts the count and keeps the record (resetSession, in the order test\'s releases): ' +
      'more than a let-go',
  },
  /** The channel paste queue: stop draining, drop what is pending (P1.5). Held: the queue's maker says so
   *  (session-input/index.ts pasteEnvelope). */
  { row: 'pastes', block: 'cleanup', held: true },
  /** The status file, so the watcher's poll fan-out stays bounded. A session an update keeps is not over: its file stays, holding
   *  its last status for its take-over (session-signals/status-file.ts cleanupStatusFile). */
  {
    row: 'statusFile', block: 'cleanup',
    fixed: 'the CLI writes the file too, and what its release does turns on whether the session is kept: there is no one take to hold it at',
  },
  /** The background context (sub-agent depth, main transcript anchor). Held: each of its four stores says so where
   *  it first takes the tab (background-context.ts). */
  { row: 'backgroundContext', block: 'cleanup', held: true },
  /** A captured resume target (T8b). A respawn captures afresh BEFORE its
   *  own kill, so its capture survives this. */
  { row: 'resumeTarget', block: 'cleanup' },
  /** The launch's telemetry watcher. */
  { row: 'telemetry', block: 'cleanup' },
  /** A turn's pending idle mark goes with the run it was for (P3.10 Q1), with the approval and the open call. Held:
   *  the attention source says so where it sets each (attention-source.ts routeAttentionEvent). The kill a spawn opens
   *  with leaves it where the start may go on with the same session (goesOn); letGoAtNewRun lets go of it, before the new
   *  process is started, where it does not. */
  { row: 'idleMarks', block: 'cleanup', held: true },
  /** The windows the status line script last read for a local tab, kept to be drawn under its live figures (PARI42
   *  D24): they are the run's, an account's, so the next run of the id (a Restart, a Switch account) starts without
   *  them. Held: the status step says so where it keeps them (session-signals/status.ts withKeptRead). */
  { row: 'keptRead', block: 'cleanup', held: true },
  /** The launch's registrations (MCP record, canvas roots and markers). */
  {
    row: 'registrations', block: 'cleanup',
    fixed: 'the launch binds the tool server\'s record and the run screens, and their unbind (in the order ' +
      'test\'s releases) goes before the Watchdog\'s stop',
  },
  /** SECURITY (adversarial review, FINDING 1): the Watchdog stops on EVERY
   *  walk, unconditionally, after the registrations: at every kill (the one
   *  each spawn opens with included) and not only at the session's end, which
   *  a Restart's stale exit never reaches. So a Watchdog armed for one run is
   *  gone before the next run of the id arms its own, and never sends its
   *  retry into it (a plain shell with a custom retry message would run it). */
  {
    row: 'watchdog', block: 'cleanup',
    fixed: 'FINDING 1: the stop runs at every walk, unconditionally; a holding would make it depend on a hold ' +
      'having been made',
  },
  // Kill tail (T4).
  /** A close with no process left to report its end (it ended before, or a
   *  Restart's exit restarted its count and no next process started) is the
   *  session's end for the terminal check too (P3.16a Q5). */
  {
    row: 'integrityEnd', block: 'kill-tail',
    fixed: 'a close with no process left ends the terminal watch\'s record: more than a let-go, and its ' +
      'block reads what the run\'s end read',
  },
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
  {
    row: 'sessionName', block: 'session-end',
    fixed: 'the renderer\'s rename takes a name for any id, bounded at 512 with the oldest evicted; a holding ' +
      'per id would not be bounded with it',
  },
  /** The terminal watch's record: a Restart's mark restarts its count quietly; any other end ends it. */
  {
    row: 'servicesRecord', block: 'session-end',
    fixed: 'the session\'s end restarts the record quietly or ends it (resetSession or ' +
      'endSession, in the order test\'s releases)',
  },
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
  /** The profile's identity file, without token fields, kept in its identity folder (email-guarded). */
  { row: 'profileBackup', block: 'session-end-tail', keys: ['accountWatch'] },
  /** The freshest primary token, pushed back to the global home (freshest wins, email-guarded). */
  { row: 'credentialSync', block: 'session-end-tail', keys: ['accountWatch'] },
  /** The session's pinned vision browser target. */
  { row: 'vision', block: 'session-end-tail' },
  /** The canvas link state: HERE, not in the cleanup rows, because the pty:spawn handler writes it before the spawn
   *  and every spawn opens with its own kill, so the cleanup would wipe each Restart's stamps. */
  { row: 'canvasLink', block: 'session-end-tail' },
  /** The session's last effort level (S2.6, H7): a session that ends mid-turn never sends the Stop that cleared it.
   *  Held: the effort tracker says so where it keeps a level (effort-tracker.ts). */
  { row: 'effort', block: 'session-end-tail', held: true },
  /** The session's last canvas capture time (S2.6, H9): its rate limit, never let go of before. */
  { row: 'captureTime', block: 'session-end-tail' },
  /** The session's keys: they leave the key table (their rows ran), and close; the next spawn opens them again. */
  { row: 'sessionKeys', block: 'session-end-tail' },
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
  /** The tab's browser pane's view, closed with the tab even when the window did not ask (its pane closes it on its
   *  own unmount too). Held: webview-manager.ts says so when it opens a view for a tab the directory knows as open.
   *  Every kill that is not a Restart's walks this row, because the pty:kill handler takes it as the tab's close:
   *  the sandbox setup toast's Stop (renderer/hooks/useSandboxNotice.ts, reason 'stop') is one while its tab stays, so
   *  a browser pane showing on that tab loses its view until the pane navigates or mounts again (its next navigate
   *  finds no view and opens one). Known, and left to a follow-up: the pane opening its view again. */
  { row: 'browserView', block: 'tab-close', held: true },
  /** #848: the copy of what the window was sent for this tab (session-copy.ts), in memory only. It outlives the
   *  program's exit, a Restart's kill, a sweep, and the sandbox setup's Stop, whose tab stays on screen with what it
   *  showed (`staysWithTab`): it goes when the tab is closed. Held: the copy's own door says so where it begins one
   *  (beginCopy, from pty:spawn). */
  { row: 'earlierOutput', block: 'tab-close', held: true, staysWithTab: true },
  /** The tab's account, let go of, and the tab marked closed (no account is written until a spawn opens it again).
   *  The record goes once its session has ended and nothing of it is ending. */
  { row: 'closedMark', block: 'tab-close' },
] as const

type Row = (typeof RELEASE_ROWS)[number]
export type RowName = Row['row']
export type Block = Row['block']
type Held = Extract<Row, { readonly held: true }>
/** S2.9: the rows marked held: each let go of by its walk for the tabs that hold something under it (hold). */
export type HeldRow = Held['row']
/** The fixed rows of these blocks: a held row has no call. */
type RowsOf<B extends Block> = Exclude<Extract<Row, { readonly block: B }>['row'], HeldRow>
/** A held row sits in a block walked by the tab's id: the cleanup, the session's end or the tab's close. */
type IdBlock = 'cleanup' | 'session-end' | 'session-end-tail' | 'tab-close'
const HELD_IN_ID_BLOCKS: Held['block'] extends IdBlock ? true : never = true
void HELD_IN_ID_BLOCKS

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

/** The tab-close rows: each a call by the tab's id. */
export type TabCloseCalls = { readonly [R in RowsOf<'tab-close'>]: (sessionId: string) => void }

// S2.9: what the doc above promises, pinned for tsc (tests/ is not type-checked, so a test cannot pin it). Each is
// `true` while it holds and `never` (a compile error) when a change breaks it:
const NO_ROW_BOTH_HELD_AND_FIXED: Extract<Held, { readonly fixed: string }> extends never ? true : never = true
const NO_FIXED_ROW_IS_HELD: Extract<HeldRow, Exclude<Row, Held>['row']> extends never ? true : never = true
const NO_CALLS_RECORD_NAMES_A_HELD_ROW:
  Extract<keyof CleanupCalls | keyof RunEndCalls<never> | keyof ProcessGoneCalls<never> | keyof SessionEndCalls<never> |
    keyof TabCloseCalls, HeldRow> extends never ? true : never = true
const HOLD_TAKES_THE_HELD_ROWS_ALONE:
  [HeldRow] extends [never] ? never : string extends HeldRow ? never :
    [Parameters<typeof hold>[1]] extends [HeldRow] ? ([HeldRow] extends [Parameters<typeof hold>[1]] ? true : never) : never = true
void [NO_ROW_BOTH_HELD_AND_FIXED, NO_FIXED_ROW_IS_HELD, NO_CALLS_RECORD_NAMES_A_HELD_ROW, HOLD_TAKES_THE_HELD_ROWS_ALONE]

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

// ---------------------------------------------------------------------------
// S2.9: the held rows' holdings, beside the session directory's records, by the tab's id.
// ---------------------------------------------------------------------------

const isHeld = (r: Row): boolean => (r as { readonly held?: boolean }).held === true
const HELD_ROWS: readonly Row[] = RELEASE_ROWS.filter(isHeld)
/** Each held row's one release (the first hold's) and the tabs that hold something under it. */
interface Holding { release: ((tabId: string) => void) | null; readonly tabs: Set<string> }
const holdings: Readonly<Record<string, Holding>> =
  Object.fromEntries(HELD_ROWS.map((r) => [r.row, { release: null, tabs: new Set<string>() }]))

/** The tab `tabId` holds something under `row`, until the row's walk lets go of it with `release` (its block says
 *  when: a cleanup row at every cleanup walk, a session-end row at the session's end, a tab-close row at the tab's
 *  close). Said where the thing is taken. One holding per row per tab: a second is one look-up and changes nothing.
 *  Never refuses, never lets go at once, and never makes, keeps or changes a tab's record. `release` is the row's one
 *  function, taking the tab's id: a different one for the same row is logged and not kept. */
export function hold(tabId: string, row: HeldRow, release: (tabId: string) => void): void {
  const held = holdings[row]
  if (held.tabs.has(tabId)) return
  held.tabs.add(tabId)
  if (held.release === release) return
  if (held.release === null) held.release = release
  else logError(`[release-table] row ${row} was given a second release function; the first is kept`)
}

/** A held row's walk for one tab: what it holds there, let go of (its holding first, so a release that takes again
 *  holds anew); nothing for a tab that holds nothing under it. The walk's own try logs a throw by the row's name. */
function letGo(row: HeldRow, tabId: string): void {
  const held = holdings[row]
  if (held.tabs.delete(tabId)) held.release?.(tabId)
}

/** The held rows `tabId` holds something under, in the table's order (of these blocks only, when given). */
export function heldRows(tabId: string, blocks?: readonly Block[]): HeldRow[] {
  return HELD_ROWS.filter((r) => (!blocks || blocks.includes(r.block)) && holdings[r.row].tabs.has(tabId))
    .map((r) => r.row as HeldRow)
}

/** A row of a walk by the tab's id: a held row's holding, or the fixed row's call. */
function walkById(r: Row, tabId: string, call: () => void): void {
  if (isHeld(r)) walkRow(r.row, () => letGo(r.row as HeldRow, tabId))
  else walkRow(r.row, call)
}

/** The end of a run: every row of its four blocks, in the table's order, once. `end.leaves`: a held row this walk leaves
 *  as it is, to be let go of, or not, by the start that follows. */
export function walkRunEnd<E extends { readonly id: string; readonly leaves?: HeldRow }>(rows: RunEndCalls<E>, cleanup: CleanupCalls, end: E): void {
  for (const r of RUN_END) {
    if (r.row === end.leaves) continue
    if (r.block === 'cleanup') walkById(r, end.id, () => cleanup[r.row as keyof CleanupCalls](end.id))
    else walkRow(r.row, () => rows[r.row as keyof RunEndCalls<E>](end))
  }
}

/** Whether a start goes on with the session before it, rather than starting a new one: a session kept for this tab, to
 *  be taken over or already taken over (`keptOrTaken`: an app update kept it running), or one on another machine that it
 *  comes back to (the session helper there keeps it). What that session asked, and the mark its last turn armed, stay.
 *  On another machine only a reload of the window reaches this: a Restart, a Reconnect and an exit let go before. */
export function goesOn(keptOrTaken: boolean, start: { readonly ssh?: unknown; readonly remoteVia?: string } | undefined): boolean {
  return keptOrTaken || (start?.ssh !== undefined && start.remoteVia === 'helper')
}

/** Asked once a spawn's take-over is decided and before it starts a process: where it goes on with no session (none
 *  taken over, and none on another machine to come back to), what the tab waited on (idleMarks), which the spawn's own
 *  kill may have left, is let go of. Before the start, so nothing the new run opens as it starts is let go with it (a
 *  CLI that asks about its folder before its first hook is heard only by the watch its run opens then). */
export function letGoAtNewRun(tabId: string, tookOver: boolean, start: Parameters<typeof goesOn>[1]): void {
  if (!goesOn(tookOver, start)) walkRow('idleMarks', () => letGo('idleMarks', tabId))
}

/** A session kept for this tab is over and the tab has not taken it over (its program ended, its holder is gone, its
 *  time is up, or it was ended on the Machines page): no run of the tab ends then, so what that session asked (idleMarks)
 *  is let go of here. Not for a tab that runs something by now: what it waits on is that run's
 *  (session-helper/app-wiring.ts keptOver asks). */
export function letGoAtKeptEnd(tabId: string): void {
  walkRow('idleMarks', () => letGo('idleMarks', tabId))
}

/** The cleanup block alone, in its order, once: the session's end walks it
 *  again at T3's place. */
export function walkCleanup(cleanup: CleanupCalls, sessionId: string): void {
  for (const r of CLEANUP) walkById(r, sessionId, () => cleanup[r.row as keyof CleanupCalls](sessionId))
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
  for (const r of SESSION_END) walkById(r, end.id, () => rows[r.row as keyof SessionEndCalls<E>](end))
  walkCleanup(cleanup, end.id)
  for (const r of SESSION_END_TAIL) walkById(r, end.id, () => rows[r.row as keyof SessionEndCalls<E>](end))
}

/** S2.6 H1: the keys an older run still holds when its process is gone and its session goes on, each let go of by the
 *  release its claim gave, in the table's order, each its own try. */
export function walkKeys(held: ReadonlyArray<readonly [RunKey, () => void]>): void {
  for (const key of RUN_KEYS) for (const [k, release] of held) if (k === key) walkRow(`key ${key}`, release)
}

/** The tab's close: its rows, in order, once. `tabStays`: the run is stopped and its tab stays on screen, so the rows
 *  marked `staysWithTab` are left. */
export function walkTabClose(rows: TabCloseCalls, sessionId: string, tabStays = false): void {
  for (const r of TAB_CLOSE) {
    if (tabStays && (r as { readonly staysWithTab?: boolean }).staysWithTab) continue
    walkById(r, sessionId, () => rows[r.row as keyof TabCloseCalls](sessionId))
  }
}

/** The blocks the session's end walks: what a tab holds under them, the session's end lets go of (heldRows with these:
 *  the line a process that never ends writes, process-gone.ts). */
export const SESSION_END_BLOCKS: readonly Block[] = ['cleanup', 'session-end', 'session-end-tail']
