// The Vision switch governs Vision's browser (2.1.3-beta.39), and since
// 2.1.3-beta.42 (#787) the browser exists only while a vision tool is in use.
//
// beta.39: before, the browser started at every launch whatever the switch said
// and the switch only hid the vision tools; then the browser was wanted while
// the master and Vision are on (conductor-tools-switch.ts visionBrowserWanted,
// read through the checked read of the saved settings).
//
// beta.42: wanted no longer means started. A person who never asks an agent to
// look at a page paid for about a dozen processes and some hundreds of
// megabytes from the first second, and on a Mac got a second Google Chrome the
// system showed in the Dock. Now:
//
//  - the boot (startVisionAtBoot) and a save that turns Vision on
//    (applyVisionSwitch) read the switch and start nothing: the browser reads
//    Idle in Services;
//  - every vision tool is a vision call (beginVisionCall): it starts the
//    browser when it is not there, waits for it within VISION_START_WAIT_SECONDS
//    and says what went wrong when it cannot, and holds the browser while it
//    runs. Two calls at once start one browser; a call that comes while the
//    browser is ending gets a fresh one after the end;
//  - the browser ends VISION_IDLE_MINUTES after the last call, when none runs
//    and no session holding a page is at work. At work is what the session
//    list shows: the window tells main which sessions it draws working
//    (noteVisionSessionsAtWork; the card's own mark, local and remote alike).
//    While a session holding a page is at work the end waits, and the minutes
//    count from the moment it stops (goes idle, waits on the person or ends:
//    the end of the last such session arms the end, noteVisionSessionEnded).
//    The end is not a crash: it re-arms the relaunch breaker, and with the
//    manager stopped the heartbeat has no config to relaunch from. A page a
//    session had open goes with it, and that session's next page command is
//    told so (pageLostWords) instead of acting on a blank page. The PC's sleep
//    is not idle time: the resume event starts the minutes again
//    (noteVisionResume), and so does an idle timer that fires long after its
//    due time, which is how a wake looks when the timer runs before the resume
//    event or none comes (armIdle);
//  - a browser the person started (Start browser in Services) is theirs: the
//    idle end leaves it, and Stop browser, the switch turned off or the quit end
//    it, as before;
//  - Stop browser (noteVisionStoppedByUser) is not undone by the next call: it
//    says the browser was stopped and where Start browser is;
//  - turning Vision off stops the browser the app spawned (stopGlobalVision),
//    and a save that does not change what is wanted does nothing.
//
// One chain, so a start, a stop and the idle end never overlap: a switch turned
// off while a start is still launching waits for it, then stops it. The wait
// for the browser to answer is NOT on the chain, so a stop is never held back by
// a call that is still waiting. Each step reads the switches when it runs, so
// the last save wins.
import { readConductorToolSwitches, visionBrowserWanted, visionBrowserOffReasonOf } from './conductor-tools-switch'
import {
  getGlobalManager, stopGlobalVision, resetVisionRelaunchBreaker, visionBrowserLaunchProblem, rememberPagesLostToIdleEnd, pageLostWords, isGlobalVisionRunning,
  onVisionSessionTeardown,
} from './vision-manager'
import { startVisionBrowser } from './conductor-mcp-server'
import { logError, logInfo } from './debug-logger'
import {
  VISION_IDLE_MINUTES, VISION_START_WAIT_SECONDS, visionUnavailableWords, visionStoppedWords, visionCouldNotStartWords, visionNoAnswerWords,
} from '../shared/agent-tools'
import type { VisionBrowserState } from '../shared/service-health'
import type { BrowserWindow } from 'electron'

type GetWindow = () => BrowserWindow | null

/** The browser ends this long after the last vision call. */
export const VISION_IDLE_MS = VISION_IDLE_MINUTES * 60 * 1000
/** A first call waits this long for the browser it started to answer. */
export const VISION_START_WAIT_MS = VISION_START_WAIT_SECONDS * 1000
/** A call that finds a manager whose browser does not answer (it died, and the
 *  heartbeat is relaunching it) waits this long for it, then goes on to the
 *  command's own error: it does not restart what the relaunch breaker rules. */
const RECONNECT_WAIT_MS = 8000
/** A start that a stop or the quit overtook: how long its call waits for a
 *  Start browser that overtook it to come up before it says it was cancelled. */
const OVERTAKEN_WAIT_MS = 10000
const POLL_MS = 250
/** An idle timer that fires this much after its due time (by the wall clock) was
 *  held up by the PC's sleep: a wake, so the minutes start again instead of ending
 *  the browser, whether or not the system's resume event came first. */
const WAKE_LATE_MS = 60_000

export type VisionReady = { ok: true } | { ok: false; error: string }
export interface VisionCall {
  /** Waits until the browser is there for this command, or says why it cannot be. */
  ready(command: string): Promise<VisionReady>
  /** The call is over (however it ended). */
  end(): void
}

/** What the app last acted on: null until the boot's read (or a first call). */
let acted: boolean | null = null
let chain: Promise<void> = Promise.resolve()
let windowRef: GetWindow | null = null
/** Stop browser was pressed: the next call does not start it again. */
let userStopped = false
/** The browser is the person's (Start browser): the idle end leaves it. */
let heldByUser = false
/** A start (and the wait for the browser to answer) in flight: calls join it. */
let startPromise: Promise<VisionReady> | null = null
/** The idle end is stopping the browser. */
let ending = false
let inFlight = 0
let lastActivity = 0
let idleTimer: ReturnType<typeof setTimeout> | null = null
/** The sessions the window last said it draws working (the session list's own
 *  working mark), as it sent them: a snapshot replaced whole at each send. */
let shownWorking: readonly string[] = []
const listeners = new Set<() => void>()
let lastTold: VisionBrowserState | null = null

/** Runs `step` after every step before it; an error is logged, never thrown,
 *  and never stops the chain. */
function enqueue(step: () => Promise<void>): Promise<void> {
  const next = chain.then(step).catch((err: unknown) => {
    logError(`[vision] The Vision switch's browser step failed: ${(err as Error)?.message ?? String(err)}`)
  })
  chain = next
  return next
}

/** Like enqueue, and hands back what the step answered (`failed` says what a
 *  step that threw answers). */
function enqueueValue<T>(step: () => Promise<T>, failed: (err: unknown) => T): Promise<T> {
  let out: T | undefined
  return enqueue(async () => {
    try { out = await step() } catch (err) {
      logError(`[vision] The Vision switch's browser step failed: ${(err as Error)?.message ?? String(err)}`)
      out = failed(err)
    }
  }).then(() => out as T)
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms) })
const messageOf = (err: unknown): string => (err as Error)?.message ?? String(err)

/** Where the browser is, as Services draws it. */
export function visionBrowserState(): VisionBrowserState {
  if (acted === false) return 'off'
  if (userStopped) return 'stopped'
  if (ending) return 'idle'
  if (startPromise) return 'starting'
  const m = getGlobalManager()
  if (!m) return 'idle'
  if (!m.isConnected()) return 'starting'
  return heldByUser ? 'held' : 'running'
}

/** Told whenever the state Services reads may have changed. */
export function onVisionBrowserChange(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Tells the listeners when the state changed. Never throws: a note of a button or
 *  a call's end is not undone by a failure to draw a row. */
function changed(): void {
  let now: VisionBrowserState
  try { now = visionBrowserState() } catch { return }
  if (now === lastTold) return
  lastTold = now
  for (const listener of [...listeners]) {
    try { listener() } catch { /* a listener never stops a step */ }
  }
}

function clearIdleTimer(): void {
  if (idleTimer) { clearTimeout(idleTimer); idleTimer = null }
}

/** (Re)arms the idle end for VISION_IDLE_MS after the last activity. The timer
 *  keeps its due time: one that fires more than WAKE_LATE_MS after it is a wake
 *  from sleep (the timer's clock ran on through it), never an end. */
function armIdle(): void {
  clearIdleTimer()
  if (heldByUser) return
  const left = Math.max(0, lastActivity + VISION_IDLE_MS - Date.now())
  const dueAt = Date.now() + left
  idleTimer = setTimeout(() => {
    idleTimer = null
    if (Date.now() - dueAt > WAKE_LATE_MS) {
      logInfo('[vision] The idle timer ran late (the PC slept): the browser\'s minutes start again')
      touch()
      armIdle()
      return
    }
    void enqueue(endStep)
  }, left)
  idleTimer.unref?.()
}

/** The sessions that hold a page in the browser now. */
function pageHolders(): string[] {
  try { return getGlobalManager()?.sessionIds() ?? [] } catch { return [] }
}

/** The idle end, on the chain: re-checks that the browser is still unused. */
async function endStep(): Promise<void> {
  if (heldByUser || inFlight > 0) return // a call's end arms the clock again
  const left = lastActivity + VISION_IDLE_MS - Date.now()
  if (left > 0) { armIdle(); return }
  if (!isGlobalVisionRunning()) return
  // A page held by a session the app shows working keeps it: its minutes count from when it stops.
  const holders = pageHolders()
  if (holders.some((id) => shownWorking.includes(id))) { touch(); armIdle(); return }
  logInfo(`[vision] No vision call for ${VISION_IDLE_MINUTES} minutes: the browser is ended`)
  ending = true
  changed()
  try {
    rememberPagesLostToIdleEnd()
    await stopGlobalVision()
    // Not a crash: the heartbeat of the stopped manager is gone, and the breaker
    // stands as new for the next start.
    resetVisionRelaunchBreaker()
  } finally {
    ending = false
    changed()
  }
}

function touch(): void { lastActivity = Date.now() }

/** The window's list of the sessions it draws working, sent when it changes. A
 *  session holding a page that was at work and is not now (idle, waiting on the
 *  person, ended) stopped now: the end counts its minutes from here. */
export function noteVisionSessionsAtWork(ids: readonly string[]): void {
  const before = shownWorking
  shownWorking = [...ids]
  const holders = pageHolders()
  if (before.some((id) => holders.includes(id) && !shownWorking.includes(id))) {
    touch()
    if (idleTimer) armIdle()
  }
}

/** A session's vision state was torn down (its run ended): when it held a page,
 *  the end counts its minutes from here, so the browser ends that long after
 *  the last session holding a page ended. */
export function noteVisionSessionEnded(_sessionId: string, heldPage: boolean): void {
  if (!heldPage) return
  touch()
  if (getGlobalManager() !== null) armIdle()
}

let hearingTeardowns = false
/** teardownVisionSession (vision-manager.ts) tells the switch, which listens from
 *  the boot's read or the first vision call, whichever comes first (that module
 *  cannot import this one). Once: a test's reset leaves it. */
function hearTeardowns(): void {
  if (hearingTeardowns) return
  hearingTeardowns = true
  onVisionSessionTeardown((sessionId, heldPage) => { noteVisionSessionEnded(sessionId, heldPage) })
}

/** The boot's read: reads the switch and starts nothing. */
export function startVisionAtBoot(getWindow: GetWindow): Promise<void> {
  windowRef = getWindow
  hearTeardowns()
  return enqueue(async () => {
    const wanted = visionBrowserWanted(readConductorToolSwitches())
    acted = wanted
    changed()
    logInfo(wanted ? '[vision] Vision is on: the browser starts at the first vision call' : '[vision] Vision is off: the browser is not started')
  })
}

/** After a settings save: stops the browser when what is wanted turned false,
 *  and lets the next call start it when it turned true; otherwise nothing. */
export function applyVisionSwitch(getWindow: GetWindow): Promise<void> {
  windowRef = getWindow
  return enqueue(async () => {
    if (acted === null) return
    const wanted = visionBrowserWanted(readConductorToolSwitches())
    if (wanted === acted) return
    acted = wanted
    userStopped = false
    if (wanted) {
      logInfo('[vision] Vision turned on: the browser starts at the first vision call')
      changed()
      return
    }
    logInfo('[vision] Vision turned off: stopping the browser')
    clearIdleTimer()
    heldByUser = false
    changed()
    await stopGlobalVision()
    changed()
  })
}

/** Stop browser was pressed: say so before it stops, so a call that is waiting
 *  or comes next does not start the browser again. */
export function noteVisionStoppedByUser(): void {
  userStopped = true
  heldByUser = false
  clearIdleTimer()
  changed()
}

/** Start browser was pressed and has started it: it is the person's, so the
 *  idle end leaves it, and the next calls use it. */
export function noteVisionStartedByUser(): void {
  userStopped = false
  heldByUser = true
  clearIdleTimer()
  touch()
  changed()
}

/** The PC woke from sleep: the time it slept is not idle time. */
export function noteVisionResume(): void {
  touch()
  if (idleTimer) armIdle()
}

/** A vision call (a tool the agent called): begun when the handler starts,
 *  ready when the browser is there, ended however the call ends. */
export function beginVisionCall(sessionId: string | null, getWindow?: GetWindow): VisionCall {
  if (getWindow) windowRef = getWindow
  hearTeardowns()
  inFlight++
  touch()
  let over = false
  return {
    async ready(command: string): Promise<VisionReady> {
      const r = await ensureBrowser()
      if (!r.ok) return r
      const gone = pageLostWords(sessionId, command)
      return gone ? { ok: false, error: gone } : { ok: true }
    },
    end(): void {
      if (over) return
      over = true
      inFlight = Math.max(0, inFlight - 1)
      touch()
      if (getGlobalManager() !== null) armIdle()
      changed()
    },
  }
}

function ensureBrowser(): Promise<VisionReady> {
  if (!ending && !startPromise && !userStopped) {
    const m = getGlobalManager()
    if (m && m.isConnected()) return Promise.resolve({ ok: true })
  }
  if (!startPromise) {
    const p: Promise<VisionReady> = beginStart().finally(() => {
      if (startPromise === p) startPromise = null
      changed()
    })
    startPromise = p
    changed()
  }
  return startPromise
}

type StartStep =
  | { ok: false; error: string }
  /** started: this call started the browser (a start that does not come up is
   *  ended, and said so); false for a manager already there, coming back. */
  | { ok: true; started: boolean; waitMs: number; overtaken?: string; launchError?: string }

/** The start of the browser, on the chain; then the wait for it, off the chain. */
async function beginStart(): Promise<VisionReady> {
  try {
    const step = await enqueueValue<StartStep>(startStep, (err) => ({ ok: false, error: visionCouldNotStartWords(messageOf(err)) }))
    if (!step.ok) return step
    return await waitForBrowser(step)
  } catch (err) {
    return { ok: false, error: visionCouldNotStartWords(messageOf(err)) }
  }
}

async function startStep(): Promise<StartStep> {
  const switches = readConductorToolSwitches()
  const wanted = visionBrowserWanted(switches)
  if (acted === null) acted = wanted
  if (!wanted) return { ok: false, error: visionUnavailableWords(visionBrowserOffReasonOf(switches)) }
  if (userStopped) return { ok: false, error: visionStoppedWords() }
  const m = getGlobalManager()
  if (m) return { ok: true, started: false, waitMs: m.isConnected() ? 0 : RECONNECT_WAIT_MS }
  logInfo('[vision] A vision tool was called: starting the browser')
  resetVisionRelaunchBreaker()
  const result = await startVisionBrowser(windowRef ?? (() => null))
  if (result.ok) return { ok: true, started: true, waitMs: VISION_START_WAIT_MS, launchError: result.launchError }
  if (result.cancelled) return { ok: true, started: false, waitMs: OVERTAKEN_WAIT_MS, overtaken: result.error }
  return { ok: false, error: visionCouldNotStartWords(result.error) }
}

/** Why a wait for the browser ends without it, in the words of the call. */
function whyNotThere(overtaken: string | undefined): string {
  if (userStopped) return visionStoppedWords()
  const switches = readConductorToolSwitches()
  if (!visionBrowserWanted(switches)) return visionUnavailableWords(visionBrowserOffReasonOf(switches))
  if (overtaken !== undefined) return visionCouldNotStartWords(`the start was cancelled (${overtaken})`)
  return visionCouldNotStartWords('the browser was ended while it started')
}

/** A browser this call started that did not come up is ended (when it is still
 *  the one that did not), so the next call starts a clean one. */
function endBrowserThatFailed(m: unknown): Promise<void> {
  return enqueue(async () => {
    const now = getGlobalManager()
    if (now && now === m && !now.isConnected()) await stopGlobalVision()
  }).then(() => changed())
}

async function waitForBrowser(step: Extract<StartStep, { ok: true }>): Promise<VisionReady> {
  const deadline = Date.now() + step.waitMs
  // A browser this call started: one that does not come up is ended, and said so.
  const started = step.started
  for (;;) {
    if (userStopped) return { ok: false, error: visionStoppedWords() }
    const m = getGlobalManager()
    if (m && started && step.launchError !== undefined) {
      await endBrowserThatFailed(m)
      return { ok: false, error: visionCouldNotStartWords(step.launchError) }
    }
    if (m && (m.isConnected() || await m.connectNow())) {
      touch()
      changed()
      return { ok: true }
    }
    if (!m && step.overtaken === undefined) return { ok: false, error: whyNotThere(undefined) }
    const problem = m && started ? visionBrowserLaunchProblem() : null
    if (m && problem !== null) {
      await endBrowserThatFailed(m)
      return { ok: false, error: visionCouldNotStartWords(problem) }
    }
    if (Date.now() >= deadline) {
      if (!m) return { ok: false, error: whyNotThere(step.overtaken) }
      if (!started) return { ok: true } // a relaunch that is not back yet: the command says what it finds
      await endBrowserThatFailed(m)
      return { ok: false, error: visionNoAnswerWords(visionBrowserLaunchProblem()) }
    }
    await sleep(POLL_MS)
  }
}

/** Test seam: the module's state outlives a test file otherwise. */
export function _resetVisionSwitchForTest(): void {
  acted = null
  chain = Promise.resolve()
  windowRef = null
  userStopped = false
  heldByUser = false
  startPromise = null
  ending = false
  inFlight = 0
  lastActivity = 0
  shownWorking = []
  clearIdleTimer()
  listeners.clear()
  lastTold = null
}
