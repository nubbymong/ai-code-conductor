/**
 * Typing a slash command into Claude Code from outside its terminal: the
 * status strip's Compact (/compact), and its model and effort pills (/model,
 * /effort). A line is typed only into Claude Code's EMPTY prompt, read from the
 * session's live screen (src/shared/claude-screen.ts), at rest or while a turn
 * runs (#880: Claude Code takes what is typed then); on any other screen
 * nothing is typed and the caller is told why, in words for the user.
 * The line and its Enter go in one write. The Enter is a carriage return:
 * Claude Code takes a line feed as a new row of the composer, and the command
 * would stay there unsent.
 *
 * After a line is typed, another line for the same session within
 * CLAUDE_SETTLE_MS is not typed (it is not queued either) and the caller is
 * told so: until the screen has had time to show the first line, it still
 * reads as the empty prompt the first was typed into.
 *
 * The strip's three types also while auto mode's "Run anyway?" box stands over
 * the prompt, as a prompt button's text does: each is the user's own press
 * (only a canvas note, which the app types by itself, waits for that box).
 *
 * An Agent Canvas marker line into a Claude Code session goes through the same
 * gate: main holds the marker and asks, over
 * canvas:claudeMarkerAsk, for a read of the prompt (a probe, nothing typed) or
 * for the line to be typed; this answers from the session's own screen
 * (answerClaudeMarkerAsk), and main keeps the marker held until it is typed
 * or its two-minute bound passes (then the canvas is told it was not sent).
 * A marker already typed reads as typed again and is never typed twice. A
 * marker's line and its Enter go in one write too, but into a tab through the
 * session helper on its machine (the request's `enterApart`, 2.1.3-beta.19
 * section 6.1): there this types the line alone and main types its Enter.
 */
import { claudeImagePlaceholders, claudeReadyEmptyWhy, claudeWhyTag, readClaudeForTyping, readClaudeScreenWhy, type ClaudeScreenReading } from '../../../shared/claude-screen'
import { CLAUDE_MARKER_REFUSED, canvasMarkerLineOk } from '../../../shared/canvas-marker-line'
import type { ClaudeMarkerAnswer } from '../../../shared/types'
import { readSessionScreen, type ScreenLine } from '../../components/terminal/screenRegistry'
import { writeSessionInput } from '../../components/terminal/tmuxWheelScroll'
import { claudeRunAnywayBox, CLAUDE_QUESTION_OVER_PROMPT } from '../../../shared/claude-screen'

export const CLAUDE_NOT_AT_PROMPT = 'Claude Code is not at its prompt, so nothing was sent.'
export const CLAUDE_BUSY_NOW = 'Claude Code is busy with a turn, so nothing was sent.'
export const CLAUDE_TEXT_IN_PROMPT = 'Something is already typed at the Claude Code prompt, so nothing was added.'
export const CLAUDE_SCROLLED_BACK = 'The terminal is scrolled back, so nothing was sent. Scroll to the bottom, then try again.'
export const CLAUDE_SENT_JUST_NOW = 'A command was just sent to Claude Code, so nothing more was sent.'

/** The Enter a line is sent to Claude Code with. */
const CLAUDE_ENTER = String.fromCharCode(13)

/** How long after a typed line the session takes no other. */
export const CLAUDE_SETTLE_MS = 1000

export interface ClaudePromptDeps {
  readScreen: (sessionId: string) => ScreenLine[] | null
  write: (sessionId: string, data: string) => void
  setTimeout: (fn: () => void, ms: number) => unknown
  /** Sessions a line was typed into in the last CLAUDE_SETTLE_MS; the app's
   *  one set when not given. */
  settling?: Set<string>
  /** Canvas markers already typed (answerClaudeMarkerAsk); the app's one set
   *  when not given. */
  typedMarkers?: Set<string>
}

/** The sessions a line was just typed into, app-wide. */
const settlingSessions = new Set<string>()

export const defaultClaudePromptDeps: ClaudePromptDeps = {
  readScreen: readSessionScreen,
  write: writeSessionInput,
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  settling: settlingSessions,
}

export interface ClaudeTyping {
  /** Whether the line was typed. */
  typed: boolean
  /** Why it was not, in words for the user. */
  reason?: string
}

/**
 * Type `line` (a slash command) and its Enter into the session's Claude
 * Code prompt when, and only when, the live screen shows that prompt up and
 * empty, and no line was typed into the session in the last CLAUDE_SETTLE_MS.
 * Otherwise types nothing and says why.
 */
export function typeAtClaudePrompt(
  sessionId: string,
  line: string,
  deps: ClaudePromptDeps = defaultClaudePromptDeps,
): ClaudeTyping {
  const refusal = claudePromptRefusal(sessionId, readClaudeForTyping(deps.readScreen(sessionId)), deps)
  if (refusal) return { typed: false, reason: refusal }
  writeAtClaudePrompt(sessionId, line + CLAUDE_ENTER, deps)
  return { typed: true }
}

/** The write itself, once the screen was read empty: the session
 *  takes no other line for CLAUDE_SETTLE_MS. */
function writeAtClaudePrompt(sessionId: string, line: string, deps: ClaudePromptDeps): void {
  const settling = deps.settling ?? settlingSessions
  settling.add(sessionId)
  deps.setTimeout(() => settling.delete(sessionId), CLAUDE_SETTLE_MS)
  deps.write(sessionId, line)
}

/** Why nothing may be typed into the session's Claude Code prompt now, in
 *  words for the user, from one reading of its live screen (`read`); null
 *  when that reading shows the prompt up and empty and no line was typed
 *  into the session in the last CLAUDE_SETTLE_MS. */
function claudePromptRefusal(sessionId: string, read: ClaudeScreenReading, deps: ClaudePromptDeps): string | null {
  const settling = deps.settling ?? settlingSessions
  if (settling.has(sessionId)) return CLAUDE_SENT_JUST_NOW
  if (read.screen === 'scrolled-back') return CLAUDE_SCROLLED_BACK
  if (read.screen !== 'ready' && read.screen !== 'busy') return CLAUDE_NOT_AT_PROMPT
  if (read.text !== '') return CLAUDE_TEXT_IN_PROMPT
  return null
}

/** 2.1.3-beta.31 (RC1; plan section 3.4): a marker's refusal
 *  with why the screen did not read ready and empty after its words (the why
 *  word and the row counts, never screen text: claudeWhyTag), so main's log
 *  names the rule that held the marker back. A refusal that is not about the
 *  screen (a line just typed) has no tag. One read of the screen gives both
 *  (lane L7 fix round, review NIT). */
function markerRefusal(sessionId: string, deps: ClaudePromptDeps): string | null {
  const lines = deps.readScreen(sessionId)
  const read = readClaudeForTyping(lines)
  // A canvas marker waits for the turn to end; a pick from the strip does not. It waits too while auto mode's "Run
  // anyway?" box stands (#882): a question, which the marker's Enter would end.
  const refusal = read.screen === 'busy' ? CLAUDE_BUSY_NOW : claudePromptRefusal(sessionId, read, deps) ?? (claudeRunAnywayBox(lines) ? CLAUDE_QUESTION_OVER_PROMPT : null)
  if (refusal === null || refusal === CLAUDE_SENT_JUST_NOW) return refusal
  const why = claudeReadyEmptyWhy(read)
  return why === null ? refusal : `${refusal} ${claudeWhyTag(why, read)}`
}

/** No request id or session id is anywhere near this long. */
const MAX_ID = 200
/** How many typed markers are remembered. Main types one at a time per
 *  session, so this is far more than one late answer needs. */
const TYPED_MARKERS_KEPT = 256

/** The canvas markers typed into a session, app-wide. */
const typedMarkerIds = new Set<string>()

function rememberTyped(typed: Set<string>, key: string): void {
  typed.add(key)
  while (typed.size > TYPED_MARKERS_KEPT) {
    const oldest = typed.values().next().value
    if (oldest === undefined) break
    typed.delete(oldest)
  }
}

const idOk = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= MAX_ID

/** How many of Claude Code's image placeholders ("[Image #N]") a prompt's
 *  text holds (ADR-032): shared/claude-screen.ts's, which main also reads a
 *  helper tab's holder screen with (2.1.3-beta.21, plan block 5.1). */
export { claudeImagePlaceholders }

/**
 * Answer one of main's canvas marker requests (canvas:claudeMarkerAsk) from
 * the session's live screen. 'probe': whether Claude Code's prompt reads
 * ready and empty, nothing typed. 'type': the line and its Enter typed, in one
 * write, only if it reads so now (typeAtClaudePrompt, which also keeps the
 * line out of a session another line was just typed into); with `enterApart`
 * (a tab through the session helper, 2.1.3-beta.19 section 6.1) the line
 * alone, and main types its Enter as its own write. A marker already
 * typed (its answer reached main after main stopped waiting) reads as typed
 * for either mode and is not typed again. A request that is not well formed
 * types nothing and answers CLAUDE_MARKER_REFUSED; null when it cannot even
 * be answered.
 */
export function answerClaudeMarkerAsk(raw: unknown, deps: ClaudePromptDeps = defaultClaudePromptDeps): ClaudeMarkerAnswer | null {
  if (!raw || typeof raw !== 'object') return null
  const ask = raw as Record<string, unknown>
  if (!idOk(ask.requestId)) return null
  const requestId = ask.requestId
  // ADR-032 (plan 2.1.3-beta.21 phase 2, 2.1.3): a 'read' for the clipboard
  // paste types nothing and answers only how many image placeholders the
  // prompt shows; ok when the prompt box is found (ready, or busy with a
  // turn). Its line is not read. 2.1.3-beta.31 (plan section 3.4): a prompt
  // box not found answers why, after its words (claudeWhyTag), for main's
  // log and the paste hint (S28).
  if (ask.mode === 'read' && idOk(ask.sessionId) && idOk(ask.markerId)) {
    // `ok` and the why are the screen's reading (Needs you reads them); #880:
    // whether the app may type there, and what stands at the prompt, are said
    // beside them.
    const lines = deps.readScreen(ask.sessionId)
    const read = readClaudeScreenWhy(lines)
    const typing = readClaudeForTyping(lines)
    const up = typing.screen === 'ready' || typing.screen === 'busy'
    const prompt = up ? { images: claudeImagePlaceholders(typing.text), ...(typing.text !== '' ? { draft: true } : {}) } : {}
    if (read.screen !== 'ready' && read.screen !== 'busy') return { requestId, ok: false, reason: `${CLAUDE_NOT_AT_PROMPT} ${claudeWhyTag(read.why ?? 'no-rows', read)}`, ...(up ? { takes: true } : {}), ...prompt }
    return { requestId, ok: true, ...prompt }
  }
  if (!idOk(ask.sessionId) || !idOk(ask.markerId) || (ask.mode !== 'probe' && ask.mode !== 'type') || !canvasMarkerLineOk(ask.line)
    || (ask.enterApart !== undefined && typeof ask.enterApart !== 'boolean')) {
    return { requestId, ok: false, reason: CLAUDE_MARKER_REFUSED }
  }
  const typedMarkers = deps.typedMarkers ?? typedMarkerIds
  const key = JSON.stringify([ask.sessionId, ask.markerId])
  if (typedMarkers.has(key)) return { requestId, ok: true }
  if (ask.mode === 'probe') {
    const refusal = markerRefusal(ask.sessionId, deps)
    return refusal ? { requestId, ok: false, reason: refusal, ...(refusal.startsWith(CLAUDE_BUSY_NOW) ? { turn: true } : {}) } : { requestId, ok: true }
  }
  // One read of the screen decides it (the refusal and its why), and the
  // line is written on it at once: nothing runs between the read and the
  // write, as before, when typeAtClaudePrompt read the screen a second time.
  const refusal = markerRefusal(ask.sessionId, deps)
  if (refusal) return { requestId, ok: false, reason: refusal }
  writeAtClaudePrompt(ask.sessionId, ask.enterApart === true ? ask.line : ask.line + CLAUDE_ENTER, deps)
  rememberTyped(typedMarkers, key)
  return { requestId, ok: true }
}

/** #882: a 'read' also says whether auto mode's "Run anyway?" box stands above
 *  the prompt (Needs you goes by it), read from the same screen in the same turn. */
function withRunAnyway(raw: unknown, answer: ClaudeMarkerAnswer): ClaudeMarkerAnswer {
  const ask = raw as { mode?: unknown; sessionId?: unknown }
  return ask.mode === 'read' && idOk(ask.sessionId) && claudeRunAnywayBox(defaultClaudePromptDeps.readScreen(ask.sessionId)) ? { ...answer, aboveComposer: true } : answer
}

let markerHostArmed = false

/** Answer main's canvas marker requests for the renderer's life. Armed once,
 *  from App's boot effect; idempotent. */
export function setupClaudeMarkerHost(): void {
  if (markerHostArmed) return
  const canvas = window.electronAPI?.canvas
  if (typeof canvas?.onClaudeMarkerAsk !== 'function' || typeof canvas.answerClaudeMarker !== 'function') return
  markerHostArmed = true
  canvas.onClaudeMarkerAsk((raw) => {
    const answer = answerClaudeMarkerAsk(raw)
    if (answer) canvas.answerClaudeMarker(withRunAnyway(raw, answer))
  })
}
