import { create } from 'zustand'
import { useSessionStore, type Session } from './sessionStore'
import { isStartAwaited, useTabLinkStore } from './tabLinkStore'
import { tabStanding, useReachStore } from './reachStore'
import { tryGetRendererProvider } from '../providers/core'
import { readSessionScreen } from '../components/terminal/screenRegistry'
import { quietScreenRead } from '../components/terminal/hiddenOutputQueue'
import { DEFAULT_PROVIDER_ID } from '../../shared/providers/ids'
import type { HookEventSignal, RunningCount, ScreenRunning } from '../../shared/hook-types'

/**
 * Active sessions (the inverse of the sleep moon — owner call, 2026-08-27):
 * an agent session (either assistant) that is working gets the card's working
 * mark. Sourced in the RENDERER from the same `pty:data` bytes the Watchdog
 * observes (`pty-manager` sends them unconditionally per session), so —
 * unlike sleep, which rides the Watchdog and needs it enabled — this works for
 * every agent session out of the box, and the main process is left untouched.
 *
 * The rules (#860):
 *  - SOURCE is raw PTY output. The first chunk that is not a redraw makes its
 *    session working at once; it stays so while its last chunk is within
 *    IDLE_AFTER_MS. The store only re-renders when the working SET changes,
 *    never per chunk.
 *  - A TAB THAT IS OPENING is not working: what it draws while its start is on
 *    its way or its link attaches or restarts (stores/tabLinkStore.ts), its
 *    first output, and what follows either, or a link that clears, within
 *    OPENING_GRACE_MS, do not start the mark. A turn's own event starts it at
 *    once, output that goes on after the wait starts it as always, and a
 *    working session that attaches again keeps its mark. A restart ends the
 *    run, and its mark with it.
 *  - THE TURN ENDS IT AT ONCE, from the hook events the window is told of
 *    (shared/hook-types.ts HookEventSignal; no screen is read): the main
 *    agent's Stop or StopFailure makes its session idle, and for
 *    TURN_END_GRACE_MS what the terminal still draws does not make it working.
 *    Where the end lists nothing of what runs (an assistant or a version that
 *    sends no list), an agent heard running (from its SubagentStart to its own
 *    end) holds a Stop of a card that is on: the end is kept, unless a prompt
 *    or a tool of the main agent came since, and the one check takes it once no
 *    agent holds it; one not heard of for AGENT_LOST_MS is forgotten, as its
 *    end may have been lost. A
 *    UserPromptSubmit or a PreToolUse makes it working again at once. The hold
 *    is a short time, not "until the next event": a turn can start with no
 *    event heard (hooks switched off, a lost link), and its output must still
 *    show. A session that sends no events (or an interrupted turn, which sends
 *    no Stop) has the output rule alone.
 *  - ONE CHECK, set only while a session is in the set or a screen waits to be
 *    read, for the moment the next one is due (CHECK_EVERY_MS on while a turn's
 *    end is kept), never sooner than that but for a screen. Silence alone ends a
 *    mark 65 to 75 s after its last chunk.
 *  - WHAT IS NOT WORK: the redraw after a click, a focus change or a resize
 *    (noteActivityGrace), and the echo of the user's own keys (noteUserInput).
 *    None of them starts the mark, and none takes anything from a working session.
 *  - Sleep is its own window (120 s by default, the user's to lower): a card
 *    asleep never draws working (components/sidebar/cardState.ts cardWorking).
 *  - ATTENTION outranks it, and it is for agent sessions only (either
 *    assistant since P3.10; never a plain shell): both enforced where the bar
 *    renders (SessionRow), not here -- this store only answers "is it working".
 *  - WHAT IS RUNNING holds it (2.1.3-beta.44): a turn's end and an agent's
 *    end say how many agents, shells and watchers are still at work (main's
 *    one reading, shared/hook-types.ts), and a session with any is working
 *    and never asleep. A turn's end is the truth and replaces what was held;
 *    an agent's end only lowers it. So does the screen, by each assistant's
 *    own rule and only for the kinds it speaks of, while no turn is on (its
 *    end heard, or its silence).
 *    The session's end and a restart clear it, and a tab that is not live
 *    shows none. A count whose assistant's prompt is gone from the screen,
 *    with nothing heard for AGENT_LOST_MS, is dropped (a killed program).
 *  - A SCREEN THAT SAYS MORE is read for every open tab (2.1.3-beta.44): where
 *    a harness says its model, or what it keeps running, only on its screen
 *    (descriptor footerShown, runningFromScreenOnly). A tab that printed is
 *    read once its output has come to rest, at most once in HIDDEN_READ_MS,
 *    and not at all while it printed nothing; the tab on show is read by its
 *    status line as it prints (readShownTab).
 */

/** A working session with no output for this long is idle: a minute, and 5 s
 *  so that a timer redrawn once a minute can not make the card flip. */
export const IDLE_AFTER_MS = 65_000
/** The one check is never set for sooner than this, but for a screen that waits to be read. */
export const CHECK_EVERY_MS = 10_000
/** A screen is read once its tab's output has been quiet this long: past a hidden terminal's one-second batch. */
export const SCREEN_REST_MS = 1500
/** A hidden tab's screen is read at most once in this. */
export const HIDDEN_READ_MS = 10_000
/** Eleven minutes unheard and an agent's end is taken as lost: one more than the ten a command of an agent runs by default at most, silent. */
export const AGENT_LOST_MS = 660_000
/** How long a count an agent's end lowered to none is still held: the main agent that end wakes says so a moment
 *  later, and the card must not drop in between. */
export const AGENT_END_HOLD_MS = 1000
/** Activation grace (RC8): after a session click/switch or a terminal resize,
 *  the TUI repaints (focus-report response, ConPTY redraw) — output that is a
 *  REDRAW, not work. Chunks within this window of such a trigger do not START
 *  the mark, so the pill does not flash on a click; they take nothing from a
 *  working session, whose one redraw a minute may fall inside it. Mirrors the
 *  main-process grace the Watchdog applies to the sleep moon. The same window
 *  after a key the user sent holds its echo off an idle session. */
export const ACTIVITY_GRACE_MS = 1000
/** After a tab's first output, and after each output drawn while its start is
 *  on its way or its link attaches or restarts, output does not start the mark
 *  for this long: what a program draws as it opens is a redraw, not work.
 *  Longer than the hold after a turn: a tab's terminal speaks before the
 *  program in it has drawn anything, and a CLI takes seconds to start. */
export const OPENING_GRACE_MS = 10_000
/** After a turn ends, what the terminal still draws (the prompt coming back,
 *  the status line) does not make the session working for this long. */
export const TURN_END_GRACE_MS = 3000
/** The hook events that say a turn is on, and that say it ended. Every
 *  assistant's hooks speak these names (HOOK_EVENT_KINDS). */
const TURN_ON_EVENTS: ReadonlySet<string> = new Set(['UserPromptSubmit', 'PreToolUse'])
const TURN_END_EVENTS: ReadonlySet<string> = new Set(['Stop', 'StopFailure', 'Interrupt'])
/** The events that, with an agent's id, say that agent ended. */
const AGENT_END_EVENTS: ReadonlySet<string> = new Set(['SubagentStop', ...TURN_END_EVENTS])

interface ActiveState {
  /** Session ids that are working: their PTY output moved within the last IDLE_AFTER_MS. */
  activeIds: Set<string>
  /** By session: what it is running, by kind. A session with an entry is
   *  working; no entry when nothing runs, or while its tab is not live. */
  running: Readonly<Record<string, RunningCount>>
}

export const useActiveStore = create<ActiveState>(() => ({ activeIds: new Set<string>(), running: {} }))

const NOTHING: RunningCount = Object.freeze({ agents: 0, shells: 0, watchers: 0 })
/** How many things a count holds. */
export function runningTotal(c: RunningCount | undefined): number {
  return c ? c.agents + c.shells + c.watchers : 0
}

// Module-local, per WORKING session (it holds a stamp exactly while it is in
// activeIds): epoch ms of its last pty:data chunk. Written on the hot path
// (every chunk) so it is a plain Map, never store state.
const lastOutputAt = new Map<string, number>()
// Per-session unsubscribe handles for the pty:data subscriptions we own.
const dataSubs = new Map<string, () => void>()
// Per watched session: epoch ms of its last chunk with text, or of the start of the watch where none came since. Written
// on the hot path too; read by lastPrintedAt.
const printedAt = new Map<string, number>()
// Per-session grace deadline (epoch ms): chunks before it are redraws (a click,
// a resize, a turn that just ended) and do not start the mark.
const graceUntil = new Map<string, number>()
// Per session (epoch ms): until then, output does not start the mark, as it
// may be the echo of a key the user sent. See noteUserInput.
const typedUntil = new Map<string, number>()
// Sessions whose main agent's turn ended while agents heard running held the
// mark: the check takes the end once no agent holds it.
const endedUnderAgents = new Set<string>()
// Per session: the agents heard running, by agent id, epoch ms of their last event.
const agentsHeard = new Map<string, Map<string, number>>()
// Per session: what its last turn's end, or an agent's end after it, said is still running.
const listed = new Map<string, RunningCount>()
// Sessions whose main turn is on: from a prompt or a tool of the main agent until its end, its silence or the run's end.
// While it is not on, the screen may lower what the session holds.
const turnOn = new Set<string>()
// Per session (epoch ms): when a lowering to none that an agent's end asked for is taken, unless a list replaces it.
const noneAt = new Map<string, number>()
// Per session: what its screen said at the last look, where that was less than was held. The next look must agree.
const saidLess = new Map<string, ScreenRunning>()
// Per session (epoch ms): its last hook event, and when it was last heard as of the look that found its prompt on its
// screen: it is not looked at for a lost program again until it is heard.
const toldAt = new Map<string, number>()
const promptAt = new Map<string, number>()
// Per session: what its screen says runs, where the harness says it only there, with the run it was read of.
const onScreen = new Map<string, { count: RunningCount; run: number }>()
// Tabs that printed since their screen was last read, and per tab: whether its harness has anything to read there, when
// that was read last, and when the next read is due (`again`: it was found still printing once; `missed`: it showed no
// screen once).
const unread = new Set<string>()
const hasScreen = new Map<string, boolean>()
const readAt = new Map<string, number>()
const readDue = new Map<string, { at: number; again?: boolean; missed?: boolean }>()
// Tabs that have not drawn since the window began to watch them, or since a
// restart: their next chunk opens them.
const notYetDrawn = new Set<string>()
// Per tab (epoch ms): until then, output does not start the mark, as the tab is opening.
const openingUntil = new Map<string, number>()
let checkTimer: ReturnType<typeof setTimeout> | null = null
let checkAt = 0 // epoch ms the check set is due

/** Arm the activation grace for a session: the next ACTIVITY_GRACE_MS of its
 *  output is treated as a redraw, which starts no mark. TerminalView calls this
 *  on the SAME triggers the main process graces the sleep moon on — a
 *  focus-report write (\x1b[I / \x1b[O, sent by xterm when a pane gains or
 *  loses focus, so both sides of a session switch are covered) and a PTY resize
 *  (ConPTY repaints on resize). */
export function noteActivityGrace(sessionId: string): void {
  holdOutput(sessionId, ACTIVITY_GRACE_MS)
}

/** For `ms` from now a session's output does not start the mark; a longer hold already set stands. */
function holdOutput(sessionId: string, ms: number): void {
  graceUntil.set(sessionId, Math.max(graceUntil.get(sessionId) ?? 0, Date.now() + ms))
}

/** The user sent a key, a paste, a mouse report or a command line into a
 *  session: for `forMs` its output does not START the working mark (it may be
 *  the echo). A longer wait already set stands, unless `answered` (main has
 *  typed the picture it was for) ends it. It takes nothing from a session
 *  already working. */
export function noteUserInput(sessionId: string, forMs: number = ACTIVITY_GRACE_MS, answered = false): void {
  if (!dataSubs.has(sessionId)) return
  const until = Date.now() + forMs
  typedUntil.set(sessionId, answered ? until : Math.max(typedUntil.get(sessionId) ?? 0, until))
}

/** When a watched session last printed (its last chunk with text; the start of the watch where none came since), or
 *  undefined for a session this store does not watch. The hidden tab's look for Claude Code's account question reads it
 *  (components/SwitchAccountChoice.tsx), so it needs no listener of its own. */
export function lastPrintedAt(sessionId: string): number | undefined {
  return printedAt.get(sessionId)
}

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false
  for (const id of a) if (!b.has(id)) return false
  return true
}

/** Write the set the cards read, when it changed, and drop the check with the
 *  last working session that needs none. */
function publishWorking(): void {
  const next = new Set(lastOutputAt.keys())
  if (!setsEqual(useActiveStore.getState().activeIds, next)) useActiveStore.setState({ activeIds: next })
  if (next.size === 0 && checkTimer !== null && !mayLower() && readDue.size === 0 && noneAt.size === 0 && lostDue() === Infinity) { clearTimeout(checkTimer); checkTimer = null }
}

const sessionOf = (id: string): Session | undefined => useSessionStore.getState().sessions?.find((s) => s.id === id)

/** Whether a tab is there to be read: linked to its session (a restart, a link off and a machine that is waited for are
 *  not), and its process not ended. */
function isLive(id: string): boolean {
  return !useTabLinkStore.getState().links[id] && !tabStanding(id) && sessionOf(id)?.ptyExited !== true
}

function sameRunning(a: Readonly<Record<string, RunningCount>>, b: Readonly<Record<string, RunningCount>>): boolean {
  const ids = Object.keys(a)
  return ids.length === Object.keys(b).length && ids.every((id) => !!b[id] && a[id].agents === b[id].agents && a[id].shells === b[id].shells && a[id].watchers === b[id].watchers)
}

/** Write what the cards read of what runs, when it changed. While a turn is on (or its end is kept), the agents heard
 *  one by one count too, the greater of the two: what the last end listed is older than this turn's starts. */
function publishRunning(): void {
  const now = Date.now()
  const next: Record<string, RunningCount> = {}
  for (const id of new Set([...counted(), ...agentsHeard.keys()])) {
    if (!dataSubs.has(id) || !isLive(id)) continue
    const said = listed.get(id) ?? onScreen.get(id)?.count ?? NOTHING
    const heard = turnOn.has(id) || endedUnderAgents.has(id) ? agentsNow(id, now) : 0
    const count = heard > said.agents ? { ...said, agents: heard } : said
    if (runningTotal(count) > 0) next[id] = count
  }
  if (!sameRunning(useActiveStore.getState().running, next)) useActiveStore.setState({ running: next })
}

/** Forget what a session's events said it was running. */
function forgetRunning(id: string): void {
  listed.delete(id)
  saidLess.delete(id)
  noneAt.delete(id)
}

/** Forget all of it: the run is over. */
function forgetRun(id: string): void {
  forgetRunning(id)
  turnOn.delete(id)
  agentsHeard.delete(id)
  toldAt.delete(id)
  promptAt.delete(id)
  onScreen.delete(id)
  unread.delete(id)
  readDue.delete(id)
}

/** Hold what a session says it runs; nothing running is no entry. */
function holdRunning(id: string, count: RunningCount): void {
  if (runningTotal(count) === 0) forgetRunning(id)
  else { noneAt.delete(id); listed.set(id, { agents: count.agents, shells: count.shells, watchers: count.watchers }) }
}

/** Take what an event says is running (main's one reading). The main agent's turn's end is the truth and replaces what
 *  was held, so a count that was never told down is put right; an agent's end only lowers it (its list can hold the
 *  agent itself); a turn's end with no list (an older version) clears it. */
function noteRunning(id: string, e: HookEventSignal): void {
  const said = e.running
  if (sessionOf(id)?.ptyExited === true) return
  if (e.event === 'SubagentStop') {
    const was = listed.get(id)
    if (was && said) {
      const low = { agents: Math.min(was.agents, said.agents), shells: Math.min(was.shells, said.shells), watchers: Math.min(was.watchers, said.watchers) }
      if (runningTotal(low) === 0) noneAt.set(id, Date.now() + AGENT_END_HOLD_MS)
      else holdRunning(id, low)
    }
  } else if (e.agentId) {
    return
  } else if (said) {
    holdRunning(id, said)
    saidLess.delete(id)
    // The list says which agents run, so what was heard of them one by one is done with; a fresh start has none.
    if (TURN_END_EVENTS.has(e.event) || e.event === 'SessionStart') agentsHeard.delete(id)
  } else if (e.event === 'Stop') {
    forgetRunning(id)
  } else {
    return
  }
  publishRunning()
  armCheck()
}

/** What a tab's screen says runs, by its assistant's own rule; null where its prompt is not on the screen, undefined
 *  where there is no screen to read. */
function runningOnScreen(id: string): ScreenRunning | null | undefined {
  const rule = tryGetRendererProvider(sessionOf(id)?.provider ?? DEFAULT_PROVIDER_ID)?.backgroundTasksOnScreen
  if (!rule) return undefined
  return quietScreenRead(() => {
    const lines = readSessionScreen(id)
    return lines && lines.length > 0 ? rule(lines) : undefined
  })
}

/** The sessions that hold a count. */
const counted = (): Set<string> => new Set([...listed.keys(), ...onScreen.keys()])
/** When a session last printed or told of an event. */
const heardAt = (id: string): number => Math.max(printedAt.get(id) ?? 0, toldAt.get(id) ?? 0)

/** A count held of an assistant that is gone is dropped: its prompt is not on its screen and nothing was heard of it for
 *  AGENT_LOST_MS (a program killed hard inside a shell that stays open sends no end). */
function dropLost(now: number): void {
  for (const id of counted()) {
    const heard = heardAt(id)
    if (now - heard < AGENT_LOST_MS || promptAt.get(id) === heard || !isLive(id)) continue
    const said = runningOnScreen(id)
    if (said) promptAt.set(id, heard)
    else if (said === null) { forgetRunning(id); onScreen.delete(id); agentsHeard.delete(id) }
  }
}

/** When the next count is old enough to be looked at for a lost program. */
function lostDue(): number {
  let due = Infinity
  for (const id of counted()) if (promptAt.get(id) !== heardAt(id) && isLive(id)) due = Math.min(due, heardAt(id) + AGENT_LOST_MS)
  return due
}

/** `held` with each kind a screen says fewer of lowered to what it says, or null where it says fewer of none. */
function lowered(held: RunningCount, said: ScreenRunning): RunningCount | null {
  const low = {
    agents: Math.min(held.agents, said.agents ?? held.agents),
    shells: Math.min(held.shells, said.shells ?? held.shells),
    watchers: Math.min(held.watchers, said.watchers ?? held.watchers),
  }
  return runningTotal(low) < runningTotal(held) ? low : null
}

/** What two looks both say: of each kind the higher number, and nothing where either says nothing of it. */
function agreed(a: ScreenRunning, b: ScreenRunning): ScreenRunning {
  const higher = (x: number | null, y: number | null): number | null => (x === null || y === null ? null : Math.max(x, y))
  return { agents: higher(a.agents, b.agents), shells: higher(a.shells, b.shells), watchers: higher(a.watchers, b.watchers), total: Math.max(a.total, b.total) }
}

/** Whether a session whose turn is not on holds a count its screen may lower. */
function mayLower(): boolean {
  for (const id of listed.keys()) if (!turnOn.has(id) && isLive(id)) return true
  return false
}

/** The harness of a session, where it has anything to read off its screen. */
export function screenRules(session: Pick<Session, 'provider'> | undefined) {
  const rules = session && tryGetRendererProvider(session.provider ?? DEFAULT_PROVIDER_ID)
  return rules && (rules.footerShown || rules.runningFromScreenOnly) ? rules : null
}

/** Whether a tab's harness has anything to read off its screen (asked once a tab). */
function readsScreen(id: string): boolean {
  let reads = hasScreen.get(id)
  if (reads === undefined) hasScreen.set(id, (reads = !!screenRules(sessionOf(id))))
  return reads
}

/** Read a tab's screen now, by its harness's rules: its footer onto its record, and what it keeps running. False where
 *  there was no screen to read, and the tab keeps what it has unread. Read quietly: a hidden terminal keeps its batches. */
export function readTabScreen(id: string): boolean {
  const session = sessionOf(id)
  const rules = screenRules(session)
  if (!rules || !session || session.neverStarted || !isLive(id)) return false
  readAt.set(id, Date.now())
  return quietScreenRead(() => {
    const lines = readSessionScreen(id)
    if (!lines || lines.length === 0) return false
    unread.delete(id)
    readDue.delete(id)
    const patch = rules.footerShown?.(lines, id, session)
    if (patch) useSessionStore.getState().updateSession?.(id, patch as Partial<Session>)
    const said = rules.runningFromScreenOnly ? rules.backgroundTasksOnScreen?.(lines) : null
    if (said) {
      const was = onScreen.get(id)?.count ?? NOTHING
      const count = { agents: said.agents ?? was.agents, shells: said.shells ?? was.shells, watchers: said.watchers ?? was.watchers }
      if (runningTotal(count) > 0) onScreen.set(id, { count, run: session.createdAt })
      else onScreen.delete(id)
      publishRunning()
    }
    return true
  })
}

/** The tab on show, as its status line reads it once a second: only where it printed since the last read. */
export function readShownTab(id: string): void {
  if (!dataSubs.has(id) || unread.has(id)) readTabScreen(id)
}

/** A tab with something unread, where it has a screen to read, is due once it rests, at most once in HIDDEN_READ_MS. */
function readWhenRested(id: string): void {
  if (readDue.has(id) || !readsScreen(id)) return
  readDue.set(id, { at: Math.max(Date.now() + SCREEN_REST_MS, (readAt.get(id) ?? 0) + HIDDEN_READ_MS) })
  armCheck()
}

/** A chunk of a tab's output: its screen is unread. */
function noteUnread(id: string): void {
  unread.add(id)
  readWhenRested(id)
}

/** A tab that could not be read is due again once it can be: its link cleared, or its machine is reached. */
function readWhatIsUnread(): void {
  for (const id of unread) if (isLive(id)) readWhenRested(id)
}

/** Read the screens that are due and whose output has come to rest. One found still printing is looked at again when it
 *  would have rested, and then at the next check. */
function readScreens(now: number): void {
  for (const [id, due] of readDue) {
    if (due.at > now) continue
    if (!unread.has(id)) { readDue.delete(id); continue }
    const rested = (printedAt.get(id) ?? 0) + SCREEN_REST_MS
    if (now < rested) { readDue.set(id, { ...due, at: due.again ? now + CHECK_EVERY_MS : rested, again: true }); continue }
    // No screen there (a batch not yet parsed, a link that is not up): once more, ten seconds on, and then when it is
    // next heard from or comes back.
    if (readTabScreen(id)) continue
    readDue.delete(id)
    if (!due.missed) readDue.set(id, { at: now + HIDDEN_READ_MS, missed: true })
  }
}

/** The screen may lower what is held while no turn is on, never raise it, and only the kinds it speaks of. Two looks
 *  running must say less: a footer can show another line for a moment. A screen that cannot say keeps the count, and a
 *  count an agent's end lowered to none is left to be taken: only a list from an event keeps it. */
function lowerByScreen(): void {
  for (const [id, held] of listed) {
    if (turnOn.has(id) || noneAt.has(id) || !isLive(id)) continue
    const said = runningOnScreen(id)
    if (!said || !lowered(held, said)) { saidLess.delete(id); continue }
    const before = saidLess.get(id)
    if (!before) { saidLess.set(id, said); continue }
    saidLess.delete(id)
    const low = lowered(held, agreed(before, said))
    if (low) holdRunning(id, low)
  }
  publishRunning()
}

/** Set the one check: for when the next working session is due, or a count is old enough to be looked at, or
 *  CHECK_EVERY_MS on while a turn's end is kept or a count may be lowered, or when a screen is due to be read or a
 *  lowering to none is, if that is sooner. A check already set stays unless this is sooner. */
function armCheck(): void {
  const lowering = mayLower()
  let screen = Infinity
  for (const { at } of readDue.values()) screen = Math.min(screen, at)
  for (const at of noneAt.values()) screen = Math.min(screen, at)
  let due = lostDue()
  if (lastOutputAt.size === 0 && !lowering && screen === Infinity && due === Infinity) return
  for (const at of lastOutputAt.values()) due = Math.min(due, at + IDLE_AFTER_MS)
  const now = Date.now()
  const at = Math.min(now + Math.max(CHECK_EVERY_MS, endedUnderAgents.size > 0 || lowering ? 0 : due - now), Math.max(screen, now))
  if (checkTimer !== null) { if (at >= checkAt) return; clearTimeout(checkTimer) }
  checkAt = at
  checkTimer = setTimeout(checkIdle, at - now)
}

function checkIdle(): void {
  checkTimer = null
  const now = Date.now()
  // Silence ends the mark, and with it a turn whose end was not heard (interrupted with no event, a lost link).
  for (const [id, at] of lastOutputAt) if (now - at >= IDLE_AFTER_MS) { lastOutputAt.delete(id); turnOn.delete(id) }
  // A kept end is taken here once no agent holds it (never at the agent's own end: the main agent that end wakes
  // says so a moment later), and goes with a mark that silence ended.
  for (const id of endedUnderAgents) if (!lastOutputAt.has(id) || !agentsNow(id, now)) endTurn(id)
  dropLost(now)
  for (const [id, at] of noneAt) if (now >= at) forgetRunning(id)
  lowerByScreen()
  readScreens(now)
  publishWorking()
  armCheck()
}

/** Stamp a sign of work. The store is written, and the check set, only when
 *  the session starts working with it. */
function stampWork(id: string, now: number, starts: boolean): void {
  lastOutputAt.set(id, now)
  if (starts) { notYetDrawn.delete(id); publishWorking(); armCheck() }
}

/** Whether a chunk that would start the mark is the tab opening. */
function isOpening(id: string, now: number): boolean {
  const link = useTabLinkStore.getState().links[id]
  const first = notYetDrawn.delete(id)
  if (first || link === 'attaching' || link === 'restarting' || isStartAwaited(id)) openingUntil.set(id, now + OPENING_GRACE_MS)
  return now < (openingUntil.get(id) ?? 0)
}

/** A restart ends the run a tab was on, with its mark and what was heard of it. */
function dropRun(id: string): void {
  notYetDrawn.add(id)
  endedUnderAgents.delete(id)
  forgetRun(id)
  publishRunning()
  if (lastOutputAt.delete(id)) publishWorking()
}

/** A chunk of a session's output, on the hot path: for a working session, one
 *  map read and one write. */
function noteOutput(id: string): void {
  const now = Date.now()
  const starts = !lastOutputAt.has(id)
  // Asked ahead of the graces: a tab's first output inside one opens it all the same.
  if (starts && isOpening(id, now)) return
  // Inside a grace (RC8), or as the echo of a key, this chunk is a redraw: it does not start the mark.
  if (starts && now < Math.max(graceUntil.get(id) ?? 0, typedUntil.get(id) ?? 0)) return
  stampWork(id, now, starts)
}

/** Keep which agents a session has running, from the events that carry an agent's id. */
function noteAgent(id: string, e: HookEventSignal, now: number): void {
  if (!e.agentId) return
  let agents = agentsHeard.get(id)
  if (AGENT_END_EVENTS.has(e.event)) { agents?.delete(e.agentId); return }
  // Only its start adds an agent: its tools' events say nothing of whether its end will be heard.
  if (e.event !== 'SubagentStart' && !agents?.has(e.agentId)) return
  if (!agents) agentsHeard.set(id, (agents = new Map()))
  agents.set(e.agentId, now)
}

/** How many agents heard running run still. One not heard of for AGENT_LOST_MS is forgotten, as lost. */
function agentsNow(id: string, now: number): number {
  const agents = agentsHeard.get(id)
  for (const [agent, at] of agents ?? []) if (now - at >= AGENT_LOST_MS) agents?.delete(agent)
  return agents?.size ?? 0
}

/** A hook event of a session this window holds: the turn is on, or it ended. */
function noteTurnEvent(e: HookEventSignal): void {
  const id = e?.sessionId
  if (!id || !dataSubs.has(id)) return
  takeTurnEvent(id, e)
  publishRunning()
}

function takeTurnEvent(id: string, e: HookEventSignal): void {
  const now = Date.now()
  toldAt.set(id, now)
  noteAgent(id, e, now)
  if (TURN_ON_EVENTS.has(e.event)) {
    // A subagent's tool is work, and says nothing of the main agent's turn.
    if (!e.agentId) { endedUnderAgents.delete(id); turnOn.add(id) }
    stampWork(id, now, !lastOutputAt.has(id))
    return
  }
  if (TURN_END_EVENTS.has(e.event) && !e.agentId) turnOn.delete(id)
  noteRunning(id, e)
  // A subagent's Stop is not the turn's end, and a turn whose agents run goes on.
  if (!TURN_END_EVENTS.has(e.event) || e.agentId) return
  // An agent holds only a card that is on: an end kept for one that is off could end later work.
  if (lastOutputAt.has(id) && agentsNow(id, now)) {
    endedUnderAgents.add(id)
    armCheck() // the check set already can be far off
    return
  }
  endTurn(id)
}

/** A session's turn is over: idle now, and the redraw that follows is not work. */
function endTurn(id: string): void {
  endedUnderAgents.delete(id)
  holdOutput(id, TURN_END_GRACE_MS)
  if (lastOutputAt.delete(id)) publishWorking()
}

// One reconcile of the pty:data subscriptions against the live session list:
// subscribe ids we don't yet watch, drop ids that are gone (and their stamp).
function reconcile(ids: readonly string[]): void {
  const api = window.electronAPI?.pty
  if (!api) return
  const live = new Set(ids)
  for (const id of live) {
    if (!dataSubs.has(id)) {
      // A chunk with no text is not output: an SSH tab's status tick is taken
      // out of the stream in main and arrives empty.
      const off = api.onData(id, (data) => {
        if (data === '') return
        printedAt.set(id, Date.now())
        noteOutput(id)
        noteUnread(id)
      })
      dataSubs.set(id, off)
      printedAt.set(id, Date.now())
      notYetDrawn.add(id)
    }
  }
  for (const [id, off] of dataSubs) {
    if (!live.has(id)) {
      try { off() } catch { /* listener already gone */ }
      dataSubs.delete(id)
      printedAt.delete(id)
      lastOutputAt.delete(id)
      graceUntil.delete(id)
      typedUntil.delete(id)
      endedUnderAgents.delete(id)
      agentsHeard.delete(id)
      notYetDrawn.delete(id)
      openingUntil.delete(id)
      forgetRun(id)
      hasScreen.delete(id)
      readAt.delete(id)
    }
  }
  publishWorking()
  publishRunning()
}

// Module-local so setup is idempotent (StrictMode double-invoke / remount) —
// same shape as setupSleepListeners.
let started = false
let sessionUnsub: (() => void) | null = null
let hooksUnsub: (() => void) | null = null
let linkUnsub: (() => void) | null = null
let reachUnsub: (() => void) | null = null
let lastIdsKey = ''

/** Wire the PTY-activity tracking once at app start (App.tsx postConfigInit). */
export function setupActiveListeners(): () => void {
  if (started) return teardownActiveListeners
  started = true

  const applyIds = (ids: readonly string[]) => {
    // Cheap identity guard: the session store changes on every keystroke/status
    // tick, but the id LIST rarely does — only reconcile when it actually moved.
    // Newline separator: a session id (randomId, hex) never contains one, so no
    // two distinct lists can collide onto the same key.
    const key = [...ids].sort().join('\n')
    if (key === lastIdsKey) return
    lastIdsKey = key
    reconcile(ids)
  }

  applyIds(useSessionStore.getState().sessions.map((s) => s.id))
  sessionUnsub = useSessionStore.subscribe((state) => {
    applyIds(state.sessions.map((s) => s.id))
    // A session that ended runs nothing, at once; a new run of a tab starts with nothing read off its screen.
    if (listed.size === 0 && onScreen.size === 0 && agentsHeard.size === 0) return
    for (const s of state.sessions) {
      if (s.ptyExited === true) forgetRun(s.id)
      else if (onScreen.has(s.id) && onScreen.get(s.id)!.run !== s.createdAt) onScreen.delete(s.id)
    }
    publishRunning()
  })
  // A tab whose machine is waited for, or that another connection took, is not there to be read.
  reachUnsub = useReachStore.subscribe(() => { publishRunning(); readWhatIsUnread(); armCheck() })

  // A tab whose link turns to restarting ends its run; one whose link clears opens again (what it missed is drawn).
  linkUnsub = useTabLinkStore.subscribe((state, before) => {
    if (state.links === before.links) return
    for (const id of dataSubs.keys()) {
      if (state.links[id] === 'restarting' && before.links[id] !== 'restarting') dropRun(id)
      if (before.links[id] && !state.links[id]) openingUntil.set(id, Date.now() + OPENING_GRACE_MS)
    }
    publishRunning()
    readWhatIsUnread()
    armCheck()
  })

  // The end of a turn and its start, from the hook events the window is told of.
  const hooks = window.electronAPI?.hooks
  if (typeof hooks?.onEvent === 'function') hooksUnsub = hooks.onEvent(noteTurnEvent)

  return teardownActiveListeners
}

/** Tear everything down (tests / teardown). Leaves the store empty. */
export function teardownActiveListeners(): void {
  if (checkTimer !== null) { clearTimeout(checkTimer); checkTimer = null }
  if (sessionUnsub) { try { sessionUnsub() } catch { /* ignore */ } sessionUnsub = null }
  if (hooksUnsub) { try { hooksUnsub() } catch { /* ignore */ } hooksUnsub = null }
  if (linkUnsub) { try { linkUnsub() } catch { /* ignore */ } linkUnsub = null }
  if (reachUnsub) { try { reachUnsub() } catch { /* ignore */ } reachUnsub = null }
  for (const [, off] of dataSubs) { try { off() } catch { /* ignore */ } }
  dataSubs.clear()
  printedAt.clear()
  lastOutputAt.clear()
  graceUntil.clear()
  typedUntil.clear()
  endedUnderAgents.clear()
  agentsHeard.clear()
  notYetDrawn.clear()
  openingUntil.clear()
  listed.clear()
  turnOn.clear()
  saidLess.clear()
  onScreen.clear()
  toldAt.clear()
  promptAt.clear()
  noneAt.clear()
  unread.clear()
  hasScreen.clear()
  readAt.clear()
  readDue.clear()
  lastIdsKey = ''
  started = false
  useActiveStore.setState({ activeIds: new Set<string>(), running: {} })
}
