/**
 * One output pipeline (its first piece; beta.33 lane
 * S1). Every byte a session's terminal shows reaches the window through
 * emitSessionOutput: it is the one place main sends on a session's terminal
 * output channel (ptyDataChannel), and
 * tests/unit/architecture/one-output-pipeline.test.ts fails on a send of that
 * channel anywhere else under src/main.
 *
 * Before it, 15 places in six files each kept their own copy of "is the
 * window alive, is this still the session's process, count the bytes, feed
 * the Watchdog and the run screen, send", and the copies had drifted apart
 * (the lane's CONTEXT.d fragment lists every difference and what was decided
 * for it). Now every tab kind (a local session, a provider's own local
 * launch, a kept session taken over, a tab through the
 * session helper and its notes, the setup terminal) goes through the same
 * steps, in this order, once per chunk:
 *
 *  1. the window-alive check;
 *  2. the still-this-session's-process check (route.current);
 *  3. the route's own preparation of the chunk (route.prepare), which runs
 *     only for a current process, as each one's side effects must;
 *  4. the PTY integrity count (PtyIntegrityMonitor.recordPtyData): what the
 *     tab is sent, so the terminal watch's byte gap compares like with like;
 *  5. the Watchdog's feed (WatchdogManager.feedData, through the feed the PTY
 *     manager registers: setSessionOutputWatchdog), a no-op for a session
 *     whose Watchdog is not armed;
 *  6. the run screen's feed (route.screen: the session's provider's
 *     SessionProvider.runScreen, handed in by the caller through the
 *     provider seam, never chosen here by a provider's name; the package
 *     decides what a feed does: one that reads no screen does nothing, one
 *     that reads its holder's screen parses nothing);
 *  7. the copy of what is sent (session-copy.ts, which registers its feed
 *     here: setSessionOutputCopy), the earlier lines a terminal no longer
 *     keeps (#848). Every chunk sent is in it, main's own lines included;
 *  8. the send, at once or held (below).
 * With step 6, one call of the registered screen watch (question-watch.ts,
 * #861): a look at whether the session is watched; its read happens later.
 *
 * A feed's throw (step 5, 6 or 7) is the feed's own: the chunk still reaches the
 * window. The bytes sent and their order are each caller's as before; this
 * module changes neither.
 *
 * HELD OUTPUT (2.1.3-beta.43). A terminal the window says is off screen
 * (setTerminalsOffScreen) gets at most four sends a second: a chunk after a
 * quiet quarter second goes at once, and what follows within it is joined and
 * sent at its end, or at once past 64 KB. A terminal the window has not said
 * that of is on screen and gets every chunk at once, and so does one with no
 * record. Steps 1-7 stay per chunk: main's own readers see each chunk as it
 * comes, and the SSH flow reads the returned chunk at once. Every byte still
 * passes this send, in order, so what must send the held output first is a
 * word on another per-session channel that the window orders against it: the
 * exit, the replay-at-holder-size notice (the window knows the next chunk by
 * its length, so that chunk goes alone) and the word that ends it, the tab's
 * link, the usual-path and plan-mode notes, and the SSH flow state. Each of
 * them leaves through sendAfterOutput
 * (tests/unit/architecture/one-output-pipeline.test.ts). Main's own lines send
 * the held output first and go at once. A kill the window asked for drops
 * what is held (the view it was for is going); every other end sends it.
 */
import { ptyDataChannel } from '../shared/ipc-channels'
import { HELD_OUTPUT_MAX_CHARS, HELD_OUTPUT_MS } from '../shared/held-output'
import { getPtyIntegrityMonitor } from './services/pty-integrity-monitor'
import { heldOutputIds, heldOutputOf, isOffScreen, setHeldOutput, setOffScreen, type HeldOutput, type Run } from './sessions/session-directory'

/** The Watchdog's feed (WatchdogManager.feedData for the session). */
export type SessionOutputWatchdogFeed = (sessionId: string, data: string) => void

/** Registered by the PTY manager as it loads (pty-manager.ts, as it registers
 *  session-input's ports). This module does not load the Watchdog's own
 *  module: that loads the config manager and, through it, the PTY manager
 *  and Electron, and the remote helper's modules, which send through here,
 *  must load neither (tests/unit/remote-helper/no-electron-import.test.ts;
 *  session-input's closure rule, tests/unit/main/session-input-ownership.test.ts).
 *  The integrity monitor's module loads nothing, so it is read directly.
 *  Until a feed is registered nothing is fed, as with no Watchdog. */
let watchdogFeed: SessionOutputWatchdogFeed | null = null

/** Registered by question-watch.ts as it loads, so this module loads nothing
 *  more (#861): told of each chunk a session's terminal shows. */
let screenWatch: ((sessionId: string) => void) | null = null

/** Registered by session-copy.ts as it loads, so this module loads nothing
 *  more (#848): the text of each chunk sent, in the order it is sent. */
let outputCopy: ((sessionId: string, data: string) => void) | null = null

export function setSessionOutputCopy(feed: ((sessionId: string, data: string) => void) | null): void {
  outputCopy = feed
}

export function setSessionOutputScreenWatch(watch: ((sessionId: string) => void) | null): void {
  screenWatch = watch
}

/** Registers the Watchdog's feed, and gives back the one it replaces (so a
 *  test can put it back). */
export function setSessionOutputWatchdog(feed: SessionOutputWatchdogFeed | null): SessionOutputWatchdogFeed | null {
  const before = watchdogFeed
  watchdogFeed = feed
  return before
}

/** What a window must offer for a session's output (a BrowserWindow does). */
export interface SessionOutputWindow {
  isDestroyed(): boolean
  webContents: { send(channel: string, ...args: unknown[]): void }
}

/** How one run's output goes to its tab. Built once per run by its caller
 *  and handed in with each chunk. Every field is optional: none at all is a
 *  chunk with no process to outlive (a note that stands as the tab's
 *  process), counted, fed to the Watchdog and sent. */
export interface SessionOutputRoute {
  /** Whether the process this output came from is still the session's (a
   *  Restart replaces it under the same id, and the old one's late output
   *  must not reach the new terminal or anything keyed by the session id).
   *  Absent: the chunk has no process that could be replaced. */
  readonly current?: () => boolean
  /** The chunk as the tab is to see it, from the raw one: the usual SSH
   *  path takes its status-line and attention sentinels out; a run whose
   *  provider answers terminal queries in main takes the answered queries
   *  out. Called only for a current process. */
  readonly prepare?: (raw: string) => string
  /** A chunk that `prepare` left empty is dropped whole: nothing is counted,
   *  fed or sent. Set by a run whose `prepare` answers queries in main: a
   *  chunk that held only an answered query is not output. Unset (the usual
   *  SSH path's sentinel strip), the empty chunk is still counted and sent,
   *  as it was before this pipeline. The renderer's working mark no longer
   *  counts an empty chunk (activeStore, #860). */
  readonly dropEmpty?: boolean
  /** The run's screen, as its provider's package reads it
   *  (SessionProvider.runScreen). Absent: a tab that runs no provider's CLI
   *  (a terminal, a sign-in, a note) feeds none. */
  readonly screen?: { feed(sessionId: string, data: string): void }
  /** False: the chunk is sent and nothing else. Never counted, never fed to
   *  the Watchdog or a screen. For two kinds of text, each for its own reason:
   *   - a line main writes in a session's terminal itself, outside any
   *     process (a launch that failed, a session ended for a failed input or
   *     output): the integrity count is of what a session's process gave
   *     (only a live process's bytes may take a session off the monitor's
   *     ended list, or a line after the end would list it again), and the
   *     Watchdog reads the CLI's own screen to decide what to type, so main's
   *     words must never be what it reads;
   *   - the setup terminal, which is not a session: no Services row to count
   *     it in (no view of it reports a count, and nothing would ever end its
   *     row), and no Watchdog or provider screen of its own.
   *
   *  Not a note that stands as a tab's whole process (a NoticePty, through
   *  remote-helper/index.ts noteOutput): that is the tab's process, not a
   *  line main writes beside one, so it is observed like any process's output.
   *  Feeding it to the Watchdog is a no-op: a Watchdog is armed only at a
   *  helper tab's first attach (onRunning there), never for a note, and a new
   *  spawn first stops any an earlier process of the session left
   *  (pty-manager.ts cleanupSessionResources). */
  readonly observed?: false
}

/** The one send of a session's output channel. */
function send(win: SessionOutputWindow, sessionId: string, data: string): void {
  win.webContents.send(ptyDataChannel(sessionId), data)
}

function sendHeld(sessionId: string, held: HeldOutput): void {
  if (held.length === 0) return
  const data = held.parts.join('')
  held.parts = []
  held.length = 0
  // A timer's send has no caller to throw to; a window that is going takes nothing.
  try { if (!held.window.isDestroyed()) send(held.window, sessionId, data) } catch { /* the window is going */ }
}

/** A quarter second is over: what came in it goes and the next one starts; nothing came, and the hold ends. */
function quarterSecondOver(sessionId: string): void {
  const held = heldOutputOf(sessionId)
  if (!held) return
  if (held.length === 0) { setHeldOutput(sessionId, null); return }
  sendHeld(sessionId, held)
  held.timer = setTimeout(() => quarterSecondOver(sessionId), HELD_OUTPUT_MS)
}

function endHold(sessionId: string): HeldOutput | null {
  const held = heldOutputOf(sessionId)
  if (!held) return null
  if (held.timer !== null) clearTimeout(held.timer)
  held.timer = null
  setHeldOutput(sessionId, null)
  return held
}

/** Sends what is held for a session now: its next chunk goes at once. */
export function releaseHeldOutput(sessionId: string): void {
  const held = endHold(sessionId)
  if (held) sendHeld(sessionId, held)
}

/** Lets go of what is held for a session without sending it: the window has
 *  asked for the end of the run it came from, and the view it was for goes. */
export function dropHeldOutput(sessionId: string): void { endHold(sessionId) }

/** A word on another channel of this session that the window orders against
 *  its output: what is held goes first. */
export function sendAfterOutput(win: SessionOutputWindow, sessionId: string, channel: string, ...args: unknown[]): void {
  releaseHeldOutput(sessionId)
  win.webContents.send(channel, ...args)
}

/** The window's word on which terminals nobody sees (ids only; anything else
 *  is not a list and changes nothing). A terminal no longer in it gets what is
 *  held for it at once. Called empty when the window loads again. */
export function setTerminalsOffScreen(ids: unknown): void {
  if (!Array.isArray(ids)) return
  setOffScreen(ids.filter((id): id is string => typeof id === 'string' && id.length <= 256).slice(0, 1000))
  for (const id of heldOutputIds()) if (!isOffScreen(id)) releaseHeldOutput(id)
}

/** Step 8: the send, or the hold. */
function deliver(win: SessionOutputWindow, sessionId: string, data: string): void {
  if (!isOffScreen(sessionId)) {
    releaseHeldOutput(sessionId)
    send(win, sessionId, data)
    return
  }
  const held = heldOutputOf(sessionId)
  if (held && held.window === win) {
    held.parts.push(data)
    held.length += data.length
    if (held.length >= HELD_OUTPUT_MAX_CHARS) sendHeld(sessionId, held)
    return
  }
  releaseHeldOutput(sessionId)
  send(win, sessionId, data)
  const fresh: HeldOutput = { window: win, parts: [], length: 0, timer: null }
  if (setHeldOutput(sessionId, fresh)) fresh.timer = setTimeout(() => quarterSecondOver(sessionId), HELD_OUTPUT_MS)
}

/** A line main writes in a session's terminal itself (see `observed`). */
export const MAIN_LINE: SessionOutputRoute = Object.freeze({ observed: false })

/**
 * Send one chunk of a session's output to its tab, after the checks and
 * feeds every tab kind shares (the module's head lists them). Returns the
 * chunk as it was sent (after `prepare`), or null when nothing was sent: the
 * window is gone, the process is no longer the session's, or `prepare` left
 * nothing and the route drops an empty chunk.
 */
export function emitSessionOutput(
  win: SessionOutputWindow | null | undefined,
  sessionId: string,
  raw: string,
  route: SessionOutputRoute = {},
): string | null {
  if (!win || win.isDestroyed()) return null
  if (route.current && !route.current()) return null
  const data = route.prepare ? route.prepare(raw) : raw
  if (data === '' && route.dropEmpty === true) return null
  if (route.observed !== false) {
    getPtyIntegrityMonitor()?.recordPtyData(sessionId, data.length)
    try { watchdogFeed?.(sessionId, data) } catch { /* the Watchdog's own; the chunk still goes */ }
    if (route.screen) {
      try { route.screen.feed(sessionId, data) } catch { /* the package's own; the chunk still goes */ }
    }
    try { screenWatch?.(sessionId) } catch { /* the watch's own; the chunk still goes */ }
  }
  try { outputCopy?.(sessionId, data) } catch { /* the copy's own; the chunk still goes */ }
  // Main's own line, and a chunk that is nobody's process (observed false), go at once, after what is held.
  if (route.observed === false) { releaseHeldOutput(sessionId); send(win, sessionId, data) } else deliver(win, sessionId, data)
  return data
}

/** A run's route: the run itself answers whether it is still the session's
 *  process (emitRunOutput), so its route has no `current`. */
export type RunOutputRoute = Omit<SessionOutputRoute, 'current'>

/**
 * beta.34 S2.3 (plan section 2.6): one chunk of a
 * run's output, read from the tab's record (sessions/session-directory.ts).
 * The window is the run's (the one of the spawn that started it), the id its
 * session's, and "still the session's process" the record's own answer: the
 * run is its record's run (the directory's isCurrent, written out here, as
 * this module loads nothing but the two its head names; the run's type is
 * erased). A run not adopted yet (null) sends nothing, as a process with no
 * entry did. Everything else is emitSessionOutput's, step for step; the
 * process check is made before the window check, and both only read.
 */
export function emitRunOutput(run: Run | null, raw: string, route: RunOutputRoute = {}): string | null {
  if (!run || run.session.run !== run) return null
  return emitSessionOutput(run.window, run.session.id, raw, route)
}
