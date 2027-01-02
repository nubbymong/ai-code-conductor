// The Claude Code package's run screen (2.1.3-beta.18 section 4,
// ADR-030 component rows 3 and 14): how each door of the
// session input module types into a Claude Code session, on this computer,
// held by the session helper, or over SSH. These were the module's own
// rules, typed for every session that was not Codex; they moved here as they
// were (every byte, its order and its timing as the module typed them), and
// the module now types them only for a session this package runs. (Since PR
// 763 fix round 9 the retry's Enter is its own write in every tab: see
// retryClaudeLine.)
//
// Main reads no Claude Code screen (S13): `has` is false; open, feed and
// resize do nothing, and close only forgets the session's last retry (the
// PTY manager opens a pane for a Codex run only);
// there is no `submit`, and no Ask member (a question for a running Ask tab
// goes through `prompt`).
// Each member types only through the run its door hands it (RunScreenTyping,
// the module's write port), never through the PTY manager.
import type { HeldScreenRows, RunScreenClipboardResult, RunScreenTyping, ScreenQuestionReading, SessionRunScreen } from '../types'
import type { PromptButtonResult } from '../../../shared/types'
import { claudeImagePlaceholders, claudePromptImages, claudeScreenWhyLog, claudeWhyOfTag, claudeWhyTag, readClaudeForTyping, readClaudeScreenWhy, type ClaudeNotReadyWhy } from '../../../shared/claude-screen'
import { logInfo } from '../../debug-logger'
import { queueClaudeMarkerLine, askClaudePrompt, type ClaudeMarkerEnter, type ClaudeMarkerReader } from '../../canvas/claude-marker-typing'
import type { ClaudeMarkerAnswer } from '../../../shared/types'
import { PROMPT_ENTER_DELAY_MS, REPEAT_WINDOW_MS } from '../../session-input/enter-delay'
import type { PromptRefusalReader } from '../../session-input'
import { randomId } from '../../../shared/id'
import { readsHookReplyBy } from '../../canvas/decision-inbox'
import { pasteKeyTakenWhy } from '../../../shared/clipboard-paste'
import type { HookEvent } from '../../../shared/hook-types'
import { claudeRunAnywayBox, CLAUDE_QUESTION_OVER_PROMPT } from '../../../shared/claude-screen'

/** Each session's last retry, for the repeat window (REPEAT_WINDOW_MS, the
 *  window of the PTY manager's duplicate guard, which caught a repeated line
 *  and Enter while they went in one write; dropped at close). */
const lastRetry = new Map<string, { text: string; at: number }>()

/**
 * The Watchdog's retry, typed at once, as the Watchdog decides: the line,
 * then Enter as its own write `enterDelayMs` after the line's last slice
 * went, and only while the run is still the one the line went to, as a
 * prompt button's Send goes (below). On an SSH Persistent session both
 * writes start with the tmux leave key (#85: the wheel opens tmux's
 * scrollback view there, and copy-mode would swallow the retry; outside it
 * the key does nothing). It answers nothing.
 *
 * Why the Enter goes apart: Claude Code (2.1.332 measured through the session
 * helper, 2.1.330 on Windows) takes a control character as a key only in a
 * read shorter than 64 characters, so a line and its Enter in one write that
 * reached it as one read was typed and not sent. The 2.1.3-beta.18 fix round
 * split a tab through the session helper on its machine (`typing.wholeWrites`,
 * whose holder writes each write whole); PR 763 fix round 9 split every tab,
 * after a local Windows tab took an 85-character retry message as one read
 * (the 2.1.3-beta.19 release smoke re-read): three retries piled up unsent in
 * its input box. Until then every other tab got the line and Enter in one
 * write, the bytes the module's submitLine typed until 2.1.3-beta.18 section 4.
 *
 * The same text asked again within REPEAT_WINDOW_MS is dropped: the
 * line alone is not a submitted write, so the PTY manager's duplicate guard
 * no longer sees it, and two lines then one Enter would send them joined.
 * The line's write is made at once, so one that throws still throws to the
 * Watchdog; an Enter that cannot go is dropped, as the session is gone.
 */
function retryClaudeLine(sessionId: string, text: string, opts: { enterDelayMs: number }, typing: RunScreenTyping): void {
  const now = Date.now()
  const last = lastRetry.get(sessionId)
  if (last && last.text === text && now - last.at < REPEAT_WINDOW_MS) return
  lastRetry.set(sessionId, { text, at: now })
  const data = `${typing.leave}${text}`
  typing.write(data)
  void typing.settled(data, opts.enterDelayMs).then(() => {
    if (typing.live()) typing.write(`${typing.leave}\r`)
  }).catch(() => { /* the session is gone */ })
}

/** How many times a prompt button reads Claude Code's prompt before it gives
 *  up (claudePromptRefusal), and how far apart: a hidden tab's view answers
 *  no screen while a batch of its output is still being parsed, and tmux's
 *  scrollback view takes a moment to close after its leave key. */
export const CLAUDE_PROMPT_READS = 5
export const CLAUDE_PROMPT_READ_GAP_MS = 200

const PROMPT_ON_SCREEN: PromptButtonResult = { outcome: 'not-sent', reason: 'prompt-on-screen' }
const PROMPT_GONE: PromptButtonResult = { outcome: 'not-sent', reason: 'session-gone' }

/**
 * 2.1.3-beta.32, lane L18: a prompt button's refusal for a
 * reading that is not a question, with the why word that was read. The bare
 * reason `prompt-on-screen` says a question or a picker was on the screen
 * (as Codex's own refusal does), so it is given alone only for one
 * ('blocking-words', 'blocking-row'); for any other reading the answer carries
 * its why word too, which the command bar names, so it never says a question
 * was there when none was read. The shared answer type names no why word, so
 * it rides beside it, as a sent answer's `leftOut` count does, and the
 * renderer reads it back only as a word CLAUDE_NOT_READY_WHYS lists.
 */
type ClaudePromptNotUp = Extract<PromptButtonResult, { outcome: 'not-sent' }> & { why: ClaudeNotReadyWhy }

const QUESTION_WHYS: ReadonlySet<ClaudeNotReadyWhy> = new Set<ClaudeNotReadyWhy>(['blocking-words', 'blocking-row'])

/** One reading of the prompt for a prompt button: up, or the why word of a
 *  screen that is not (no-rows when there is no screen to read; null when an
 *  answer that is not up names none), with the reading's row counts for the
 *  log line (0 when the answer gave none); null when nothing answered (no
 *  window, or no answer in CLAUDE_MARKER_ANSWER_MS). */
type PromptReading = { up: boolean; draft?: boolean; why: ClaudeNotReadyWhy | null; rows: number; footerRows: number }

async function readPromptOnce(sessionId: string, typing: RunScreenTyping): Promise<PromptReading | null> {
  if (typing.heldScreen) {
    try {
      const r = readClaudeForTyping((await typing.heldScreen()).lines)
      const up = r.screen === 'ready' || r.screen === 'busy'
      return { up, draft: up && r.text !== '', why: r.why, rows: r.rows, footerRows: r.footerRows }
    } catch { return null }
  }
  const answer = await askClaudePrompt(sessionId, 'read', '', `prompt-${randomId()}`)
  if (!answer) return null
  if (answer.ok || answer.takes) return { up: true, draft: answer.draft === true, why: null, rows: 0, footerRows: 0 }
  const tagged = claudeWhyOfTag(answer.reason)
  return { up: false, why: tagged?.why ?? null, rows: tagged?.rows ?? 0, footerRows: tagged?.footerRows ?? 0 }
}

/** #861: what a screen of the session says of a question: none where its prompt
 *  is up (ready, or busy with a turn), one where a question's or a picker's
 *  words or rows are, else nothing; null where no screen was read. `composer`:
 *  a prompt box is drawn (#871), whatever the screen reads as, so words in it
 *  or under it are a draft's or a hint's: a question takes the prompt's place,
 *  and one drawn under an earlier frame's box raises nothing. `above`: auto
 *  mode's "Run anyway?" box stands over that prompt box (#882). */
function questionReading(up: boolean, why: ClaudeNotReadyWhy | null, box: boolean, above: boolean): ScreenQuestionReading | null {
  const drawn = above ? { composer: true as const, aboveComposer: true as const } : { composer: true as const }
  if (up) return { shows: 'none', ...drawn }
  if (why === 'no-rows') return null
  const shows = why !== null && QUESTION_WHYS.has(why) ? 'question' : null
  return box ? { shows, ...drawn } : { shows }
}

/** #861: that reading of this session's screen now: its holder's where a helper
 *  holds the run (a cut one shows only its bottom rows, so says nothing), else
 *  its terminal view's, asked as every other read of its prompt is. */
async function readClaudeQuestion(sessionId: string, held?: () => Promise<HeldScreenRows>): Promise<ScreenQuestionReading | null> {
  if (held) {
    try {
      const screen = await held()
      if (screen.cut) return null
      const r = readClaudeScreenWhy(screen.lines)
      return questionReading(r.screen === 'ready' || r.screen === 'busy', r.why, r.box === true, claudeRunAnywayBox(screen.lines))
    } catch { return null }
  }
  const answer = await askClaudePrompt(sessionId, 'read', '', `question-${randomId()}`)
  if (!answer) return null
  const tagged = answer.ok ? null : claudeWhyOfTag(answer.reason)
  return questionReading(answer.ok, tagged?.why ?? null, !!tagged?.footerRows, answer.aboveComposer === true) // the window tells of a box only by its rows
}

/** The refusal for a reading that is not up (null: nothing answered), and
 *  its one log line: the why word and the row counts, never any screen text
 *  (claudeScreenWhyLog). No answer, and an answer with no why word, are told
 *  as no-rows: nothing was read. `held` is whether the read was on a held
 *  tab's holder's screen: the log names the door that gave no reading (a
 *  holder's screen that cannot be read is not a view that did not answer). */
function promptNotUp(sessionId: string, read: PromptReading | null, held: boolean): PromptButtonResult {
  const why: ClaudeNotReadyWhy = read?.why ?? 'no-rows'
  const what = read === null ? `no-rows (${held ? 'no reading of its holder\'s screen' : 'no answer from the session\'s view'})`
    : read.why === null ? 'no-rows (an answer with no why word)'
      : claudeScreenWhyLog(read.why, read)
  const said = why === 'text-at-prompt' ? "Claude Code's prompt holds unsent text" : "Claude Code's prompt box was not up"
  logInfo(`[prompt-button] ${sessionId}: ${said}, so nothing was typed: ${what}`)
  if (QUESTION_WHYS.has(why)) return PROMPT_ON_SCREEN
  const notUp: ClaudePromptNotUp = { outcome: 'not-sent', reason: 'prompt-on-screen', why }
  return notUp
}

/**
 * 2.1.3-beta.31, lane L16.4: null when Claude
 * Code's prompt box is up to take a prompt button's text or an Announce,
 * else the answer that says why nothing was typed. Read on the tab's
 * holder's screen when the door hands it (`typing.heldScreen`), else on its
 * terminal view through the renderer (askClaudePrompt's 'read', the clipboard
 * paste's reading). Up is the prompt box drawn, ready or with a turn running
 * (Claude Code queues what is sent then). Not up: a question or a picker in
 * its place (a permission question, the folder trust question, the
 * development channels warning Claude Code shows before a session that loads
 * --dangerously-load-development-channels, whose options a typed digit, y or
 * Enter can choose), no prompt box, or no reading at all: `prompt-on-screen`,
 * and nothing is typed. A view with no screen yet is read again, up to
 * CLAUDE_PROMPT_READS times CLAUDE_PROMPT_READ_GAP_MS apart; so is tmux's
 * scrollback view on a tab whose leave key closes it, after that key (the
 * view hides what is under it, so it is closed and read first, rather than
 * typed through as the Watchdog's retry is). A run that ended or restarted
 * meanwhile answers `session-gone`. Until 2.1.3-beta.31 a prompt button's
 * text and its Enter were typed with no reading at all. Since 2.1.3-beta.32
 * a refusal for a reading that is not a question carries its
 * why word, and every refusal logs it (promptNotUp).
 */
export async function claudePromptRefusal(sessionId: string, typing: RunScreenTyping, sends = false): Promise<PromptButtonResult | null> {
  const held = typing.heldScreen !== undefined
  let left = false
  let last: PromptReading | null = null
  for (let i = 0; i < CLAUDE_PROMPT_READS; i++) {
    if (i > 0) await new Promise<void>((resolve) => { setTimeout(resolve, CLAUDE_PROMPT_READ_GAP_MS) })
    if (!typing.live()) return PROMPT_GONE
    const r = await readPromptOnce(sessionId, typing)
    if (!typing.live()) return PROMPT_GONE
    if (!r) return promptNotUp(sessionId, null, held)
    // #880: an Enter would send the user's unsent text along; text only typed
    // goes beside it and sends nothing.
    if (r.up) return sends && r.draft ? promptNotUp(sessionId, { ...r, why: 'text-at-prompt' }, held) : null
    last = r
    if (r.why === 'scrolled-back' && typing.leave !== '') {
      if (!left) { typing.write(typing.leave); left = true }
      continue
    }
    if (r.why !== 'no-rows') return promptNotUp(sessionId, r, held)
  }
  return promptNotUp(sessionId, last, held)
}

/**
 * A command bar prompt button's Send (#333): the text, then Enter as its own
 * write `enterDelayMs` after the text's last slice went, and only while the
 * run is still the one the text went to; on an SSH Persistent session the
 * Enter's write starts with the leave key too. The Enter never rides in the
 * text's write: #333 reports a session on this computer where such a write
 * was typed and not sent. Since 2.1.3-beta.31 (L16.4) only while Claude
 * Code's prompt box is up (claudePromptRefusal); otherwise nothing is typed
 * and the answer says why.
 */
async function sendClaudePrompt(sessionId: string, text: string, opts: { enterDelayMs: number; stillWanted?: (writing?: boolean) => boolean }, typing: RunScreenTyping): Promise<PromptButtonResult> {
  const refusal = await claudePromptRefusal(sessionId, typing, true)
  if (refusal) return refusal
  // Taken back while its prompt was read: nothing is typed.
  if (opts.stillWanted?.(true) === false) return { outcome: 'not-sent', reason: 'session-gone' }
  const data = `${typing.leave}${text}`
  typing.write(data)
  await typing.settled(data, opts.enterDelayMs)
  if (!typing.live()) return { outcome: 'not-sent', reason: 'session-gone' }
  // Its own write, with the leave key again: the wheel may have opened
  // tmux's scrollback since the text went, and copy-mode would take a bare
  // Enter. Outside copy-mode the key does nothing.
  typing.write(`${typing.leave}\r`)
  return { outcome: 'sent' }
}

/**
 * An Agent Canvas marker: held, in the order handed in, and typed only when
 * the session's own screen reads Claude Code's ready, empty prompt, by the
 * same reading the status strip's controls type through
 * (canvas/claude-marker-typing.ts, which has the renderer type it), and only
 * into the run it was handed for. It answers nothing: a marker the chain
 * drops untyped, or whose Enter below is not typed, is told to its canvas by
 * the chain itself.
 *
 * The renderer types the line and its Enter in one write, but in a tab
 * through the session helper on its machine (`typing.wholeWrites`,
 * 2.1.3-beta.19 section 6.1), for the reason the retry's Enter goes apart
 * there (above): a marker line of 63 characters or more was typed and not
 * sent (an approval line is 59 to 61 characters today, 60 to 62 with its
 * Enter, for versions v1 to v999, so none has reached that yet). There the
 * renderer types the line alone, and this types Enter as its own write
 * PROMPT_ENTER_DELAY_MS after the line's last slice went (the gap the door
 * gives the retry's and a prompt button's Enter), and only while the run is
 * still the one the line went to.
 *
 * 2.1.3-beta.25: that Enter is owed to the session
 * (`typing.owedWrite`), so a tab kept until it is ended (SSH Persistent)
 * that is closed, restarted or quit in the gap lets go of its session only
 * once the Enter went, and the note is sent rather than left typed at the
 * prompt there. While such a let-go waits, the chain does not tell the
 * canvas the note was not sent (`stillGoes`): its Enter's own answer does.
 *
 * 2.1.3-beta.31 (plan D14): on a tab whose holder's
 * screen the door hands (`typing.heldScreen`), the prompt is read there, not
 * on the renderer's view, which may be hidden behind the canvas pane: a
 * probe reads it, and a type reads it again and types the line only while it
 * still reads Claude Code's ready, empty prompt (holderMarkerReader).
 */
function holdClaudeMarker(sessionId: string, line: string, canvasId: string | undefined, typing: RunScreenTyping, waiting?: () => void): void {
  const owed = typing.owedWrite
  const enter: ClaudeMarkerEnter | undefined = !typing.wholeWrites
    ? undefined
    : owed
      ? Object.assign(
        (typedLine: string): Promise<boolean> => owed(`${typing.leave}\r`, typing.settled(typedLine, PROMPT_ENTER_DELAY_MS)),
        { stillGoes: () => typing.lettingGo?.() === true },
      )
      : async (typedLine: string): Promise<boolean> => {
        await typing.settled(typedLine, PROMPT_ENTER_DELAY_MS)
        if (!typing.live()) return false
        typing.write(`${typing.leave}\r`)
        return true
      }
  const reader = typing.heldScreen ? holderMarkerReader(line, typing, enter !== undefined) : undefined
  queueClaudeMarkerLine(sessionId, line, () => typing.live(), canvasId, enter, reader, waiting)
}

/** Why Claude Code's prompt on a holder's screen does not read ready and
 *  empty, in one word, or null when it does (shared/claude-screen.ts, the
 *  reading the renderer's view gets). Throws when the screen cannot be read.
 *  2.1.3-beta.31 (RC1; lane L7): the word is followed by the
 *  rule that held it and the row counts (claudeWhyTag), as the renderer's
 *  answer is, so the typing's "held:" log line names which rule held a
 *  marker on a held tab; never a row's text. */
async function holderNotReady(read: () => Promise<HeldScreenRows>): Promise<string | null> {
  const { lines } = await read()
  const r = readClaudeForTyping(lines)
  // #882: not under auto mode's "Run anyway?" box, a question which the marker's Enter would end.
  if (r.screen === 'ready' && r.text === '') return claudeRunAnywayBox(lines) ? CLAUDE_QUESTION_OVER_PROMPT : null
  if (r.screen !== 'ready') return `${r.screen} ${claudeWhyTag(r.why ?? 'no-rows', r)}`
  return `text at the prompt ${claudeWhyTag('text-at-prompt', r)}`
}

/**
 * 2.1.3-beta.31 (plan D14): a marker's reading of its prompt on the tab's
 * holder's screen (`typing.heldScreen`), answered as the renderer answers
 * (canvas/claude-marker-typing.ts). The type reads the screen again and
 * types the line, through the door's write port and only into the run the
 * door was asked for, only while it still reads ready and empty; then its
 * Enter as its own write PROMPT_ENTER_DELAY_MS after the line's last slice
 * went, unless the chain types that Enter itself (`enterApart`, a tab whose
 * Enter is owed to its session). A screen that cannot be read answers no
 * answer (not ready).
 */
export function holderMarkerReader(line: string, typing: RunScreenTyping, enterApart: boolean): ClaudeMarkerReader {
  const read = typing.heldScreen
  // A reason starts with the screen's word: 'busy' is a running turn.
  const answer = (ok: boolean, reason?: string): ClaudeMarkerAnswer => ({ requestId: 'held-screen', ok, ...(reason !== undefined ? { reason } : {}), ...(reason?.startsWith('busy ') ? { turn: true } : {}) })
  const notReady = async (): Promise<string | null | undefined> => {
    if (!read || !typing.live()) return undefined
    try { return await holderNotReady(read) } catch { return undefined }
  }
  return {
    probe: async () => {
      const why = await notReady()
      return why === undefined ? null : answer(why === null, why ?? undefined)
    },
    type: async () => {
      const why = await notReady()
      if (why === undefined) return null
      if (why !== null) return answer(false, why)
      const data = `${typing.leave}${line}`
      typing.write(data)
      if (!enterApart) {
        await typing.settled(data, PROMPT_ENTER_DELAY_MS)
        if (!typing.live()) return answer(false, 'session gone')
        typing.write(`${typing.leave}\r`)
      }
      return answer(true)
    },
  }
}

// The saved image's path as a bracketed paste (2.1.3-beta.16 X1.2), the
// `image` member, went with the path route in 2.1.3-beta.22 (ADR-032):
// every picture now goes in as Claude Code's own
// clipboard paste (pasteClaudeClipboard, below).

/** ADR-032: how often the clipboard paste reads Claude Code's prompt for its
 *  placeholder (each read is one request to the renderer). */
export const CLAUDE_PLACEHOLDER_POLL_MS = 150

/** What the clipboard paste rule reads and waits with (a test hands fakes). */
export interface ClaudeClipboardDeps {
  /** The image placeholders Claude Code's prompt shows now, or null when the
   *  prompt cannot be read. */
  placeholders: () => Promise<number | null>
  sleep: (ms: number) => Promise<void>
  now: () => number
  /** 2.1.3-beta.31 (RC1; plan S28): why the last count found
   *  no prompt (its why word and counts), or undefined when it found one or
   *  the reader keeps no why. */
  notSeen?: () => ClaudePasteNotSeen | undefined
  /** 2.1.3-beta.31 (lane L7f): the prompts the session's main agent sent from
   *  `at` on, by its UserPromptSubmit hook (`now`'s clock), or undefined when
   *  none went or the app hears no hook of the session. */
  sentSince?: (at: number) => ClaudePromptsSent | undefined
  /** 2.1.3-beta.31 (lane L7f): filled with what the paste saw beside its
   *  answer, for the caller's log line (counts and words only). */
  seen?: ClaudePasteSeen
}

/** 2.1.3-beta.31 (lane L7f): the prompts a session's main
 *  agent sent in a window, by the `prompt` of their UserPromptSubmit hooks as
 *  the app's hook feed carries it (secrets redacted, a long text cut): how
 *  many went, and the most image placeholders ("[Image #N]") one of them
 *  held in the text the feed kept. A text the hook does not carry the
 *  placeholder in, or cut before it, counts none, so `images` only ever
 *  under-counts. */
export interface ClaudePromptsSent {
  prompts: number
  images: number
}

/** 2.1.3-beta.31 (lane L7f): what a paste saw beside its answer, for its log
 *  line: the prompt's pictures falling below the count it started from
 *  (`fell`: the start and the lowest read), the start read after the key
 *  (`late`: that count), the prompts the session sent after the key (`sent`),
 *  a reading after the key that could not find the prompt for any reason but
 *  a question up (`blind`), and whether the hook's word decided the answer
 *  (`byHook`). */
export interface ClaudePasteSeen {
  fell?: { from: number; to: number }
  late?: number
  blind?: boolean
  sent?: ClaudePromptsSent
  byHook?: boolean
  /** #880: the wait ended and whether the picture arrived cannot be told. */
  unsure?: boolean
}

/** 2.1.3-beta.31: why a paste's last reading found no Claude Code prompt:
 *  the why word, the rows read and the rows under the box, and on a holder's
 *  screen its size. Words and counts only, never screen text (A15). */
export interface ClaudePasteNotSeen {
  why: ClaudeNotReadyWhy
  rows: number
  footerRows: number
  /** The holder's screen size, `<cols>x<rows>`; absent on the terminal view. */
  size?: string
}

/**
 * ADR-032 (plan 2.1.3-beta.21 phase 2, 2.1.3): Claude Code's own clipboard
 * image paste. The key goes as ONE write, never inside a bracketed paste, so
 * Claude Code reads it as its key, then reads the clipboard itself. Then the
 * placeholder: a new "[Image #N]" in the prompt, read every
 * CLAUDE_PLACEHOLDER_POLL_MS within `placeholderWaitMs` (the count before the
 * key is the start; when the prompt cannot be read then, the first count read
 * after the key is the start, so a picture already at the prompt is never
 * taken for the new one: review round 1, R1-6). For a
 * session on this computer it is read from the session's terminal view, as
 * canvas markers read it (main reads no Claude Code screen, S13); for a tab
 * through the session helper on its machine whose connection reads its
 * holder's screen (RunScreenTyping heldScreen, 2.1.3-beta.21 plan block 5.1),
 * on that screen (holderPlaceholders). With a `sentence` (a press from outside the terminal, and Snap):
 * a space and the sentence, then Enter as its own write `enterDelayMs` after
 * it, each only while the run is the one the key went to. Without one,
 * nothing more: the user is writing. No placeholder in the wait: nothing more
 * is typed and nothing is taken back (the caller says the picture is on the
 * clipboard). No path anywhere.
 *
 * 2.1.3-beta.31 (lane L7f; the owner's report of 2026-12-08 on
 * beta.30): a prompt the user sends reads empty, so a picture they sent
 * before a reading saw its placeholder never raised the count. The session's
 * UserPromptSubmit hook (`sentSince`, where the app hears the session's
 * hooks) sending a prompt after the key with MORE image placeholders than the
 * count the paste started from says the picture went with it: `placeholder`
 * at once, and nothing more is typed, with a sentence too (it would go on its
 * own, after the picture).
 *
 * #880: at the wait's end the paste answers `no-placeholder` only where the
 * app knows the picture did not arrive: the prompt was read all through and
 * holds no new one, or a question or a picker took the key (its why word).
 * Where it cannot tell (the prompt's pictures fell, a prompt was sent after
 * the key, the start was read only after the key and already held a picture,
 * the prompt could not be read), it answers `placeholder`: nothing more is
 * typed and nothing is said. A sentence still owed then, with no prompt sent
 * after the key, answers `sentence-not-sent`: the stop is said.
 */
export async function pasteClaudeClipboard(key: string, sentence: string | null, opts: { placeholderWaitMs: number; enterDelayMs: number }, typing: RunScreenTyping, deps: ClaudeClipboardDeps): Promise<RunScreenClipboardResult> {
  if (!typing.live()) return { outcome: 'session-gone' }
  let before: number | null = null
  try { before = await deps.placeholders() } catch { before = null }
  if (!typing.live()) return { outcome: 'session-gone' }
  if (typing.pressKey) {
    // Lane MACP41: a tab on another machine presses the key through the picture's one-use press, which
    // writes it to the connection that got file.stored, or says it could not; the wait runs from the write.
    const pressed = await typing.pressKey(key)
    if (pressed !== 'sent') {
      // A program that ended while its key waited ends the link too: that session will not come back,
      // so it says so, not "not connected, retry once back" (as the write port said before this stage).
      if (!typing.live()) return { outcome: 'session-gone' }
      return pressed === 'expired' ? { outcome: 'busy' } : { outcome: 'not-connected' }
    }
  } else {
    typing.write(key)
  }
  const keyAt = deps.now()
  const until = keyAt + Math.max(0, opts.placeholderWaitMs)
  /** The lowest count read below the start, once one was. */
  let low: number | null = null
  /** The start's count, when it was taken from the first reading after the key. */
  let late: number | null = null
  /** A reading after the key could not find the prompt, and not because a
   *  question or a picker had taken the key. */
  let blind = false
  /** The last reading found the prompt. */
  let lastFound = false
  for (;;) {
    await deps.sleep(CLAUDE_PLACEHOLDER_POLL_MS)
    if (!typing.live()) return { outcome: 'session-gone' }
    let shown: number | null = null
    try { shown = await deps.placeholders() } catch { shown = null }
    lastFound = shown !== null
    if (shown !== null) {
      if (before === null) { before = shown; late = shown }
      else if (shown > before) break
      else if (shown < before && (low === null || shown < low)) low = shown
    } else if (!pasteKeyTakenWhy(deps.notSeen?.()?.why)) blind = true
    const sent = deps.sentSince?.(keyAt)
    if (sent && sent.images > (before ?? 0)) {
      if (deps.seen) { deps.seen.sent = sent; deps.seen.byHook = true }
      return { outcome: 'placeholder' }
    }
    if (deps.now() >= until) {
      const lateCount = late ?? 0
      if (deps.seen) {
        if (before !== null && low !== null) deps.seen.fell = { from: before, to: low }
        if (lateCount > 0) deps.seen.late = lateCount
        if (sent) deps.seen.sent = sent
        if (blind) deps.seen.blind = true
      }
      // #880: nothing is said unless the picture is known not to have arrived: the prompt read all through and
      // holding no new one, or a question or a picker that took the key.
      if (low === null && !sent && lateCount === 0) {
        if (lastFound && !blind) return { outcome: 'no-placeholder' }
        const why = lastFound ? undefined : deps.notSeen?.()?.why
        if (why && pasteKeyTakenWhy(why)) return { outcome: 'no-placeholder', why }
      }
      if (deps.seen) deps.seen.unsure = true
      // A sentence still owed, and the user sent nothing themselves: the stop is said.
      return { outcome: sentence !== null && !sent ? 'sentence-not-sent' : 'placeholder', unsure: true }
    }
  }
  if (sentence === null) return { outcome: 'placeholder' }
  const words = ` ${sentence}`
  typing.write(words)
  await typing.settled(words, opts.enterDelayMs)
  if (!typing.live()) return { outcome: 'session-gone' }
  typing.write('\r')
  return { outcome: 'sent' }
}

/** 2.1.3-beta.21 (plan block 5.1): the placeholder count of a held
 *  session's Claude Code prompt, read on its holder's screen (a tab through
 *  the session helper on its machine: RunScreenTyping heldScreen), by the
 *  same reading of Claude Code's prompt box the terminal view gets
 *  (shared/claude-screen.ts). Null when no prompt shows (a failed read
 *  rejects; the rule counts that as no reading). */
export function holderPlaceholders(read: () => Promise<HeldScreenRows>): () => Promise<number | null> {
  return async () => claudePromptImages((await read()).lines)
}

/** A paste's placeholder count, and why its last reading found no prompt. */
export interface ClaudePlaceholderReading {
  placeholders: () => Promise<number | null>
  notSeen: () => ClaudePasteNotSeen | undefined
}

/** 2.1.3-beta.31 (RC1; plan section 3.4): holderPlaceholders,
 *  keeping why its last reading found no prompt, with the holder's size (the
 *  restarts of 6 Dec could leave a holder at a size its tab is not at: the
 *  holder's screen is drawn at its own size, the tab's view may not be). */
export function holderPlaceholderReading(read: () => Promise<HeldScreenRows>): ClaudePlaceholderReading {
  let last: ClaudePasteNotSeen | undefined
  return {
    placeholders: async () => {
      let screen: HeldScreenRows
      try { screen = await read() } catch (err) { last = { why: 'no-rows', rows: 0, footerRows: 0 }; throw err }
      const r = readClaudeForTyping(screen.lines)
      if (r.screen === 'ready' || r.screen === 'busy') { last = undefined; return claudeImagePlaceholders(r.text) }
      last = { why: r.why ?? 'no-rows', rows: r.rows, footerRows: r.footerRows, size: `${screen.cols}x${screen.rows}` }
      return null
    },
    notSeen: () => last,
  }
}

/** The placeholder count of a local session's Claude Code prompt, read from
 *  its terminal view through the renderer (askClaudePrompt's 'read'), keeping
 *  why its last reading found no prompt (the renderer's answer names it after
 *  its words: shared/claude-screen.ts claudeWhyTag). */
function rendererPlaceholders(sessionId: string): ClaudePlaceholderReading {
  const id = `paste-${randomId()}`
  let last: ClaudePasteNotSeen | undefined
  return {
    placeholders: async () => {
      const answer = await askClaudePrompt(sessionId, 'read', '', id)
      if (answer && typeof answer.images === 'number') { last = undefined; return answer.images }
      const tagged = answer ? claudeWhyOfTag(answer.reason) : null
      last = tagged ?? (answer ? undefined : { why: 'no-rows', rows: 0, footerRows: 0 })
      return null
    },
    notSeen: () => last,
  }
}

/** One log line for a paste whose placeholder was not seen: where it was
 *  read, and why the last reading found no prompt (a word and counts, never
 *  screen text). */
function logNotSeen(sessionId: string, held: boolean, notSeen: ClaudePasteNotSeen | undefined): void {
  const where = held ? 'its holder\'s screen' : 'its terminal view'
  const why = notSeen
    ? `${claudeScreenWhyLog(notSeen.why, notSeen)}${notSeen.size ? `, the holder's screen ${notSeen.size}` : ''}`
    : 'the prompt showed no new picture'
  logInfo(`[clipboard-paste] ${sessionId}: no placeholder seen on ${where}: ${why}`)
}

/** 2.1.3-beta.31 (lane L7f): the log line of a paste of which the app cannot
 *  tell whether the picture arrived, so says nothing (counts and words only,
 *  never the prompt's text): each of the reasons it saw (a fall in the
 *  prompt's pictures, prompts the session sent after the key), the start read
 *  after the key that already held a picture (when neither of those), a part
 *  of the wait in which the prompt could not be read, and why the last
 *  reading found none. */
function logUnsure(sessionId: string, held: boolean, seen: ClaudePasteSeen, notSeen: ClaudePasteNotSeen | undefined, owed: boolean): void {
  const where = held ? 'its holder\'s screen' : 'its terminal view'
  const parts: string[] = []
  if (seen.fell) parts.push(`its pictures went from ${seen.fell.from} to ${seen.fell.to}`)
  if (seen.sent) parts.push(seen.sent.prompts === 1 ? 'the session sent a prompt after the key' : `the session sent ${seen.sent.prompts} prompts after the key`)
  if (!seen.fell && !seen.sent && seen.late) parts.push(`the first reading after the key already showed ${seen.late} ${seen.late === 1 ? 'picture' : 'pictures'}`)
  if (seen.blind) parts.push('the prompt could not be read for part of the wait')
  if (notSeen) parts.push(claudeScreenWhyLog(notSeen.why, notSeen))
  logInfo(`[clipboard-paste] ${sessionId}: no new placeholder seen on ${where}, and it cannot be told whether the picture arrived: ${parts.join('; ')}${owed ? '; the sentence was not sent' : ''}`)
}

/** The app's hook events, as session-signals/hooks.ts hands every consumer
 *  (onHookEvent), with the unsubscribe. */
type HookTap = (cb: (e: HookEvent) => void) => () => void

/** 2.1.3-beta.31 (lane L7f): how many image placeholders a UserPromptSubmit
 *  hook's payload, as the hook feed carries it, holds in its `prompt`. None
 *  when it carries no text (the feed stands a stub in for a payload still too
 *  large), and only those in the text it kept when it cut a long one: this
 *  only ever under-counts, and the paste reads a smaller count as "a prompt
 *  went", never as "no picture went". Nothing here is known to be in the
 *  real hook's text, so nothing leans on it being there. */
export function claudeHookPromptImages(payload: Readonly<Record<string, unknown>> | undefined): number {
  const prompt = payload?.prompt
  return typeof prompt === 'string' ? claudeImagePlaceholders(prompt) : 0
}

/** 2.1.3-beta.31 (lane L7f): the prompts `sessionId` sends while a paste
 *  waits, by its main agent's UserPromptSubmit hook (an agent's, with an
 *  agent id, is not the user's prompt), each with when it reached main
 *  (`now`'s clock). `sentSince(at)` answers for those from `at` on: how many
 *  went and the most placeholders one held, or nothing when none did. */
function watchPromptsSent(sessionId: string, tap: HookTap | null, now: () => number): { sentSince: (at: number) => ClaudePromptsSent | undefined; stop: () => void } {
  const sent: Array<{ at: number; images: number }> = []
  let stop: () => void = () => {}
  if (tap) {
    try {
      stop = tap((e) => {
        if (!e || e.sessionId !== sessionId || e.event !== 'UserPromptSubmit') return
        if (typeof e.agentId === 'string' && e.agentId !== '') return
        sent.push({ at: now(), images: claudeHookPromptImages(e.payload) })
      })
    } catch { stop = () => {} }
  }
  return {
    sentSince: (at) => {
      let prompts = 0
      let images = 0
      for (const s of sent) if (s.at >= at) { prompts++; if (s.images > images) images = s.images }
      return prompts > 0 ? { prompts, images } : undefined
    },
    stop: () => { try { stop() } catch { /* already gone */ } },
  }
}

/** The app's hook events once looked up (session-signals/hooks.ts). */
let hookTap: Promise<HookTap | null> | null = null

/**
 * 2.1.3-beta.31 (lane L7f): the app's hook events for a paste's watch:
 * session-signals/hooks.ts onHookEvent, the one subscription to them in main
 * (ADR-030 component row 13). Loaded the first time a paste asks, and only in
 * the app's own process (Electron's main process): that module reaches the
 * app's settings and account modules, which read Electron as they load, and
 * the checks that load this file under plain Node (tests/live/remote-paste.live.ts,
 * tests/unit/remote-helper/no-electron-import.test.ts) have none. Elsewhere
 * none, and a paste reads its prompt alone, as before. In the app the module
 * is loaded at boot, so this resolves before the key.
 */
function claudeHookTap(): Promise<HookTap | null> {
  if (typeof process === 'undefined' || typeof process.versions?.electron !== 'string') return Promise.resolve(null)
  hookTap ??= import('../../session-signals/hooks').then(
    (m) => m.onHookEvent as HookTap,
    () => {
      logInfo('[clipboard-paste] the app\'s hook events could not be read: a paste reads its prompt alone')
      return null
    },
  )
  return hookTap
}

/** Claude Code's clipboard paste for `sessionId`, read on its holder's
 *  screen when the door hands it (typing.heldScreen), else on its terminal
 *  view; a placeholder not seen is logged with its why. 2.1.3-beta.31 (lane
 *  L7f): with the prompts the session sends meanwhile, by its hook. */
async function claudeClipboard(sessionId: string, key: string, sentence: string | null, opts: { placeholderWaitMs: number; enterDelayMs: number }, typing: RunScreenTyping): Promise<RunScreenClipboardResult> {
  const held = typing.heldScreen !== undefined
  const reading = typing.heldScreen ? holderPlaceholderReading(typing.heldScreen) : rendererPlaceholders(sessionId)
  const now = (): number => Date.now()
  const prompts = watchPromptsSent(sessionId, await claudeHookTap(), now)
  const seen: ClaudePasteSeen = {}
  try {
    const result = await pasteClaudeClipboard(key, sentence, opts, typing, { placeholders: reading.placeholders, notSeen: reading.notSeen, sleep: realSleep, now, sentSince: prompts.sentSince, seen })
    if (result.outcome === 'placeholder' && seen.byHook) {
      logInfo(`[clipboard-paste] ${sessionId}: the session's prompt went with an image placeholder after the key (its UserPromptSubmit hook), so the picture is not reported as not shown`)
    } else if (result.outcome === 'no-placeholder') {
      logNotSeen(sessionId, held, reading.notSeen())
    } else if (seen.unsure) {
      logUnsure(sessionId, held, seen, reading.notSeen(), result.outcome === 'sentence-not-sent')
    }
    return result
  } finally {
    prompts.stop()
  }
}

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms) })

/** The Claude Code package's run screen (SessionProvider.runScreen), with
 *  L16.4's reading of whether its prompt is up
 *  to take typed text: the shape session-input reads (PromptRefusalReader,
 *  declared there once), given here. */
export const CLAUDE_RUN_SCREEN: SessionRunScreen & Required<PromptRefusalReader> = {
  open: () => {},
  feed: () => {},
  resize: () => {},
  close: (sessionId) => { lastRetry.delete(sessionId) },
  has: () => false,
  readQuestion: (sessionId, held) => readClaudeQuestion(sessionId, held),
  retry: (sessionId, text, opts, typing) => retryClaudeLine(sessionId, text, opts, typing),
  prompt: (sessionId, text, opts, typing) => sendClaudePrompt(sessionId, text, opts, typing),
  // L16.4: the door's "Type it only" reads the
  // prompt the same way before it types (session-input typePrompt). Not yet
  // a member of SessionRunScreen (providers/types.ts): read where a run
  // screen has it.
  promptRefusal: (sessionId: string, typing: RunScreenTyping) => claudePromptRefusal(sessionId, typing),
  marker: (sessionId, line, opts, typing) => holdClaudeMarker(sessionId, line, opts.canvasId, typing, opts.onWaiting),
  // A held session's placeholder on its holder's screen (2.1.3-beta.21; every
  // held tab's from 2.1.3-beta.31), else on its terminal view.
  clipboard: (sessionId, key, sentence, opts, typing) => claudeClipboard(sessionId, key, sentence, opts, typing),
  // A held terminal's lone Enter typed while it was detached goes this long
  // after the frame before it at the attach again (2.1.3-beta.18 fix round;
  // since 2.1.3-beta.19 section 6.2, each provider's own
  // declaration): Claude Code (2.1.332, measured) takes a control character
  // as a key only in a read shorter than 64 characters, so an image request
  // and its Enter queued during a link drop were typed and not sent once the
  // link was back.
  heldEnterWaitMs: PROMPT_ENTER_DELAY_MS,
}

// 2.1.3-beta.31 (plan section 3.4): Claude Code reads a hook's
// reply (a Stop's `decision: block`, a prompt's added context), so its
// sessions' canvas decisions may be kept with their holder or carried in the
// gateway's reply (canvas/decision-inbox.ts readsHookReply).
readsHookReplyBy(CLAUDE_RUN_SCREEN)
