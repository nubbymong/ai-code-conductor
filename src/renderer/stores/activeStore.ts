import { create } from 'zustand'
import { useSessionStore, type Session } from './sessionStore'
import { isStartAwaited, useTabLinkStore } from './tabLinkStore'
import { tabStanding, useReachStore } from './reachStore'
import { tryGetRendererProvider } from '../providers/core'
import { readSessionScreen } from '../components/terminal/screenRegistry'
import { quietScreenRead } from '../components/terminal/hiddenOutputQueue'
import { DEFAULT_PROVIDER_ID } from '../../shared/providers/ids'
import { TASKS_MAY_BE_CUT, type HookEventSignal, type RunningCount, type ScreenRunning } from '../../shared/hook-types'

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
 *    and never asleep. A turn's end is the truth and replaces what was held
 *    (but not a higher count of the screen by a list another machine cut
 *    short); an agent's end only lowers it, or, where nothing of it is left,
 *    puts the shells and monitors started since in its place.
 *  - A TURN THE ACCOUNT'S LIMIT ENDS lists nothing. Its agents and workflows
 *    count as stopped once nothing was heard of the session for LIMIT_QUIET_MS
 *    (one on another model can go on, and is heard of) and none of its agents
 *    is inside a tool call, which says nothing until it ends; its shells and
 *    monitors stay. The stopped ones stay in what is held, as its screen may
 *    go on listing them, and are taken off what the cards read, until a list
 *    says what runs, the screen lets go of them or one of them is heard again.
 *  - THE SCREEN'S COUNT, where a harness's screen says what it keeps running
 *    (descriptor screenCountsRunning), a turn on or not: a higher number is
 *    taken at once, a lower one when two looks ten seconds apart both say
 *    less. Where the screen says its own total, that is the number, a
 *    workflow as one: its kinds as far as they are known, the rest as tasks,
 *    and no agent heard one by one is added to it (a workflow's agents are
 *    counted in the workflow). Else only the kinds it speaks of are moved.
 *    The session's end and a restart clear it, and a tab that is not live
 *    shows none. A count whose assistant's prompt is gone from the screen,
 *    with nothing heard for AGENT_LOST_MS, is dropped (a killed program).
 *  - A WORKFLOW IS ONE, NEVER ITS AGENTS, heard one by one too: their events
 *    say whose they are (HookEventSignal workflowAgent). Two workflows of one
 *    turn are one until a list or the screen counts them. An agent a workflow
 *    starts as a named kind may say that kind alone: it is then one of its
 *    own, until the same.
 *  - A SCREEN THAT SAYS MORE is read for every open tab (2.1.3-beta.44): where
 *    a harness says its model, or what it keeps running, on its screen
 *    (descriptor footerShown, runningFromScreenOnly, screenCountsRunning). A
 *    tab that printed is read once its output has come to rest, at most once in
 *    HIDDEN_READ_MS, and not at all while it printed nothing; one that never
 *    rests is read all the same where its screen counts what runs. The tab on
 *    show is read by its status line as it prints (readShownTab).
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
/** After a turn that ended at its account's limit: with no hook event of the session for this long, its agents and
 *  workflows count as stopped. They need the account; one that can go on (on another model) is heard of sooner. */
export const LIMIT_QUIET_MS = 60_000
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
/** The events that end a tool call. */
const TOOL_END_EVENTS: ReadonlySet<string> = new Set(['PostToolUse', 'PostToolUseFailure', 'PermissionDenied'])
/** The one entry of the agents heard that stands for the agents of workflows: no agent's id is empty. */
const WORKFLOW_AGENTS = ''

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
  return c ? c.agents + c.shells + c.watchers + (c.tasks ?? 0) : 0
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
// Per session: the agents heard running, by agent id (those of workflows as one, WORKFLOW_AGENTS), epoch ms of their
// last event.
const agentsHeard = new Map<string, Map<string, number>>()
// Per session: what its last turn's end, or an agent's end after it, said is still running.
const listed = new Map<string, RunningCount>()
// Sessions whose main turn is on: from a prompt or a tool of the main agent until its end, its silence or the run's end.
// While it is not on, the check looks at the screen of a session that holds a count.
const turnOn = new Set<string>()
// Per session (epoch ms): when a lowering to none that an agent's end asked for is taken, unless a list replaces it.
const noneAt = new Map<string, number>()
// Per session: what its screen said, where that was less than was held, and when it first said so. A later look must agree.
const saidLess = new Map<string, { said: ScreenRunning; at: number }>()
// Sessions whose screen's own count says nothing runs: the agents heard one by one are not counted for them.
const screenNone = new Set<string>()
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
// Sessions whose main agent's last turn ended at its account's limit.
const atLimit = new Set<string>()
// Per session: how many of what it runs are agents and workflows, by its lists, their own events and its screen, and
// whether a workflow heard of is one of them. What its screen counts past them may be shells.
const agentsKnown = new Map<string, { n: number; workflow: boolean }>()
// Per session: how many agents and workflows were taken for stopped at that limit. Its screen may go on listing them, so
// they stay in what is held and are taken off where that is read (lessStopped), in the turns after the limit too.
const stopped = new Map<string, number>()
// Per session: how many agents ended in this turn that the count held may still hold, as its screen has not let go of
// them, how many of those the last list had named (the count held had them for sure), and when the last of them ended.
// They are no shells, though the number known has let go of them.
const ended = new Map<string, { n: number; listed: number; at: number }>()
// Per session, by agent: how many of its tool calls are open, and when one last began or ended. A command says nothing
// until it ends, so such an agent is at work however long it is silent, up to AGENT_LOST_MS.
const inTool = new Map<string, Map<string, { open: number; at: number }>>()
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
  return ids.length === Object.keys(b).length && ids.every((id) => !!b[id] && a[id].agents === b[id].agents && a[id].shells === b[id].shells && a[id].watchers === b[id].watchers
    && a[id].tasks === b[id].tasks && a[id].whole === b[id].whole)
}

/** While a turn is on (or its end is kept), the agents heard one by one count too, the greater of the two: what the last
 *  end listed is older than this turn's starts. Not where the screen has said its own count, which is all that runs. After
 *  others stopped at a limit no less is said than was heard since: the screen may not list the new ones yet. */
function withHeard(id: string, said: RunningCount, now: number): RunningCount {
  const heard = !said.whole && !screenNone.has(id) && (turnOn.has(id) || endedUnderAgents.has(id)) ? agentsNow(id, now) : 0
  if (heard > said.agents) return { ...said, agents: heard }
  const short = stopped.has(id) ? agentsNow(id, now) - runningTotal(said) : 0
  return short > 0 ? { ...said, agents: said.agents + short } : said
}

/** A count less the agents and workflows that stopped: off its agents, then off what no kind is known of, never off its
 *  shells and monitors. */
function lessStopped(id: string, said: RunningCount): RunningCount {
  const gone = stopped.get(id) ?? 0
  const tasks = Math.max(0, (said.tasks ?? 0) - Math.max(0, gone - said.agents))
  return gone === 0 ? said : { agents: Math.max(0, said.agents - gone), shells: said.shells, watchers: said.watchers, ...(tasks > 0 ? { tasks } : {}), ...(said.whole ? { whole: true as const } : {}) }
}

/** Write what the cards read of what runs, when it changed. */
function publishRunning(): void {
  const now = Date.now()
  const next: Record<string, RunningCount> = {}
  for (const id of new Set([...counted(), ...agentsHeard.keys()])) {
    if (!dataSubs.has(id) || !isLive(id)) continue
    const count = withHeard(id, lessStopped(id, listed.get(id) ?? onScreen.get(id)?.count ?? NOTHING), now)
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

/** Whether the session's account ran out: its last turn ended at the limit, and the main agent has not been heard of
 *  since. */
export const endedAtLimit = (id: string): boolean => atLimit.has(id)
/** How many agents and workflows stopped at the limit, which its screen may still list. */
export const stoppedAtLimit = (id: string): number => stopped.get(id) ?? 0
/** Whether a session at its account's limit has neither been heard of nor printed for LIMIT_QUIET_MS: a row on its screen
 *  that only says it waits for agents was left there, and is no turn that runs (a turn prints all the time). */
export const silentAtLimit = (id: string): boolean => atLimit.has(id) && Date.now() - heardAt(id) >= LIMIT_QUIET_MS

/** Keep the limit from that end until the main agent is heard of again (a conversation cleared or made shorter says
 *  nothing of the account). What was taken for stopped stays so until a list says what runs, or one of them is heard
 *  going on: they all count again then, until another silent minute at a limit. */
function noteLimit(id: string, e: HookEventSignal): void {
  if (e.agentId) {
    // One started in a turn since is none of them.
    if (!AGENT_END_EVENTS.has(e.event) && (atLimit.has(id) || !agentsHeard.get(id)?.has(e.workflowAgent ? WORKFLOW_AGENTS : e.agentId))) stopped.delete(id)
    return
  }
  const told = !!e.running || e.event === 'Stop'
  if (told) stopped.delete(id)
  if (e.limit) {
    atLimit.add(id)
    // The ones a list had named, still held: no screen may come that lets go of them (the limit's menu covers its
    // footer), so they count again, and stop with the rest.
    const was = ended.get(id)
    if (was?.listed) {
      knowAgents(id, knownAgents(id) + was.listed)
      ended.set(id, { n: was.n - was.listed, listed: 0, at: was.at })
    }
  } else if (told || TURN_ON_EVENTS.has(e.event)) atLimit.delete(id)
}

/** Keep how many agents and workflows a session runs; none is no entry. */
function knowAgents(id: string, n: number, workflow = agentsKnown.get(id)?.workflow ?? false): void {
  if (n > 0) agentsKnown.set(id, { n, workflow })
  else agentsKnown.delete(id)
}
const knownAgents = (id: string): number => agentsKnown.get(id)?.n ?? 0
const endedOf = (id: string): number => ended.get(id)?.n ?? 0

/** Keep which agents are inside a tool call: it began, and neither its end nor the agent's was heard. */
function noteTool(id: string, e: HookEventSignal, now: number): void {
  if (!e.agentId) return
  const agents = inTool.get(id)
  const open = agents?.get(e.agentId)?.open ?? 0
  if (e.event === 'PreToolUse') inTool.set(id, (agents ?? new Map()).set(e.agentId, { open: open + 1, at: now }))
  else if (AGENT_END_EVENTS.has(e.event) || (TOOL_END_EVENTS.has(e.event) && open <= 1)) agents?.delete(e.agentId)
  else if (TOOL_END_EVENTS.has(e.event)) agents?.set(e.agentId, { open: open - 1, at: now })
}
const anyInTool = (id: string, now: number): boolean => [...(inTool.get(id)?.values() ?? [])].some((t) => now - t.at < AGENT_LOST_MS)

/** The agents and workflows of a session at its account's limit, once nothing was heard of it for LIMIT_QUIET_MS and
 *  none of its agents is inside a tool call: they stopped. Its shells and monitors need no account and stay, and so does what the screen counts that no list named. */
function dropAtLimit(now: number): void {
  for (const id of atLimit) {
    if (now - (toldAt.get(id) ?? 0) < LIMIT_QUIET_MS) continue
    const known = knownAgents(id)
    const busy = anyInTool(id, now)
    if (!busy) agentsHeard.delete(id)
    if (known <= stoppedAtLimit(id)) continue
    if (!busy) stopped.set(id, known)
    // The ones only heard of are held with the rest: one that goes on brings them back.
    const held = listed.get(id) ?? NOTHING
    if (!held.whole && held.agents < known) holdRunning(id, { ...held, agents: known })
  }
}

/** Forget all of it: the run is over. */
function forgetRun(id: string): void {
  forgetRunning(id)
  atLimit.delete(id)
  agentsKnown.delete(id)
  stopped.delete(id)
  ended.delete(id)
  inTool.delete(id)
  turnOn.delete(id)
  agentsHeard.delete(id)
  toldAt.delete(id)
  promptAt.delete(id)
  onScreen.delete(id)
  screenNone.delete(id)
  unread.delete(id)
  readDue.delete(id)
}

/** Hold what a session says it runs; nothing running is no entry. */
function holdRunning(id: string, count: RunningCount): void {
  if (runningTotal(count) === 0) forgetRunning(id)
  else {
    noneAt.delete(id)
    listed.set(id, { agents: count.agents, shells: count.shells, watchers: count.watchers, ...(count.tasks ? { tasks: count.tasks } : {}), ...(count.whole ? { whole: true as const } : {}) })
  }
}

/** Take what an event says is running (main's one reading). The main agent's turn's end is the truth and replaces what
 *  was held, so a count that was never told down is put right; an agent's end only lowers it (its list can hold the
 *  agent itself), and where that leaves nothing, the shells and monitors it names are what runs; a turn's end with no
 *  list (an older version) clears it. */
function noteRunning(id: string, e: HookEventSignal): void {
  const said = e.running
  if (sessionOf(id)?.ptyExited === true) return
  if (e.event === 'SubagentStop') {
    const held = listed.get(id)
    if (said && !atLimit.has(id) && runningTotal(said) < TASKS_MAY_BE_CUT) ended.set(id, { n: Math.max(0, runningTotal(held ?? NOTHING) - runningTotal(said) - stoppedAtLimit(id)), listed: 0, at: Date.now() })
    // In a turn that began with nothing held, the list still says which shells and monitors it started.
    if (said && (held || turnOn.has(id))) {
      const was = held ?? NOTHING
      const low = { ...was, agents: Math.min(was.agents, said.agents), shells: Math.min(was.shells, said.shells), watchers: Math.min(was.watchers, said.watchers) }
      // A list of nothing says all of it ended, what the screen counted of no kind too. Where nothing of what was held
      // is left, the shells and monitors it names were started since, and are what runs.
      if (runningTotal(low) > 0 && runningTotal(said) > 0) {
        // The shells and monitors it names are among what the screen counted of no kind.
        const tasks = low.tasks ?? 0
        const shells = Math.min(said.shells - low.shells, tasks)
        const watchers = Math.min(said.watchers - low.watchers, tasks - shells)
        holdRunning(id, { ...low, shells: low.shells + shells, watchers: low.watchers + watchers, tasks: tasks - shells - watchers })
      }
      else if (said.shells + said.watchers > 0) holdRunning(id, { agents: 0, shells: said.shells, watchers: said.watchers })
      else if (held) noneAt.set(id, Date.now() + AGENT_END_HOLD_MS)
    }
    // A whole list that names no workflow says none runs; a workflow's own agent's end says nothing of that.
    if (said && !said.workflows && !e.workflowAgent && runningTotal(said) < TASKS_MAY_BE_CUT) agentsHeard.get(id)?.delete(WORKFLOW_AGENTS)
    // The list says how many run; it may leave out the ones that stopped, which the screen goes on listing. At the limit
    // nothing is lowered: the screen may list the one that ended just as well.
    if (!atLimit.has(id) && said && runningTotal(said) < TASKS_MAY_BE_CUT) {
      const gone = stopped.has(id)
      knowAgents(id, gone ? Math.min(knownAgents(id), said.agents + stoppedAtLimit(id)) : said.agents, (said.workflows ?? 0) > 0 || (gone && agentsKnown.get(id)?.workflow))
    } else if (!atLimit.has(id) && !said) knowAgents(id, knownAgents(id) - (e.workflowAgent ? 0 : 1))
  } else if (e.agentId) {
    return
  } else if (said) {
    // A list another machine cut short does not lower what the screen counted past it.
    const was = listed.get(id)
    if (!(was?.whole && runningTotal(said) >= TASKS_MAY_BE_CUT && runningTotal(was) > runningTotal(said))) holdRunning(id, said)
    knowAgents(id, said.agents, (said.workflows ?? 0) > 0)
    ended.delete(id)
    screenNone.delete(id)
    saidLess.delete(id)
    // The list says which agents run, so what was heard of them one by one is done with; a fresh start has none.
    if (TURN_END_EVENTS.has(e.event) || e.event === 'SessionStart') agentsHeard.delete(id)
    if (e.event === 'SessionStart') inTool.delete(id)
  } else if (e.event === 'Stop') {
    forgetRunning(id)
    screenNone.delete(id)
    knowAgents(id, agentsNow(id, Date.now()))
  } else {
    return
  }
  publishRunning()
  armCheck()
}

/** What a tab's screen says runs, by its assistant's own rule; null where its prompt is not on the screen, undefined
 *  where there is no screen to read, or a question or a menu stands in the prompt's place. */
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
    else if (said === null) { forgetRunning(id); onScreen.delete(id); screenNone.delete(id); agentsHeard.delete(id); agentsKnown.delete(id); stopped.delete(id); ended.delete(id); inTool.delete(id) }
  }
}

/** When the next count is old enough to be looked at for a lost program. */
function lostDue(): number {
  let due = Infinity
  for (const id of counted()) if (promptAt.get(id) !== heardAt(id) && isLive(id)) due = Math.min(due, heardAt(id) + AGENT_LOST_MS)
  return due
}

/** What two looks both say: of each kind the higher number, and nothing where either says nothing of it. */
function agreed(a: ScreenRunning, b: ScreenRunning): ScreenRunning {
  const higher = (x: number | null, y: number | null): number | null => (x === null || y === null ? null : Math.max(x, y))
  return { agents: higher(a.agents, b.agents), shells: higher(a.shells, b.shells), watchers: higher(a.watchers, b.watchers), total: Math.max(a.total, b.total), ...(a.whole && b.whole ? { whole: true as const } : {}) }
}

/** What a look would make of `held`. Where the screen says its own total, that total: the kinds it names, and the ones
 *  known from the last list where they all fit in what is left, or where only agents were held (else which of them ended
 *  is not known; shells alone the screen would name); the rest as tasks. Else `held` with the kinds the screen speaks of
 *  at its numbers. */
function heldBy(held: RunningCount, said: ScreenRunning): RunningCount {
  if (!said.whole) return { agents: said.agents ?? held.agents, shells: said.shells ?? held.shells, watchers: said.watchers ?? held.watchers }
  let left = said.total
  const take = (n: number): number => { const t = Math.min(n, left); left -= t; return t }
  const named = { agents: said.agents === null ? null : take(said.agents), shells: said.shells === null ? null : take(said.shells), watchers: said.watchers === null ? null : take(said.watchers) }
  const fits = (named.agents === null ? held.agents : 0) + (named.shells === null ? held.shells : 0) + (named.watchers === null ? held.watchers : 0) <= left
  const known = (kind: 'agents' | 'shells' | 'watchers'): number => named[kind] ?? (fits || (kind === 'agents' && held.agents === runningTotal(held)) ? take(held[kind]) : 0)
  const count = { agents: known('agents'), shells: known('shells'), watchers: known('watchers') }
  return { ...count, ...(left > 0 ? { tasks: left } : {}), whole: true }
}

/** A look that said less is made again: the screen is due once more. */
function lookAgain(id: string): void {
  unread.add(id)
  readDue.set(id, { at: Date.now() + HIDDEN_READ_MS })
  armCheck()
}

/** A look at the screen of a session whose events list what runs: a higher count is taken at once, a lower one, or the
 *  same one with fewer agents than are known, once two looks, CHECK_EVERY_MS apart or more, both say less (a footer can
 *  show another line for a moment). A screen that cannot say keeps the count, and a count an agent's end lowered to none
 *  is left to be taken. */
function lookAt(id: string, said: ScreenRunning | null | undefined): void {
  const has = runningTotal(withHeard(id, listed.get(id) ?? onScreen.get(id)?.count ?? NOTHING, Date.now()))
  // A screen that shows something running no longer says nothing runs, whether or not it says all of it.
  if (said && said.total > 0) screenNone.delete(id)
  if (!said || (!said.whole && said.agents === null && said.shells === null && said.watchers === null)) { saidLess.delete(id); return }
  if (noneAt.has(id)) return
  const held = listed.get(id) ?? NOTHING
  const known = knownAgents(id)
  // Which of them the screen let go of at a limit is not known: all that may be no agent stays. A turn hears its agents
  // end, so there the ones known are taken to be still among them (a workflow's end is not heard before the next list).
  // The agents that ended and were still held are what a lower total lets go of first.
  const left = (s: ScreenRunning): number => Math.min(endedOf(id), Math.max(0, has - s.total))
  const others = (s: ScreenRunning): number => (atLimit.has(id) ? Math.max(held.shells + held.watchers, has - known - left(s)) : 0)
  // Where it names its shells and monitors, or says there are none, the rest are agents and workflows.
  const agentsOf = (s: ScreenRunning): number => s.agents ?? (s.shells !== null && s.watchers !== null ? Math.max(0, s.total - s.shells - s.watchers) : null) ?? Math.min(known, Math.max(0, s.total - Math.max(others(s), (s.shells ?? 0) + (s.watchers ?? 0))))
  const fewer = (s: ScreenRunning): boolean => {
    if (s.whole) return s.total < has || (s.total === has && agentsOf(s) < known)
    const next = heldBy(held, s)
    return next.agents < held.agents || next.shells < held.shells || next.watchers < held.watchers || !!held.tasks
  }
  let take = said
  if (fewer(said)) {
    const before = saidLess.get(id)
    const now = Date.now()
    if (!before || now - before.at < CHECK_EVERY_MS) {
      saidLess.set(id, before ? { said: agreed(before.said, said), at: before.at } : { said, at: now })
      lookAgain(id)
      return
    }
    take = agreed(before.said, said)
  }
  saidLess.delete(id)
  if (take.whole) {
    // The ones heard since are not of the stopped. In a turn since, a total too low for both says the screen lets go of
    // the stopped, and what else it counts may be shells of that turn; at the limit nothing new starts. A higher total
    // says nothing of an agent that ended, nor does the same one that names no kind: that end was heard.
    const since = agentsNow(id, Date.now())
    const letGo = take.agents === null && !atLimit.has(id) && take.total < stoppedAtLimit(id) + since
    const same = take.total === has && !atLimit.has(id) && take.agents === null && (take.shells === null || take.watchers === null)
    const agents = take.total > has ? Math.max(known, agentsOf(take)) : letGo ? since : same ? known : agentsOf(take)
    knowAgents(id, agents)
    // The same total holds the ones that ended for a moment, those a list named for a minute; later, others took their place.
    const was = ended.get(id)
    const named = was && Date.now() - was.at < LIMIT_QUIET_MS ? was.listed : 0
    if (take.total < has) ended.set(id, { n: endedOf(id) - left(take), listed: Math.max(0, named - left(take)), at: was?.at ?? 0 })
    else if (take.total > has || (Date.now() - (was?.at ?? 0) >= CHECK_EVERY_MS && !named)) ended.delete(id)
    else if (Date.now() - (was?.at ?? 0) >= CHECK_EVERY_MS) ended.set(id, { n: named, listed: named, at: was?.at ?? 0 })
    const gone = Math.min(stoppedAtLimit(id), Math.max(0, agents - since))
    if (gone > 0) stopped.set(id, gone)
    else stopped.delete(id)
  }
  holdRunning(id, heldBy(held, take))
  if (take.whole && take.total === 0) screenNone.add(id)
  else screenNone.delete(id)
}

/** Whether a session whose turn is not on holds a count its screen may lower. */
function mayLower(): boolean {
  for (const id of listed.keys()) if (!turnOn.has(id) && isLive(id)) return true
  return false
}

/** The harness of a session, where it has anything to read off its screen. A plain terminal's card says nothing of what
 *  runs, so its screen is not read for that. */
export function screenRules(session: Pick<Session, 'provider' | 'shellOnly'> | undefined) {
  const rules = session && tryGetRendererProvider(session.provider ?? DEFAULT_PROVIDER_ID)
  return rules && (rules.footerShown || rules.runningFromScreenOnly || (rules.screenCountsRunning && !session.shellOnly)) ? rules : null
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
    const said = rules.backgroundTasksOnScreen?.(lines)
    if (rules.runningFromScreenOnly && said) {
      const was = onScreen.get(id)?.count ?? NOTHING
      const count = { agents: said.agents ?? was.agents, shells: said.shells ?? was.shells, watchers: said.watchers ?? was.watchers }
      if (runningTotal(count) > 0) onScreen.set(id, { count, run: session.createdAt })
      else onScreen.delete(id)
      publishRunning()
    } else if (rules.screenCountsRunning) {
      lookAt(id, said)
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
    // Read since it was set (the check's own look): not twice in HIDDEN_READ_MS.
    const last = readAt.get(id)
    if (last !== undefined && now - last < HIDDEN_READ_MS) { readDue.set(id, { ...due, at: last + HIDDEN_READ_MS }); continue }
    const rested = (printedAt.get(id) ?? 0) + SCREEN_REST_MS
    // A screen that never rests (a turn's spinner) is read all the same where it counts what runs.
    if (now < rested && !(due.again && screenRules(sessionOf(id))?.screenCountsRunning)) { readDue.set(id, { ...due, at: due.again ? now + CHECK_EVERY_MS : rested, again: true }); continue }
    // No screen there (a batch not yet parsed, a link that is not up): once more, ten seconds on, and then when it is
    // next heard from or comes back.
    if (readTabScreen(id)) continue
    readDue.delete(id)
    if (!due.missed) readDue.set(id, { at: now + HIDDEN_READ_MS, missed: true })
  }
}

/** While no turn is on, a session that holds a count is looked at by the check too: what it holds may end with nothing
 *  printed after it. Not where its screen was read within HIDDEN_READ_MS. */
function lowerByScreen(): void {
  const now = Date.now()
  for (const id of [...listed.keys()]) {
    if (turnOn.has(id) || noneAt.has(id) || !isLive(id)) continue
    const last = readAt.get(id)
    if (last !== undefined && now - last < HIDDEN_READ_MS) continue
    readAt.set(id, now)
    lookAt(id, runningOnScreen(id))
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
  dropAtLimit(now)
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

/** Keep which agents a session has running, from the events that carry an agent's id. A workflow is one, never its
 *  agents: theirs are one entry between them, which no agent's end takes out, so it stays between two of its phases,
 *  until a list says what runs, the run ends, or AGENT_LOST_MS passes with no word of any of them. */
function noteAgent(id: string, e: HookEventSignal, now: number): void {
  if (!e.agentId) return
  const agent = e.workflowAgent ? WORKFLOW_AGENTS : e.agentId
  let agents = agentsHeard.get(id)
  if (!e.workflowAgent && AGENT_END_EVENTS.has(e.event)) {
    // An agent's end with no list (its own turn failed) is told here alone. At the limit the screen may go on listing it.
    // One the last list named is not among the heard: it is one of what is known past them.
    const heard = agents?.delete(agent)
    if (e.event === 'SubagentStop' || atLimit.has(id) || !(heard || knownAgents(id) > agentsNow(id, now))) return
    knowAgents(id, knownAgents(id) - 1)
    ended.set(id, { n: endedOf(id) + 1, listed: (ended.get(id)?.listed ?? 0) + (heard ? 0 : 1), at: now })
    return
  }
  // Only its start adds an agent: its tools' events say nothing of whether its end will be heard.
  if (e.event !== 'SubagentStart' && !agents?.has(agent)) return
  // The agents of a workflow that is known go on being that one; in a turn since it stopped they are a new one's.
  const same = e.workflowAgent && agentsKnown.get(id)?.workflow && (atLimit.has(id) || !stopped.has(id))
  if (!agents?.has(agent) && !same) {
    knowAgents(id, knownAgents(id) + 1, e.workflowAgent || agentsKnown.get(id)?.workflow)
    // It may have taken the place of one that ended.
    const was = ended.get(id)
    if (was?.listed) ended.set(id, { ...was, listed: was.listed - 1 })
  }
  if (!agents) agentsHeard.set(id, (agents = new Map()))
  agents.set(agent, now)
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
  noteTool(id, e, now)
  noteLimit(id, e)
  if (TURN_ON_EVENTS.has(e.event)) {
    // A subagent's tool is work, and says nothing of the main agent's turn.
    if (!e.agentId) { endedUnderAgents.delete(id); turnOn.add(id) }
    // A new prompt has no agent of its own yet: no more are known than what is held (a turn called off tells no end) and
    // those heard of since the screen was last read, which it may not count yet.
    const held = listed.get(id)
    if (e.event === 'UserPromptSubmit' && !e.agentId && held?.whole) {
      const later = [...(agentsHeard.get(id)?.values() ?? [])].filter((at) => at > (readAt.get(id) ?? 0)).length
      knowAgents(id, Math.min(knownAgents(id), runningTotal(held) + later))
    }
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
    if (listed.size === 0 && onScreen.size === 0 && agentsHeard.size === 0 && screenNone.size === 0 && atLimit.size === 0 && agentsKnown.size === 0) return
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
  screenNone.clear()
  atLimit.clear()
  agentsKnown.clear()
  stopped.clear()
  ended.clear()
  inTool.clear()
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
