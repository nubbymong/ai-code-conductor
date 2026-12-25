// src/main/attention-source.ts
// Drives session.needsAttention for provider sessions from hook events instead of
// PTY-output scraping. Replaces the re-fire-prone pulse: detection is now discrete
// events, so leaving/returning to a session does nothing on its own.
//
// #861: one rule for every assistant, and a question keeps Needs you until it is
// answered. What waits is kept per session and agent (`agent_id`; none for the
// main one), and per call where an event names one (attention-state.ts). A
// question raises the mark at once. Only what shows THAT question is over puts it
// out, and another agent's event changes nothing:
//  - the asking agent's own PostToolUse or PostToolUseFailure of that call, and
//    its next PreToolUse only where the question names no call (another call
//    of the agent may run beside the one that asks);
//  - its SubagentStop, and for an MCP server's question its ElicitationResult;
//  - its PermissionDenied of that call (Claude Code's auto mode refused it);
//  - a prompt sent (the asker's own; every question where the CLI's prompts come
//    from its user alone);
//  - the main agent's Stop, for its own questions, and for every one when the
//    Stop says no agent is left at work (background_tasks);
//  - the main agent's Interrupt;
//  - the session's screen showing no question any more (question-watch.ts reads
//    it): neither CLI says when a permission is given, and an approved command
//    that runs on waits for nobody;
//  - the session's run ending (the release table's row idleMarks).
// One question no event tells of is drawn above a free composer after a call was
// refused (#882): a turn's end then looks for it, on the screen.
// What only one CLI needs it declares in its package (SessionProvider
// questionTools and attentionHooks); nothing here asks which CLI a session runs.
import { createHash } from 'node:crypto'
import { onHookEvent } from './session-signals/hooks'
import { pushAttention } from './ipc/channel-handlers'
import { emitInternal } from './internal-events'
import { idleMarks, pendingQuestions, openCalls, clearAttentionState, _clearAllAttentionStateForTest, PENDING_MAX } from './attention-state'
import type { PendingQuestion, OpenCall } from './attention-state'
import type { HookEvent } from '../shared/hook-types'
import type { SessionProvider, ScreenQuestionReading } from './providers/types'
import { hold } from './sessions/release-table'
import { isOpenTab } from './sessions/session-directory'
import { watchQuestionScreen, stopQuestionWatch, forgetQuestionWatch, questionHooksHeard, questionWatchState, setKeptScreenDoor, _clearQuestionWatchesForTest } from './question-watch'
import type { QuestionWatchDeps, QuestionWatchState, QuestionVerdict } from './question-watch'
import { logInfo } from './debug-logger'

// The re-export stays for the tests.
export { clearAttentionState }

// Notification types that mean "the assistant is blocked waiting on the USER" --
// each raises the sidebar attention pulse (#274). The original set was just the
// idle and permission prompts, but Claude Code has since added more
// user-blocking notifications, and a session sitting on ANY of them is the same
// state: it waits, silently, until the user acts.
//   - permission_prompt      a tool use is awaiting the user's Yes/No
//   - idle_prompt            Claude finished ~60s ago; awaiting the next prompt
//   - agent_needs_input      a (sub)agent escalated a decision to the user,
//                            e.g. a subagent that cannot self-approve a command
//   - elicitation_dialog     an MCP tool is asking the user a structured question
//   - elicitation_url_dialog ...via a URL / OAuth-style prompt
// Informational notifications (auth_success, agent_completed,
// elicitation_complete, elicitation_response) are NOT here: they do not block
// the user, so they neither raise nor clear. An unknown type is ignored rather
// than spuriously pulsing.
// Exported for the test that pins them.
export const ATTENTION_NOTIFICATIONS: ReadonlySet<string> = new Set([
  'permission_prompt', 'idle_prompt', 'agent_needs_input', 'elicitation_dialog', 'elicitation_url_dialog',
])
/** The events that are themselves a question to the user. */
export const ATTENTION_RAISE_EVENTS: ReadonlySet<string> = new Set(['PermissionRequest', 'Elicitation'])
/** The events that show someone is acting again, or that a question was answered
 *  or called off: each ends the questions it is about, never another agent's. */
export const ATTENTION_CLEAR_EVENTS: ReadonlySet<string> = new Set([
  'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionDenied', 'ElicitationResult', 'Interrupt',
])

// true = a question, or a turn waiting for its user; false = someone is acting;
// null = the event says neither.
export function attentionForEvent(e: HookEvent): boolean | null {
  if (e.event === 'Notification') {
    const t = (e.payload as { notification_type?: string }).notification_type
    return typeof t === 'string' && ATTENTION_NOTIFICATIONS.has(t) ? true : null
  }
  if (ATTENTION_RAISE_EVENTS.has(e.event)) return true
  if (ATTENTION_CLEAR_EVENTS.has(e.event)) return false
  return null
}

/** What the rule asks of a session's assistant (its package's SessionProvider). */
export type AttentionFacts = Pick<SessionProvider, 'questionTools' | 'attentionHooks'>

export interface AttentionSourceOptions {
  /** The assistant a session runs. Absent, or none known: the neutral rule. */
  assistantOf?: (sessionId: string) => AttentionFacts | undefined
  /** What a session's screen says of a question, by its CLI's own reading
   *  (SessionRunScreen.readQuestion); null when there is no reading. Absent:
   *  no screen is read, and questions end by their events alone. */
  readScreen?: (sessionId: string) => Promise<ScreenQuestionReading | null>
  /** Ask to be told of the runs of a CLI that can ask before its first hook
   *  (SessionRunScreen.onRun). */
  screenRuns?: (sink: (sessionId: string, open: boolean) => void) => void
  /** Test seams. */
  push?: (sessionId: string, needsAttention: boolean, question?: boolean) => void
  setTimer?: (cb: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimer?: (h: ReturnType<typeof setTimeout>) => void
}

/** A digest of what a call was asked to do, to pair a permission request with
 *  its call; undefined where the event carries no input (another machine's
 *  events are cut). A command is compared by its text alone: a request may add
 *  why it asks and what it asks leave for. Anything else by all of its input but
 *  such a reason ('description'). Compared in memory only, never logged. */
function inputOf(e: HookEvent): string | undefined {
  const input = (e.payload as { tool_input?: unknown } | undefined)?.tool_input
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined
  const { description: _why, ...rest } = input as Record<string, unknown>
  // A payload too large for another machine's link says only its size.
  if (Object.keys(rest).join() === 'cut') return undefined
  const asked = typeof rest.command === 'string' ? rest.command : rest
  const sorted = (_k: string, v: unknown): unknown => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v)
  return createHash('sha256').update(JSON.stringify(asked, sorted)).digest('base64')
}

/** What an event says of itself. */
interface Of { agent?: string; turn?: string; tool?: string; callId?: string }

/** A string field of a hook event's payload, or undefined. */
function payloadString(e: HookEvent, key: string): string | undefined {
  const v = (e.payload as Record<string, unknown> | undefined)?.[key]
  return typeof v === 'string' && v ? v : undefined
}

function of(e: HookEvent): Of {
  const agent = (typeof e.agentId === 'string' && e.agentId) || payloadString(e, 'agent_id')
  const turn = payloadString(e, 'turn_id')
  const tool = (typeof e.toolName === 'string' && e.toolName) || payloadString(e, 'tool_name')
  const callId = payloadString(e, 'tool_use_id')
  return { ...(agent ? { agent } : {}), ...(turn ? { turn } : {}), ...(tool ? { tool } : {}), ...(callId ? { callId } : {}) }
}

/** An event of a newer turn than the question's (both known): it is over. */
const newerTurn = (q: PendingQuestion, by: Of): boolean => !!q.turn && !!by.turn && q.turn !== by.turn

/** The kinds of background work at a turn's end that ask nobody anything. */
const ASKS_NOTHING: ReadonlySet<string> = new Set(['shell', 'monitor', 'cloud session', 'MCP task'])

/** A list this long may be a cut one (what is kept of another machine's event,
 *  remote-helper/session-files.ts KEEP_LIST_MAX): it can show an agent at work,
 *  never that there is none. */
export const TASKS_MAY_BE_CUT = 16

/** Whether a turn's end says an agent is still at work: true or false by its
 *  background_tasks, undefined where the list does not say. */
function agentsAtWork(e: HookEvent): boolean | undefined {
  const tasks = (e.payload as { background_tasks?: unknown } | undefined)?.background_tasks
  if (!Array.isArray(tasks)) return undefined
  if (tasks.some((t) => !ASKS_NOTHING.has((t as { type?: string } | null)?.type ?? ''))) return true
  return tasks.length < TASKS_MAY_BE_CUT ? false : undefined
}

const questionsOf = (sid: string): PendingQuestion[] => pendingQuestions.get(sid) ?? []

/** The count of the questions raised (PendingQuestion.seq). */
let raised = 0

/** The release table's held row idleMarks: what a session waits on goes with its
 *  run, and a question still up is taken down with it, as no event of that run
 *  will now. One function for the row, so a tab is held once. */
function releaseAttention(sessionId: string): void {
  const waiting = pendingQuestions.has(sessionId)
  clearAttentionState(sessionId)
  forgetQuestionWatch(sessionId)
  if (!waiting) return
  try { pushAttention(sessionId, false) } catch { /* no window left to tell */ }
}

// S2.9: whatever is kept for a session is let go of at the tab's every cleanup
// walk (release-table.ts), so it goes with the run's resources.
const held = (sid: string): void => hold(sid, 'idleMarks', releaseAttention)

function keepQuestions(sid: string, list: PendingQuestion[]): void {
  if (list.length === 0) { pendingQuestions.delete(sid); return }
  pendingQuestions.set(sid, list.slice(-PENDING_MAX))
  held(sid)
}

function startCall(sid: string, call: OpenCall): void {
  openCalls.set(sid, [...(openCalls.get(sid) ?? []), call].slice(-PENDING_MAX))
  held(sid)
}

function endCalls(sid: string, gone: (c: OpenCall) => boolean): void {
  const rest = (openCalls.get(sid) ?? []).filter((c) => !gone(c))
  if (rest.length) openCalls.set(sid, rest)
  else openCalls.delete(sid)
}

/** The approval a PermissionRequest asks for. It names no call, so it is paired
 *  with the asking agent's open call of that tool and of equal input that no
 *  other question holds; where the events carry no input, with its one open call
 *  of that tool. Where more than one call fits, it may be about any of them. A
 *  CLI that does not wait for its hooks may send the request before that call's
 *  PreToolUse: only a call of the same turn that began within its window is its
 *  own, else the next PreToolUse of equal input is taken as it. With no input
 *  to tell such a CLI's calls apart none is certain: those open, and each that
 *  comes within the window, may be the one. */
function approvalFor(sid: string, by: Of, e: HookEvent, facts: AttentionFacts | undefined): PendingQuestion {
  const window = facts?.attentionHooks?.ownCallWindowMs
  const input = inputOf(e)
  const taken = new Set(questionsOf(sid).map((q) => q.callId))
  let fits = [...(openCalls.get(sid) ?? [])].reverse().filter((c) => {
    if (c.agent !== by.agent || c.tool !== by.tool || (c.callId && taken.has(c.callId))) return false
    if (window === undefined) return true
    const gap = e.ts - c.at
    return !!c.turn && c.turn === by.turn && !!c.tool && Number.isFinite(gap) && gap >= 0 && gap <= window
  })
  if (input !== undefined) {
    const equal = fits.filter((c) => c.input === input)
    if (equal.length > 0) fits = equal
    // Every open one was asked for something else: its own call is still to come.
    else if (window !== undefined && fits.every((c) => c.input !== undefined)) fits = []
  }
  const among = new Set(fits.flatMap((c) => (c.callId ? [c.callId] : [])))
  if (window !== undefined && input === undefined) return { kind: 'approval', ...by, ...(among.size ? { among } : {}), awaitingOwnPre: true, joinUntil: e.ts + window }
  if (fits.length > 1) return { kind: 'approval', ...by, among }
  const own = fits[0]
  return { kind: 'approval', ...by, ...(own?.callId ? { callId: own.callId } : {}), ...(window !== undefined && !own ? { awaitingOwnPre: true, input } : {}) }
}

/** Arm the mark for a finished turn of a CLI that says nothing of its own. */
function armWaitingMark(sid: string, ms: number, opts: AttentionSourceOptions): void {
  const push = opts.push ?? pushAttention
  const clearTimer = opts.clearTimer ?? ((h: ReturnType<typeof setTimeout>) => clearTimeout(h))
  const setTimer = opts.setTimer ?? ((cb: () => void, wait: number) => setTimeout(cb, wait))
  const h = setTimer(() => {
    if (idleMarks.get(sid)?.handle !== h) return
    idleMarks.delete(sid)
    // Still such a session: a closed tab, or one respawned as another kind, is not marked.
    if (opts.assistantOf?.(sid)?.attentionHooks?.waitingMarkAfterTurnMs === undefined) return
    push(sid, true, pendingQuestions.has(sid))
    // P3.10 round 1 (S5): the notification rules get what an idle_prompt
    // notification gives them (channel-rules notificationRuleContext), so the
    // Attention Pulse rule treats every assistant alike.
    try { emitInternal('attention:idle-prompt', { sessionId: sid }) } catch { /* a rule never stops the mark */ }
  }, ms)
  ;(h as { unref?: () => void }).unref?.()
  idleMarks.set(sid, { handle: h, clear: clearTimer })
  held(sid)
}

function dropWaitingMark(sid: string): void {
  const mark = idleMarks.get(sid)
  if (!mark) return
  idleMarks.delete(sid)
  mark.clear(mark.handle)
}

/** What a session's screen says of a question (question-watch.ts read it): the
 *  one door for it.
 *  A question no hook tells of (a CLI's, before its conversation starts) is
 *  raised and ended by the screen alone; so is one on the screen of a session
 *  this app did not start, where the CLI's prompt is not and while no hook has
 *  told of one (#871), and an event that tells of it then takes its place at
 *  once (a notice does not: it names no call and repeats a question kept). A
 *  question of the hooks is over once a screen that had shown a question
 *  shows none; a screen that shows one leaves
 *  every question as it was. A box above the composer (#882) is a question of
 *  the screen too, raised where something was refused (or the app did not start
 *  the session) once no hooked question is open. With more than one open, the next is shown once the
 *  first is answered, so they end only when one more reading, a moment later and
 *  whether or not more was drawn, shows none either. A question no reading has
 *  shown ends at the last of the reads a key brought, if that shows none. */
export function noteScreenQuestion(sid: string, reading: ScreenQuestionReading, asOf: number, state: QuestionWatchState, opts: AttentionSourceOptions = {}): QuestionVerdict {
  const push = opts.push ?? pushAttention
  let list = questionsOf(sid)
  const onScreen = list.some((q) => q.kind === 'screen')
  // On a session this app did not start, only where the CLI's prompt is not on the screen: its words above a prompt are a reply's.
  const beside = reading.aboveComposer === true && (!!state.refused || state.unheard === true) && !list.some((q) => q.kind !== 'screen')
  // A box seen counts as something refused from then on, so a question that takes its place does not lose it.
  if (beside) state.refused ??= 'main'
  const raise = beside || reading.unhooked === true || (state.unheard === true && reading.shows === 'question' && !reading.composer)
  if (raise && !onScreen) {
    list = [...list, { kind: 'screen', seq: ++raised, ...(beside ? { aboveComposer: true as const } : {}) }]
    keepQuestions(sid, list)
    logInfo(`[attention] ${sid}: its screen shows a question no hook tells of`)
    push(sid, true, true)
  } else if (beside && list.some((q) => !q.aboveComposer)) {
    // #882: the question kept from the screen alone is the box's now: one the user's prompt ends.
    list = list.map((q) => (q.kind === 'screen' ? { ...q, aboveComposer: true as const } : q))
    keepQuestions(sid, list)
  } else if (!raise && onScreen && (reading.shows !== null || reading.composer)) {
    list = list.filter((q) => q.kind !== 'screen')
    keepQuestions(sid, list)
    if (list.length === 0) push(sid, false)
  }
  if (reading.composer) state.start = false
  // A box that stands is read at each output, so it cannot outstay the screen.
  if (beside) return 'again'
  const hooked = list.filter((q) => q.kind !== 'screen')
  // A run's own start is read until its composer is seen. A session this app did not start is read as a waiting question is,
  // never for as long as nobody is there: what says neither counts, and a question seen waits for a key or an event.
  const otherwise: QuestionVerdict = state.start && !state.unheard ? 'again' : 'done'
  if (reading.unhooked) return otherwise
  if (reading.shows === 'question') {
    for (const q of hooked) if ((q.seq ?? 0) <= asOf) q.shown = true
    state.noneOnce = false
    return otherwise
  }
  // Neither: the screen does not say. A waiting question counts such a reading
  // as it does one that has not seen it, so a screen that draws on is not read
  // for ever; so does a session this app did not start. A run's start is watched
  // as before.
  if (reading.shows === null) return state.unheard ? 'unseen' : state.start || hooked.length === 0 ? otherwise : 'unseen'
  const byKey = state.unseenOver
  // `shown` is only ever set by a reading asked after the question came.
  const gone = new Set(hooked.filter((q) => q.shown || (q.seq ?? 0) <= (byKey ?? 0)))
  if (gone.size === 0) return hooked.length > 0 ? 'unseen' : otherwise
  // A key's reads have shown none several times over, so they need no more.
  if (state.many && !state.noneOnce && byKey === undefined) {
    state.noneOnce = true
    return 'once'
  }
  const left = list.filter((q) => !gone.has(q))
  keepQuestions(sid, left)
  if (left.length === 0) push(sid, false)
  // A box under the question just answered is raised by this same reading.
  if (left.length === 0 && reading.aboveComposer) return noteScreenQuestion(sid, reading, asOf, state, opts)
  return left.some((q) => q.kind !== 'screen') ? 'unseen' : otherwise
}

/** A session's watch of its screen: its reading, and this module's door. */
function screenWatch(sid: string, read: NonNullable<AttentionSourceOptions['readScreen']>, opts: AttentionSourceOptions): QuestionWatchDeps {
  const apply: QuestionWatchDeps['apply'] = (reading, asOf, state) => {
    const verdict = noteScreenQuestion(sid, reading, asOf, state, opts)
    // With no question left the watch goes (unless a run's start is watched), so a later key reads nothing.
    if (questionsOf(sid).length === 0) {
      // #882: a box may be drawn a moment after its turn's end: it is looked for as a question not yet seen is.
      if (state.refused && verdict === 'done') return 'unseen'
      stopQuestionWatch(sid)
    }
    return verdict
  }
  const unseen = (): boolean => questionsOf(sid).some((q) => q.kind !== 'screen' && !q.shown)
  return { read: () => read(sid), asOf: () => raised, unseen, apply }
}

/** Route one hook event to the attention flasher. Exported for tests. */
export function routeAttentionEvent(e: HookEvent, opts: AttentionSourceOptions = {}): void {
  const verdict = attentionForEvent(e)
  const turnEnd = e.event === 'Stop' || e.event === 'StopFailure'
  if (verdict === null && !turnEnd && e.event !== 'SubagentStop') return
  const push = opts.push ?? pushAttention
  const sid = e.sessionId
  const facts = opts.assistantOf?.(sid)
  const by = of(e)
  // Something happened after a finished turn: its mark is not wanted now. (A
  // sub-agent finishing says nothing of the main agent's turn.)
  if (e.event !== 'SubagentStop') dropWaitingMark(sid)
  const before = questionsOf(sid)
  // Which of the waiting questions this event answers, and what it asks itself.
  let over: (q: PendingQuestion) => boolean = () => false
  let asks: PendingQuestion | undefined
  // #882: the user's own prompt, which ends a box above the composer.
  let userSent = false

  switch (e.event) {
    case 'PermissionRequest':
      asks = approvalFor(sid, by, e, facts)
      break
    case 'Elicitation':
      asks = { kind: 'elicitation', ...by }
      break
    case 'Notification':
      // A finished turn waiting for the next prompt is no question.
      if ((e.payload as { notification_type?: string }).notification_type === 'idle_prompt') {
        push(sid, true, before.length > 0)
        return
      }
      // It names no call, and repeats a question already kept: not a box above the composer (#882), which no hook tells of.
      if (before.some((q) => !q.aboveComposer)) { push(sid, true, true); return }
      asks = { kind: 'notice', ...by }
      break
    case 'PreToolUse': {
      const input = inputOf(e)
      startCall(sid, { ...by, at: e.ts, ...(input !== undefined ? { input } : {}) })
      const asksByTool = by.tool !== undefined && facts?.questionTools?.includes(by.tool) === true
      if (asksByTool) asks = { kind: 'ask', ...by }
      const mayBeOwn = (q: PendingQuestion): boolean => q.agent === by.agent && !newerTurn(q, by) && !(q.tool && by.tool && q.tool !== by.tool)
      // The approval that came before this call's PreToolUse takes it as its own, once.
      const early = asksByTool ? undefined : before.find((q) => q.awaitingOwnPre && q.joinUntil === undefined && mayBeOwn(q) && !(q.input && input && q.input !== input))
      if (early) {
        early.awaitingOwnPre = false
        delete early.input
        if (by.callId) early.callId = by.callId
      }
      // With no input, each that comes in an approval's window may be the call it asks for.
      if (by.callId) for (const q of before) if (q.joinUntil !== undefined && e.ts <= q.joinUntil && mayBeOwn(q)) (q.among ??= new Set()).add(by.callId)
      const beside = facts?.attentionHooks?.ownCallWindowMs !== undefined
      over = (q) => {
        if (q.agent !== by.agent) return false
        if (newerTurn(q, by)) return true
        // Calls run beside a waiting approval there: only a newer turn ends it here.
        if (q.kind === 'approval' && beside) return false
        // A question whose own call is known, or that may be any of several
        // open ones: another call of the agent beside it answers nothing.
        return !q.callId && !q.among
      }
      break
    }
    case 'PostToolUse':
    case 'PostToolUseFailure':
    case 'PermissionDenied':
      endCalls(sid, (c) => c.agent === by.agent && (!by.callId || !c.callId || c.callId === by.callId))
      if (e.event === 'PermissionDenied' && opts.readScreen) {
        // #882: Claude Code may draw a box for it once the turn ends, which no event tells of.
        const state = questionWatchState(sid, screenWatch(sid, opts.readScreen, opts))!
        state.refused = by.agent || state.refused === 'agent' ? 'agent' : 'main'
        held(sid)
      }
      over = (q) => {
        // A denied call never ran, so no MCP server asked anything from it.
        if (q.agent !== by.agent || (e.event === 'PermissionDenied' && q.kind === 'elicitation')) return false
        if (newerTurn(q, by)) return true
        // Which of several calls it asks for is not known: the end of one of
        // them ends nothing, and only when all have ended is it over. While its
        // own may still be to come and the screen has shown it, the screen says.
        if (q.among) return !!by.callId && q.among.delete(by.callId) && q.among.size === 0 && !(q.shown && q.joinUntil !== undefined && e.ts <= q.joinUntil)
        // A call that ran beside the waiting one finished.
        if (q.awaitingOwnPre && by.callId) return false
        return !(q.callId && by.callId && q.callId !== by.callId)
      }
      break
    case 'ElicitationResult': {
      const answered = before.find((q) => q.kind === 'elicitation' && q.agent === by.agent)
      over = (q) => q === answered || (q.kind === 'notice' && q.agent === by.agent)
      break
    }
    case 'UserPromptSubmit': {
      // A CLI may send this by itself (a sub-agent reporting back), so it answers
      // the sender's own questions, and every one only where the CLI says so.
      const all = by.agent === undefined && facts?.attentionHooks?.promptIsAlwaysTheUsers === true
      endCalls(sid, (c) => all || c.agent === by.agent)
      over = (q) => all || q.agent === by.agent
      // #882: a prompt the CLI makes itself is not the user's, by its package's reading. Another machine's comes without its
      // text, and may then be a sub-agent reporting back where a sub-agent's call was refused.
      const state = questionWatchState(sid)
      const said = payloadString(e, 'prompt')
      userSent = by.agent === undefined && (said === undefined ? state?.refused !== 'agent' : !facts?.attentionHooks?.promptIsItsOwn?.(said))
      if (userSent && state) delete state.refused
      break
    }
    case 'SubagentStop':
      if (!by.agent) return
      endCalls(sid, (c) => c.agent === by.agent)
      over = (q) => q.agent === by.agent
      break
    case 'Interrupt': {
      if (by.agent) return
      endCalls(sid, (c) => c.agent === undefined)
      // It names no call: at another agent's question, the screen says what was answered.
      over = (q) => q.agent === undefined
      break
    }
    case 'Stop':
    case 'StopFailure': {
      if (by.agent) return
      const work = agentsAtWork(e)
      endCalls(sid, (c) => work === false || c.agent === undefined)
      // A question told by a notification alone may be a sub-agent's: it stays while one is at work.
      over = (q) => work === false || (q.agent === undefined && !(q.kind === 'notice' && work === true))
      const wait = facts?.attentionHooks?.waitingMarkAfterTurnMs
      if (wait !== undefined && e.event === 'Stop') armWaitingMark(sid, wait, opts)
      break
    }
  }

  // A question on the screen is answered by the screen alone (a box above the composer by the user's prompt too); an event that
  // asks one takes its place at once.
  const left = before.filter((q) => (q.kind === 'screen' ? !asks && !(userSent && q.aboveComposer) : !over(q)))
  const answered = left.length < before.length
  if (asks) {
    left.push({ ...asks, seq: ++raised })
    questionHooksHeard(sid)
  }
  keepQuestions(sid, left)
  if (asks) push(sid, true, true)
  else if (left.length === 0 && (verdict === false || answered)) push(sid, false)
  // A permission given sends no event: while a question waits, an event that
  // leaves it is followed by a look at the screen. A question only the screen told
  // of is ended by that look alone, and what answered it may be drawn already.
  const hooked = left.filter((q) => q.kind !== 'screen').length
  // #882: after a refusal, a turn's end (or a question answered) looks for the box.
  const look = !!questionWatchState(sid)?.refused && (turnEnd || e.event === 'SubagentStop' || answered)
  if (left.length === 0 && !look) stopQuestionWatch(sid)
  else if (opts.readScreen) watchQuestionScreen(sid, screenWatch(sid, opts.readScreen, opts), { now: !!asks || hooked === 0, open: hooked })
}

/** Test seam: drop every waiting mark and question, and allow a fresh start. */
export function _resetAttentionSourceForTest(): void {
  _clearAllAttentionStateForTest()
  _clearQuestionWatchesForTest()
  setKeptScreenDoor(null)
  started = false
}

let started = false
export function startAttentionSource(opts: AttentionSourceOptions = {}): void {
  if (started) return
  started = true
  // The gateway's events, from the session signals module (ADR-030 row 13).
  onHookEvent((e) => routeAttentionEvent(e, opts))
  const read = opts.readScreen
  if (!read) return
  // #871: a session this app did not start may stand at a question no event of this run tells of. A tab closed since gets no
  // watch; held first, so its close lets go of one that stands.
  setKeptScreenDoor((sessionId) => {
    if (!isOpenTab(sessionId)) return
    held(sessionId)
    const open = questionsOf(sessionId).filter((q) => q.kind !== 'screen').length
    watchQuestionScreen(sessionId, screenWatch(sessionId, read, opts), { now: true, start: true, unheard: true, open })
    // A question its hooks told of before this (an event its holder kept): they are heard.
    if (open) questionHooksHeard(sessionId)
  })
  opts.screenRuns?.((sessionId, open) => {
    if (open) { held(sessionId); watchQuestionScreen(sessionId, screenWatch(sessionId, read, opts), { start: true }); return }
    // The run is over: a question only its screen told of is over with it.
    forgetQuestionWatch(sessionId)
    const list = questionsOf(sessionId)
    const left = list.filter((q) => q.kind !== 'screen')
    if (left.length === list.length) return
    keepQuestions(sessionId, left)
    if (left.length === 0) (opts.push ?? pushAttention)(sessionId, false)
  })
}
