// src/main/session-signals/hooks.ts
// What a hook event means: the one subscriber to the hooks gateway in the main
// process (ADR-030 component row 13; 2.1.3-beta.8, section A2).
//
// Before this module, each consumer subscribed to the gateway on its own: the
// notification rules, the effort tracker, the canvas marker queue's turn
// boundary, the attention dot, the conversation claim (src/main/index.ts) and
// the Watchdog's StopFailure. Each now takes events from here (onHookEvent),
// and this module holds the one gateway subscription. Delivery is what the
// gateway's own fan-out did: every consumer gets every event, once, in the
// order the consumers registered (a Set keeps insertion order, as the
// gateway's subscriber set did), each event to the consumers registered when
// it arrived, and a consumer that throws stops none of the others.
//
// The window's HOOKS_EVENT (four fields: HookEventSignal) and the redaction
// stay in the gateway for the events it takes; nothing here changes what an
// event does. Nobody keeps an event (2.1.3-beta.40, OPT40 PR 4): the one thing
// the app asks of the past, has this session sent any event in its run, is
// answered by a set of session ids here (hooksHeard).
//
// 2.1.3-beta.8, section A4: a second transport. A Claude Code session the
// session helper holds sends its hook events (PreToolUse too, from
// 2.1.3-beta.14) through its holder, and the session helper manager hands
// each one here (helperHookEvent). From 2.1.3-beta.18 (ADR-030 S12) a held
// Codex session does too: its forwarder runs the session helper's hook mode
// named in its launch's environment, and its events take this same path.
// Such an event gets what the gateway gives its own before the same fan-out:
// the transcript path through the same shape filter, the feed entry from the
// gateway's own builder (feedEntryOf: the redaction and the bounding), the mark
// that its session was heard, and HOOKS_EVENT to the window in the same shape.
// It is taken only while the gateway would take its own, read from the
// gateway at each event.
import { hookEventSignal, type HookEvent } from '../../shared/hook-types'
import { IPC } from '../../shared/ipc-channels'
import { onGateway, type HooksGatewayLike } from '../hooks/index'
import { feedEntryOf } from '../hooks/hooks-gateway'
import { sanitiseTranscriptPath } from '../logging/transcript-discovery'
import { logWarn } from '../debug-logger'
import { forTab } from '../log-scope'

/** Where a hook event or a transcript path came from: the hooks gateway, or
 *  a session's holder (the session helper). */
export type HookSignalSource = 'gateway' | 'helper'

export type HookConsumer = (e: HookEvent, source: HookSignalSource) => void

const consumers = new Set<HookConsumer>()

/** Hear every hook event, after the consumers registered before this one.
 *  Returns the unsubscribe. Registering a consumer already registered changes
 *  nothing; one that unsubscribed and registers again goes to the end. */
export function onHookEvent(cb: HookConsumer): () => void {
  consumers.add(cb)
  return () => { consumers.delete(cb) }
}

/** The sessions an event was heard from in their run (any transport): the one
 *  answer the app wants of the events that went by. A run's end (a gateway's
 *  unregisterSession, endHelperHooks) and the hooks switch going off clear it. */
const heard = new Set<string>()

/** Has the session sent any hook event in its run, on either transport? */
export function hooksHeard(sessionId: string): boolean {
  return typeof sessionId === 'string' && heard.has(sessionId)
}

/** The session's run through the hooks gateway is over: it was heard no more. */
function endHeard(sessionId: string): void {
  heard.delete(sessionId)
}

/** The entry for any transport: hand one hook event to every consumer. */
export function hookEvent(e: HookEvent, source: HookSignalSource): void {
  // #849: what a consumer writes for an event is that tab's line.
  forTab(e.sessionId, () => {
    for (const cb of [...consumers]) {
      try { cb(e, source) } catch { /* a consumer that throws must not stop the others */ }
    }
  })
}

let transcriptPathSink: ((sessionId: string, path: string) => void) | null = null

/** Where a transcript path a hook reported goes (main's route, which calls
 *  pty-manager's routeHookTranscriptPath). Set once, at boot. */
export function setHookTranscriptPathSink(sink: ((sessionId: string, path: string) => void) | null): void {
  transcriptPathSink = sink
}

/** A transcript path a transport lifted from a hook event (and passed through
 *  sanitiseTranscriptPath), handed to the route once. A throw reaches the
 *  caller (the supervisor catches it, as before). */
export function transcriptPath(sessionId: string, path: string, _source: HookSignalSource): void {
  transcriptPathSink?.(sessionId, path)
}

let unbind: (() => void) | null = null
/** The gateway this module is subscribed to now (the one onGateway bound). */
let bound: HooksGatewayLike | null = null

/** Subscribe to the hooks gateway, once: to the gateway set now, or when one
 *  is set, and to each gateway set after it (onGateway drops the earlier
 *  subscription). Called once, at boot, by startSessionSignals. */
export function startHookSignals(): void {
  if (unbind) return
  unbind = onGateway((gw) => {
    bound = gw
    const off = gw.subscribe((e) => {
      // An event of a run that is over (its token is gone: the hooks process
      // had it in flight) is still handed on, as it always was, but sets nothing.
      if (e.sessionId && gw.hasSecret(e.sessionId)) heard.add(e.sessionId)
      hookEvent(e, 'gateway')
    })
    gw.setSessionEndedSink(endHeard)
    return () => {
      off()
      gw.setSessionEndedSink(null)
      if (bound === gw) bound = null
    }
  })
}

// ── hook events through the session helper (section A4) ──────────────────────

/** One hook event a session's holder passed on (session-helper/protocol.ts
 *  readEventFrame): the payload as its CLI wrote it (cut by the hook mode
 *  when it was large, which a top-level `"cut": true` says), untrusted text. */
export interface HelperHookEvent {
  kind: string
  payload: Record<string, unknown>
  /** How many events the holder dropped just before this one. */
  lost?: number
}

/** How soon after an agent's end a start that names it is that agent's own
 *  start heard late, where no start of it was heard before the end. */
export const LATE_AGENT_START_MS = 5_000

/** How many agents of one session are remembered, at work and ended each; the
 *  latest are kept. */
export const AGENTS_KEPT = 64

/** What tells an agent's end in place of SubagentStop, when it names the agent
 *  (an agent that failed ends with StopFailure). */
const OTHER_AGENT_ENDS: ReadonlySet<string> = new Set(['Stop', 'StopFailure', 'Interrupt'])

/** Tells an agent's start heard after that agent's own end from a real one.
 *  Claude Code runs the helper's hook of an agent's start in the background
 *  (helper-hook-commands.ts helperHooksBlockFor), so the start can arrive last;
 *  dropped, nothing counts an agent that is gone. An end whose start was heard
 *  is not followed by a late one: a start after it is the agent taken up again,
 *  at once or later. A dropped start was heard too, so an agent that ends and
 *  goes on again and again loses one of its starts at most. */
class AgentStarts {
  private readonly atWork = new Set<string>()
  private readonly endedUnheard = new Map<string, number>()

  /** Whether `e` is such a late start. Each event of the session's run is given
   *  here, in the order it is heard; one that names no agent is never one. */
  isLate(e: HookEvent): boolean {
    const id = e.agentId
    if (!id) return false
    const stopped = e.event === 'SubagentStop'
    if (stopped || OTHER_AGENT_ENDS.has(e.event)) {
      // One heard at work is let go by its SubagentStop only.
      if (!(stopped ? this.atWork.delete(id) : this.atWork.has(id))) {
        this.endedUnheard.delete(id)
        this.endedUnheard.set(id, e.ts)
        if (this.endedUnheard.size > AGENTS_KEPT) this.endedUnheard.delete(this.endedUnheard.keys().next().value as string)
      }
      return false
    }
    if (e.event !== 'SubagentStart') return false
    const endedAt = this.endedUnheard.get(id)
    this.endedUnheard.delete(id)
    this.atWork.add(id)
    if (this.atWork.size > AGENTS_KEPT) this.atWork.delete(this.atWork.keys().next().value as string)
    return endedAt !== undefined && Math.abs(e.ts - endedAt) < LATE_AGENT_START_MS
  }
}

/** Where HOOKS_EVENT goes: the window, as the gateway's own emit sends it.
 *  Set once, at boot. */
let feedEmit: ((channel: string, payload: unknown) => void) | null = null
/** The tabs whose hook events come through their session's holder now
 *  (beginHelperHooks to endHelperHooks), what a live token is on the gateway;
 *  and for each whether its lost events were logged (once a run), and what
 *  tells an agent's late start (AgentStarts). */
const helperRuns = new Map<string, { lostLogged: boolean; agents: AgentStarts }>()

export function setHookFeedEmit(emit: ((channel: string, payload: unknown) => void) | null): void {
  feedEmit = emit
}

/**
 * Whether the app takes hook events now: the gateway this module is bound to
 * is on and listening, so it would take its own (a gateway that is off, one
 * whose child has not bound yet or is restarting, and the never-started one
 * of a boot with the hooks switch saved off, take none). Read live at each
 * helper event and at each switch to the helper (app-wiring.ts), never
 * mirrored from what a toggle once answered: a start that gave up waiting
 * for its child's bind is followed by a bind later, with no toggle.
 */
export function helperHooksTaken(): boolean {
  const s = bound?.status()
  return s?.enabled === true && s.listening === true
}

/**
 * One hook event of `sessionId` (the app's id for the tab) that its holder
 * passed on. In the gateway's order: the transcript path first (lifted before
 * redaction, through sanitiseTranscriptPath; a value that does not pass is
 * dropped and logged by its length only), then the feed entry (the gateway's
 * own feedEntryOf, so the redaction, the bounding and the agent id it lifts
 * for the canvas marker queue are built by that one function on both
 * transports; the kind is the payload's own `hook_event_name`, which
 * readEventFrame checks), the mark that the session was heard, the consumers
 * (the whole entry), and the window (its four fields). Events the holder
 * dropped while no app was attached (`lost`) are logged once per session. None
 * is taken while the gateway would take none (helperHooksTaken).
 *
 * `remote` (2.1.3-beta.18, plan section 3.2): the event of a tab through the
 * session helper on another machine. Its transcript path is a path on that
 * host: display text the consumers compare (the canvas marker queue, the
 * background-context rule), never handed to the transcript binder.
 *
 * An agent's start heard after that agent's own end reaches no consumer and not
 * the window (AgentStarts). The gateway's own hooks run in order and need no
 * such rule.
 */
export function helperHookEvent(sessionId: string, e: HelperHookEvent, opts: { remote?: boolean } = {}): void {
  if (!helperHooksTaken()) return
  const run = helperRuns.get(sessionId)
  if (run && typeof e.lost === 'number' && e.lost > 0 && !run.lostLogged) {
    run.lostLogged = true
    logWarn(`[hooks] the session helper dropped ${e.lost} hook event(s) of ${sessionId} while the app was not attached`)
  }
  const parsed = e.payload
  if (opts.remote !== true) {
    const tp = sanitiseTranscriptPath(parsed.transcript_path)
    if (tp) {
      try { transcriptPath(sessionId, tp, 'helper') } catch { /* discovery sink must not break the hook path */ }
    } else if (parsed.transcript_path !== undefined) {
      logWarn(`[hooks] dropped an unusable transcript_path from the session helper sid=${sessionId} type=${typeof parsed.transcript_path} length=${typeof parsed.transcript_path === 'string' ? parsed.transcript_path.length : 'n/a'}`)
    }
  }
  const entry = feedEntryOf(sessionId, e.kind, parsed)
  if (run?.agents.isLate(entry)) return
  // As the gateway's: an event of a run that is over, or of an id that never
  // began, is still handed on, but sets nothing.
  if (run) heard.add(sessionId)
  hookEvent(entry, 'helper')
  try { feedEmit?.(IPC.HOOKS_EVENT, hookEventSignal(entry)) } catch { /* destroyed window */ }
}

/** The session's hook events come through its holder from now on: a launch
 *  its holder took, a take-over, a remote tab's connection. Before its first
 *  event; again for the same run changes nothing. */
export function beginHelperHooks(sessionId: string): void {
  if (!helperRuns.has(sessionId)) helperRuns.set(sessionId, { lostLogged: false, agents: new AgentStarts() })
}

/** The session's run through the helper is over: it was heard no more, and its
 *  lost-event mark goes, as a gateway session's token goes when it is
 *  unregistered. The hooks switch going off is not this: see dropHeardHooks. */
export function endHelperHooks(sessionId: string): void {
  helperRuns.delete(sessionId)
  endHeard(sessionId)
}

/**
 * The hooks switch went off: no session is heard any more, on either transport
 * and whichever gateway the app runs (the in-process HooksGateway of a boot with
 * the switch saved off and then turned on in Settings, the proxy with its hooks
 * process, the proxy after its fall-back). Nothing is taken while it is off, so
 * what was heard before it says nothing about the run after it. The lost-event
 * marks stay: they belong to a session's run, not to this answer.
 */
export function dropHeardHooks(): void {
  heard.clear()
}

/** Test seam: forget every consumer, the gateway binding, the sink, the
 *  sessions heard and the emit. */
export function _resetHookSignalsForTest(): void {
  consumers.clear()
  if (unbind) { unbind(); unbind = null }
  bound = null
  transcriptPathSink = null
  feedEmit = null
  heard.clear()
  helperRuns.clear()
}

/** beta.34 S2.1.2: whether each of this module's
 *  per-session stores holds `sessionId`, for the teardown ledger only
 *  (tests/unit/sessions/teardown-ledger-part-2.test.ts). Reads; never writes. */
export function hookSignalStoresForTest(sessionId: string): Readonly<Record<string, boolean>> {
  return { heard: heard.has(sessionId), helperRuns: helperRuns.has(sessionId) }
}
