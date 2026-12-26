// The Codex package's door members (2.1.3-beta.18 section 4,
// ADR-030 component rows 3 and 14): how each door of the
// session input module types into a Codex session. The module tested for
// Codex at each of its doors and called the submit primitive itself; it now
// asks the session's own provider, and these map each door to that same
// Codex call (session-screen.ts: submitCodexText, and since 2.1.3-beta.21
// submitCodexClipboard) with the door's own waits, exactly as the module
// handed them before: nothing typed, its order or its timing changed. (The
// image member, over submitCodexImage, went with the path route in
// 2.1.3-beta.22.) They are built over the run screen's
// own primitives (`base`), which index.ts hands in, so a test can hand
// fakes of them.
import type { RunScreenClipboardResult, RunScreenTyping, SessionRunScreen } from '../types'
import type { PromptButtonResult, SubmitNotSentWhy, SubmitTextResult } from '../../../shared/types'
import { CODEX_COMMAND_NAME, CODEX_PERSISTENT_LEVEL, codexPromptKeeps } from '../../../shared/codex-screen'
import { logInfo } from '../../debug-logger'
import { CODEX_EFFORTS } from '../../sanitize-restored-spawn-options'
import { codexTypedText, type ComposerSubmitOptions, type ComposerSubmitResult } from './composer-submit'

/** The run screen's own primitives the door members type through: whether
 *  main reads the session's screen, the submit primitive, and (ADR-032) the
 *  clipboard paste rule. The submit primitive takes the Codex package's own
 *  options (2.1.3-beta.31: `paste` among them, which only the prompt door
 *  sets), a superset of the run screen's. */
export type CodexScreenPrimitives = Required<Pick<SessionRunScreen, 'has'>> & Pick<SessionRunScreen, 'submitClipboard'> & {
  submit(sessionId: string, text: string, opts: ComposerSubmitOptions): Promise<ComposerSubmitResult>
}

/** 2.1.3-beta.31 (plan D24): a prompt sent without the
 *  characters the composer dropped, and how many (`leftOut`). The shared
 *  answer type (PromptButtonResult, src/shared/types.ts) names no count; the
 *  answer carries it whole over IPC, and the command bar reads it
 *  (src/renderer/lib/commandBroadcast.ts, leftOutOf). */
export type PromptSentLeftOut = Extract<PromptButtonResult, { outcome: 'sent' }> & { leftOut: number }

function sentLeftOut(leftOut: number): PromptSentLeftOut {
  return { outcome: 'sent', leftOut }
}

/** 2.1.3-beta.42 (#853): a prompt that was not sent with what was in the way
 *  (`why`), carried whole over IPC as the count above is, and read by the
 *  command bar (commandBroadcast.ts, submitNotSentWhyOf). */
export type PromptNotSentWhy = Extract<PromptButtonResult, { outcome: 'not-sent' }> & { why: SubmitNotSentWhy }

/** Codex's own /model on its line: alone, a model, a level, or both. */
const MODEL_LINE = /^\/model(?: ([A-Za-z0-9][A-Za-z0-9._:-]{0,127}))?(?: --reasoning=([a-z]+))?$/
/** Codex's own /permissions: alone, or one of its own profiles. */
const PERMISSIONS_LINE = /^\/permissions(?: :(?:read-only|workspace|danger-full-access|approve-for-me))?$/

/** #847, #853: Codex's own control lines, the only commands the app types for
 *  the user. /model and /permissions run while a turn does ('take');
 *  /compact and /plan are refused by Codex then ('idle'). Anything else is
 *  null: the door is not a way to type any text. */
export function codexControlLine(command: string): 'take' | 'idle' | null {
  if (command === '/compact' || command === '/plan') return 'idle'
  if (command === '/persistent') return 'take'
  if (PERMISSIONS_LINE.test(command)) return 'take'
  const pick = codexModelPick(command)
  if (!pick) return null
  return pick.level === null || pick.level === CODEX_PERSISTENT_LEVEL || (CODEX_EFFORTS as readonly string[]).includes(pick.level) ? 'take' : null
}

/** What a /model line picks: a model, a reasoning level, both or neither
 *  (the bare line, Codex's own list); null for any other line. */
export function codexModelPick(command: string): { model: string | null; level: string | null } | null {
  const line = MODEL_LINE.exec(command)
  return line ? { model: line[1] ?? null, level: line[2] ?? null } : null
}

/** One line, a slash and a name is Codex's own command, whoever types it: it is confirmed under its popup
 *  (codexCommandTyped), or as a text where none is drawn. A path such as /home/... holds another slash. */
const COMMAND_LINE = new RegExp(`${CODEX_COMMAND_NAME.source}(?: [^\\r\\n]*)?$`)
const commandLine = (text: string): { command?: true } => (COMMAND_LINE.test(text) ? { command: true } : {})

/** #853, #851: what a text does while a turn runs. A plain message goes into
 *  it, as a Claude Code session takes one, whatever its first sign: a folder
 *  path is one (CODEX_COMMAND_NAME says what a command is). A command Codex
 *  does not run in a turn waits for no turn: it gets the ready prompt or is
 *  not sent. */
function turnRule(text: string): { whileWorking?: 'take'; command?: true } {
  if (!CODEX_COMMAND_NAME.test(text.trimStart())) return { whileWorking: 'take' }
  return codexControlLine(text) === 'take' ? { whileWorking: 'take', command: true } : {}
}

/** The door members, over `base`. */
export function codexDoorMembers(base: CodexScreenPrimitives): Required<Pick<SessionRunScreen, 'retry' | 'prompt' | 'marker' | 'ask' | 'clipboard' | 'controlLine' | 'typedText'>> {
  return {
    controlLine: codexControlLine,
    typedText: codexTypedText,
    /** ADR-032 (plan 2.1.3-beta.21 phase 2): Codex's own clipboard image
     *  paste, the key as one write, then its placeholder, then (a press from
     *  outside the terminal, and Snap) the sentence and Enter through the
     *  submit primitive (session-screen.ts, pasteClipboardIntoCodexComposer,
     *  says how). A session whose screen main does not read is not asked
     *  (`no-screen`). */
    async clipboard(sessionId: string, key: string, sentence: string | null, opts: { readyWaitMs: number; placeholderWaitMs: number }, typing?: RunScreenTyping): Promise<RunScreenClipboardResult> {
      if (!base.submitClipboard || !base.has(sessionId)) return { outcome: 'no-screen' }
      // Lane MACP41: a tab on another machine presses its key through the picture's one-use press.
      return base.submitClipboard(sessionId, key, sentence, { readyWaitMs: opts.readyWaitMs, placeholderWaitMs: opts.placeholderWaitMs, ...(typing?.pressKey ? { pressKey: typing.pressKey } : {}) })
    },
    /** The Watchdog's retry: the submit primitive, which types it only at
     *  Codex's ready, empty composer (ready on two reads 300 ms apart), its
     *  Enter only once the text is confirmed on screen, a text not confirmed
     *  taken back with Ctrl+U, and only into the run whose screen it read.
     *  Its wait counts from the door's call (`readyBy`), and `stillWanted`,
     *  the Watchdog's "its incident is still the one it was sent for", goes
     *  with it (PR #746 review). The answer says whether it was delivered. */
    retry(sessionId: string, text: string, opts: { readyWaitMs: number; readyBy: number; stillWanted?: () => boolean }): Promise<SubmitTextResult> {
      // The primitive answers a session whose screen it does not read itself.
      return base.submit(sessionId, text, { readyWaitMs: opts.readyWaitMs, readyBy: opts.readyBy, ...commandLine(text), ...(opts.stillWanted ? { stillWanted: opts.stillWanted } : {}) })
    },
    /** A prompt button's Send (#333): the submit primitive, as canvas notes
     *  and Ask Conductor use it, waiting for the ready, empty composer; its
     *  answer is the answer. A text over the door's `maxCodePoints` is not
     *  handed to it: nothing is typed, and the answer is not sent
     *  (`refused-text`). 2.1.3-beta.31: a text
     *  with a line break, a tab or a character outside the BMP is handed with
     *  `paste`, so the primitive writes it as one bracketed paste and sends
     *  Enter once the composer shows it, as for any text: a written message,
     *  an Announce above all, is sent in a Codex session as in a Claude Code
     *  one. Where the composer drops its characters outside the BMP (an
     *  emoji, on Windows), it is sent without them, and the answer is sent
     *  with their count (`leftOut`, plan D24). A text it still refuses
     *  before typing (another control character, the escape character among
     *  them, or a lone surrogate) is not typed at all, and the answer is not
     *  sent (`refused-text`): written raw, a paste-end sequence inside it
     *  would reach the session as keys (plan section 7, A11). Since
     *  2.1.3-beta.42 (#853) it goes into a running turn as well (turnRule);
     *  one that must wait for the turn says so (`onWaiting`). */
    async prompt(sessionId: string, text: string, opts: { readyWaitMs: number; maxCodePoints: number; enterDelayMs: number; onWaiting?: () => void; stillWanted?: () => boolean }, _typing: RunScreenTyping): Promise<PromptButtonResult> {
      if ([...text].length > opts.maxCodePoints) return { outcome: 'not-sent', reason: 'refused-text' }
      // The primitive answers a session whose screen it does not read itself.
      const result = await base.submit(sessionId, text, {
        readyWaitMs: opts.readyWaitMs, paste: true, explain: true, ...turnRule(text), ...commandLine(text), ...(opts.onWaiting ? { onWaiting: opts.onWaiting } : {}),
        ...(opts.stillWanted ? { stillWanted: opts.stillWanted } : {}),
      })
      // 2.1.3-beta.31 (#538, F6, plan D24): sent without the characters the
      // composer dropped, and the answer counts them, so the bar says so.
      if (result.delivered) return 'leftOut' in result && result.leftOut > 0 ? sentLeftOut(result.leftOut) : { outcome: 'sent' }
      const notSent: PromptButtonResult = { outcome: 'not-sent', reason: result.reason, ...(result.typed ? { typed: true as const } : {}) }
      return result.why ? { ...notSent, why: result.why } as PromptNotSentWhy : notSent
    },
    /** An Agent Canvas marker (WP2 PR 4, P4.1): the submit primitive, which
     *  types it only at Codex's ready, empty composer and submits it once it
     *  is confirmed on screen: Codex never submits one write of a line and
     *  its Enter (PB3). While a turn runs it waits for the turn to end, as a
     *  Claude Code session's does, and that time does not count in the marker
     *  queue's own fallback bound (2.1.3-beta.42, #851). */
    marker(sessionId: string, line: string, opts: { readyWaitMs: number; onWaiting?: () => void }): Promise<SubmitTextResult> {
      // The primitive answers a session whose screen it does not read itself (review A-8).
      return base.submit(sessionId, line, { readyWaitMs: opts.readyWaitMs, whileWorking: 'after', ...(opts.onWaiting ? { onWaiting: opts.onWaiting } : {}) })
    },
    /** Ask Conductor's question (WP2 PR 4, P4.3, row 53): the characters
     *  Codex's prompt would drop are removed first and `removed` told how
     *  many (section 10 question 6, default A), then the submit primitive,
     *  never the raw question and Enter (Codex submits no such write, PB3).
     *  A question with nothing left, or a session whose screen main does not
     *  read, is not delivered. The log names the question by its length
     *  only. One its caller no longer wants is not typed. Never rejects. */
    async ask(sessionId: string, question: string, opts: { readyWaitMs: number; removed: (count: number) => void; stillWanted?: () => boolean }): Promise<SubmitTextResult> {
      let result: SubmitTextResult
      try {
        if (!base.has(sessionId)) {
          result = { delivered: false, reason: 'session-gone' }
        } else {
          const { text, removed } = codexPromptKeeps(question)
          if (removed > 0) opts.removed(removed)
          result = text.trim() ? await base.submit(sessionId, text, { readyWaitMs: opts.readyWaitMs, ...turnRule(text), ...(opts.stillWanted ? { stillWanted: opts.stillWanted } : {}) }) : { delivered: false, reason: 'refused-text' }
        }
      } catch {
        result = { delivered: false, reason: 'session-gone' }
      }
      logInfo(`[codex-ask] ${sessionId}: a question of ${[...question].length} characters ${result.delivered ? 'typed into Codex\'s prompt' : `not delivered (${result.reason})`}`)
      return result
    },
  }
}
