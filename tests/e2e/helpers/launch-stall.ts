/**
 * A launch step that does not answer, named and read (2.1.3-beta.37, lane
 * STALLDIAG).
 *
 * launchIsolatedApp (electron-app.ts) pressed Escape three times once the
 * app's shell had drawn (since 2.1.3-beta.42, #840, only the stall study asks
 * for the presses: pressEscape), and Playwright sends a key press with no
 * limit of its own. In CI run 49049037190 (Remote helper e2e, windows-x64, the direct
 * start held by the session helper) a start stopped there, found by
 * elimination: about 7.5 minutes with no answer, then the test's own 480 s
 * limit, and nothing kept to say why. Its cause is not known.
 *
 * pressOrRead races one press against PRESS_ANSWER_MS. A press that answers,
 * or throws (the helper has always let a failed press go), returns as before,
 * so a start that finishes is the same. One that does not answer names the
 * step (STALL_STEP), takes four readings side by side, each bounded by
 * READING_LIMIT_MS so that no reading can itself hang (does main answer, does
 * the renderer answer, the app's processes with their state where the
 * platform gives one, the tail of the app's own log), keeps them (bounded
 * too) and throws LaunchStallError: the step and a one-line summary of the
 * readings, in place of a test that runs out its whole limit.
 *
 * Bounded means raced: a call that blocks this process's own thread (a
 * synchronous read or write) is not cut short by it. Every call given here is
 * asynchronous, the keep's file write too (fs.promises, in electron-app.ts);
 * the process list's child is also stopped at the limit.
 *
 * No Playwright import, so the unit suite reads this directly
 * (tests/unit/e2e-launch-stall.test.ts): every call it makes is given to it.
 * What it keeps goes into a CI artifact that anyone can download (the repo
 * is public), so command lines and log lines go through the scrub the caller
 * gives (launch-evidence.ts), and the summary holds no log text.
 *
 * 2.1.3-beta.38, lane SD38: the stall kept coming back on Windows runners with
 * main and the renderer both answering, so the readings now say where the key
 * stopped and what each hypothesis needs: whether the page saw the key (a
 * keydown and keyup listener on the window, capture and bubble phase, a watch
 * installed at load: installPageWatch), the page's long tasks over the last 10 s (a
 * long-task observer from load), its visibility, document.hasFocus() and its
 * frames (requestAnimationFrame counted for a second), the window's bounds,
 * and when the press itself finally answered: raced on beside the readings
 * (pressLate) and, after the close, once more (settleStall, pressFinally).
 * The watch functions run in the page or in main (page.evaluate,
 * app.evaluate), so each is self-contained: no name from this module in it.
 * A key's text is never kept: a named key by its name, any printable key as
 * `char` (a later test may type a password into the same page).
 *
 * SD38, round 2: at the one reproduced stall those readings said the key was
 * held between Playwright's DevTools call and the page, and not where. So
 * after the readings the stall sends two key probes, one at a time
 * (probeKey): a no-op key (PROBE_KEY) through main's
 * webContents.sendInputEvent, Electron's native input path, which no DevTools
 * session carries (sendNativeKey), then through a fresh DevTools session of
 * the page, not Playwright's own (sendDevtoolsKey). Each keeps whether its
 * send answered, the keys the page saw since it (by name, so a held Escape
 * that a probe freed shows too) and the held press's state then. A start
 * that finishes sends neither. The readings are kept before the probes are
 * sent, and kept again with them, in the same file.
 */
import { execFile } from 'child_process'
import fs from 'fs'
import path from 'path'
import { localEvidenceScrub, scrubEvidence, scrubValue } from './launch-evidence'

/** The step a press that does not answer is recorded as (the launch probe's step). */
export const STALL_STEP = 'escape unanswered'
/** How long one press may take before the start is read and named. Three presses and their pauses take well under a second when the app answers. */
export const PRESS_ANSWER_MS = 10_000
/** The most any one reading, or keeping them, may take. */
export const READING_LIMIT_MS = 5_000
/** How long the page's animation frames are counted at a stall (SD38). */
export const FRAME_WINDOW_MS = 1_000
/** How far back the page's long tasks are read at a stall (SD38). */
export const LONG_TASK_WINDOW_MS = 10_000
/** After a stalled start's close, how long its press is waited for to settle, and its readings kept again, each (SD38). */
export const SETTLE_LIMIT_MS = 2_000
/** A key the page saw this long before the press's start still counts as its own: the page and this process each read their own Date.now(). */
export const KEY_SLACK_MS = 20
/** The key a stall's probes send (SD38): F24, a named key that no handler of the app and no runner's keyboard uses, kept by its name. */
export const PROBE_KEY = 'F24'
/** Its Windows virtual-key code (VK_F24), which DevTools' Input.dispatchKeyEvent is given with it. */
export const PROBE_KEY_CODE = 135
/** The most a probe's send, and its page read, may take, each (SD38). */
export const PROBE_LIMIT_MS = 2_000
/** How long after a probe's send has answered (or run out its limit) the page is read (SD38): on a healthy start a key reaches the page within milliseconds. */
export const PROBE_SETTLE_MS = 1_000

export interface StallLimits { pressMs: number; readingMs: number }
export const STALL_LIMITS: StallLimits = { pressMs: PRESS_ANSWER_MS, readingMs: READING_LIMIT_MS }

/** A bounded call's outcome, with the time it took. */
export type Reading<T> =
  | { outcome: 'answered'; ms: number; value: T }
  | { outcome: 'threw'; ms: number; error: string }
  | { outcome: 'no answer'; ms: number }

/** A key event as the page (a keydown or keyup listener on the window) saw it. `key`: a named key (`Escape`) by its name, any printable key
 *  as `char`, its text never kept. `at`: when it was seen (epoch ms). `phase`: the listener's, and a bubble-phase one whether a handler
 *  prevented it. */
export interface KeySeen { type: string; key: string; at: number; phase?: 'capture' | 'bubble'; prevented?: boolean }
/** A long task the page's observer saw: its start (epoch ms) and its length. */
export interface LongTask { start: number; ms: number }
/** What installPageWatch keeps in the page, from load. */
export interface PageWatch { installedAt: number; keys: KeySeen[]; longTasks: LongTask[]; longTaskObserver: boolean; visibility: Array<{ state: string; at: number }> }

/** One key probe (SD38, probeKey): PROBE_KEY sent another way than Playwright's press, and whether the page saw it. */
export interface KeyProbe {
  /** When it was sent: the page's keys are read from then, and their `+N ms` count from it. */
  sentAt: string
  /** The send, raced against PROBE_LIMIT_MS: the DevTools one answers once the page has acknowledged both events, main's once it has queued them. */
  sent: Reading<unknown>
  /** The page's state (readPageState: its watch's keys since the send) PROBE_SETTLE_MS later, raced against PROBE_LIMIT_MS. */
  page: Reading<unknown>
  /** The held press then: answered or threw, its time from the press's start, or no answer while still held. Absent outside a stall. */
  press?: Reading<unknown>
}

/** What the main-process functions use of Electron's module (app.evaluate gives it as the first argument). */
export interface MainElectron {
  app: { commandLine: { getSwitchValue(name: string): string } }
  BrowserWindow: {
    getAllWindows(): Array<{
      isVisible(): boolean
      isMinimized(): boolean
      isFocused(): boolean
      getBounds(): { x: number; y: number; width: number; height: number }
      webContents: { isLoading(): boolean; isCrashed(): boolean }
    }>
  }
  webContents: { getAllWebContents(): Array<{ getType(): string }> }
}

/** One of the app's processes: main, or one under it. */
export interface AppProcess {
  pid: number
  ppid: number
  /** `main`, an Electron child by its --type (`renderer`, `gpu-process`, `utility <sub-type>`), any other (a tab's shell) by its program. */
  kind: string
  /** Its state where the platform gives one: on Linux and macOS ps's STAT; on Windows `suspended` when every thread is, else `responding` or `not responding` for a process with a window; null for none. */
  state: string | null
  /** Windows: its threads by state, the most first (`Wait:UserRequest=20 Running=1`). */
  threads?: string
  /** Its command line, scrubbed, its first COMMAND_MAX characters. */
  args: string
}

/** What a start whose press did not answer is read as. */
export interface StallReadings {
  step: string
  /** Which press (`Escape 2 of 3`). */
  press: string
  pressLimitMs: number
  readingLimitMs: number
  /** When the press was sent (SD38): every `+N ms` in the summary, and pressLate's and pressFinally's times, count from it. */
  pressedAt: string
  /** When the press was found not to answer. */
  at: string
  /** Does main answer (Playwright's evaluate in the main process), and what it says of its windows, its web contents and its switch
   *  (readMainState: `{ windows: [{ visible, minimized, focused, bounds, loading, crashed }], contents, disableFeatures }`; windowWords).
   *  Main is no key witness: Playwright's keys never pass its before-input-event (keyWords). */
  main: Reading<unknown>
  /** Does the renderer answer (Playwright's evaluate in the page), and what the page says of itself (readPageState: `{ visibility, hasFocus,
   *  active, dialogs, watch: { keys, longTasks, visibility, ... } }`; pageWords, keyWords, pageWatchWords). */
  renderer: Reading<unknown>
  /** The page's animation frames over FRAME_WINDOW_MS (countFrames: `{ frames, ms }`): none says its frames had stopped (SD38). */
  frames: Reading<unknown>
  /** The same press, raced on beside the readings: answered or threw, with its time from pressedAt, or still no answer then (SD38). */
  pressLate: Reading<unknown>
  /** After the readings, PROBE_KEY through main's webContents.sendInputEvent, the native input path, past DevTools (SD38). */
  nativeKey: KeyProbe
  /** After the native probe, PROBE_KEY through a fresh DevTools session of the page (Input.dispatchKeyEvent), not Playwright's own (SD38). */
  devtoolsKey: KeyProbe
  /** The press's final outcome, after the start was closed (settleStall), its time from pressedAt: a press that never answered rejects at the
   *  close. Absent until then. */
  pressFinally?: Reading<unknown>
  processes: Reading<AppProcess[]>
  /** The last lines of the app's own log, scrubbed; null when it has none. */
  appLog: Reading<string[] | null>
}

/** What a keep is given: the readings, without the key probes the first time (kept as soon as they are taken, before the probes), and with
 *  them after. */
export type KeptReadings = Omit<StallReadings, 'nativeKey' | 'devtoolsKey'> & Partial<Pick<StallReadings, 'nativeKey' | 'devtoolsKey'>>

/** Every call pressOrRead makes, given to it. Only the renderer is given a time (epoch ms): the press's start, or a probe's send, to read the
 *  keys its page saw since; main reads its windows and its switch (readMainState) and takes nothing. */
export interface StallCalls {
  press: () => Promise<unknown>
  main: () => Promise<unknown>
  renderer: (pressedAt: number) => Promise<unknown>
  /** Sends PROBE_KEY, down then up, through main's webContents.sendInputEvent on the page's own window (sendNativeKey). */
  nativeKey: () => Promise<unknown>
  /** Sends PROBE_KEY, down then up, through a fresh DevTools session of the page (sendDevtoolsKey). */
  devtoolsKey: () => Promise<unknown>
  frames: () => Promise<unknown>
  processes: () => Promise<AppProcess[]>
  appLog: () => Promise<string[] | null>
  /** Keeps the readings, in the same file each time: once as soon as they are taken, again with the key probes; answers the file. */
  keep: (readings: KeptReadings) => Promise<string> | string
  /** The step reached (the launch probe's). */
  step?: (name: string) => void
  /** Put through every message a reading or the keep threw, before it is cut and kept (what a call answers is the call's to scrub): an error
   *  carries a path, or a command line, and what is kept goes into a public artifact. None: kept as thrown. */
  scrub?: (text: string) => string
}

/** A start whose press did not answer: the step, a one-line summary of the readings, the readings and the file they are kept in; and the press
 *  itself (`settled`: its outcome when it settles, time from `pressedAt`; it never rejects, and may never settle), for settleStall. */
export class LaunchStallError extends Error {
  readonly step: string
  readonly summary: string
  readonly readings: StallReadings
  readonly file: string | null
  readonly settled: Promise<Reading<unknown>>
  readonly pressedAt: number
  constructor(readings: StallReadings, summary: string, file: string | null, settled: Promise<Reading<unknown>> = new Promise(() => {}), pressedAt = Date.parse(readings.pressedAt)) {
    super(`launch step "${readings.step}" (${readings.press}: no answer in ${readings.pressLimitMs} ms): ${summary}`)
    this.name = 'LaunchStallError'
    this.step = readings.step
    this.summary = summary
    this.readings = readings
    this.file = file
    this.settled = settled
    this.pressedAt = pressedAt
  }
}

/** Colour codes: SGR, which is all Playwright's `colors` writes (ESC, `[`, numbers and `;`, `m`). Built from the character code so the source holds no control character. */
const COLOUR_CODES = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g')

/**
 * The colour codes of an error's text taken out. Playwright colours an error thrown in a test worker: the runner starts every worker with
 * FORCE_COLOR=1 (over whatever the job set), and `colors.dim(log.join('\n'))` wraps EACH line of a call log in a pair of its own, so the line reads
 * `ESC[2m    - performing click action ESC[22m` and never equals `performing click action`. Captured from Playwright 1.66 (the version the lock pins) in a worker:
 * tests/unit/fixtures/playwright-click-errors.ts. Text that is matched, or kept in a reading, goes through this first: it is the one strip
 * of this module's error text (oneLine, isClickTimeout, callLogOf), and the specs' own readings use it too.
 */
export function stripColour(text: string): string {
  return text.replace(COLOUR_CODES, '')
}

/** An error's message on one line, its colour codes out, scrubbed (when a scrub is given) and then cut to its first `max` characters: a cut made
 *  first could leave a part of what the scrub would have taken, or half a colour code. A scrub that throws leaves nothing of the message. */
const oneLine = (err: unknown, max = 300, scrub?: (text: string) => string): string => {
  const text = stripColour(String((err as Error)?.message ?? err)).replace(/\s+/g, ' ').trim()
  if (!scrub) return text.slice(0, max)
  try {
    return scrub(text).slice(0, max)
  } catch {
    return '[scrub failed]'
  }
}

/** `call`, raced against `limitMs`: what it answered, what it threw (its message through `scrub` when given), or that it did not answer in time; its time either way. A late answer is dropped, never unhandled; no timer is left once it settles. */
export async function bounded<T>(call: () => Promise<T> | T, limitMs: number, scrub?: (text: string) => string): Promise<Reading<T>> {
  const t0 = Date.now()
  let timer: ReturnType<typeof setTimeout> | undefined
  const answer = Promise.resolve().then(call).then(
    (value): Reading<T> => ({ outcome: 'answered', ms: Date.now() - t0, value }),
    (err: unknown): Reading<T> => ({ outcome: 'threw', ms: Date.now() - t0, error: oneLine(err, 300, scrub) }),
  )
  const late = new Promise<Reading<T>>((resolve) => { timer = setTimeout(() => resolve({ outcome: 'no answer', ms: Date.now() - t0 }), limitMs) })
  try {
    return await Promise.race([answer, late])
  } finally {
    clearTimeout(timer)
  }
}

/** One reading in the summary's words; an answer's state (windowWords, pageWords), when it has one, in brackets. */
const said = (name: string, r: Reading<unknown>, state = ''): string =>
  r.outcome === 'answered' ? `${name} answered in ${r.ms} ms${state ? ` (${state})` : ''}` : r.outcome === 'threw' ? `${name} threw in ${r.ms} ms (${r.error.slice(0, 120)})` : `${name} no answer in ${r.ms} ms`

/** How many windows windowWords names; the rest are counted. */
const WINDOWS_NAMED = 4

/** What main says of its windows (`{ windows: [{ visible, minimized, focused }] }`) in words: `1 window: visible, not focused`; '' for an answer of another shape.
 *  A key press is answered through the window's browser side, once the page has acknowledged the event; a window that is hidden or minimized is
 *  one place it could be held while main and the renderer both still answer. A window not focused is no candidate on its own: Playwright
 *  emulates the page's focus, and on a runner a window not focused may be the state of every healthy start (no baseline is recorded). That
 *  any state is the cause is not known; the reading only says which state the window was in. */
export function windowWords(value: unknown): string {
  const windows = (value as { windows?: unknown } | null | undefined)?.windows
  if (!Array.isArray(windows)) return ''
  if (windows.length === 0) return 'no window'
  const one = (w: unknown): string => {
    if (typeof w !== 'object' || w === null) return '?'
    const s = w as { visible?: unknown; minimized?: unknown; focused?: unknown; bounds?: unknown; loading?: unknown; crashed?: unknown }
    return [
      s.visible === true ? 'visible' : 'hidden', s.minimized === true ? 'minimized' : null, s.focused === true ? 'focused' : 'not focused',
      boundsWords(s.bounds), s.loading === true ? 'loading' : null, s.crashed === true ? 'crashed' : null,
    ].filter(Boolean).join(', ')
  }
  const named = windows.slice(0, WINDOWS_NAMED).map(one).join(' | ')
  const more = windows.length > WINDOWS_NAMED ? ` | ${windows.length - WINDOWS_NAMED} more` : ''
  return `${windows.length} window${windows.length === 1 ? '' : 's'}: ${named}${more}`
}

/** A window's bounds in words (`at -10000,-10000 1280x800`); null for anything else. */
function boundsWords(b: unknown): string | null {
  const r = b as { x?: unknown; y?: unknown; width?: unknown; height?: unknown } | null | undefined
  if (!r || typeof r.x !== 'number' || typeof r.y !== 'number' || typeof r.width !== 'number' || typeof r.height !== 'number') return null
  return `at ${r.x},${r.y} ${r.width}x${r.height}`
}

/** What the page says of itself (readPageState: document.visibilityState, document.hasFocus(), the dialogs open) in words: `page visible,
 *  hasFocus true`; '' for an answer of another shape. A page that is not `visible` (hidden, or occluded) can name a candidate. hasFocus is said as
 *  read (SD38): Playwright turns focus emulation on for the pages it drives (Emulation.setFocusEmulationEnabled), so `true` says little and
 *  `false` would say the emulation was off. A `focused` field is not hasFocus and is not worded. */
export function pageWords(value: unknown): string {
  const page = value as { visibility?: unknown; hasFocus?: unknown; dialogs?: unknown } | null | undefined
  if (typeof page?.visibility !== 'string') return ''
  const parts = [`page ${page.visibility}`]
  if (typeof page.hasFocus === 'boolean') parts.push(`hasFocus ${page.hasFocus}`)
  if (typeof page.dialogs === 'number' && page.dialogs > 0) parts.push(`${page.dialogs} dialog${page.dialogs === 1 ? '' : 's'} open`)
  return parts.join(', ')
}

/** The keys the page's watch saw, as `keydown +3 ms, keyup +5 ms` from `pressedAt` (each led by its name, `F24 keydown +3 ms`, when `named`):
 *  its capture-phase events, each followed by `(did not bubble)` when the window's bubble-phase listener never saw it after (stopped, or held
 *  in a handler) or `(prevented)` when a handler prevented it. null for no list. */
function keysSaid(keys: unknown, pressedAt: number, named = false): string | null {
  if (!Array.isArray(keys)) return null
  const seen = keys.filter((k): k is KeySeen => typeof k === 'object' && k !== null && typeof (k as KeySeen).type === 'string' && typeof (k as KeySeen).at === 'number')
  const captured = seen.filter((k) => k.phase === 'capture')
  if (captured.length === 0) return 'none'
  return captured.map((k) => {
    const bubbled = seen.find((b) => b.phase === 'bubble' && b.type === k.type && b.key === k.key && b.at >= k.at)
    const after = !bubbled ? ' (did not bubble)' : bubbled.prevented === true ? ' (prevented)' : ''
    return `${named ? `${k.key} ` : ''}${k.type} +${k.at - pressedAt} ms${after}`
  }).join(', ')
}

/** Where the key stopped, in words (SD38): `keys: page none`, or the page's keys as keysSaid says them. `no watch` when the answer has no
 *  watch (not installed, or the page reloaded since); '' for an answer of another shape. Main is no witness: Electron's before-input-event
 *  never fires for Playwright's keys (it sends them through DevTools, past it; 0 of 479 healthy starts of the SD38 stress run saw one), so
 *  only the page can say whether the key arrived. */
export function keyWords(page: unknown, pressedAt: number): string {
  const p = page as { watch?: unknown } | null | undefined
  if (!p || typeof p !== 'object' || !('watch' in p)) return ''
  const w = p.watch as { keys?: unknown } | null | undefined
  return `keys: page ${w && typeof w === 'object' ? (keysSaid(w.keys, pressedAt) ?? 'no watch') : 'no watch'}`
}

/** What the page was doing (SD38): its long tasks over the last LONG_TASK_WINDOW_MS (`long tasks: none in the last 10000 ms`, `long tasks: 2 in
 *  the last 10000 ms, longest 812 ms`, or `not observable` where the browser had no observer) and its visibility changes since load, when there
 *  were any. '' for an answer with no watch. */
export function pageWatchWords(value: unknown): string {
  const w = (value as { watch?: unknown } | null | undefined)?.watch as { longTasks?: unknown; longTaskObserver?: unknown; visibility?: unknown } | null | undefined
  if (!w || typeof w !== 'object') return ''
  const tasks = Array.isArray(w.longTasks) ? w.longTasks.filter((t): t is LongTask => typeof (t as LongTask)?.ms === 'number') : []
  let words = w.longTaskObserver !== true ? 'long tasks: not observable'
    : tasks.length === 0 ? `long tasks: none in the last ${LONG_TASK_WINDOW_MS} ms`
      : `long tasks: ${tasks.length} in the last ${LONG_TASK_WINDOW_MS} ms, longest ${Math.max(...tasks.map((t) => t.ms))} ms`
  const changes = Array.isArray(w.visibility) ? w.visibility : []
  if (changes.length > 0) {
    const last = changes[changes.length - 1] as { state?: unknown } | null
    words += `, visibility changed ${changes.length} time${changes.length === 1 ? '' : 's'} since load, last ${String(last?.state)}`
  }
  return words
}

/** The page's frames in words: `frames: 0 in 1000 ms`. */
function framesSaid(r: Reading<unknown>): string {
  const v = r.outcome === 'answered' ? r.value as { frames?: unknown; ms?: unknown } | null : null
  if (v && typeof v.frames === 'number' && typeof v.ms === 'number') return `frames: ${v.frames} in ${v.ms} ms`
  return said('frames', r)
}

/** The press's late outcome in words, its time from the press's start: `press: answered at 12000 ms`, `press: still unanswered at 15000 ms`
 *  (led by `lead`: a probe says `press answered at ...`). */
function pressSaid(r: Reading<unknown>, lead = 'press: '): string {
  return r.outcome === 'answered' ? `${lead}answered at ${r.ms} ms` : r.outcome === 'threw' ? `${lead}threw at ${r.ms} ms (${r.error.slice(0, 120)})` : `${lead}still unanswered at ${r.ms} ms`
}

/** A key probe in words (SD38): `native key: sent in 2 ms, page F24 keydown +4 ms, F24 keyup +5 ms, press still unanswered at 16000 ms`. The
 *  page's keys are those its window's capture listener saw since the send, each by its name: the probe's own, and the held press's own if
 *  the probe freed it. `page none`: the page never saw the key; `send no answer`: it was never acknowledged (DevTools) or queued (main).
 *  '' for no probe. */
export function probeWords(name: string, p: KeyProbe | undefined): string {
  if (!p || typeof p !== 'object' || !p.sent || !p.page) return ''
  const sentAt = Date.parse(p.sentAt)
  const sent = p.sent.outcome === 'answered' ? `sent in ${p.sent.ms} ms`
    : p.sent.outcome === 'threw' ? `send threw in ${p.sent.ms} ms (${p.sent.error.slice(0, 120)})` : `send no answer in ${p.sent.ms} ms`
  let page: string
  if (p.page.outcome === 'answered') {
    const w = (p.page.value as { watch?: unknown } | null | undefined)?.watch as { keys?: unknown } | null | undefined
    page = `page ${w && typeof w === 'object' ? (keysSaid(w.keys, sentAt, true) ?? 'no watch') : 'no watch'}`
  } else page = p.page.outcome === 'threw' ? `page threw in ${p.page.ms} ms (${p.page.error.slice(0, 120)})` : `page no answer in ${p.page.ms} ms`
  return `${name}: ${[sent, page, ...(p.press ? [pressSaid(p.press, 'press ')] : [])].join(', ')}`
}

/** How many processes the summary names; the rest are counted. */
const SUMMARY_PROCESSES = 12

/** The readings on one line: whether main and the renderer answered, with the state of main's windows and of the page; where the key stopped,
 *  what the page was doing, its frames, when the press answered and what each key probe found (SD38); the app's processes by kind and state,
 *  how much of its log was read. No log text, and no key's text. */
export function stallSummary(r: StallReadings): string {
  const main = r.main.outcome === 'answered' ? r.main.value : undefined
  const page = r.renderer.outcome === 'answered' ? r.renderer.value : undefined
  const pressedAt = Date.parse(r.pressedAt)
  const parts = [
    said('main', r.main, main !== undefined ? windowWords(main) : ''),
    said('renderer', r.renderer, page !== undefined ? pageWords(page) : ''),
    keyWords(page, pressedAt),
    pageWatchWords(page),
    framesSaid(r.frames),
    pressSaid(r.pressLate),
    probeWords('native key', r.nativeKey),
    probeWords('devtools key', r.devtoolsKey),
  ].filter((p) => p !== '')
  if (r.processes.outcome === 'answered') {
    const list = r.processes.value
    const named = list.slice(0, SUMMARY_PROCESSES).map((p) => (p.state ? `${p.kind} ${p.state}` : p.kind))
    const more = list.length > SUMMARY_PROCESSES ? `, ${list.length - SUMMARY_PROCESSES} more` : ''
    parts.push(`${list.length} process${list.length === 1 ? '' : 'es'}${named.length > 0 ? `: ${named.join(', ')}` : ''}${more}`)
  } else parts.push(said('process list', r.processes))
  if (r.appLog.outcome === 'answered') parts.push(r.appLog.value === null ? 'no app log' : `app log ${r.appLog.value.length} line${r.appLog.value.length === 1 ? '' : 's'} read`)
  else parts.push(said('app log', r.appLog))
  return parts.join('; ').replace(/[\r\n]+/g, ' ')
}

/** The press, started once, as a promise of its outcome that never rejects: answered or threw (its message scrubbed), its time from `pressedAt`. */
function pressOutcome(press: () => Promise<unknown>, pressedAt: number, scrub?: (text: string) => string): Promise<Reading<unknown>> {
  return Promise.resolve().then(press).then(
    (value): Reading<unknown> => ({ outcome: 'answered', ms: Date.now() - pressedAt, value }),
    (err: unknown): Reading<unknown> => ({ outcome: 'threw', ms: Date.now() - pressedAt, error: oneLine(err, 300, scrub) }),
  )
}

/**
 * One key probe (SD38): `send`, raced against PROBE_LIMIT_MS; PROBE_SETTLE_MS
 * after it answered (or ran out its limit) the page's state from `read`, given
 * the send's time so that it says the keys seen since, raced against
 * PROBE_LIMIT_MS too; and, when `press` is given, the held press's state then.
 * What a call throws is kept through `scrub`. Never throws: diagnostics only.
 */
export async function probeKey(send: () => Promise<unknown> | unknown, read: (since: number) => Promise<unknown>, scrub?: (text: string) => string, press?: () => Reading<unknown>): Promise<KeyProbe> {
  const sentAt = Date.now()
  const sent = await bounded(() => send(), PROBE_LIMIT_MS, scrub)
  await new Promise<void>((resolve) => { setTimeout(resolve, PROBE_SETTLE_MS) })
  const page = await bounded(() => read(sentAt), PROBE_LIMIT_MS, scrub)
  return { sentAt: new Date(sentAt).toISOString(), sent, page, ...(press ? { press: press() } : {}) }
}

/**
 * One press, raced against `limits.pressMs`. Answered or thrown: nothing more
 * (as before), and its outcome is given back (its time, for a healthy start's
 * baseline). Not answered: the step is named, the readings are taken side by
 * side, each bounded by `limits.readingMs`, the same press raced on beside
 * them (pressLate), and kept at once; then the two key probes, one at a time
 * (probeKey: main's native path, then a fresh DevTools session), each with
 * the held press's state after it; all are kept again, in the same file, and
 * LaunchStallError is thrown.
 */
export async function pressOrRead(calls: StallCalls, press: string, limits: StallLimits = STALL_LIMITS): Promise<Reading<unknown>> {
  const pressedAt = Date.now()
  let final: Reading<unknown> | undefined
  const settled = pressOutcome(calls.press, pressedAt, calls.scrub).then((r) => { final = r; return r })
  const pressed = await bounded(() => settled, limits.pressMs)
  if (pressed.outcome === 'answered') return pressed.value
  const at = new Date().toISOString()
  calls.step?.(STALL_STEP)
  const [main, renderer, frames, late, processes, appLog] = await Promise.all([
    bounded(() => calls.main(), limits.readingMs, calls.scrub),
    bounded(() => calls.renderer(pressedAt), limits.readingMs, calls.scrub),
    bounded(calls.frames, limits.readingMs, calls.scrub),
    bounded(() => settled, limits.readingMs),
    bounded(calls.processes, limits.readingMs, calls.scrub),
    bounded(calls.appLog, limits.readingMs, calls.scrub),
  ])
  const pressLate: Reading<unknown> = late.outcome === 'answered' ? late.value : { outcome: 'no answer', ms: Date.now() - pressedAt }
  const head = { step: STALL_STEP, press, pressLimitMs: limits.pressMs, readingLimitMs: limits.readingMs, pressedAt: new Date(pressedAt).toISOString(), at }
  // Kept at once, before the probes: they take up to 10 s more (two probes, each a send and a page read of PROBE_LIMIT_MS with PROBE_SETTLE_MS
  // between), and a start in a hook under Playwright's 30 s default can run out before them; the worker restarted after it keeps nothing unwritten.
  const first = await bounded(() => calls.keep({ ...head, main, renderer, frames, pressLate, processes, appLog }), limits.readingMs, calls.scrub)
  // The probes come after the readings, so the readings see the stall as it was, and one at a time, so each page read holds its own key.
  // Whether the page saw each splits the path the held key stopped on; the press's state after each says whether a probe freed it.
  const pressNow = (): Reading<unknown> => final ?? { outcome: 'no answer', ms: Date.now() - pressedAt }
  const nativeKey = await probeKey(calls.nativeKey, calls.renderer, calls.scrub, pressNow)
  const devtoolsKey = await probeKey(calls.devtoolsKey, calls.renderer, calls.scrub, pressNow)
  const readings: StallReadings = { ...head, main, renderer, frames, pressLate, nativeKey, devtoolsKey, processes, appLog }
  // Kept again, with the probes, in the same file (settleStall keeps it once more after the close).
  const kept = await bounded(() => calls.keep(readings), limits.readingMs, calls.scrub)
  const why = (r: Reading<unknown>): string => (r.outcome === 'threw' ? r.error.slice(0, 120) : `no answer in ${r.ms} ms`)
  const file = kept.outcome === 'answered' ? kept.value : first.outcome === 'answered' ? first.value : null
  const where = kept.outcome === 'answered' ? `readings in ${kept.value}`
    : first.outcome === 'answered' ? `readings in ${first.value}, key probes not kept (${why(kept)})` : `readings not kept (${why(kept)})`
  throw new LaunchStallError(readings, `${stallSummary(readings)}; ${where}`, file, settled, pressedAt)
}

/**
 * After a stalled start was closed (SD38): waits up to `limitMs` for its press
 * to settle (a press that never answered rejects at the close), sets
 * `pressFinally` (its outcome, its time from the press's start; `no answer`
 * at the limit), and keeps the readings again, bounded by `limitMs` too.
 * Never throws: diagnostics only.
 */
export async function settleStall(err: LaunchStallError, keep: StallCalls['keep'], limitMs: number, scrub?: (text: string) => string): Promise<StallReadings> {
  const fin = await bounded(() => err.settled, limitMs)
  err.readings.pressFinally = fin.outcome === 'answered' ? fin.value : { outcome: 'no answer', ms: Date.now() - err.pressedAt }
  await bounded(() => keep(err.readings), limitMs, scrub)
  return err.readings
}

/* ---- One bounded click for a relaunched app (2.1.3-beta.39, lane SNAP39) ----
 *
 * A mouse click Playwright cannot finish is the same input class as the Escape stall above. In CI run 49615652130
 * (tests/e2e/crash-keepers.spec.ts:628, the Don't open click after the spec's own relaunch) the element was visible, enabled and stable, the
 * call log said `performing click action`, and nothing came for 30 s: Input.dispatchMouseEvent was never acknowledged. Earlier sightings, 4 and
 * 5 of the b37 record (CI runs 49179581682 and 49182963557, tests/e2e/remote-app-machine.spec.ts) and runs 49266003946, 49286116892 and
 * 49468174757, found the renderer answering evaluate in about 15 ms with its frames running while the DevTools input probe got no answer.
 * The spec's own relaunch (`launchAt`) has no launch-stall guard, so none of them left readings.
 *
 * clickOrRead tries the click with CLICK_LIMIT_MS. A click that answers is as before (its effect is asserted, as the caller always did). A
 * click whose own call log stops at `performing click action` (the input was sent and never acknowledged), or that does not even answer
 * Playwright's own timeout, is the stall: it is read once (the renderer's round trip, document.hasFocus, the visible dialogs' text, the
 * frames), logged as ONE line naming the sightings, and then made through the DOM (el.click() in the page, after the checks Playwright's click
 * makes before it sends input: visible, enabled, the element at its own centre). Whatever way the click was made, the caller's `effect` is
 * asserted after it: a DOM click that does nothing fails the test, with the label. A click that fails for any other reason (a strict-mode
 * violation, a closed page) is thrown as it was.
 *
 * A click that timed out BEFORE the input was sent (its call log ends at `waiting for element to be visible, enabled and stable`, or at an
 * overlay's `intercepts pointer events` and `retrying click action`) is not the stall: Playwright was still waiting for the element, as it
 * would have with no limit at all, and the limit would otherwise turn a slow start of the relaunched app into a DOM click that skips the
 * wait. After the first such try ONE line says what the window shows meanwhile (waitWords), since a test's own limit may end before
 * CLICK_ACTIONABLE_MS and its error says only which locator was waited for. It is tried again (each try re-checks the element from the start)
 * until CLICK_ACTIONABLE_MS has passed since the first try, then the last try's own timeout error is thrown as it came. A click that was delivered and then waited on a navigation is thrown at once, never
 * clicked again.
 *
 * The call log is read from the error's message after its colour codes are taken out (stripColour): in a test worker Playwright colours every
 * line of it, and a line read with its codes would never be `performing click action`, so the stall would be taken for a click still waiting and
 * retried until CLICK_ACTIONABLE_MS with no reading (round 2 of the lane found this; the first round's unit tests had plain-text errors). The unit
 * tests now use errors captured from Playwright in a worker (tests/unit/fixtures/playwright-click-errors.ts).
 *
 * What the DevTools input path does is not changed or explained here: the stall itself stays an open upstream behaviour. This only stops it
 * from deciding a test, and leaves the reading each time. */

/** How long a click in a relaunched app may take before the page is read and the click is made through the DOM. */
export const CLICK_LIMIT_MS = 10_000
/** How long a click may wait, over all its tries, to be allowed to click (the element visible, enabled, stable and not covered) before its own
 *  timeout is thrown as it came. Not an input stall: no click had been sent. More than the longest wait a spec gives an element to show. */
export const CLICK_ACTIONABLE_MS = 60_000
/** The call log's line of a click whose input was sent: a stall here is the input stall. */
const CLICK_SENT = 'performing click action'
/** One line of Playwright's own source that clickOrRead's reading depends on: what it says, and the pattern that finds it in the source text. */
export interface PlaywrightWording {
  readonly what: string
  readonly pattern: RegExp
}

/**
 * The three lines of Playwright's own source that this check looks for, as Playwright's SOURCE writes them (playwright-core/lib, the names in
 * it minified, the text as it is), and no others. A bump of Playwright is judged on these lines and never on its version number: the unit
 * suite looks each one up in the installed playwright-core (tests/unit/e2e-snap-steady.test.ts), so a release that leaves them as they are
 * changes nothing here, and one that rewords one of them fails that test, naming it. Found in 1.63.0 and 1.66.0 (the lock's, which CI installs).
 *   1. `performing <action> action`, logged when the input is sent: where a stalled click's call log stops (CLICK_SENT).
 *   2. `waiting for scheduled navigations to finish`, logged right after `<action> action done`: a click that was delivered (never clicked twice).
 *   3. An error's message is `Call log:`, a newline and the call log's lines joined by newlines and dimmed (colors.dim(log.join("\n"))): the
 *      coloured message callLogOf strips and reads.
 * NOT checked: the `- ` bullet Playwright puts in front of every call-log line (compressCallLog), which callLogOf strips before it compares a
 * line with CLICK_SENT. If a release changed it, an input stall would no longer end at a line equal to CLICK_SENT, clickOrRead would take it
 * for a click still waiting, and this check and the cases built on the captured errors would stay green. That change is caught only when the
 * errors in tests/unit/fixtures/playwright-click-errors.ts are captured again from the new version.
 */
export const PLAYWRIGHT_WORDING: readonly PlaywrightWording[] = [
  { what: 'the click logs `performing <action> action` when it sends its input', pattern: /`\s*performing \$\{[^}]+\} action`/ },
  { what: 'the click logs `waiting for scheduled navigations to finish` right after `<action> action done`', pattern: /\$\{[^}]+\} action done`\);\s*\w+\.log\("\s*waiting for scheduled navigations to finish"\)/ },
  { what: 'an error\'s message is `Call log:` and a newline, then the dimmed, newline-joined call log', pattern: /Call log:\r?\n\$\{\w+\.dim\(\w+\.join\("\\n"\)\)\}/ },
]

/** The lines of PLAYWRIGHT_WORDING that `source` (Playwright's source text) does not say, as they read: none when it says them all. */
export function playwrightWordingMissing(source: string): string[] {
  return PLAYWRIGHT_WORDING.filter((w) => !w.pattern.test(source)).map((w) => w.what)
}

/** What a click stall's line says it is the same as. */
export const CLICK_SIGHTINGS = 'the same input class as the escape-stall sightings (CONTEXT.d/2026-12-13-b38-escape-stall.md: CI runs 49179581682 and 49182963557, then 49266003946, 49286116892, 49468174757 and 49615652130)'

/** What clickOrRead uses of a Playwright Locator. */
export interface ClickTarget {
  click(options: { timeout: number }): Promise<unknown>
  evaluate(fn: (el: HTMLElement) => unknown, arg?: undefined, options?: { timeout: number }): Promise<unknown>
  /** How many elements the locator finds now (a click that still waits). */
  count(): Promise<number>
  page(): { evaluate(fn: (arg: number) => unknown, arg?: number): Promise<unknown> }
}

/** What a click that did not finish is read as. */
export interface ClickReadings {
  label: string
  limitMs: number
  at: string
  /** Where the click stopped: the last line of Playwright's call log (`performing click action`: the input was sent and never acknowledged), or `no answer`. */
  stoppedAt: string
  /** The renderer's round trip, and what the page says of itself (readClickPage: `{ visibility, hasFocus, dialogs }`). */
  renderer: Reading<unknown>
  /** The page's animation frames over FRAME_WINDOW_MS (countFrames). */
  frames: Reading<unknown>
}

export type ClickOutcome = { via: 'click'; ms: number } | { via: 'dom click'; ms: number; readings: ClickReadings }

export interface ClickOptions {
  /** Where the one line goes (the test log). Default console.log. */
  log?: (line: string) => void
  /** Put through the line and every error thrown, as what is kept goes into a public artifact. None: as is. */
  scrub?: (text: string) => string
  limitMs?: number
  /** How long a click may wait to be allowed to click before its timeout is thrown (default CLICK_ACTIONABLE_MS). */
  actionableMs?: number
}

/** How many dialogs the line names, and how much of each. */
const CLICK_DIALOGS_NAMED = 2
const CLICK_DIALOG_WORDS = 120

/** What the page says of itself (readClickPage) in words: `page visible, hasFocus true, dialog "Resume sessions"`; '' for an answer of another shape. */
function clickPageWords(value: unknown): string {
  const words = pageWords(value)
  const dialogs = (value as { dialogs?: unknown } | null | undefined)?.dialogs
  if (!words || !Array.isArray(dialogs)) return words
  const texts = dialogs.filter((d): d is string => typeof d === 'string')
  return `${words}, ${texts.length === 0 ? 'no dialog open' : texts.slice(0, CLICK_DIALOGS_NAMED).map((d) => `dialog "${d.slice(0, CLICK_DIALOG_WORDS)}"`).join(' | ')}`
}

/** The click stall's readings on one line: which click and where it stopped, the renderer's round trip with its page state and dialog text, the
 *  frames, the sightings it is the same as, and what is done next. A fill's (fillOrRead) is the same line in its own words. */
export function clickWords(r: ClickReadings, input: 'click' | 'fill' = 'click'): string {
  const page = r.renderer.outcome === 'answered' ? clickPageWords(r.renderer.value) : ''
  return [
    `[${input}-stall] ${r.label}: the ${input} did not answer in ${r.limitMs} ms (stopped at: ${r.stoppedAt})`,
    said('renderer', r.renderer, page),
    framesSaid(r.frames),
    CLICK_SIGHTINGS,
    input === 'click' ? 'clicking through the DOM' : 'setting the value through the DOM',
  ].join('; ').replace(/[\r\n]+/g, ' ')
}

/** What the window shows while a click or a fill still waits for its element. */
export interface WaitReadings {
  label: string
  limitMs: number
  stoppedAt: string
  /** How many elements the locator finds. */
  found: Reading<unknown>
  /** What the page says of itself (readWaitingPage). */
  renderer: Reading<unknown>
}

/** What the page says of itself while an input waits (readWaitingPage) in words; '' for an answer of another shape. */
function waitPageWords(value: unknown): string {
  const words = clickPageWords(value)
  const page = value as { ready?: unknown; loadedMs?: unknown; screen?: unknown } | null | undefined
  if (!words || typeof page?.ready !== 'string' || typeof page.loadedMs !== 'number' || typeof page.screen !== 'string') return words
  return `${words}, ${page.ready}, loaded ${Math.round(page.loadedMs)} ms ago, shows ${page.screen}`
}

/** The one line of a click or a fill that still waits for its element after its first try: nothing was sent, and it is tried again. */
export function waitWords(r: WaitReadings, input: 'click' | 'fill' = 'click'): string {
  const found = r.found.outcome === 'answered' ? `the locator finds ${String(r.found.value)}` : said('the locator', r.found)
  return [
    `[${input}-wait] ${r.label}: still waiting for its element after ${r.limitMs} ms (stopped at: ${r.stoppedAt})`,
    found,
    said('renderer', r.renderer, r.renderer.outcome === 'answered' ? waitPageWords(r.renderer.value) : ''),
    'tried again',
  ].join('; ').replace(/[\r\n]+/g, ' ')
}

/** Reads what the window shows while an input waits, READING_LIMIT_MS at most. */
async function waitReadings(target: Pick<ClickTarget, 'page' | 'count'>, label: string, limitMs: number, stoppedAt: string, scrub?: (text: string) => string): Promise<WaitReadings> {
  const [found, renderer] = await Promise.all([
    bounded(() => target.count(), READING_LIMIT_MS, scrub),
    bounded(() => target.page().evaluate(readWaitingPage), READING_LIMIT_MS, scrub),
  ])
  return { label, limitMs, stoppedAt, found, renderer }
}

/** Playwright's click timeout (its TimeoutError), as the fake locators of the unit test throw it too. */
function isClickTimeout(err: unknown): boolean {
  const e = err as { name?: unknown; message?: unknown } | null | undefined
  return e?.name === 'TimeoutError' || /Timeout \d+ms exceeded/.test(stripColour(String(e?.message ?? '')))
}

/** The lines of a timeout's call log, colour codes out, each without its dash and its indent; none when the error has no call log. The message of
 *  an error thrown in a test worker is coloured (stripColour): read as it comes, no line would ever equal `performing click action`. */
function callLogOf(err: unknown): string[] {
  const lines = stripColour(String((err as { message?: unknown } | null | undefined)?.message ?? err)).split(/\r?\n/).map((l) => l.replace(/^\s*-\s*/, '').trim()).filter(Boolean)
  const at = lines.indexOf('Call log:')
  return at >= 0 ? lines.slice(at + 1) : []
}

/** What one try of the click came to. `delivered`: the call log shows the input went through (a navigation is waited on after `performing click action`). */
type ClickTry = { kind: 'answered' } | { kind: 'no answer' } | { kind: 'timeout'; error: unknown; stoppedAt: string; delivered: boolean }

/** One click or fill with `limitMs`, and whether it answered, ran out its own timeout (and where its call log stopped), or did not even do that
 *  in time (limit plus the readings' limit). An error that is not a timeout is thrown as it is. */
async function tryInput(act: () => Promise<unknown>, limitMs: number): Promise<ClickTry> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const pending = Promise.resolve().then(act)
  // A click that settles after the race is lost is never an unhandled rejection.
  pending.catch(() => {})
  const late = new Promise<'no answer'>((resolve) => { timer = setTimeout(() => resolve('no answer'), limitMs + READING_LIMIT_MS) })
  try {
    return (await Promise.race([pending.then(() => 'answered' as const), late])) === 'answered' ? { kind: 'answered' } : { kind: 'no answer' }
  } catch (err) {
    if (!isClickTimeout(err)) throw err
    const log = callLogOf(err)
    const sent = log.lastIndexOf(CLICK_SENT)
    return { kind: 'timeout', error: err, stoppedAt: log[log.length - 1]?.slice(0, 80) ?? 'no call log', delivered: sent >= 0 && log.slice(sent + 1).some((l) => /navigation/i.test(l)) }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * One click in a relaunched app, bounded, read when it stalls and made through the DOM, its effect asserted either way (see the section's
 * comment). `effect` must fail unless the click did what it is for (the dialog gone, the tab selected): it is awaited after a click that
 * answered too, and its error is that click's own. Returns how the click was made.
 */
export async function clickOrRead(target: ClickTarget, label: string, effect: () => Promise<unknown> | unknown, opts: ClickOptions = {}): Promise<ClickOutcome> {
  const limitMs = opts.limitMs ?? CLICK_LIMIT_MS
  const scrub = opts.scrub
  const clean = (text: string): string => {
    if (!scrub) return text
    try { return scrub(text) } catch { return '[scrub failed]' }
  }
  const actionableMs = opts.actionableMs ?? CLICK_ACTIONABLE_MS
  const t0 = Date.now()
  let stoppedAt = ''
  let waitSaid = false
  for (;;) {
    const tried = await tryInput(() => target.click({ timeout: limitMs }), limitMs)
    if (tried.kind === 'answered') {
      // Outside tryInput's try: an effect that fails with a timeout of its own is never read as the click's.
      await effect()
      return { via: 'click', ms: Date.now() - t0 }
    }
    if (tried.kind === 'no answer') { stoppedAt = 'no answer'; break }
    // The input was sent and never acknowledged (or the error has no call log to say otherwise): the stall.
    if (tried.stoppedAt === CLICK_SENT || tried.stoppedAt === 'no call log') { stoppedAt = tried.stoppedAt; break }
    // Still waiting for the element, or past the click and waiting on a navigation: not the stall. Try again, or give the timeout as it came.
    if (tried.delivered || Date.now() - t0 >= actionableMs) throw tried.error
    if (!waitSaid) {
      waitSaid = true
      ;(opts.log ?? console.log)(clean(waitWords(await waitReadings(target, label, limitMs, tried.stoppedAt, scrub))))
    }
  }
  const readings = await stallReadings(target, label, limitMs, stoppedAt, scrub)
  ;(opts.log ?? console.log)(clean(clickWords(readings)))
  const head = `clickOrRead ${label}: the click did not answer in ${limitMs} ms (stopped at: ${stoppedAt})`
  const dom = await bounded(() => target.evaluate(domClick, undefined, { timeout: READING_LIMIT_MS }), READING_LIMIT_MS + 1_000, scrub)
  if (dom.outcome !== 'answered') {
    throw new Error(clean(`${head} and the DOM click did not run: ${dom.outcome === 'threw' ? dom.error : `no answer in ${dom.ms} ms`}`))
  }
  try {
    await effect()
  } catch (err) {
    throw new Error(clean(`${head}, the DOM click ran, and its effect did not follow: ${oneLine(err, 600)}`))
  }
  return { via: 'dom click', ms: Date.now() - t0, readings }
}

/** What a stalled click or fill reads of the page: the renderer's round trip with what it says of itself, and its frames. */
async function stallReadings(target: Pick<ClickTarget, 'page'>, label: string, limitMs: number, stoppedAt: string, scrub?: (text: string) => string): Promise<ClickReadings> {
  const at = new Date().toISOString()
  const [renderer, frames] = await Promise.all([
    bounded(() => target.page().evaluate(readClickPage), READING_LIMIT_MS, scrub),
    bounded(() => target.page().evaluate(countFrames, FRAME_WINDOW_MS), READING_LIMIT_MS, scrub),
  ])
  return { label, limitMs, at, stoppedAt, renderer, frames }
}

/** The call log's last line of a fill whose text was sent and never answered: Playwright logs nothing between its own check of the field and
 *  the typing, so a fill still waiting for its field says more after this line, and a stalled one does not. */
const FILL_SENT = 'waiting for element to be visible, enabled and editable'

/** What fillOrRead uses of a Playwright Locator. */
export interface FillTarget extends Pick<ClickTarget, 'page' | 'count'> {
  fill(value: string, options: { timeout: number }): Promise<unknown>
  evaluate(fn: (el: HTMLElement, value: string) => unknown, value: string, options?: { timeout: number }): Promise<unknown>
}

/**
 * clickOrRead's way for a field (2.1.3-beta.44): typing goes the input path a click goes, so a window that answers no click answers no fill
 * either. A fill that is not answered is read once and the value set through the DOM, and `effect` must then fail unless it stands. A fill that
 * answers is left as it is, and one still waiting for its field is tried again, after one line of what the window shows, and its timeout thrown
 * as it came. No line holds the value.
 */
export async function fillOrRead(target: FillTarget, value: string, label: string, effect: () => Promise<unknown> | unknown, opts: ClickOptions = {}): Promise<'fill' | 'dom fill'> {
  const limitMs = opts.limitMs ?? CLICK_LIMIT_MS
  const actionableMs = opts.actionableMs ?? CLICK_ACTIONABLE_MS
  const scrub = opts.scrub
  const clean = (text: string): string => {
    if (!scrub) return text
    try { return scrub(text) } catch { return '[scrub failed]' }
  }
  const t0 = Date.now()
  let stoppedAt = ''
  let waitSaid = false
  for (;;) {
    const tried = await tryInput(() => target.fill(value, { timeout: limitMs }), limitMs)
    if (tried.kind === 'answered') return 'fill'
    if (tried.kind === 'no answer') { stoppedAt = 'no answer'; break }
    if (tried.stoppedAt === FILL_SENT || tried.stoppedAt === 'no call log') { stoppedAt = tried.stoppedAt; break }
    if (Date.now() - t0 >= actionableMs) throw tried.error
    if (!waitSaid) {
      waitSaid = true
      ;(opts.log ?? console.log)(clean(waitWords(await waitReadings(target, label, limitMs, tried.stoppedAt, scrub), 'fill')))
    }
  }
  const readings = await stallReadings(target, label, limitMs, stoppedAt, scrub)
  ;(opts.log ?? console.log)(clean(clickWords(readings, 'fill')))
  const head = `fillOrRead ${label}: the fill did not answer in ${limitMs} ms (stopped at: ${stoppedAt})`
  const dom = await bounded(() => target.evaluate(domFill, value, { timeout: READING_LIMIT_MS }), READING_LIMIT_MS + 1_000, scrub)
  if (dom.outcome !== 'answered') {
    throw new Error(clean(`${head} and the DOM fill did not run: ${dom.outcome === 'threw' ? dom.error : `no answer in ${dom.ms} ms`}`))
  }
  try {
    await effect()
  } catch (err) {
    throw new Error(clean(`${head}, the DOM fill ran, and its value did not follow: ${oneLine(err, 600)}`))
  }
  return 'dom fill'
}

/** Where clickKept keeps what a stalled click read, and for which app. */
export interface ClickKeep {
  /** The app's data folder, for the scrub of what is kept (the readings go into a public artifact). */
  dataDir: string | undefined
  /** The repo's folder, for the same scrub. */
  repoRoot: string
  /** The spec's readings (its record()): called once for a click made through the DOM. */
  record(key: string, value: unknown): void
  /** The test's report (test.info().attach), given the readings as JSON. */
  attach(name: string, body: string): Promise<unknown> | unknown
  /** Added to the readings key (crash-keepers' `-${process.platform}`); the attachment's name has none. */
  keySuffix?: string
  /** Where clickOrRead's one line goes (default console.log). */
  log?: (line: string) => void
}

/** clickOrRead for a spec: the line, the errors and what is kept are scrubbed (the data folder, the repo, the account the runner runs as), and
 *  a click made through the DOM leaves its readings as `click-stall-<label>` in the spec's readings and on the test's report, and then FAILS the
 *  test: the window took no input, which a user can do nothing about, and the press through the DOM is not one a user can make (issue #816: the
 *  windows Electron 45 left that way passed these specs, as that press did its work). A click that answers leaves nothing. The specs that
 *  relaunch the app (crash-keepers, hang-record, the app machine check's row E4) click through this one. */
export async function clickKept(target: ClickTarget, label: string, effect: () => Promise<unknown> | unknown, keep: ClickKeep): Promise<void> {
  const scrub = localEvidenceScrub(keep.dataDir, keep.repoRoot)
  const out = await clickOrRead(target, label, effect, { scrub: (text) => scrubEvidence(text, scrub), log: keep.log })
  if (out.via !== 'dom click') return
  const kept = scrubValue(out.readings, scrub)
  keep.record(`click-stall-${label}${keep.keySuffix ?? ''}`, kept)
  // A report that cannot take the readings never hides the failure: they are in the spec's readings too.
  try { await keep.attach(`click-stall-${label}`, JSON.stringify(kept, null, 2)) } catch { /* kept above */ }
  throw new Error(scrubEvidence(`clickKept ${label}: the window took no input (issue #816): the click did not answer in ${out.readings.limitMs} ms (stopped at: ${out.readings.stoppedAt}) and only the press made through the DOM did its work; the readings are in click-stall-${label}`, scrub))
}

/* The watches and readers below run in the page (page.evaluate) or in main (app.evaluate): Playwright sends each as its source text, so each is
 * self-contained, with no name from this module in it. */

/** In the page, at load (SD38): keeps the keys the window sees (keydown and keyup, a capture-phase and a bubble-phase listener), each
 *  visibility change, and each long task (a buffered long-task observer), in `window.__cccStallWatch`. A named key by its name, any printable
 *  key as `char`: a typed character is never kept. Once per page: `already` the second time. */
export function installPageWatch(): string {
  const w = window as unknown as { __cccStallWatch?: PageWatch }
  if (w.__cccStallWatch) return 'already'
  const watch: PageWatch = { installedAt: Date.now(), keys: [], longTasks: [], longTaskObserver: false, visibility: [] }
  w.__cccStallWatch = watch
  const named = (key: unknown): string => (typeof key === 'string' && /^[A-Z][A-Za-z0-9]+$/.test(key) ? key : 'char')
  const keepLast = <T>(list: T[], item: T, max: number): void => {
    list.push(item)
    if (list.length > max) list.splice(0, list.length - max)
  }
  const onKey = (phase: 'capture' | 'bubble') => (e: Event): void => {
    const k = e as KeyboardEvent
    keepLast(watch.keys, phase === 'bubble' ? { type: k.type, key: named(k.key), at: Date.now(), phase, prevented: k.defaultPrevented === true } : { type: k.type, key: named(k.key), at: Date.now(), phase }, 60)
  }
  for (const type of ['keydown', 'keyup']) {
    window.addEventListener(type, onKey('capture'), true)
    window.addEventListener(type, onKey('bubble'), false)
  }
  document.addEventListener('visibilitychange', () => { keepLast(watch.visibility, { state: document.visibilityState, at: Date.now() }, 40) })
  try {
    const observer = new PerformanceObserver((list) => {
      for (const t of list.getEntries()) keepLast(watch.longTasks, { start: Math.round(performance.timeOrigin + t.startTime), ms: Math.round(t.duration) }, 200)
    })
    observer.observe({ type: 'longtask', buffered: true })
    watch.longTaskObserver = true
  } catch {
    watch.longTaskObserver = false
  }
  return 'installed'
}

/** In the page, at a stall (SD38): its visibility, document.hasFocus(), the active element's tag, how many dialogs are open, and from its watch
 *  (null when there is none) the keys seen since `pressedAt` (the press's start, or a probe's send) and the long tasks that ended within the
 *  last `windowMs`. */
export function readPageState(arg: { pressedAt: number; windowMs: number; slackMs: number }): Record<string, unknown> {
  const watch = (window as unknown as { __cccStallWatch?: PageWatch }).__cccStallWatch
  const now = Date.now()
  const active = document.activeElement
  return {
    visibility: document.visibilityState,
    hasFocus: document.hasFocus(),
    active: active ? active.tagName.toLowerCase() : null,
    dialogs: document.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]').length,
    watch: watch
      ? {
          installedAt: watch.installedAt,
          keys: watch.keys.filter((k) => k.at >= arg.pressedAt - arg.slackMs),
          longTaskObserver: watch.longTaskObserver,
          longTasks: watch.longTasks.filter((t) => t.start + t.ms >= now - arg.windowMs),
          visibility: watch.visibility.slice(),
        }
      : null,
  }
}

/** In the page (SD38): how many animation frames come in `windowMs`. None says its frames had stopped (an occluded window's compositor
 *  stops them, for one). Its time is the clock's, not a frame's. */
export function countFrames(windowMs: number): Promise<{ frames: number; ms: number }> {
  return new Promise((resolve) => {
    const t0 = Date.now()
    let frames = 0
    let done = false
    const tick = (): void => {
      if (done) return
      frames++
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    setTimeout(() => {
      done = true
      resolve({ frames, ms: Date.now() - t0 })
    }, windowMs)
  })
}

/** In the page, at a click that did not finish (SNAP39, clickOrRead): its visibility, document.hasFocus(), and the text of each dialog that
 *  is shown (at most three, whitespace joined, each cut): the one that answers what the user would see. */
export function readClickPage(): { visibility: string; hasFocus: boolean; dialogs: string[] } {
  const shown = (e: Element): boolean => {
    const r = e.getBoundingClientRect()
    const s = window.getComputedStyle(e)
    return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden'
  }
  const dialogs = Array.from(document.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]'))
    .filter(shown)
    .slice(0, 3)
    .map((e) => ((e as HTMLElement).innerText ?? e.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 160))
  return { visibility: document.visibilityState, hasFocus: document.hasFocus(), dialogs }
}

/** In the page, while a click or a fill still waits for its element: what readClickPage says, whether the document is complete, how long ago this
 *  page was loaded (a page loaded again counts from its own load), and which of the app's own screens stands: its shell, its loading screen, or
 *  neither. */
export function readWaitingPage(): { visibility: string; hasFocus: boolean; dialogs: string[]; ready: string; loadedMs: number; screen: string } {
  const shown = (e: Element): boolean => {
    const r = e.getBoundingClientRect()
    const s = window.getComputedStyle(e)
    return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden'
  }
  const dialogs = Array.from(document.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]'))
    .filter(shown)
    .slice(0, 3)
    .map((e) => ((e as HTMLElement).innerText ?? e.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 160))
  const has = (id: string): boolean => document.querySelector('[data-testid="' + id + '"]') !== null
  return {
    visibility: document.visibilityState, hasFocus: document.hasFocus(), dialogs, ready: document.readyState, loadedMs: performance.now(),
    screen: has('app-behind') ? 'the app' : has('app-loading') ? 'the loading screen' : 'none of its screens',
  }
}

/** In the page (fillOrRead): a field's value set through the DOM, past the DevTools input path. A field that takes no text throws. */
export function domFill(el: HTMLElement, value: string): string {
  // The element's own setter and an input event: how the app reads typing.
  const field = el as HTMLInputElement
  if (field.disabled || field.readOnly) throw new Error('the field takes no text')
  const proto = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  field.focus()
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(field, value)
  field.dispatchEvent(new Event('input', { bubbles: true }))
  return 'set'
}

/** In the page (SNAP39, clickOrRead): the click made through the DOM, past the DevTools input path. Playwright's own checks come first, made
 *  here, so a DOM click does not cover a real fault: the element is shown (connected, with a size, not display none or hidden), enabled (not
 *  disabled, not aria-disabled), and is the element at its own centre once scrolled in (or holds it). Throws what failed. */
export function domClick(el: HTMLElement): string {
  const first = el.getBoundingClientRect()
  const style = window.getComputedStyle(el)
  if (!el.isConnected || first.width <= 0 || first.height <= 0 || style.display === 'none' || style.visibility === 'hidden') throw new Error('not visible')
  if ((el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true') throw new Error('not enabled')
  el.scrollIntoView({ block: 'center', inline: 'center' })
  const at = el.getBoundingClientRect()
  const top = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2)
  if (!top || !(top === el || el.contains(top))) throw new Error(`covered by ${top ? String(top.tagName).toLowerCase() : 'nothing'} at its centre`)
  el.click()
  return 'clicked'
}

/** In main, at a stall (SD38): each window's visible, minimized, focused, bounds, and whether its page is loading or crashed; every web
 *  contents by its type; and the disable-features switch (whether Playwright's list, and an experiment's feature, reached the process). */
export function readMainState(electron: MainElectron): { windows: unknown[]; contents: string[]; disableFeatures: string } {
  return {
    windows: electron.BrowserWindow.getAllWindows().map((w) => ({
      visible: w.isVisible(), minimized: w.isMinimized(), focused: w.isFocused(), bounds: w.getBounds(), loading: w.webContents.isLoading(), crashed: w.webContents.isCrashed(),
    })),
    contents: electron.webContents.getAllWebContents().map((c) => c.getType()),
    disableFeatures: electron.app.commandLine.getSwitchValue('disable-features'),
  }
}

/** What sendNativeKey uses of a BrowserWindow. */
export interface NativeKeyWindow { webContents: { sendInputEvent(event: { type: 'keyDown' | 'keyUp'; keyCode: string }): void } }

/** In main, at a stall (SD38; Playwright's JSHandle.evaluate on the page's own BrowserWindow): `key` down then up through the window's
 *  webContents.sendInputEvent, Electron's native input path, which no DevTools session carries. Answers once both are queued:
 *  sendInputEvent says nothing of the page, which the probe's page read does. */
export function sendNativeKey(win: NativeKeyWindow, key: string): string {
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: key })
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: key })
  return 'queued'
}

/** One DevTools key event, as sendDevtoolsKey gives it to Input.dispatchKeyEvent. */
export interface DevtoolsKeyEvent { type: 'rawKeyDown' | 'keyUp'; key: string; code: string; windowsVirtualKeyCode: number; nativeVirtualKeyCode: number }

/** Through a DevTools session's send (SD38: a fresh session of the page, not Playwright's own): `key` down then up by Input.dispatchKeyEvent,
 *  the up only once the down is acknowledged, as Playwright's press does. Answers once both are. */
export async function sendDevtoolsKey(send: (method: 'Input.dispatchKeyEvent', params: DevtoolsKeyEvent) => Promise<unknown>, key: string, code: number): Promise<string> {
  for (const type of ['rawKeyDown', 'keyUp'] as const) await send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code })
  return 'acknowledged'
}

/** A command line's program, by its file name ('' for none). */
function programOf(args: string): string {
  const t = args.trimStart()
  const first = t.startsWith('"') ? t.slice(1, t.indexOf('"', 1) > 0 ? t.indexOf('"', 1) : undefined) : t.split(/\s/)[0]
  return path.win32.basename(first)
}

/** What a process is: main by its id, an Electron child by its --type (with a utility's sub-type), any other by its program; `?` for an empty command line. */
export function processKind(args: string, pid: number, mainPid: number): string {
  if (pid === mainPid) return 'main'
  const type = /(?:^|\s)--type=([\w-]+)/.exec(args)?.[1]
  if (type) {
    const sub = /(?:^|\s)--utility-sub-type=([\w.-]+)/.exec(args)?.[1]
    return sub ? `${type} ${sub}` : type
  }
  return programOf(args) || '?'
}

/** The process `rootPid` and every process under it, in the order given; none when it is not there. */
export function processTree<T extends { pid: number; ppid: number }>(rows: T[], rootPid: number): T[] {
  if (!rows.some((r) => r.pid === rootPid)) return []
  const ids = new Set([rootPid])
  for (let grew = true; grew;) {
    grew = false
    for (const r of rows) if (!ids.has(r.pid) && ids.has(r.ppid)) { ids.add(r.pid); grew = true }
  }
  return rows.filter((r) => ids.has(r.pid))
}

/** A process as the platform lists it: ps's STAT on Linux and macOS; on Windows whether its window answers and its threads by state. */
export type ProcessRow = { pid: number; ppid: number; args: string; stat?: string; responding?: boolean | null; threads?: string | null }

/** Windows: suspended when every thread is; else whether its window answers; null for a process with no window. */
function windowsState(responding: boolean | null | undefined, threads: string | null | undefined): string | null {
  const states = (threads ?? '').split(' ').filter(Boolean).map((g) => g.slice(0, g.lastIndexOf('=')))
  if (states.length > 0 && states.every((s) => s === 'Wait:Suspended')) return 'suspended'
  return responding === true ? 'responding' : responding === false ? 'not responding' : null
}

/** Windows: the JSON the process list's script writes (a list, or the object itself for a list of one; nothing for none). */
export function parseWindowsRows(json: string): ProcessRow[] {
  if (json.trim() === '') return []
  const got = JSON.parse(json) as unknown
  return (Array.isArray(got) ? got : [got]).map((p) => {
    const o = p as Record<string, unknown>
    return {
      pid: Number(o.pid), ppid: Number(o.ppid), args: String(o.args ?? ''),
      responding: typeof o.responding === 'boolean' ? o.responding : null,
      threads: typeof o.threads === 'string' && o.threads !== '' ? o.threads : null,
    }
  })
}

/** Linux and macOS: ps's `pid ppid stat args` lines. */
export function parsePosixRows(text: string): ProcessRow[] {
  return text.split('\n').map((l) => /^\s*(\d+)\s+(\d+)\s+(\S+)\s*(.*)$/.exec(l)).filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), stat: m[3], args: m[4].trimEnd() }))
}

/** How much of a command line is kept. */
const COMMAND_MAX = 300

/** The app's processes from the platform's list: main and every process under it, each with its kind and state, its command line scrubbed and cut. */
export function appProcessRows(rows: ProcessRow[], mainPid: number, scrub: (s: string) => string): AppProcess[] {
  return processTree(rows, mainPid).map((r) => ({
    pid: r.pid,
    ppid: r.ppid,
    kind: processKind(r.args, r.pid, mainPid),
    state: r.stat !== undefined ? r.stat : windowsState(r.responding, r.threads),
    ...(r.threads ? { threads: r.threads } : {}),
    args: scrub(r.args).slice(0, COMMAND_MAX),
  }))
}

/** Windows: the process list's script. WMI for each process's parent and command line, the tree under main found there, then each of those
 *  processes' threads by state, and whether its window answers for one that has a window. */
function windowsScript(mainPid: number): string {
  return [
    "$ErrorActionPreference = 'SilentlyContinue'",
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
    '$all = @(Get-CimInstance -ClassName Win32_Process | Select-Object ProcessId, ParentProcessId, CommandLine)',
    `$ids = @{}; $ids[[int]${Math.trunc(mainPid)}] = $true`,
    'do { $grew = $false; foreach ($p in $all) { $i = [int]$p.ProcessId; if (-not $ids.ContainsKey($i) -and $ids.ContainsKey([int]$p.ParentProcessId)) { $ids[$i] = $true; $grew = $true } } } while ($grew)',
    "$rows = @(foreach ($p in $all) { $i = [int]$p.ProcessId; if ($ids.ContainsKey($i)) { $g = Get-Process -Id $i; $threads = $null; $responding = $null; if ($g) { $threads = (@($g.Threads | ForEach-Object { if ([string]$_.ThreadState -eq 'Wait') { 'Wait:' + [string]$_.WaitReason } else { [string]$_.ThreadState } }) | Group-Object | Sort-Object -Property Count -Descending | ForEach-Object { $_.Name + '=' + $_.Count }) -join ' '; if ($g.MainWindowHandle -ne [IntPtr]::Zero) { $responding = [bool]$g.Responding } }; [pscustomobject]@{ pid = $i; ppid = [int]$p.ParentProcessId; args = [string]$p.CommandLine; responding = $responding; threads = $threads } } })",
    'ConvertTo-Json -Compress -Depth 2 -InputObject $rows',
  ].join('; ')
}

/** The app's processes as the platform lists them now (appProcessRows), its list's own child stopped at `limitMs`. */
export function appProcesses(mainPid: number | undefined, limitMs: number, scrub: (s: string) => string): Promise<AppProcess[]> {
  return new Promise((resolve, reject) => {
    if (!mainPid) { reject(new Error('the app has no main process id')); return }
    const done = (parse: (out: string) => ProcessRow[]) => (err: Error | null, stdout: string): void => {
      if (err) { reject(err); return }
      try { resolve(appProcessRows(parse(stdout), mainPid, scrub)) } catch (e) { reject(e) }
    }
    const opts = { encoding: 'utf8' as const, timeout: limitMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }
    if (process.platform === 'win32') {
      const root = process.env.SystemRoot ?? process.env.WINDIR ?? 'C:\\Windows'
      execFile(path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', windowsScript(mainPid)], opts, done(parseWindowsRows))
      return
    }
    execFile('ps', ['-A', '-ww', '-o', 'pid=', '-o', 'ppid=', '-o', 'stat=', '-o', 'args='], opts, done(parsePosixRows))
  })
}

/** The last `max` lines of a log's text, empty ones left out, each scrubbed; when the text was read from a cut, its first line (likely a part of one) is dropped. */
export function logTail(text: string, cut: boolean, max: number, scrub: (s: string) => string): string[] {
  const lines = text.split(/\r?\n/)
  if (cut) lines.shift()
  return lines.filter((l) => l.trim() !== '').slice(-max).map(scrub)
}

/** How much of the app's log is read, from its end, and how many of its lines are kept. */
const LOG_TAIL_BYTES = 32 * 1024
const LOG_TAIL_LINES = 200

/** The tail of the app's own log (logTail), or null when it has none; read without blocking. */
export async function appLogTail(file: string, scrub: (s: string) => string): Promise<string[] | null> {
  let fh: Awaited<ReturnType<typeof fs.promises.open>>
  try {
    fh = await fs.promises.open(file, 'r')
  } catch {
    return null
  }
  try {
    const { size } = await fh.stat()
    const from = Math.max(0, size - LOG_TAIL_BYTES)
    const buf = Buffer.alloc(size - from)
    const { bytesRead } = await fh.read(buf, 0, buf.length, from)
    return logTail(buf.subarray(0, bytesRead).toString('utf8'), from > 0, LOG_TAIL_LINES, scrub)
  } finally {
    await fh.close().catch(() => {})
  }
}
