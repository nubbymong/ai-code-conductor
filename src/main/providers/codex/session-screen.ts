// The submit primitive's driver (WP2 PR 4, P4.1): main's own reading of each
// local Codex session's screen, and the one door through which main submits a
// text into it (./composer-submit.ts holds the rule). Since 2.1.3-beta.21
// (ADR-032) also the door for Codex's own clipboard image paste
// (pasteClipboardIntoCodexComposer holds that rule, which types its sentence
// through the primitive), on the same per-run chain. (The 2.1.3-beta.17 C6
// door that pasted a saved image's path, with its Ctrl+U take-back, went
// with the path route in 2.1.3-beta.22.)
//
// WHY A PANE OF ITS OWN. Main holds a Codex session's screen only while the
// Watchdog is on (default off), and the renderer's screen is the renderer's:
// a marker the queue flushes at a turn boundary, or Ask's question held for
// the first ready composer, is main's to deliver whether or not a renderer is
// looking. So each local Codex session that no holder reads for it (below)
// gets a headless xterm pane fed the session's own output from its first
// byte, bounded the way the Watchdog's is (no scrollback, a clamped size, the
// CSI parameter clamp against hostile output), and kept at the real pane's
// size by resizePty. The completion plan leaves the choice open (9.4 P4.1);
// the phase record names this one.
//
// THE HOLDER'S SCREEN (2.1.3-beta.14 B2). A session the
// session helper holds has a screen of record already: its holder's, which
// parses the session's output as it comes (`screen.read`). Such a run opens
// no pane. The composer rule reads the rows and the window title from the
// holder, one read each time it looks; a read that fails, or a screen that
// comes back cut (only its bottom rows), is no reading, never a ready one.
// Whether a run is held that way is known only at its first byte: a launch
// through the helper can still start the usual way before then (helper-pty.ts
// fallBack), and its holder may read no screen. So it is asked then (`held`):
// the holder's read, or the pane, opened before that byte is fed. Before the
// first byte a read gives nothing, as an empty pane gave nothing ready. The
// rule is the same for both (src/shared/codex-screen.ts and
// ./composer-submit.ts); only where its rows and title come from differs, and
// each submission's log line says which.
//
// A RUN ON ANOTHER MACHINE (2.1.3-beta.25 plan phase 3).
// A Codex session through the session helper on another machine is read from
// its holder there, from its open (`remote`): never a pane, since every byte
// such a pane would parse is a byte the remote machine drew, and a read that
// fails or comes back cut is no reading, as for a held run here. The rule then
// takes the stricter check for a screen a remote machine drew: the footer must
// name the tab's own model where it is known (once its status line has
// reported the run's model: the config's, or the reported one,
// `remote.models`), not any model, before anything is typed. Where none is
// known yet, the footer is read as for every run (any model id with one of
// Codex's levels): Codex can start a run on a newer model than the config's
// (its first-session offer), and says which only after
// the first turn.
//
// ONE RUN. A pane belongs to the process it was opened for: a respawn opens a
// new one, and every key the primitive sends checks first that its run is
// still the session's, so nothing is typed into a later process. A holder's
// read is the run's as well: the session's next run is a new one.
//
// ONE WRITER AT A TIME (2.1.3-beta.42, #853). What main types into a run goes
// one submission at a time, in order (`keys`). A text that waits for a turn to
// end gives the keys to the ones behind it, so a text that may go into the
// turn is not held up, and waits its turn among those that wait (`afterTurn`);
// one already held at the prompt for a turn gives them up the same way.
// What may go into a turn follows the system the run's Codex is on: Windows
// reads a paste as keys, and macOS may draw no busy sign (`turn`).
//
// The CSI clamp is the caller's (the PTY manager hands in the Watchdog's,
// clampAnsiChunk), so both of main's panes clamp alike and this package
// imports no shared module that reaches the other provider's package. It is
// required: a pane is never fed unclamped output.
import { Terminal } from '@xterm/headless'
import { readXtermScreen, readCodexScreen, codexComposerDraft, codexSandboxScreen, codexMxcFailureRow, codexQuestionReading, createCodexTitleWatch, type CodexTitleWatch, type CodexFooterModels, type ScreenLine, codexFootedReads, codexListShown } from '../../../shared/codex-screen'
import type { SessionSandboxState } from '../../../shared/types'
import { codexImagePlaceholderShown, codexScreenPastPlaceholder } from '../../../shared/codex-image-screen'
import type { SubmitTextResult } from '../../../shared/types'
import type { HeldScreenRows, PressKey, RunScreenClipboardResult, ScreenQuestionReading } from '../types'
import {
  submitToCodexComposer, waitHeldBy, startOverClock, CODEX_START_WAIT_MS,
  SUBMIT_READY_POLL_MS, SUBMIT_READY_SECOND_READ_MS, SUBMIT_CONFIRM_POLL_MS,
  type ComposerSubmitDeps, type ComposerSubmitOptions, type ComposerSubmitResult,
} from './composer-submit'
import { logInfo, logWarn } from '../../debug-logger'
import { userKeysOf } from '../../sessions/run-input'
import { isAsking } from '../../attention-state'
import { getRegistry } from '../../model-registry-service'
import { codexEffortRuns } from '../../../shared/model-registry'
import { codexModelPick } from './run-screen-doors'

/** No terminal is anywhere near this; a resize past it is ignored. */
const MAX_PANE_COLS = 1000
const MAX_PANE_ROWS = 1000

/** The clamp's state across chunks: a trailing partial CSI held back. */
interface ClampState {
  residual: string
}

/** What every chunk goes through before the pane parses it. */
export type PaneClamp = (data: string, state: ClampState) => string

/** B2: one read of the holder's screen (the session helper's `screen.read`). */
export type HeldScreenRead = () => Promise<HeldScreenRows>

/** Where a run's screen is read from. `first-byte`: a run a session helper
 *  may hold, before its first byte decides (`held`). `pane`: main's own
 *  headless pane, with the last window title the run's output set (null: none
 *  yet; 2.1.3-beta.13 B2). `holder`: the holder's screen. */
type ScreenSource =
  | { kind: 'first-byte'; held: () => HeldScreenRead | undefined }
  | { kind: 'pane'; term: Terminal; clampState: ClampState; title: string | null }
  | { kind: 'holder'; read: HeldScreenRead }

/** One run's reading of its screen, and its door into the run. */
interface RunScreen {
  clamp: PaneClamp
  /** A raw write into this run's own process. */
  write: (data: string) => void
  /** Whether this run's process is still the session's. */
  current: () => boolean
  /** The submissions in flight for this run, one at a time, in order. */
  keys: Line
  /** #853: the submissions that wait for a turn to end, in that order. */
  afterTurn: Line
  /** 2.1.3-beta.43: how many submissions that do not wait for a turn wait for
   *  the keys and have not had them yet; a text held at the prompt for a turn
   *  gives the keys up to them. */
  queued: number
  /** SLSH44: when a text of this run was last still waited for past its first
   *  clock (ComposerSubmitDeps.late); 0: never. */
  lateAt: number
  /** #853: what may be typed into a turn of this run (ComposerSubmitDeps). */
  turn: { textReadsAsKeys: boolean; startedVersion?: () => string | null | undefined }
  /** #853: the latest of each command line asked for, by its first word: one
   *  still waiting when the next is asked is not typed. */
  latest: Map<string, CommandInHand>
  /** The run's size as the PTY manager last gave it: a pane opened at the
   *  first byte starts at it. */
  cols: number
  rows: number
  source: ScreenSource
  /** A run on another machine (2.1.3-beta.25 plan phase 3): the models its
   *  footer must name, where known; absent: any model (the local rule). */
  models?: () => CodexFooterModels | null
  /** CXSB: the run's sandbox screen watch (watchSandbox), and where its
   *  states go (onCodexSandboxScreen; RemoteScreen.sandbox). */
  sandbox?: SandboxWatch
  sandboxSink?: CodexSandboxSink
  /** Review round 2: the launch was given MXC (onCodexSandboxScreen), so
   *  Codex's MXC refusal is read on its screen; no other run reads it. */
  sandboxMxc?: boolean
  /** When the run last SET a window title (its opening until the first one): a title that is a spinner
   *  frame counts as a turn running only while the session keeps setting its title (createCodexTitleWatch).
   *  The run's output does not count as such: the screen Codex draws after the app's key is output too. */
  title: CodexTitleWatch
}

// CXSB (2.1.3-beta.35, Part 3): CODEX'S SANDBOX SCREENS. A run whose output
// names Codex's sandbox or MXC (or whose last read showed one of its sandbox
// screens) has its screen read again a moment later, from whichever source
// the run has (the pane here, or its holder's on a held or remote run), at
// most once a second; a change in which of the three screens it shows (setup
// under way, its failure, its menu; src/shared/codex-screen.ts
// codexSandboxScreen), or Codex's words that a command could not run in MXC
// (codexMxcFailureRow: from then on for the whole run, as every command of
// that run fails the same way), goes to the run's one sink, which carries it
// to the tab as its state. Nothing is typed: the screens are Codex's, and the
// composer rule holds every key off them. A run that ends, or a new run of
// the session, ends its state, and its sink goes with it. Only a run with a
// sink is watched: the launch that knows its window gives one (a launch
// here, held or not, and a kept session taken over: lifecycle.ts), and a run
// on another machine through the helper gets the one its opener gives
// (RemoteScreen.sandbox); nothing is sent to any other window.

/** One sandbox state as the run's sink is told it: which, and since when;
 *  `detail`, for an MXC refusal, Codex's own words on the row that said it
 *  (for the log; never sent to the tab). */
export type CodexSandboxState = SessionSandboxState & { detail?: string }
export type CodexSandboxSink = (sessionId: string, state: CodexSandboxState | null) => void
interface SandboxWatch { state: CodexSandboxState | null; timer: ReturnType<typeof setTimeout> | null; tail: string; mxc: string | null }
/** How long after a chunk that names Codex's sandbox the screen is read. */
export const SANDBOX_READ_DELAY_MS = 1_000
/** The words a chunk is looked at again for: any one of the three screens'
 *  (codex-screen.ts CODEX_SANDBOX_SCREEN_WORDS), or MXC
 *  (CODEX_MXC_FAILURE_WORDS), read across a chunk's boundary by the last few
 *  characters of the chunk before. */
const SANDBOX_TRIGGER_RE = /sandbox|Input disabled|Administrator|non-admin|MXC/i
const SANDBOX_TAIL = 24

/** Where the session's current run's sandbox states go (null: nowhere, and
 *  no watch). The run's own: a new run of the session starts with none (a
 *  remote run with its opener's), and it goes when the run ends. `mxc`: the
 *  launch was given MXC, the one run whose screen Codex's MXC refusal is
 *  read on (review round 2: a launch given another sandbox and a run on
 *  another machine are never given MXC, so the words there are a command's
 *  output). Review round 3: a take-over can be an MXC run (it binds a held
 *  run this app launched, with the launch's sandbox entry), but it carries
 *  no record of the sandbox its launch was given, so it is armed without
 *  `mxc` and its MXC refusal is not read: an accepted gap (Codex's own rows
 *  still show it, and the next launch given MXC reads it). */
export function onCodexSandboxScreen(sessionId: string, sink: CodexSandboxSink | null, opts: { mxc?: boolean } = {}): void {
  const run = runs.get(sessionId)
  if (!run) return
  if (sink) {
    run.sandboxSink = sink
    run.sandboxMxc = opts.mxc === true
  } else {
    delete run.sandboxSink
    delete run.sandboxMxc
  }
}

function tellSandbox(sessionId: string, run: RunScreen, state: CodexSandboxState | null): void {
  try { run.sandboxSink?.(sessionId, state) } catch { /* the sink's own */ }
}

/** The sandbox state the session's run showed at its last read, or null. */
export function codexSandboxStateOf(sessionId: string): CodexSandboxState | null {
  return runs.get(sessionId)?.sandbox?.state ?? null
}

function watchSandbox(sessionId: string, run: RunScreen, data: string): void {
  if (!run.sandboxSink && !run.sandbox?.state) return
  const w = run.sandbox ?? (run.sandbox = { state: null, timer: null, tail: '', mxc: null })
  // An MXC refusal stands for the rest of the run: nothing more to read.
  if (w.state?.kind === 'mxc-unavailable') return
  const named = SANDBOX_TRIGGER_RE.test(w.tail + data)
  w.tail = data.slice(-SANDBOX_TAIL)
  if ((!named && w.state === null) || w.timer !== null) return
  w.timer = setTimeout(() => {
    w.timer = null
    void readSandbox(sessionId, run, w)
  }, SANDBOX_READ_DELAY_MS)
}

async function readSandbox(sessionId: string, run: RunScreen, w: SandboxWatch): Promise<void> {
  if (runs.get(sessionId) !== run) return
  let kind: CodexSandboxState['kind'] | null
  try {
    const shot = await readCodexScreenOnce(sessionId)
    // No reading (a holder's read that failed, a pane not drawn in time): the state stands until one.
    if (!shot || runs.get(sessionId) !== run) return
    if (w.mxc === null && run.sandboxMxc === true) w.mxc = codexMxcFailureRow(shot.lines)
    kind = codexSandboxScreen(shot.lines) ?? (w.mxc !== null ? 'mxc-unavailable' : null)
  } catch { return }
  const was = w.state
  if ((was?.kind ?? null) === kind) return
  w.state = kind ? { kind, since: Date.now(), ...(kind === 'mxc-unavailable' && w.mxc ? { detail: w.mxc } : {}) } : null
  logInfo(`[codex-sandbox] ${sessionId}: ${kind ? `Codex shows ${kind === 'setup-running' ? 'its sandbox setup under way' : kind === 'setup-failed' ? 'its sandbox setup failure' : kind === 'setup-menu' ? 'its sandbox setup menu' : 'that a command could not run in MXC'}` : 'Codex no longer shows a sandbox screen'}`)
  tellSandbox(sessionId, run, w.state)
}

/** A run's watch ends with it: its read is dropped, and a state it showed is
 *  ended for the tab. */
function endSandbox(sessionId: string, run: RunScreen): void {
  const w = run.sandbox
  if (w) {
    if (w.timer !== null) clearTimeout(w.timer)
    w.timer = null
    if (w.state !== null) {
      w.state = null
      tellSandbox(sessionId, run, null)
    }
  }
  delete run.sandboxSink
  delete run.sandboxMxc
}

// #861: Codex's question about the folder it was started in comes before its
// first hook, so only the screen tells of it: a run's open and end are told, and
// its screen is read by the app's attention rule (readCodexQuestion).
export type CodexRunSink = (sessionId: string, open: boolean) => void
let runSink: CodexRunSink | null = null

/** Where every run's open and end are told (null: nowhere). */
export function onCodexRun(sink: CodexRunSink | null): void {
  runSink = sink
}

function tellRun(sessionId: string, open: boolean): void {
  try { runSink?.(sessionId, open) } catch { /* the sink's own */ }
}

const runs = new Map<string, RunScreen>()

const sane = (cols: number, rows: number): boolean =>
  Number.isInteger(cols) && Number.isInteger(rows) && cols >= 2 && rows >= 2 && cols <= MAX_PANE_COLS && rows <= MAX_PANE_ROWS

function openPane(cols: number, rows: number): ScreenSource & { kind: 'pane' } {
  const term = new Terminal({ cols, rows, scrollback: 0, allowProposedApi: true })
  const source = { kind: 'pane' as const, term, clampState: { residual: '' }, title: null as string | null }
  term.onTitleChange((title) => { source.title = title })
  return source
}

/** Open the reading of a Codex session's new run (replacing any earlier one).
 *  `write` writes into that run's process as one write; `current` says
 *  whether that process is still the session's. Without `held`, its pane
 *  opens now; with it (B2), the run's first byte decides (feedCodexScreen). */
export function openCodexScreen(sessionId: string, opts: { cols: number; rows: number; write: (data: string) => void; current: () => boolean; clamp: PaneClamp; held?: () => HeldScreenRead | undefined; remote?: RemoteScreen; startedVersion?: () => string | null | undefined }): void {
  closeCodexScreen(sessionId)
  if (typeof opts.clamp !== 'function') throw new Error('a Codex session pane needs its CSI clamp')
  const cols = sane(opts.cols, opts.rows) ? opts.cols : 120
  const rows = sane(opts.cols, opts.rows) ? opts.rows : 40
  // 2.1.3-beta.25 plan phase 3: a run on another machine is its holder's screen from its open, never a pane.
  const remote = opts.remote && typeof opts.remote.read === 'function' ? opts.remote : undefined
  const source: ScreenSource = remote ? { kind: 'holder', read: remote.read } : typeof opts.held === 'function' ? { kind: 'first-byte', held: opts.held } : openPane(cols, rows)
  if (remote) logInfo(`[codex-screen] ${sessionId}: on another machine through the session helper, so its composer rule reads the holder's screen there, by the stricter check`)
  const sink = remote && typeof remote.sandbox === 'function' ? remote.sandbox : undefined
  // #853: Codex on Windows reads a paste as keys; another machine says whether it is Windows.
  const textReadsAsKeys = remote ? remote.system === 'windows' : process.platform === 'win32'
  runs.set(sessionId, { clamp: opts.clamp, write: opts.write, current: opts.current, keys: line(), afterTurn: line(), queued: 0, lateAt: 0, turn: { textReadsAsKeys, startedVersion: opts.startedVersion }, latest: new Map(), cols, rows, source, title: createCodexTitleWatch(), ...(remote ? { models: remote.models } : {}), ...(sink ? { sandboxSink: (_id: string, state: CodexSandboxState | null) => sink(state ? { kind: state.kind, since: state.since } : null) } : {}) })
  tellRun(sessionId, true)
}

/** 2.1.3-beta.25 plan phase 3: a run on another machine through the session
 *  helper (see the top of this file): its holder's screen read, and the
 *  models its footer must name, where known (null or empty: none known). */
export interface RemoteScreen {
  /** #853: the system of the machine; absent: not Windows. */
  system?: 'windows' | 'posix'
  read: HeldScreenRead
  models: () => CodexFooterModels | null
  /** CXSB (2.1.3-beta.35): where the run's sandbox states go (the tab's
   *  window, through its opener); absent: nowhere, and no watch. Told the
   *  state only: never Codex's words. */
  sandbox?: (state: SessionSandboxState | null) => void
}

/** The models a run's footer must name: a run on another machine's, where
 *  known; null (any model) for every other run, or when none is known. */
function footerModelsOf(run: RunScreen): CodexFooterModels | null {
  if (!run.models) return null
  let models: CodexFooterModels | null = null
  try { models = run.models() } catch { models = null }
  // CXF38: the one footer models type (shared/codex-screen.ts); a value of
  // another shape, or one that names no model, is none known (any model).
  return models !== null && typeof models === 'object' && Array.isArray(models.listed) && models.listed.length > 0 ? models : null
}

/** B2: a held run's first byte. The holder's read when its terminal is on a
 *  holder whose connection reads the screen and its title, else the pane,
 *  opened now. */
function decideAtFirstByte(sessionId: string, run: RunScreen, held: () => HeldScreenRead | undefined): void {
  let read: HeldScreenRead | undefined
  try { read = held() } catch { read = undefined }
  if (typeof read === 'function') {
    run.source = { kind: 'holder', read }
    logInfo(`[codex-screen] ${sessionId}: held by the session helper, so its composer rule reads the holder's screen and no pane is opened`)
    return
  }
  run.source = openPane(run.cols, run.rows)
  logInfo(`[codex-screen] ${sessionId}: not on a holder that reads its screen (started the usual way, or its holder reads none), so main's own pane is opened before its first byte`)
}

/** The session's output, as its terminal receives it. */
export function feedCodexScreen(sessionId: string, data: string): void {
  const run = runs.get(sessionId)
  if (!run) return
  run.title.feed(data)
  if (run.source.kind === 'first-byte') decideAtFirstByte(sessionId, run, run.source.held)
  const source = run.source
  if (source.kind === 'pane') {
    try { source.term.write(run.clamp(data, source.clampState)) } catch { /* a pane never breaks the data path */ }
  }
  try { watchSandbox(sessionId, run, data) } catch { /* the watch never breaks the data path */ }
}

/** Keep the pane at the real pane's size, so wrapping and the composer's
 *  height read as the user sees them. A holder keeps its own. */
export function resizeCodexScreen(sessionId: string, cols: number, rows: number): void {
  const run = runs.get(sessionId)
  if (!run || !sane(cols, rows)) return
  run.cols = cols
  run.rows = rows
  if (run.source.kind !== 'pane') return
  try { run.source.term.resize(cols, rows) } catch { /* a mid-write resize throw is not fatal */ }
}

/** The session's process is gone: its reading goes with it, and every
 *  submission still waiting on it reports the session gone. */
export function closeCodexScreen(sessionId: string): void {
  const run = runs.get(sessionId)
  if (!run) return
  runs.delete(sessionId)
  endSandbox(sessionId, run)
  tellRun(sessionId, false)
  if (run.source.kind === 'pane') {
    try { run.source.term.dispose() } catch { /* already gone */ }
  }
}

/** Whether main reads this session's screen (a local Codex session's run):
 *  through its pane, through its holder, or (a held run before its first
 *  byte) through whichever that byte decides. */
export function hasCodexScreen(sessionId: string): boolean {
  return runs.has(sessionId)
}

/** The live screen of the session's pane, as the renderer's reader reads a
 *  terminal; null when it has no pane (none, or read from its holder). */
export function readCodexSessionScreen(sessionId: string): ScreenLine[] | null {
  const source = runs.get(sessionId)?.source
  if (source?.kind !== 'pane') return null
  try { return readXtermScreen(source.term) } catch { return null }
}

/** B2 of 2.1.3-beta.13: the window title the session's run has set, beside
 *  its pane's screen; null when it has set none, or the session has no pane. */
export function readCodexSessionTitle(sessionId: string): string | null {
  const source = runs.get(sessionId)?.source
  return source?.kind === 'pane' ? source.title : null
}

/** A first-come, first-served line: each caller gets, at its turn, the
 *  function that lets the next one go (called once). `taken`: whether anyone
 *  is in the line. */
type Line = (() => Promise<() => void>) & { taken: () => boolean }
function line(): Line {
  let tail: Promise<unknown> = Promise.resolve()
  let places = 0
  const take = (): Promise<() => void> => {
    let leave: () => void = () => undefined
    const left = new Promise<void>((resolve) => { leave = () => { places--; resolve() } })
    places++
    const mine = tail.then(() => leave)
    tail = tail.then(() => left)
    return mine
  }
  return Object.assign(take, { taken: () => places > 0 })
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => {
  const t = setTimeout(resolve, Math.max(0, ms))
  ;(t as { unref?: () => void }).unref?.()
})

/** The longest a read waits for the pane to draw what it was fed. */
export const PANE_DRAW_WAIT_MS = 1_000

/** Resolves true once the pane has parsed everything fed to it so far (xterm
 *  parses a write a moment later; an empty write's callback runs after every
 *  write before it), false when that does not happen in time or the pane is
 *  gone (ADR-009 round 1). */
function paneDrawn(term: Terminal): Promise<boolean> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), PANE_DRAW_WAIT_MS)
    ;(t as { unref?: () => void }).unref?.()
    try {
      term.write('', () => { clearTimeout(t); resolve(true) })
    } catch {
      clearTimeout(t)
      resolve(false)
    }
  })
}

/** Whether the session's pane has drawn everything it was fed (see paneDrawn);
 *  false for a session with no pane. */
export function settleCodexScreen(sessionId: string): Promise<boolean> {
  const source = runs.get(sessionId)?.source
  return source?.kind === 'pane' ? paneDrawn(source.term) : Promise.resolve(false)
}

/** One answer of the holder's, as the rule reads a screen. */
interface HolderShot { lines: ScreenLine[]; title: string | null; cols: number; rows: number }

/** B2: the holder's screen now, or null: a read that failed, and a screen cut
 *  to its bottom rows (what is above them could be a prompt), are no reading. */
async function holderShot(read: HeldScreenRead): Promise<HolderShot | null> {
  let answer: HeldScreenRows
  try { answer = await read() } catch { return null }
  if (!answer || answer.cut || !Array.isArray(answer.lines) || answer.lines.length !== answer.rows) return null
  const lines: ScreenLine[] = answer.lines.map((l) => ({
    text: l.text,
    typed: l.typed,
    ...(typeof l.inverse === 'string' ? { inverse: l.inverse } : {}),
    ...(typeof l.width === 'number' ? { width: l.width } : {}),
    ...(typeof l.end === 'number' ? { end: l.end } : {}),
  }))
  return { lines, title: typeof answer.title === 'string' ? answer.title : null, cols: answer.cols, rows: answer.rows }
}

/** What a submission (and readCodexScreenOnce) reads a run's screen through:
 *  settle first, then the rows and the title, from whichever source the run
 *  has at that moment. `live` false: nothing is read. */
interface ScreenReader {
  settle: () => Promise<boolean>
  lines: () => ScreenLine[] | null
  title: () => string | null
  size: () => { cols: number; rows: number }
  /** Where the last read came from, for the log line. */
  from: () => string
  /** How many of the holder's reads gave no screen. */
  failed: () => number
}

function screenReader(run: RunScreen, live: () => boolean): ScreenReader {
  // The holder's answer to the last settle, read by the calls that follow it.
  let shot: HolderShot | null = null
  let failed = 0
  return {
    settle: async () => {
      shot = null
      if (!live()) return false
      const source = run.source
      if (source.kind === 'pane') return paneDrawn(source.term)
      // Before the first byte there is nothing to read yet.
      if (source.kind !== 'holder') return false
      shot = await holderShot(source.read)
      if (!shot) failed++
      return shot !== null && live()
    },
    lines: () => {
      if (!live()) return null
      const source = run.source
      if (source.kind === 'pane') return readXtermScreen(source.term)
      return source.kind === 'holder' && shot ? shot.lines : null
    },
    // A spinner title is a turn running only while the session keeps setting its title: one left standing after the turn is no busy sign.
    // A read that gave no screen is no reading of the title either (it must not look like a title that changed): the clock is not
    // asked then. (Every reader returns before it asks for the title when its settle gave no screen, so this guard is the second line;
    // tests/unit/main/codex-held-screen.test.ts keeps the behaviour.)
    title: () => {
      if (!live()) return null
      const source = run.source
      if (source.kind === 'pane') return run.title.read(source.title)
      return source.kind === 'holder' && shot ? run.title.read(shot.title) : null
    },
    size: () => {
      const source = run.source
      if (source.kind === 'pane') return { cols: source.term.cols, rows: source.term.rows }
      return source.kind === 'holder' && shot ? { cols: shot.cols, rows: shot.rows } : { cols: run.cols, rows: run.rows }
    },
    from: () => {
      const kind = run.source.kind
      if (kind === 'holder') return 'the holder\'s screen'
      return kind === 'pane' ? 'main\'s own pane' : 'no screen yet (the session had sent nothing)'
    },
    failed: () => failed,
  }
}

/** B2: one read of the session's screen as the composer rule takes it (the
 *  pane drawn, or the holder asked), with the window title; null when there is
 *  no reading (no run, nothing sent yet, a pane not drawn in time, or a
 *  holder's read that gave no screen). */
export async function readCodexScreenOnce(sessionId: string): Promise<{ lines: ScreenLine[]; title: string | null } | null> {
  const run = runs.get(sessionId)
  if (!run) return null
  const reader = screenReader(run, () => runs.get(sessionId) === run)
  if (!(await reader.settle())) return null
  const lines = reader.lines()
  return lines ? { lines, title: reader.title() } : null
}

/** #861: what the run's screen says of a question; null when there is no
 *  reading of it. */
export async function readCodexQuestion(sessionId: string): Promise<ScreenQuestionReading | null> {
  const run = runs.get(sessionId)
  if (!run) return null
  try {
    const shot = await readCodexScreenOnce(sessionId)
    return shot && runs.get(sessionId) === run ? codexQuestionReading(shot.lines, footerModelsOf(run)) : null
  } catch { return null }
}

/**
 * One submission on the session's run, after anything already in flight for
 * it (one at a time, in order): `body` gets the rule's ports, reading the
 * run's screen from whichever source it has (B2: the holder's, or the pane)
 * and writing only into this run, and the reader, for its log line. `gone`
 * when the session has no reading. Both of the run's doors go through it: a
 * text (submitCodexText) and, since 2.1.3-beta.21, a clipboard paste
 * (submitCodexClipboard), so one never lands between the other's keys.
 */
function onRun<T>(sessionId: string, tag: string, gone: T, body: (deps: ComposerSubmitDeps, screen: ScreenReader, heldUp: number) => Promise<T>, turn?: ComposerSubmitOptions['whileWorking']): Promise<T> {
  // The run's record, which holds the raw writer the PTY manager handed in.
  const pane = runs.get(sessionId)
  if (!pane) return Promise.resolve(gone)
  const live = (): boolean => runs.get(sessionId) === pane && pane.current()
  const run = async (): Promise<T> => {
    // The run's keys are this submission's until it is done, or gives them up
    // to wait for a turn; its place among the ones that wait, then, too.
    if (turn !== 'after') pane.queued++
    const asked = Date.now()
    let leaveKeys = await pane.keys()
    if (turn !== 'after') pane.queued--
    // SLSH44: behind a text that was still coming, the time waited for the keys is not counted against a limit of the asker's.
    // The whole wait of the press before is meant, also what it spent before its text was slow to come.
    const heldUp = pane.lateAt >= asked ? Date.now() - asked : 0
    const waited: { leave?: () => void } = {}
    try {
      // One that waits for a turn never types past an earlier one: that one may
      // hold its own text at the prompt, or have just made way.
      if (turn === 'after' && pane.afterTurn.taken()) {
        const place = pane.afterTurn()
        leaveKeys()
        waited.leave = await place
        leaveKeys = await pane.keys()
      }
      const screen = screenReader(pane, live)
      return await body({
        readScreen: screen.lines,
        readTitle: screen.title,
        titleClock: () => ({ sinceSetMs: pane.title.sinceSetMs(), alone: pane.title.alone() }),
        settle: screen.settle,
        size: screen.size,
        write: (data) => { if (live()) pane.write(data) },
        userKeys: () => userKeysOf(sessionId),
        // #880: Codex's own report that it is asking.
        asking: () => isAsking(sessionId),
        // 2.1.3-beta.25 plan phase 3: a run on another machine's own models.
        models: footerModelsOf(pane),
        live,
        now: () => Date.now(),
        sleep,
        log: (msg, own) => logInfo(`[${own ?? tag}] ${sessionId}: ${msg}`),
        ...pane.turn,
        keysWanted: () => pane.queued > 0,
        late: () => { pane.lateAt = Date.now() },
        whileWaiting: async (over, pause) => {
          // One with no rule for a turn, and a pause inside a turn, take no
          // place among those that wait for a turn's end (they would stand
          // behind them until the reply ends): each counts as waiting for the
          // keys until it has them back.
          const asksBack = pause === true || turn === undefined
          const place = waited.leave || asksBack ? null : pane.afterTurn()
          leaveKeys()
          try {
            if (place) waited.leave = await place
            while (!(await over())) await sleep(SUBMIT_READY_POLL_MS)
          } finally {
            if (asksBack) pane.queued++
            leaveKeys = await pane.keys()
            if (asksBack) pane.queued--
          }
        },
      }, screen, heldUp)
    } finally {
      leaveKeys()
      waited.leave?.()
    }
  }
  return run()
}

/** #853: a command line in hand for a run: what is typed, what a /model line
 *  carries of the picks (the model, and a level picked by hand), its answer,
 *  and the line that took its place. */
interface CommandInHand {
  text: string
  model: string | null
  level: string | null
  result: Promise<ComposerSubmitResult>
  next?: CommandInHand
}

/** #853: the line a new pick goes as, over one of the same command still in
 *  hand. The last pick of each control wins, and they arrive as one line: a
 *  level picked while a model waits goes with that model, and a model picked
 *  while a level waits goes with that level, each where the model runs it.
 *  Any other line, and the model list asked for, replaces what waits. */
function oneLineOf(before: CommandInHand | undefined, text: string): Pick<CommandInHand, 'text' | 'model' | 'level'> {
  const pick = codexModelPick(text)
  if (!pick || (pick.model === null && pick.level === null)) return { text, model: null, level: null }
  const model = pick.model ?? before?.model ?? null
  const level = pick.model === null ? pick.level : before?.level ?? null
  if (model === null) return { text, model, level }
  const used = level !== null && codexEffortRuns(getRegistry(), model, level) ? level : pick.model !== null ? pick.level : null
  return { text: `/model ${model}${used === null ? '' : ` --reasoning=${used}`}`, model, level }
}

/** The reader's part of a log line: where the rule read the screen, and how
 *  many of the holder's reads gave none. */
const readFrom = (screen: ScreenReader): string => {
  const failed = screen.failed()
  return `the rule read ${screen.from()}${failed > 0 ? `, and ${failed} of its reads gave no screen` : ''}`
}

/**
 * Submit `text` into the session's Codex composer by the primitive's rule,
 * after anything already in flight for this run (one at a time, in order).
 * Not delivered, `session-gone`, when the session has no reading or its run
 * ends meanwhile. Never rejects. One log line per submission says what came
 * of it and where the rule read the screen (B2: the holder's, or the pane).
 */
export function submitCodexText(sessionId: string, text: string, asked: ComposerSubmitOptions): Promise<ComposerSubmitResult> {
  const run = runs.get(sessionId)
  if (!run || asked.command !== true || !asked.whileWorking) return submitNow(sessionId, text, asked)
  // A command line with a rule for a turn may wait a long time; a later one of
  // the same command takes its place while it has not been typed.
  const name = text.split(' ')[0]
  const before = run.latest.get(name)
  const entry = oneLineOf(before, text) as CommandInHand
  run.latest.set(name, entry)
  if (before) before.next = entry
  const wanted = asked.stillWanted
  entry.result = submitNow(sessionId, entry.text, { ...asked, stillWanted: (writing) => entry.next === undefined && (wanted?.(writing) ?? true) }).then((result) => {
    if (run.latest.get(name) === entry) run.latest.delete(name)
    // Replaced while it waited: the line that took its place answers for both.
    return !result.delivered && entry.next ? entry.next.result : result
  })
  return entry.result
}

/** One submission of `text` as it is (submitCodexText). */
function submitNow(sessionId: string, text: string, opts: ComposerSubmitOptions): Promise<ComposerSubmitResult> {
  return onRun<ComposerSubmitResult>(sessionId, 'codex-submit', { delivered: false, reason: 'session-gone' }, async (deps, screen, heldUp) => {
    try {
      const result = await submitToCodexComposer(text, deps, opts.readyBy !== undefined && heldUp > 0 ? { ...opts, readyBy: opts.readyBy + heldUp } : opts)
      const said = !result.delivered ? `not delivered (${result.reason})`
        : 'leftOut' in result ? `delivered without the ${result.leftOut} character(s) the composer dropped` : 'delivered'
      logInfo(`[codex-submit] ${sessionId}: ${said}, ${[...text].length} code points; ${readFrom(screen)}`)
      return result
    } catch (err) {
      logWarn(`[codex-submit] ${sessionId}: the submission failed (the rule read ${screen.from()}): ${(err as Error)?.message ?? err}`)
      return { delivered: false, reason: 'session-gone' }
    }
  }, opts.whileWorking)
}

/** C6: how long the sentence waits for the composer that holds only the
 *  placeholder, read ready on two reads, before nothing more is typed. */
export const IMAGE_SENTENCE_READY_WAIT_MS = 2_000

/** One read: the screen, and the window title taken with it. */
interface ImageShot { lines: ScreenLine[] | null; title: string | null }

/** How many image placeholders a composer draft holds (codexComposerDraft's
 *  reading: every space dropped). */
function draftPlaceholders(draft: string | null): number {
  return typeof draft === 'string' ? (draft.match(/\[Image#\d{1,3}\]/g) ?? []).length : 0
}

/**
 * ADR-032 (plan 2.1.3-beta.21 phase 2, 2.1.3): Codex's own clipboard image
 * paste into its composer. PURE, as the submit primitive is: the screen, the
 * writer, liveness and the clock come in `deps`. It types no path and takes
 * nothing back. (The 2.1.3-beta.17 C6 path rule it replaced, which pasted a
 * saved image's path and took it back with Ctrl+U, was deleted with the path
 * route in 2.1.3-beta.22.)
 *
 * With a `sentence` (a press from outside the terminal, and Snap):
 * 1. waits within `readyWaitMs` for Codex's ready, EMPTY composer, ready on
 *    two reads SUBMIT_READY_SECOND_READ_MS apart, as the submit primitive
 *    does (`busy` when it is not seen; nothing typed);
 * 2. the key, as ONE write (never inside a bracketed paste): Codex then
 *    reads the clipboard itself;
 * 3. polls for Codex's image placeholder alone in the ready composer within
 *    `placeholderWaitMs` (nothing more typed, nothing taken back:
 *    `no-placeholder` when the prompt is read and holds no new picture;
 *    #880: when it cannot be told, `placeholder`, so nothing is said, or with
 *    a sentence owed `sentence-not-sent`, so the stop is said);
 * 4. the sentence, after a space, through the submit primitive past the
 *    placeholder (codexScreenPastPlaceholder): Enter only once the screen
 *    shows the placeholder and the whole sentence. Not confirmed: nothing
 *    is taken back (the primitive is asked for `takeBack: false`, since its
 *    Ctrl+U would clear the placeholder too: review round 2, R2-1), no
 *    further key is sent, and the answer is `sentence-not-sent` (the picture
 *    is at the prompt, unsent). A prompt up before the sentence was sent:
 *    `prompt-on-screen`, whose hint asks for no Enter (Enter would answer
 *    the prompt).
 * Without one (a press in the terminal: the user is writing): the key at
 * once, whatever the composer holds, then a placeholder more than the
 * composer held before the key, within the wait; nothing more is typed.
 * A prompt up after the key: nothing more typed (`prompt-on-screen`). Never
 * sends Ctrl+C. A run that ends meanwhile: `session-gone`.
 */
export async function pasteClipboardIntoCodexComposer(key: string, sentence: string | null, deps: ComposerSubmitDeps, opts: { readyWaitMs: number; placeholderWaitMs: number; pressKey?: PressKey }): Promise<RunScreenClipboardResult> {
  const models = deps.models ?? null
  const read = async (): Promise<ImageShot> => {
    if (deps.settle) {
      let drawn = false
      try { drawn = (await deps.settle()) === true } catch { drawn = false }
      if (!drawn) return { lines: null, title: null }
    }
    let title: string | null = null
    try { title = deps.readTitle?.() ?? null } catch { title = null }
    try { return { lines: footed(deps.readScreen()), title } } catch { return { lines: null, title } }
  }
  const stood = startOverClock(deps.now, models)
  const footed = codexFootedReads(models)
  const draftIn = ({ lines }: ImageShot): string | null => { try { return codexComposerDraft(lines, models) } catch { return null } }
  const state = ({ lines, title }: ImageShot): 'ready' | 'blocked' | 'waiting' => {
    const shown = readCodexScreen(lines, models, { title, startOver: stood(lines), working: true })
    // One of Codex's lists takes the keys, as a question does.
    if (shown.screen === 'blocked' || shown.screen === 'sandbox-setup' || codexListShown(lines, models)) return 'blocked'
    // #880: a turn at work is no reason: its empty composer takes the key and the sentence.
    const empty = shown.screen === 'ready' || (shown.screen === 'busy' && shown.composer === true)
    return empty && shown.text === '' ? 'ready' : 'waiting'
  }

  // 1. With a sentence: the ready, empty composer, on two reads.
  let before = 0
  if (sentence !== null) {
    let waitUntil = deps.now() + Math.max(0, opts.readyWaitMs)
    let startBy: number | null = null
    for (;;) {
      if (!deps.live()) return { outcome: 'session-gone' }
      let shot = await read()
      // A Codex that is still starting is waited for longer, from the first read that shows it.
      if (state(shot) === 'waiting' && readCodexScreen(shot.lines, models).screen === 'starting') waitUntil = Math.max(waitUntil, startBy ??= deps.now() + CODEX_START_WAIT_MS)
      if (state(shot) === 'ready') {
        await deps.sleep(SUBMIT_READY_SECOND_READ_MS)
        if (!deps.live()) return { outcome: 'session-gone' }
        shot = await read()
        if (state(shot) === 'ready') break
      }
      if (deps.now() >= waitUntil) {
        // #859: the line says what held it, never what the screen says.
        try { deps.log?.(`the wait for a ready prompt gave up: ${waitHeldBy(shot, models, deps.titleClock?.())}; no key pressed`) } catch { /* a log line never breaks the rule */ }
        return { outcome: 'busy' }
      }
      await deps.sleep(SUBMIT_READY_POLL_MS)
    }
  } else {
    if (!deps.live()) return { outcome: 'session-gone' }
    before = draftPlaceholders(draftIn(await read()))
  }

  // 2. The key, in one write. Lane MACP41: on a tab on another machine, pressed through the picture's
  // one-use press (written to the connection that got file.stored, or not at all); the wait runs from the write.
  if (opts.pressKey) {
    const pressed = await opts.pressKey(key)
    if (pressed !== 'sent') {
      // A program that ended while its key waited ends the link too: that session will not come back,
      // so it says so, not "not connected, retry once back" (as the write port said before this stage).
      if (!deps.live()) return { outcome: 'session-gone' }
      return pressed === 'expired' ? { outcome: 'busy' } : { outcome: 'not-connected' }
    }
  } else {
    deps.write(key)
  }
  const keyAt = deps.now()

  // 3. Codex's placeholder for the picture.
  let placeholder: string | null = null
  for (;;) {
    await deps.sleep(SUBMIT_CONFIRM_POLL_MS)
    if (!deps.live()) return { outcome: 'session-gone' }
    const shot = await read()
    if (state(shot) === 'blocked') return { outcome: 'prompt-on-screen' }
    if (sentence !== null) {
      placeholder = codexImagePlaceholderShown(shot.lines, models)
      if (placeholder) break
    } else if (draftPlaceholders(draftIn(shot)) > before) return { outcome: 'placeholder' }
    if (deps.now() >= keyAt + Math.max(0, opts.placeholderWaitMs)) {
      // #880: nothing is said unless the picture is known not to have arrived: the composer is read and holds
      // no new one. With no composer to read (Codex's transcript view, say) or one with a picture in other words
      // beside it, it may be there.
      const draft = draftIn(shot)
      if (draft !== null && draftPlaceholders(draft) <= before) return { outcome: 'no-placeholder' }
      try { deps.log?.(`the wait for the picture ended with no composer to tell by; ${sentence === null ? 'nothing said' : 'the sentence was not sent'}`) } catch { /* a log line never breaks the rule */ }
      return { outcome: sentence === null ? 'placeholder' : 'sentence-not-sent', unsure: true }
    }
  }

  // 4. The sentence, through the primitive, past the placeholder.
  if (sentence === null || placeholder === null) return { outcome: 'placeholder' }
  const shown = placeholder
  const past: ComposerSubmitDeps = {
    ...deps,
    readScreen: () => codexScreenPastPlaceholder(deps.readScreen(), shown, models),
    // CODEX177 round 4: past the placeholder an emptied composer reads as
    // nothing, which a sentence that went leaves; the check after its Enter
    // reads the raw screen, so it reads as cleared at once.
    readScreenAfterEnter: () => deps.readScreen(),
    log: (msg, own) => { try { deps.log?.(own ? msg : `the sentence: ${msg}`, own) } catch { /* a log line never breaks the rule */ } },
  }
  const result = await submitToCodexComposer(` ${sentence}`, past, { readyWaitMs: IMAGE_SENTENCE_READY_WAIT_MS, takeBack: false, whileWorking: 'take' })
  if (result.delivered) return { outcome: 'sent' }
  if (result.reason === 'session-gone') return { outcome: 'session-gone' }
  if (result.reason === 'prompt-on-screen') return { outcome: 'prompt-on-screen' }
  return { outcome: 'sentence-not-sent' }
}

/**
 * ADR-032: the clipboard paste into the session's Codex composer
 * (pasteClipboardIntoCodexComposer), after anything already in flight for
 * this run, as one submission. `session-gone` when the session has no
 * reading or its run ends meanwhile. Never rejects. One log line says what
 * came of "the clipboard's image" and where the rule read the screen; it
 * names no path. It never says a picture: everything that reaches this rule
 * is a picture or a copied image file (which Codex reads itself), and only
 * the paste module's own line knows which.
 */
export function submitCodexClipboard(sessionId: string, key: string, sentence: string | null, opts: { readyWaitMs: number; placeholderWaitMs: number; pressKey?: PressKey }): Promise<RunScreenClipboardResult> {
  return onRun<RunScreenClipboardResult>(sessionId, 'codex-paste', { outcome: 'session-gone' }, async (deps, screen) => {
    try {
      const result = await pasteClipboardIntoCodexComposer(key, sentence, deps, opts)
      const what = result.outcome === 'sent' ? 'pasted and sent'
        : result.outcome === 'placeholder' ? 'pasted (a press in the terminal: nothing more typed)'
          : `not pasted (${result.outcome})`
      logInfo(`[codex-paste] ${sessionId}: the clipboard's image ${what}; ${readFrom(screen)}`)
      return result
    } catch (err) {
      logWarn(`[codex-paste] ${sessionId}: the paste failed (the rule read ${screen.from()}): ${(err as Error)?.message ?? err}`)
      return { outcome: 'session-gone' }
    }
  })
}

/** Test seam. */
export function _resetCodexScreensForTest(): void {
  for (const id of [...runs.keys()]) closeCodexScreen(id)
}
