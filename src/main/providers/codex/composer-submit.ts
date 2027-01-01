// The submit primitive (WP2 PR 4, P4.1; completion plan 9.4 P4.1 and the PR 4
// VM probes PB3 and PB9): the one way main types a text into a Codex session's
// composer and submits it. The canvas marker queue uses it for a Codex
// session, and Ask Conductor's carrier (P4.3) reuses it, as do a command bar
// prompt button (#333), since 2.1.3-beta.10 section A2 the Watchdog's retry
// (both through src/main/session-input), and since 2.1.3-beta.21 (ADR-032)
// the clipboard paste for the sentence after a picture's placeholder
// (./session-screen.ts, pasteClipboardIntoCodexComposer), which asks for no
// take-back. (The 2.1.3-beta.17 C6 image path rule that used it the same way
// went with the path route in 2.1.3-beta.22.)
//
// PURE: the rule only. The session's screen, its writer, its liveness and the
// clock are injected (the driver is ./session-screen.ts, which reads a bounded
// headless pane fed by the session's own output, or, from 2.1.3-beta.14 B2,
// the screen of the session helper's holder for a session it holds). The one rule that
// types a text into Codex (2.1.3-beta.42, #853): the window's own copy
// (src/renderer/providers/codex/composer.ts) went then, and the Watchdog's in section A2.
// Two checks of the screen stand beside it in main, for what is not this rule's
// text: the picture key (./session-screen.ts) and the Watchdog's hold before it
// hands a line here (src/main/watchdog/codex-patterns.ts). The meta test
// codex-one-typing-door names both.
//
// The rule, from the probes of the real 0.153.4 and 0.155.1 TUIs:
//  - one write of a text and Enter never submits; the text in one write, then
//    Enter as its own write once the text is drawn, submits byte-exact (PB3);
//  - up to 1,000 code points the text is drawn in the composer (wrapped in a
//    narrow pane); from 1,001 it is folded into "[Pasted Content N chars]",
//    N in code points (PB9);
//  - the composer is at most the pane's rows minus 4 high; a taller text
//    scrolls inside it and cannot be confirmed on screen (PB9);
//  - a long text is drawn late, on Windows seconds late and later the longer
//    it is (#864, submitFoldedConfirmMs), and the composer looks empty
//    meanwhile; an Enter sent before the draw is swallowed (PB9);
//  - a long text written plain reaches Codex as keys and can be folded into
//    several pieces, which never confirm, so past 1,000 code points it is one
//    bracketed paste (#864);
//  - Ctrl+U clears the composer in every state; Ctrl+C QUITS Codex when the
//    composer is empty as the key is handled, so it is never sent (PB9);
//  - characters outside the Basic Multilingual Plane are dropped by the
//    composer itself (PB3), so a text holding one cannot be confirmed.
// CODEX177 (2.1.3-beta.37), from Codex's source (rust-v0.177.1) and the F6
// check's Windows reds on 0.177.1: a text that reaches Codex as keys is a
// paste burst, and an Enter no later than 120 ms after its last key is a
// line break, not a submit; since Codex 0.174.0 that holds after the text is
// drawn too. So Enter goes SUBMIT_ENTER_AFTER_SHOWN_MS after the first read
// that shows the text, and the answer is delivered only once the composer
// reads empty after it (step 5).
//
// 2.1.3-beta.42 (#853, #851): a caller says what its text does while a turn
// runs (`whileWorking`). 'after' waits for the turn to end; 'take' types it
// into the turn, where Codex can take it, by the turn rule (typeIntoTurn):
// "/" first; then Backspace and the text as one paste; then Delete and Enter
// in one write; each write only once the one before is shown, and no later
// than TURN_HOLD_MS after the last read that did not yet show it. A "/" not
// shown in time may only be late, so it is taken back by a Backspace written
// behind it, never taken as gone because the composer reads empty (SLSH44).
// A question of Codex's must not be answered by any of the three writes. The
// approval of a command, of an edit or of more rights holds its keys for a
// second after it comes up and after each key, and takes no paste. A tool
// server's approval holds nothing, and before 0.179.0 a question with choices
// does not either. So each key has its own work: the "/" answers nothing and
// the read after it shows a question that has come up, before the text; that
// read is made again before the Enter; and the Delete in front of the Enter
// clears a choice that is not held. The held-turn cases of the
// codex-conformance job run this on the real Codex.
//
// 2.1.3-beta.45: a busy computer. One rule for every answer of the turn rule
// that types again or waits: A TRY COUNTS ONLY WHERE THE APP LOOKED IN TIME
// AND CODEX DID NOT SHOW WHAT IT SHOULD (the "/" on a box read in time, or
// gone once its Backspace went; the whole text within its own wait; a text
// that fits the view). Where no read answered in time, nothing was learned
// about Codex: what was typed is taken back once a screen is read, and the
// text is typed again inside the turn, not counted. It goes again after a
// pause that grows (TURN_AGAIN_PAUSES_MS, the run's keys given up meanwhile),
// until it goes or its longest wait is over. It stops sooner for what a read
// showed or what happened: a question, a list, the user's text or key, the run
// ended, the press taken back, or a take-back the screen does not show done. A
// read that gives no screen neither starts nor ends a take-back's wait for the
// box to read clear, nor the wait for the ready prompt that follows a pause:
// the longest wait bounds those. After a "/" missing on a box read in time (a
// view that does not take it), and after a text too tall for the view, it waits
// for the turn's end instead. TURN_TRIES counted tries, and it is said not sent.
//
// 2.1.3-beta.31 (plan 3.5): a caller that asks
// for it (`paste`, the command bar's prompt door) may hand a text holding a
// line break, a tab or a character outside the BMP. Such a text is written as
// ONE bracketed paste, then confirmed on the composer's rows (or, from 1,001
// code points, by its placeholder), then Enter as its own write, as any text.
// Every other control character is still refused, the escape character among
// them, so no paste-end sequence can ride inside the text. Fact F6 (the
// codex-conformance job) measures what the pinned Codex does with it. On
// Windows its composer drops each character outside the BMP from the paste;
// the rest, shown whole, is sent without them and the answer counts them
// (`leftOut`), as plan D24 has it.
import {
  readCodexScreen, codexTextTyped, codexCommandTyped, codexComposerRows, codexSentCount, codexComposerDraft, isWideLetter, CODEX_COMMAND_NAME,
  codexPromptBoxText, codexPromptKeeps, codexPickerShown, codexTitleBusy, codexTurnRowShown, codexListShown, codexComposerWithoutFooter, codexFootedReads, codexCommandListed,
  type CodexConfirmOptions, type CodexFooterModels, type ScreenLine,
} from '../../../shared/codex-screen'
import type { SubmitNotDeliveredReason, SubmitNotSentWhy, SubmitTextResult } from '../../../shared/types'
import { CODEX_HOLDS_QUESTIONS_MIN_VERSION, codexVersionAtLeast } from './cli-contract'

/** How often a wait for the ready composer reads the screen. */
export const SUBMIT_READY_POLL_MS = 250
/** Ready means ready on two reads this far apart (the composer is drawn
 *  before the folder-trust prompt: PB1). */
export const SUBMIT_READY_SECOND_READ_MS = 300
/** How often a write's confirmation reads the screen. */
export const SUBMIT_CONFIRM_POLL_MS = 100
/** The longest text the exact mode takes; from one more, Codex folds it. */
export const SUBMIT_EXACT_MAX_CODE_POINTS = 1000
/** How long the exact mode polls for the whole text to be drawn (PB9: a
 *  1,000-code-point text drew in 0.48 to 0.62 s; a 26-character one was once
 *  not drawn at 0.4 s). */
export const SUBMIT_EXACT_CONFIRM_MS = 5_000
/** SLSH44: how long nothing of a text may move, once a read has seen it move,
 *  before it is given up, as long as a part of it is missing. A typed space shows nothing, so the pause at a word's
 *  end is two keys long: with two busy processes a core Windows 11 takes 2 s a
 *  key, and at 5 s most of ten texts were given up at such a pause. */
export const SUBMIT_STILL_COMING_MS = 15_000
/** SLSH44: the longest one text is waited for, counted from when it first
 *  went. Only a stop for a box that never comes to rest: what ends the wait is
 *  SUBMIT_STILL_COMING_MS in which nothing has moved. Codex takes keys in as
 *  fast as the machine lets it. Measured in the built app on four cores, over
 *  all presses: Windows 11 takes 0.4 s a character with one busy process a
 *  core and 2 s with two, Windows Server 0.9 s and 5 s; so 86 characters can
 *  take three minutes. */
export const CODEX_TEXT_LONGEST_MS = 300_000
/** How long the folded mode waits for the placeholder where Codex takes a
 *  paste as one (Linux and macOS): 6 s. Measured there, 8,000 code points
 *  were drawn after 0.2 s (run 51127835755: Linux at 0.153.4, 0.155.1 and
 *  0.179.0, macOS at 0.153.4 and 0.155.1). */
export const SUBMIT_FOLDED_CONFIRM_MS = 6_000
/** #864: the same where Codex reads a paste as keys (Windows): it draws it
 *  late, later the longer it is. The slowest measured on hosted runners (0.179.0
 *  on Windows, run 51148685577): 1,200 code points after 2.3 s, 4,000 after
 *  7.4 s, 6,000 after 11.1 s and 8,000 after 14.7 s (in run 51023702031 it had
 *  not drawn 8,000 within 10 s). So the wait grows with the length, to 30 s at
 *  8,000, past twice the slowest draw. While it waits the prompt looks empty
 *  until Codex has drawn the text, and only the app's later texts for this tab
 *  wait behind it: the user's typing and other tabs are not held. */
export function submitFoldedConfirmMs(codePoints: number, readsAsKeys: boolean): number {
  const n = Number.isFinite(codePoints) && codePoints > 0 ? codePoints : 0
  return SUBMIT_FOLDED_CONFIRM_MS + (readsAsKeys ? Math.ceil(n * 3) : 0)
}
/** How long a take-back's clear is waited for, once its key is sent. */
export const SUBMIT_CLEAR_VERIFY_MS = 2_000
/** The composer is at most the pane's rows minus this many rows high. */
export const COMPOSER_ROW_MARGIN = 4
/** CODEX177 (2.1.3-beta.37): Codex's Enter window after a paste burst
 *  (PASTE_ENTER_SUPPRESS_WINDOW in codex-rs/tui/src/bottom_pane/paste_burst.rs
 *  at rust-v0.177.1). A text that reaches Codex as keys, not as one paste
 *  event, is a burst: a plain write on every system, and on Windows a
 *  bracketed paste too, where Codex reads the console's key records unless
 *  the terminal reports the Win32 input mode (the crossterm fork's
 *  framed-paste probe; xterm.js answers that mode as not recognised). An
 *  Enter no later than this after the burst's last key inserts a line break
 *  instead of submitting (newline_should_insert_instead_of_submit: `now <=
 *  until`); since openai/codex PR 63785 (0.174.0) the window outlives the
 *  burst's draw, so a text already shown can still take an Enter as a line
 *  break. */
export const CODEX_PASTE_ENTER_WINDOW_MS = 120
/** #853: how often a launch's command for the first prompt (`firstReady`) is
 *  typed when Codex's start-up row comes up under it: each try is erased. */
export const CODEX_FIRST_COMMAND_TRIES = 4
/** CODEX177: Enter goes this long after the first read that shows the whole
 *  text. Codex draws a text only once it has taken in its last key, so an
 *  Enter sent this long after that read arrives past the window above; 30 ms
 *  over it, for the timers' and clocks' granularity. */
export const SUBMIT_ENTER_AFTER_SHOWN_MS = CODEX_PASTE_ENTER_WINDOW_MS + 30

const ENTER = String.fromCharCode(13)
/** The Enter of a text typed while a turn may run: Delete, which changes
 *  nothing at the end of a text, and Enter, in one write. A question that came
 *  up unread gets the Delete first: one that holds its keys starts its hold
 *  again, and a tool's approval loses its choice, so the Enter behind it
 *  answers nothing. */
export const TURN_ENTER = `${String.fromCharCode(27)}[3~${ENTER}`
/** #853: how old the last read that did not yet show the app's last write may
 *  be when its next write goes, in a turn. Codex holds an approval's keys for
 *  a second after it comes up (codex-rs/tui/src/bottom_pane, the approval
 *  overlay's input delay), so a key this soon after that read cannot answer
 *  one that came up since. What is not held is named above. */
export const TURN_HOLD_MS = 700
/** #853: the same where Codex reads a text as keys (Windows). The rule's own
 *  waits between a read and the next key are at most 250 ms (one poll, or the
 *  wait before Enter), so this leaves as much again for a read and a late
 *  timer. Measured on the windows-2025 jobs of run 51023702031: a one-line
 *  text went from the held turn to sent in 0.83 to 1.24 s, 750 ms of it the
 *  rule's waits. */
export const TURN_HOLD_KEYS_MS = 500
/** The question Codex asks as a command for full access runs: the command ran. */
const FULL_ACCESS_RE = /Enable full access\?/i
/** Ctrl+U: the only take-back key (PB9). It clears the composer's line the
 *  cursor is on, to its start (F6, 2.1.3-beta.31: a two-line draft kept its
 *  first line after one Ctrl+U), and at a line's start the line break before it
 *  (codex-rs/tui/src/bottom_pane/textarea.rs, kill_to_beginning_of_line, at
 *  rust-v0.153.4 and 0.180.0), so a draft of several lines is taken back by a
 *  counted number of it (step 6). */
export const TAKE_BACK_KEY = String.fromCharCode(0x15)
/** Backspace (DEL, as a terminal sends it): the turn rule's own "/" is taken
 *  out with it, alone or ahead of the text. */
export const TAKE_BACK_JOIN_KEY = String.fromCharCode(0x7f)
/** #853, measured on the real Codex (0.153.4 and 0.155.1 on Linux): a
 *  Backspace and a paste of 1,199 characters in one write showed nothing at
 *  all, where 8,000 and short texts did; most likely Codex read the first
 *  1,024 bytes, acted on the Backspace and left the rest unread. Past this size
 *  the Backspace goes alone, and the paste once the "/" is gone. */
const TURN_ONE_WRITE_BYTES = 1_000

/** How long Codex may still be taking a write in, by its length in code
 *  points (PB9: 0.25 s at 200, 0.62 s at 1,000, 0.88 s at 2,000, 1.48 s at
 *  4,000, 2.85 s at 8,000), with room to spare; more where it reads a paste
 *  as keys (#864): 21 s at 8,000, past 1.4 times the slowest draw measured
 *  (submitFoldedConfirmMs's figures). A clear is verified, and a take-back
 *  key sent, only after it: until then the composer looks empty while a write
 *  is still arriving. */
export function submitIngestionWindowMs(codePoints: number, readsAsKeys = false): number {
  const n = Number.isFinite(codePoints) && codePoints > 0 ? codePoints : 0
  return 1_000 + Math.ceil(n * (readsAsKeys ? 2.5 : 0.45))
}

/** Why a text is refused before anything is typed: empty, a control
 *  character (C0, DEL or C1), a lone surrogate, or a character outside the
 *  Basic Multilingual Plane (Codex's composer drops those, so the text could
 *  never be confirmed). Defence in depth beside each caller's own check.
 *  `paste` (2.1.3-beta.31, #538): the text goes as one bracketed paste, so a
 *  line break (LF or CR), a tab and a whole surrogate pair are taken; every
 *  other control character, the escape character with them, and a lone
 *  surrogate are still refused. */
export function submitTextRefusal(text: unknown, opts: { paste?: boolean } = {}): 'refused-text' | null {
  if (typeof text !== 'string' || text.length === 0 || text.trim() === '') return 'refused-text'
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (opts.paste && (c === 0x0a || c === 0x0d || c === 0x09)) continue
    if (c < 0x20 || (c >= 0x7f && c <= 0x9f)) return 'refused-text'
    if (opts.paste && c >= 0xd800 && c <= 0xdbff) {
      const d = i + 1 < text.length ? text.charCodeAt(i + 1) : 0
      if (d >= 0xdc00 && d <= 0xdfff) { i++; continue }
      return 'refused-text'
    }
    if (c >= 0xd800 && c <= 0xdfff) return 'refused-text'
  }
  return null
}

/** The bracketed paste's start and end, as a terminal sends them. */
export const PASTE_START = `${String.fromCharCode(27)}[200~`
export const PASTE_END = `${String.fromCharCode(27)}[201~`

/** 2.1.3-beta.31 (#538): whether a text must go as a bracketed paste: it
 *  holds a line break, a tab or a character outside the BMP. A text with none
 *  goes as it always went, one plain write. */
export function needsBracketedPaste(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c === 0x0a || c === 0x0d || c === 0x09 || (c >= 0xd800 && c <= 0xdfff)) return true
  }
  return false
}

/** The text a bracketed paste carries: every CRLF and lone CR becomes LF, so
 *  a CR can never act as Enter where the paste is not taken as one. */
export function pasteBody(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

/** 2.1.3-beta.44: a text as it is given to Codex's prompt, on every road
 *  that types one. Codex can take more than its paste burst's 8 ms between
 *  the first key of a write and the next (paste_burst.rs): a "/" then stands
 *  in the box alone, the command list opens, and the next "/" takes the list's
 *  first command, that "/" gone, so a folder path is never sent. A text that
 *  starts with "/" and whose first word is no command's name therefore goes
 *  after one space: no list opens, and Codex trims the space as it sends. */
export function codexTypedText(text: string): string {
  return text.startsWith('/') && !CODEX_COMMAND_NAME.test(text) ? ` ${text}` : text
}

/** The display width of one code point: 2 for the wide East Asian ranges and
 *  for a character outside the BMP (most are emoji), else 1 (an upper bound
 *  is what the fit check needs). */
function cellWidth(code: number): number {
  return isWideLetter(code) || code > 0xffff ? 2 : 1
}

/** An upper bound on the composer rows a visible text takes in a pane `cols`
 *  wide. Codex word-wraps after its two-cell prompt; a wrap can waste up to a
 *  word's width per row, so this counts the text's cells against a narrower
 *  row and adds a row of slack: a text it says fits does fit. 2.1.3-beta.31
 *  (#538): each line of a text with line breaks starts a row of its own (an
 *  empty one takes a row too), and a tab counts as eight cells. */
export function estimateComposerRows(text: string, cols: number): number {
  const usable = Math.max(1, Math.floor(cols) - 2 - 8)
  let rows = 0
  for (const line of text.split(/\r\n?|\n/)) {
    let cells = 0
    for (const ch of line) cells += ch === '\t' ? 8 : cellWidth(ch.codePointAt(0) ?? 0)
    rows += Math.max(1, Math.ceil(cells / usable))
  }
  return rows + 1
}

export interface ComposerSubmitDeps {
  /** The session's live screen now; null when it cannot be read. */
  readScreen: () => ScreenLine[] | null
  /** CODEX177 round 4: the screen as the check after the Enter reads it;
   *  absent: readScreen. A reader that reads nothing once the composer is
   *  emptied (the clipboard paste's sentence, read past the picture's
   *  placeholder) gives the raw screen here, so a sentence that went reads as
   *  cleared at once instead of after the whole wait. */
  readScreenAfterEnter?: () => ScreenLine[] | null
  /** 2.1.3-beta.13 B2: the session's window title now,
   *  read with each screen. While a turn runs Codex puts a braille spinner at
   *  the start of it, its one busy sign while a reply streams (codexTitleBusy).
   *  Absent or null: not known, and the screen alone is read. */
  readTitle?: () => string | null
  /** 2.1.3-beta.42 (#859): the run's title clock, read for the log line of a wait that gives up. */
  titleClock?: () => CodexTitleClock
  /** Resolves once the screen has drawn everything the session has sent so
   *  far (a pane parses its input a moment after it arrives), false when it
   *  did not in time. Awaited before every read (ADR-009 round 1). */
  settle?: () => Promise<boolean>
  /** The pane's size now. */
  size: () => { cols: number; rows: number }
  /** A raw write into this run's terminal, as one write. */
  write: (data: string) => void
  /** Still the run the submission started in (the same process, not ended). */
  live: () => boolean
  /** #853: how many keys of the user's own this run has had (the window's
   *  writes, never the app's). Read as the text is written, again before each
   *  key of a take-back (a part of the text typed since reads as the app's
   *  own, and Ctrl+U would erase it) and before the text would be typed a
   *  second time (a key may have sent it, which no screen can show once the
   *  take-back's key has gone too). By the turn rule also read as the "/" is
   *  written and before each Backspace that takes it out. Absent: the screen
   *  alone is read. */
  userKeys?: () => number
  /** #853: this run's Codex reads a paste as keys (Windows). */
  textReadsAsKeys?: boolean
  /** The Codex version the run was started with; absent or null: not known. */
  startedVersion?: () => string | null | undefined
  /** #853: lets others type into this run while a text waits for a turn to
   *  end; resolves once `over` says so. Absent: the wait polls here.
   *  `pause`: the pause before a text is typed again inside the turn; it takes
   *  no place among the texts that wait for a turn's end. */
  whileWaiting?: (over: () => Promise<boolean>, pause?: boolean) => Promise<void>
  /** 2.1.3-beta.43: something else asked of this run waits for its keys and
   *  does not itself wait for a turn. A text held at the prompt for a turn
   *  gives them up (by `whileWaiting`). Absent: nothing does. */
  keysWanted?: () => boolean
  /** The models the footer may name; none: any model with a Codex level. */
  models?: CodexFooterModels | null
  /** #880: the CLI's own report that it is asking (its hooks). Read only where
   *  no footer stands under the composer, whose screen may not say so. */
  asking?: () => boolean
  /** SLSH44: told on each read of a text still coming past its first clock,
   *  so that one queued behind it is not refused for that time. A text nothing
   *  is drawn of is not still coming. */
  late?: () => void
  now: () => number
  sleep: (ms: number) => Promise<void>
  /** `tag`: a line of its own kind, kept apart from the caller's (the outcome) line. */
  log?: (msg: string, tag?: string) => void
}

export interface ComposerSubmitOptions {
  /** How long to wait for Codex's ready, empty composer (a turn running, a
   *  prompt up): the caller's own bound. */
  readyWaitMs: number
  /** 2.1.3-beta.10 section A2 (PR #746 review): when the ready wait ends at
   *  the latest, on deps.now()'s clock, fixed by a caller as it asks. A
   *  submission waits behind any other in flight for the run, so without it
   *  its wait starts only once those are done. Past it at the start, nothing
   *  is typed (`busy-timeout`). The Watchdog's retry sets it. */
  readyBy?: number
  /** 2.1.3-beta.10 section A2 (PR #746 review): whether the caller still
   *  wants the text typed, asked before each poll of the ready wait and again
   *  just before the text is written. False (or a throw): nothing is typed,
   *  and the answer is `session-gone`, as a Claude Code marker whose markers
   *  were cleared answers (canvas/claude-marker-typing.ts); the caller holds
   *  the check, so it knows why. Never asked once the text is typed: what was
   *  typed is always confirmed or taken back. The Watchdog's retry sets it to
   *  "its incident is still the one it was sent for"; `writing` true: the text goes now, false: it was taken back. */
  stillWanted?: (writing?: boolean) => boolean
  /** ADR-032 decision 6 (2.1.3-beta.21 review round 2, R2-1): whether a
   *  text that was typed but not confirmed is taken back with Ctrl+U (step
   *  6). Absent or true: it is, as for every caller before 2.1.3-beta.21.
   *  False: nothing is taken back and no further key is sent; the answer is
   *  `not-drawn` or `too-tall` as it would have been. The clipboard paste's
   *  sentence sets it: Ctrl+U clears Codex's whole composer, the picture's
   *  placeholder with it, and that rule takes nothing back. */
  takeBack?: boolean
  /** 2.1.3-beta.25 plan phase 3: the text is one of
   *  Codex's own commands (`/plan`), whose popup replaces the footer once it
   *  is typed: it is confirmed as the app's Codex commands are
   *  (codexCommandTyped: the composer holding exactly it, and under it only
   *  its popup or the footer), and as a text where Codex draws no popup for
   *  it. Absent or false: a text, confirmed as one. */
  command?: boolean
  /** 2.1.3-beta.25 plan phase 3, fix round 1: the text is for the CLI's
   *  FIRST ready prompt only (a Plan mode launch's /plan, here and on another
   *  machine alike): once a read before it is typed shows anything in the composer (the
   *  user's typing) or a turn running on screen (its row or the queue hint;
   *  the window title's spinner alone is waited out, since Codex spins it as
   *  it starts), nothing is typed, `interrupted` is told, and the answer is
   *  `session-gone`, as a withdrawn one's. Absent: the wait goes on. */
  firstReady?: { interrupted: () => void }
  /** 2.1.3-beta.31: a text holding a line
   *  break, a tab or a character outside the BMP is written as ONE bracketed
   *  paste (its line breaks as LF, pasteBody) instead of being refused, and
   *  confirmed as any text is: on the composer's rows up to 1,000 code
   *  points, by the paste placeholder from 1,001, or (plan D24) as either
   *  shows it less the characters outside the BMP the composer dropped, sent
   *  without them (`leftOut`). Absent or false: such a text is refused
   *  untyped, as before. Only the command bar's prompt door sets it. */
  paste?: boolean
  /** #853, #851: what the text does while a turn runs. 'take': typed into the
   *  turn by the turn rule, else as 'after' where a paste read as keys could
   *  act on its own. 'after': waits for the turn to end, that time not counted in
   *  readyWaitMs. Absent: a turn is in the way like anything else. */
  whileWorking?: 'take' | 'after'
  /** #853: told once, when the text starts to wait for a turn to end. */
  onWaiting?: () => void
  /** #853: a busy-timeout also says what was in the way (`why`). Every caller
   *  with `whileWorking` is told it. */
  explain?: boolean
}

/** #880: how many counted tries one text gets by the turn rule (the head's
 *  rule: the app looked in time and Codex did not show what it should). A view
 *  that does not take the "/" gets no more than these, each with its Backspace
 *  behind it (unless a question is up or the user pressed a key), and no text.
 *  Past them it is said not sent. */
const TURN_TRIES = 2
/** The pauses before a text taken back for late reads is typed again inside its
 *  turn; the last one serves every try after it. */
const TURN_AGAIN_PAUSES_MS = [1_000, 2_000, 4_000, 8_000, SUBMIT_STILL_COMING_MS] as const

type Ready = 'ready' | 'turn' | 'blocked' | 'waiting'

/** One read: the screen, and the window title taken with it (B2). */
interface Shot { lines: ScreenLine[] | null; title: string | null }

/** For a first-ready-only text (ComposerSubmitOptions.firstReady): whether a
 *  read shows the user's typing in the composer or a turn running on screen,
 *  read without the window title (its spinner alone is Codex starting too). */
function firstPromptTaken({ lines }: Shot, models: CodexFooterModels | null): boolean {
  if (!lines) return false
  const read = readCodexScreen(lines, models)
  return read.screen === 'busy' || ((read.screen === 'ready' || read.screen === 'unrecognised') && read.text !== '')
}

/** #880: how long a door waits for Codex's start, and how long a start screen
 *  that says nothing of loading stands before it is taken as the prompt (a
 *  session with its model footer turned off looks the same). */
export const CODEX_START_WAIT_MS = 120_000
export const CODEX_START_STILL_MS = 15_000

/** Over the reads of one door: whether the start screen has stood that long. */
export function startOverClock(now: () => number, models: CodexFooterModels | null): (lines: ScreenLine[] | null) => boolean {
  let since: number | null = null
  return (lines) => {
    if (!lines) return false
    if (readCodexScreen(lines, models).screen !== 'starting' || readCodexScreen(lines, models, { startOver: true }).screen === 'starting') {
      since = null
      return false
    }
    since ??= now()
    return now() - since >= CODEX_START_STILL_MS
  }
}

/** `turns`: a turn whose empty composer stands on the footer reads 'turn'. */
function readyState({ lines, title }: Shot, models: CodexFooterModels | null, turns = false, startOver = false): Ready {
  const read = readCodexScreen(lines, models, { title, working: turns, startOver })
  // CXSB (2.1.3-beta.35): Codex's sandbox setup under way holds a prompt as
  // its questions do (its notice is that state, never "still working").
  if (read.screen === 'blocked' || read.screen === 'sandbox-setup') return 'blocked'
  if (read.text !== '') return 'waiting'
  if (read.screen === 'ready') return 'ready'
  return turns && read.screen === 'busy' && read.composer === true ? 'turn' : 'waiting'
}

/** #853: whether a turn runs, as far as the screen and its title show. */
function turnRunning({ lines, title }: Shot, models: CodexFooterModels | null): boolean {
  const { screen } = readCodexScreen(lines, models, { title })
  return screen === 'busy' || (screen !== 'blocked' && screen !== 'sandbox-setup' && screen !== 'starting' && codexTitleBusy(title))
}

/** 2.1.3-beta.42 (#859): the run's title clock, for that line only. */
export interface CodexTitleClock { sinceSetMs: number; alone: boolean }

/** 2.1.3-beta.42 (#859): what held a wait for a ready prompt, for the log
 *  line of a wait that gives up: a spinner title (with how long it has stood,
 *  and whether alone), the busy row, a screen that did not read, or no reading,
 *  by whyNot's rule where that says enough. Never any of the screen's text. */
export function waitHeldBy({ lines, title }: Shot, models: CodexFooterModels | null, clock?: CodexTitleClock): string {
  if (!lines) return 'no reading of its screen'
  // The screen by itself: whether its own rows show the turn, or only the title does.
  const bare = readCodexScreen(lines, models)
  if (bare.screen === 'blocked' || bare.screen === 'sandbox-setup') return 'a question on its screen'
  const why = whyNot({ lines, title }, models)
  if (why === 'starting') return 'Codex still starting'
  if (why === 'text-at-prompt') return 'text at its prompt'
  if (bare.screen === 'busy') return 'its busy row'
  if (why === 'working') {
    const stood = clock ? `, set ${(Math.max(0, clock.sinceSetMs) / 1000).toFixed(1)} s ago${clock.alone ? ', left behind a title at rest' : ''}` : ''
    return `a spinner title${stood}`
  }
  return why === 'list' ? 'a list on its screen' : `no prompt on its screen (${bare.screen})`
}

/** #853: what was in the way, from the last screen read. */
function whyNot({ lines, title }: Shot, models: CodexFooterModels | null): SubmitNotSentWhy {
  const { screen, text } = readCodexScreen(lines, models, { title })
  if (screen === 'starting') return 'starting'
  if ((screen === 'busy' || screen === 'ready') && text !== '') return 'text-at-prompt'
  if (turnRunning({ lines, title }, models)) return 'working'
  return codexListShown(lines, models) ? 'list' : 'no-prompt'
}

/** The submit primitive's answer. 2.1.3-beta.31 (F6;
 *  plan D24): a bracketed paste whose characters outside the BMP the composer
 *  dropped (on Windows, Codex 0.153.4 to 0.157.1), the rest of it shown whole,
 *  is sent without them: delivered, with `leftOut` the number of characters
 *  left out, so its caller can say so. */
export type ComposerSubmitResult = SubmitTextResult | { delivered: true; leftOut: number }

const notDelivered = (reason: SubmitNotDeliveredReason): SubmitTextResult => ({ delivered: false, reason })
/** 2.1.3-beta.37 (recheck round 5): a question was on screen AFTER the text
 *  was written (the re-read after the write, a poll before the text was
 *  confirmed, or the read before the take-back), and nothing was taken back, so
 *  the text may still be in the input box. The answer says so (`typed`), so a
 *  caller never writes the same text again as it would a question that was up
 *  before anything was written (the agent could get it twice). */
const promptAfterWrite = (): SubmitTextResult => ({ delivered: false, reason: 'prompt-on-screen', typed: true })

/** Codex's paste placeholder as codexComposerDraft reads it (spaces dropped). */
const PASTED_DRAFT_RE = /^\[PastedContent\d{1,7}chars\]$/

/** A paste placeholder inside codexComposerDraft's reading (spaces dropped). */
const PASTED_PART_RE = /\[PastedContent(\d{1,7})chars\]/

/** #885: what a draft that holds paste placeholders is of `text`. Codex can
 *  take one paste in parts: it draws a long part as "[Pasted Content N chars]"
 *  and the rest as it is. A placeholder stands for the next N code points of
 *  the text, and what is drawn beside it for the text that follows from there,
 *  spaces dropped as everywhere here. 'whole': the parts, in order, are the
 *  text. 'part': they are its beginning. Null: no placeholder, or something in
 *  the box is not the text. */
export function pastedParts(draft: string, text: string): 'whole' | 'part' | null {
  const parts = draft.split(PASTED_PART_RE)
  if (parts.length === 1) return null
  // Codex numbers the second and later placeholder of one size "#2", "#3" (0.179.0): that number there is its own.
  for (let i = 3; i < parts.length; i += 2) {
    const n = parts.filter((p, j) => j % 2 === 1 && j <= i && p === parts[i]).length
    if (n > 1) parts[i + 1] = parts[i + 1].replace(new RegExp(`^#${n}`), '')
  }
  // By turns what is drawn (even) and a placeholder's count (odd), as one pattern from the text's start.
  const held = '^' + parts.map((p, i) => i % 2 === 1 ? `\\s*[\\s\\S]{${p}}` : [...p].map((c) => `\\s*${c.replace(/[$()*+.?[\\\]^{|}]/, '\\$&')}`).join('')).join('')
  if (new RegExp(`${held}\\s*$`, 'u').test(text)) return 'whole'
  return new RegExp(held, 'u').test(text) ? 'part' : null
}

/** 2.1.3-beta.10 section A2 (PR #746 review): whether a composer holding
 *  `draft` (codexComposerDraft's reading) holds nothing but what this
 *  submission typed, so a take-back clears only the app's own text: nothing,
 *  a contiguous part of the text (a draw still partial, or a composer at its
 *  full height with its first rows hidden), or, for a folded text, Codex's
 *  paste placeholder alone or placeholders and drawn text that together are
 *  the text's beginning (pastedParts). Anything else is someone else's typing too (the
 *  user typed beside it), and Ctrl+U would clear that as well.
 *  2.1.3-beta.31 (#538): `own` is every form this submission's own write
 *  can take in the composer: the text, and for a bracketed paste the text
 *  less the characters a composer drops (codexPromptKeeps) and the write as
 *  keys would type it, its marks' printable part included. */
function holdsOnlyOwnText(draft: string, own: readonly string[], folded: boolean): boolean {
  if (draft === '') return true
  if (folded && PASTED_DRAFT_RE.test(draft)) return true
  return own.some((t) => t.replace(/\s+/g, '').includes(draft) || (folded && pastedParts(draft, t) !== null))
}

/** SLSH44: whether `box` (codexPromptBoxText) holds another piece of the app's
 *  own text than `before`: Codex is still taking it in, or taking it out. */
function stillMoving(box: string | null, before: string | null, own: readonly string[], folded: boolean): boolean {
  return box !== null && box !== before && holdsOnlyOwnText(box, own, folded)
}

/** SLSH44: whether `box` holds the whole of the app's own text, drawn or,
 *  for a folded text, with paste placeholders whose character counts fit it
 *  (pastedParts 'whole'): nothing more of it is coming. A placeholder whose
 *  count does not fit is only a part of it. */
function holdsAllOwnText(box: string, own: readonly string[], folded: boolean): boolean {
  return own.some((t) => t.replace(/\s+/g, '') === box || (folded && pastedParts(box, t) === 'whole'))
}

/** CODEX177 (2.1.3-beta.37): whether a composer holding `draft`
 *  (codexComposerDraft's reading), read after the Enter, still holds this
 *  submission's text: a part of it and nothing else (holdsOnlyOwnText, an
 *  empty composer aside), one of its forms whole among more, or, for a
 *  folded text, Codex's paste placeholder. */
function stillHolds(draft: string, own: readonly string[], folded: boolean): boolean {
  if (draft === '') return false
  if (holdsOnlyOwnText(draft, own, folded)) return true
  if (folded && PASTED_PART_RE.test(draft)) return true
  return own.some((t) => {
    const whole = t.replace(/\s+/g, '')
    return whole !== '' && draft.includes(whole)
  })
}

/**
 * Type `text` into the session's composer and submit it, confirmed on screen.
 *
 * 1. Refuses an empty text, a control character or a character outside the
 *    BMP, before anything is typed. With `paste` (2.1.3-beta.31, #538), a
 *    line break, a tab and a character outside the BMP are taken, and a text
 *    holding one is written in step 4 as one bracketed paste, its line breaks
 *    as LF (pasteBody); what follows reads that body.
 * 2. Waits, within `readyWaitMs` and never past `readyBy`, for Codex's ready,
 *    EMPTY composer, ready on two reads SUBMIT_READY_SECOND_READ_MS apart;
 *    never while the trust prompt, the sandbox menu or the MCP approval form
 *    is on screen, never while a composer is drawn with a prompt (the shared
 *    reading calls every such screen blocked), and never while a turn runs,
 *    by its row or (B2) by the window title's spinner, so a note sent while a
 *    reply streams waits for the reply to end and is not typed into Codex's
 *    queue and taken back. On time out: not
 *    delivered, `prompt-on-screen` when a prompt was up, else `busy-timeout`
 *    (also when `readyBy` has passed before the first read). A prompt up
 *    after the write (steps 4 to 6) is answered `prompt-on-screen` with
 *    `typed`: the text was written and may still be in the input box. A caller's
 *    `stillWanted` that says no, at any poll or just before the write: not
 *    delivered, `session-gone`, nothing typed.
 * 3. A text up to 1,000 code points is typed only when it fits the composer
 *    (the pane's rows minus 4, by an upper-bound estimate); one that does not
 *    is refused untyped as `too-tall`.
 * 4. Writes the text in ONE write (one bracketed paste for a text past 1,000
 *    code points, #864, and with `paste` for a shorter one that needs it),
 *    then re-reads the screen once before any further
 *    key: a prompt there (the race window between the second ready
 *    read and the write) stops it with no further key. A command with a "/"
 *    in its words is written in two: its name, then the rest (codexCommandListed).
 * 5. Enter, as its own write, only once the screen confirms the text: the
 *    exact mode (up to 1,000 code points) when codexTextTyped reads the whole
 *    text at the composer, polled within SUBMIT_EXACT_CONFIRM_MS; the folded
 *    mode (from 1,001) when the placeholder names exactly the text's code
 *    points, or (SLSH44) the whole text is drawn as itself, within
 *    submitFoldedConfirmMs (longer where Codex reads a paste as keys).
 *    SLSH44: past that clock the wait goes on, in both rules, while each read
 *    finds more of the text in the box (textWait), no longer than
 *    CODEX_TEXT_LONGEST_MS; a key of the user's then ends it. Neither confirms
 *    while a turn
 *    runs (its row, or B2 the title's spinner). A prompt appearing meanwhile
 *    stops it with no further key. 2.1.3-beta.31 (#538, F6, plan D24): a paste
 *    holding characters outside the BMP is confirmed too by the composer
 *    showing it less those characters (codexPromptKeeps: its rows, or the
 *    placeholder naming the rest's code points), as Codex on Windows draws
 *    it; it is sent so, and the answer counts them (`leftOut`).
 *    2.1.3-beta.43: a turn can show only once the text stands in the composer
 *    (macOS, a reply streaming: no status row, no spinner, the queue hint
 *    under the text). While it runs over this text and nothing else, the app
 *    holds: no key, a read every SUBMIT_READY_POLL_MS, up to the caller's
 *    limit for the ready wait (for a text that waits for a turn, the turn's
 *    time not counted), never less than the confirm step's own, and the
 *    confirm step goes on once it has ended. A question
 *    meanwhile gets no key and does not end it; a caller that no longer
 *    wants the text has it taken back; and it holds nobody back: whatever
 *    else is asked of the run (`keysWanted`) gets the keys, the text taken
 *    back first where only it is at the prompt and no key of the user's came
 *    since (and typed again after), else left where it is for the other to
 *    read and answer by. Not for a first-prompt text, a command or one that
 *    is never taken back.
 *    CODEX177 (2.1.3-beta.37): Enter goes only once the text is still shown
 *    SUBMIT_ENTER_AFTER_SHOWN_MS after the first read that showed it, past
 *    Codex's paste-burst Enter window (CODEX_PASTE_ENTER_WINDOW_MS); a read
 *    that no longer shows it, or a key of the user's meanwhile (one not drawn
 *    yet would go with it), starts that wait again. Then the answer waits,
 *    within SUBMIT_EXACT_CONFIRM_MS (SLSH44: a busy Codex takes the Enter
 *    seconds late; SUBMIT_STILL_COMING_MS where the text was slow too), for the composer to read empty: read
 *    empty, or holding none of the text, delivered. Still holding the text
 *    (or a part of it, or its placeholder) at the end: not delivered
 *    (`not-drawn`, always `typed`), and the text is taken back as in step 6,
 *    with a round for the line break the Enter may have made (read empty by
 *    then, it went after all: delivered). The last READABLE reading after
 *    the Enter decides (CODEX177 round 4): delivered, as before, only when
 *    no read after it could be read (a prompt up, the run ended), with no
 *    further key; reads that held the text and then one that cannot be read
 *    are not delivered, and the take-back's own prompt and readability checks
 *    decide whether any key goes. A command (`command`) is delivered at the
 *    first read that shows Codex's own picker or a question of its own in
 *    place of the composer (codexPickerShown, a blocked screen): the command
 *    ran. A question counts only while no readable read after the Enter has
 *    held the text; after one did, the last readable reading decides, as for
 *    a plain text. The reads after the Enter use `readScreenAfterEnter` when
 *    the deps give one (the clipboard paste's sentence: the raw screen).
 * A text is typed a second time only where the app can tell it was not sent:
 * the box read holding it just before the take-back (in a turn, on both reads),
 * and no key of the user's (`userKeys`) since it was written. In a turn's rule
 * a box that reads as before the text (empty, or the app's "/") is no proof
 * the text has gone (SLSH44): unless its Enter went, the take-back goes behind
 * it, and it is not typed again.
 * A take-back erases nothing of the user's: once they pressed a key since the
 * text was written, no further take-back key is sent, and the answer is not
 * delivered, `typed` (the box may still hold the text). Nor does a Backspace
 * go for the app's own "/" (the turn rule) once they pressed a key since it
 * was written: one not drawn yet would be what it takes.
 * 6. Neither mode confirmed: it takes the text back with Ctrl+U, only after
 *    the ingestion window, only in the same run, only on a screen it can read
 *    and never while a prompt is up (an unreadable screen: nothing taken back,
 *    `not-drawn`), and only while the composer holds nothing but what it
 *    typed (holdsOnlyOwnText; the user typed beside it: nothing taken back,
 *    so Ctrl+U never clears their text), waits for the composer to read ready
 *    and empty, and reports not
 *    delivered (`too-tall` when the composer had grown to its full height,
 *    else `not-drawn`). Whether Ctrl+U clears Codex's rare held-text state
 *    (PB9, not reproduced) is unknown; the phase record carries it. A caller
 *    that sets `takeBack: false` (the clipboard paste, ADR-032 decision 6)
 *    gets the same answer at once, with no Ctrl+U and no further key.
 *    2.1.3-beta.31 (#538), SLSH44: a paste of several lines is taken back in
 *    one write of Ctrl+U, two for each line less one (the spare ones do
 *    nothing). The clear is waited for SUBMIT_CLEAR_VERIFY_MS from the first
 *    read begun after that write, and on while the box still draws more or
 *    less of the text, no longer than the text may take to draw.
 * Never sends Ctrl+C. A run that ends meanwhile: `session-gone`, nothing more.
 * A first-prompt command (`firstReady`) that Codex's start-up row came up under
 * is erased and typed again, at most CODEX_FIRST_COMMAND_TRIES times in all,
 * within the one wait; then `why` is 'starting', said only where the last
 * take-back cleared it. Where the user's text, a key of theirs or a turn got in
 * its way after it was written, `interrupted` is told and it is not typed again.
 */
export async function submitToCodexComposer(text: string, deps: ComposerSubmitDeps, opts: ComposerSubmitOptions, tries = 1): Promise<ComposerSubmitResult> {
  const models = deps.models ?? null
  const log = (msg: string, tag?: string): void => { try { deps.log?.(msg, tag) } catch { /* a log line never breaks the rule */ } }
  const userKeys = (): number => { try { return deps.userKeys?.() ?? 0 } catch { return 0 } }
  const asking = (): boolean => { try { return deps.asking?.() === true } catch { return false } }
  const stood = startOverClock(deps.now, models)
  const footed = codexFootedReads(models)
  const stateOf = (shot: Shot, turns = false): Ready => asking() && codexComposerWithoutFooter(shot.lines, models) ? 'blocked' : readyState(shot, models, turns, stood(shot.lines))
  /** #880: no prompt box to read after the text, with no question and no list
   *  on screen and no key of the user's since: the Enter goes all the same. */
  const unread = (shot: Shot | null, keys: number): boolean => !!shot?.lines
    && codexPromptBoxText(shot.lines, models) === null && !codexListShown(shot.lines, models) && userKeys() === keys
  // 2.1.3-beta.31 (#538): with `paste`, a text holding a line break, a tab
  // or a character outside the BMP goes as one bracketed paste; `body` is
  // what is written between its marks, and what every step below reads.
  const paste = opts.paste === true && submitTextRefusal(text, { paste: true }) === null && needsBracketedPaste(text)
  if (!paste && submitTextRefusal(text)) return notDelivered('refused-text')
  const body = codexTypedText(paste ? pasteBody(text) : text)
  const codePoints = [...body].length
  const folded = codePoints > SUBMIT_EXACT_MAX_CODE_POINTS
  // #864: past that length the text goes as one paste too: a plain write of it
  // comes as keys, which Codex can fold in pieces and then does not show whole.
  const marked = paste || folded
  const readsAsKeys = deps.textReadsAsKeys === true
  // 2.1.3-beta.31 (#538, F6, plan D24): the paste less every character
  // outside the BMP, as Codex on Windows takes it in (on Linux and macOS it
  // keeps them), and how many those are.
  const kept = paste ? codexPromptKeeps(body) : { text: body, removed: 0 }
  // Every read waits for the screen to draw what the session has already
  // sent: a prompt that arrived just before a read is on it (ADR-009 round 1).
  // A screen not drawn in time gives no reading. B2: each read takes the
  // window title with the screen.
  /** #853: a first-prompt command's forms once it is written, and whether the
   *  user's text or a turn has been seen in its way since. */
  let watched: readonly string[] | null = null
  let inTheWay = false
  const watch = (shot: Shot): Shot => {
    if (watched !== null && !inTheWay) {
      const held = codexPromptBoxText(shot.lines, models)
      inTheWay = codexTurnRowShown(shot.lines) || (held !== null && !holdsOnlyOwnText(held, watched, folded))
    }
    return shot
  }
  const read = async (afterEnter = false): Promise<Shot> => watch(await readShot(afterEnter))
  const readShot = async (afterEnter: boolean): Promise<Shot> => {
    if (deps.settle) {
      let drawn = false
      try { drawn = (await deps.settle()) === true } catch { drawn = false }
      if (!drawn) return { lines: null, title: null }
    }
    let title: string | null = null
    try { title = deps.readTitle?.() ?? null } catch { title = null }
    try { return { lines: footed(afterEnter && deps.readScreenAfterEnter ? deps.readScreenAfterEnter() : deps.readScreen(), asking()), title } } catch { return { lines: null, title } }
  }

  // The caller's own say: still wanted (asked before each poll of the ready
  // wait and before the write).
  const wanted = (writing?: boolean): boolean => {
    if (!opts.stillWanted) return true
    try { return opts.stillWanted(writing) === true } catch { return false }
  }
  const withdrawn = (): SubmitTextResult => {
    log('its caller no longer wants it; nothing typed')
    return notDelivered('session-gone')
  }
  // Fix round 1: a first-ready-only text gives up once the prompt was taken first.
  const firstTaken = (shot: Shot): boolean => !!opts.firstReady && firstPromptTaken(shot, models)
  const interrupted = (): SubmitTextResult => {
    log('the first ready prompt was taken first (typing in the composer, or a turn on screen); nothing typed')
    try { opts.firstReady?.interrupted() } catch { /* the caller's own */ }
    return notDelivered('session-gone')
  }

  /** The screen shows the whole text typed, or (plan D24) the paste less the
   *  characters outside the BMP the composer dropped, the rest whole (its
   *  rows, or the placeholder naming the rest's code points): it is sent
   *  without them, and the answer counts them. The whole text, read first, is
   *  what a composer that keeps them shows. */
  const shownBy = (screen: Shot, turn?: CodexConfirmOptions): ComposerSubmitResult | null => {
    // A folded text is shown whole when the placeholders and what is drawn beside them are all of it: Codex draws
    // one placeholder for it, or takes it in parts (#885). Codex folds from 1,001 code points on.
    const inParts = (t: string): boolean => folded && pastedParts(codexComposerDraft(screen.lines, models, screen.title, turn ?? {}) ?? '', t) === 'whole'
    // SLSH44: taken in too slowly to be seen as one paste, a long text is drawn as itself (paste_burst.rs: characters 8 ms apart).
    const asText = (folded && inParts(body)) || codexTextTyped(screen.lines, body, models, screen.title, turn)
    // A command is confirmed under its popup too; with no popup (words after the name, or none for it) it is read as a text.
    const confirmed = (opts.command === true && codexCommandTyped(screen.lines, text, models, screen.title, turn)) || asText
    if (confirmed) return { delivered: true }
    return kept.removed > 0 && (codexTextTyped(screen.lines, kept.text, models, screen.title, turn) || inParts(kept.text))
      ? { delivered: true, leftOut: kept.removed } : null
  }

  // SLSH44: the wait for a text written at the prompt. Its first clock is the
  // confirm step's own; past it the wait goes on while each read finds the box
  // holding another piece of the text (each gives it SUBMIT_STILL_COMING_MS
  // more, the whole of it only the confirm step's clock), no longer than CODEX_TEXT_LONGEST_MS from the text's first write,
  // and not once the user has pressed a key: one Codex has not taken yet is on
  // no read, and the Enter would send it with the text. A question that comes
  // up while the text is still coming gets what was written before it in any
  // case: the longer wait adds no key to that.
  const confirmFor = folded ? submitFoldedConfirmMs(codePoints, readsAsKeys) : SUBMIT_EXACT_CONFIRM_MS
  /** When the text's longest wait ends; null again once it has waited for a turn instead. */
  let pressEnds: number | null = null
  /** When the turn rule first wrote its "/" for this press. */
  let firstSlashAt: number | null = null
  /** When the press's longest wait ends, counted from its text or, before that, its first "/". */
  const pressLatest = (): number => pressEnds ?? (firstSlashAt ?? deps.now()) + CODEX_TEXT_LONGEST_MS
  /** Whether this press has been waited for past its first clock: Codex is slow, at the Enter too. */
  let slow = false
  const textWait = (wroteAt: number, own: readonly string[], before: string) => {
    let box = before
    let first = wroteAt + confirmFor
    let until = first
    pressEnds ??= wroteAt + CODEX_TEXT_LONGEST_MS
    return {
      /** What a read found in the box. */
      found(held: string | null): void {
        if (!stillMoving(held, box, own, folded)) return
        box = held as string
        until = Math.max(first, deps.now() + (holdsAllOwnText(box, own, folded) ? SUBMIT_EXACT_CONFIRM_MS : SUBMIT_STILL_COMING_MS))
      },
      /** A key of the user's since `keys`, past the first clock: the wait ends at once. */
      theirs: (keys: number): boolean => deps.now() >= first && userKeys() !== keys,
      over(): boolean {
        const now = deps.now()
        if (now < first) return false
        const done = now >= until || now >= (pressEnds as number)
        // Still coming: waited on past its first clock only because the box has moved.
        if (!done) {
          slow = true
          deps.late?.()
        }
        return done
      },
      /** A text held for a turn: its clocks start again. */
      restart(): void {
        first = until = deps.now() + confirmFor
        pressEnds = deps.now() + CODEX_TEXT_LONGEST_MS
      },
    }
  }

  /** #868: the screen read until it shows a prompt box to read, or a prompt
   *  of Codex's, for at most as long as a clear is waited for: a screen Codex
   *  has only half drawn says nothing about the box. `turn` (the turn rule's
   *  take-backs): a read that gives no screen says nothing either, so it neither
   *  starts nor ends that clock: the clock starts at the first read that gives
   *  one, only such a read ends it, and with none the press's longest wait
   *  does. The last read; null once the run has ended. */
  const readBox = async (turn = false): Promise<Shot | null> => {
    let until = turn ? null : deps.now() + SUBMIT_CLEAR_VERIFY_MS
    for (;;) {
      const shot = await read()
      if (shot.lines) until ??= deps.now() + SUBMIT_CLEAR_VERIFY_MS
      else if (turn) deps.late?.()
      const end = turn && !shot.lines ? pressLatest() : until as number
      if (codexPromptBoxText(shot.lines, models) !== null || stateOf(shot) === 'blocked' || deps.now() >= end) return shot
      await deps.sleep(SUBMIT_CONFIRM_POLL_MS)
      if (!deps.live()) return null
    }
  }

  // 6. Take it back: Ctrl+U, after the ingestion window, in the same run, with
  // no prompt up; then the clear is read on screen. `cleared`: the composer
  // was read empty again, and the text may be typed again. `turn`: the text
  // went by the turn rule (`slash`: with the app's "/" in the box before it);
  // `keys`: the user's keys as it was written.
  const takeBackText = async (t: { wroteAt: number; own: readonly string[]; entered: boolean; tallest: number; turn: boolean; keys: number; name?: string; slash?: boolean }): Promise<{ answer: ComposerSubmitResult; cleared: boolean }> => {
    const { wroteAt, own, entered, tallest, turn, keys } = t
    /** The turn rule's own take-back: reads that give no screen say nothing, and its waits start at the first that does. */
    const patient = t.slash === true
    const answer = (a: ComposerSubmitResult): { answer: ComposerSubmitResult; cleared: boolean } => ({ answer: a, cleared: false })
    const { rows } = deps.size()
    const reason: SubmitNotDeliveredReason = !entered && !folded && tallest >= rows - COMPOSER_ROW_MARGIN ? 'too-tall' : 'not-drawn'
    // ADR-032 decision 6 (review round 2, R2-1): a caller that takes nothing
    // back gets its answer here, with no key sent. The last read above had no
    // prompt up.
    if (opts.takeBack === false) {
      log('the text was not confirmed; nothing taken back (the clipboard route)')
      return answer(notDelivered(reason))
    }
    const ingested = wroteAt + submitIngestionWindowMs(codePoints, readsAsKeys)
    if (deps.now() < ingested) await deps.sleep(ingested - deps.now())
    if (!deps.live()) return answer(notDelivered('session-gone'))
    // #868: a screen Codex has half drawn is looked at again, for as long as a clear is waited for.
    const before = await readBox(patient)
    if (before === null) return answer(notDelivered('session-gone'))
    // ADR-009 round 2: no reading is no proof that no prompt is up; nothing is
    // taken back, and the text is reported not drawn.
    if (before.lines === null) {
      log('the text was not confirmed and the screen cannot be read; nothing taken back')
      return answer(notDelivered('not-drawn'))
    }
    if (stateOf(before) === 'blocked') {
      log('the text was not confirmed and a prompt is up; nothing taken back')
      return answer(promptAfterWrite())
    }
    // 2.1.3-beta.10 section A2 (PR #746 review): Ctrl+U clears the whole
    // composer, so it is sent only while the composer holds nothing but this
    // submission's own text. The user typed beside it, or what it holds cannot
    // be read: nothing taken back, and their text stays as they left it. A
    // command's popup takes the footer's place, so it is read as the command,
    // a turn or a status row over it or not.
    const inBox = t.name ?? (opts.command === true ? text : null)
    const draft = inBox !== null && codexCommandTyped(before.lines, inBox, models, before.title, { working: true })
      ? inBox.replace(/\s+/g, '')
      : codexPromptBoxText(before.lines, models)
    // SLSH44: Ctrl+U clears the line the cursor is on, to its start, and at a
    // line's start the line break before it, so two for each line of the text
    // less one clear it all, in one write, and a spare one does nothing (a
    // folded paste is one placeholder). CODEX177: an Enter Codex took as a line
    // break made one line more.
    const lines = body.split('\n').length + (entered ? 1 : 0)
    const takeBack = TAKE_BACK_KEY.repeat(2 * lines - 1)
    // #853: a key of the user's since the text was written, and no key of this
    // take-back is sent: what they typed since can be a part of the text, which
    // the box reads as the app's own.
    const theirs = (): boolean => userKeys() !== keys
    const keptForTheUser = (): { answer: ComposerSubmitResult; cleared: boolean } => {
      log('the user pressed a key since the text was written; no further take-back key, and it is not typed again')
      return answer({ delivered: false, reason, typed: true })
    }
    // SLSH44: a take-back that went behind a text not drawn yet. The keys stay
    // with this run until the text has come and gone again, or nothing of it
    // has moved for SUBMIT_STILL_COMING_MS: the next text would else be typed
    // among what is still on its way. A question (the answer then: true), a key
    // of the user's or anything else at the prompt ends the look; no key goes
    // from here.
    const seenGone = async (held: string): Promise<boolean> => {
      let box = held
      let shown = false
      let until = deps.now() + SUBMIT_STILL_COMING_MS
      const latest = Math.max(pressEnds ?? deps.now() + CODEX_TEXT_LONGEST_MS, until)
      while (deps.now() < until && deps.now() < latest && !theirs()) {
        deps.late?.()
        await deps.sleep(SUBMIT_CONFIRM_POLL_MS)
        if (!deps.live()) return false
        const shot = await read()
        if (stateOf(shot) === 'blocked') return true
        const now = codexPromptBoxText(shot.lines, models)
        if (now === null || now === box) continue
        if (now === '' ? shown : now !== '/' && !holdsOnlyOwnText(now, own, folded)) return false
        shown ||= now !== '' && now !== '/'
        box = now
        until = deps.now() + SUBMIT_STILL_COMING_MS
      }
      return false
    }
    // In a turn, and after an Enter either way, an empty box has left on its own:
    // a text is typed again only where the composer is read still
    // holding it just before the take-back. Read as before the text (empty, or
    // the "/" of the turn rule), on either of the two looks, it has left on its
    // own or is not drawn yet: the app's own Enter reached Codex late (sent),
    // the user sent or cleared it, or, SLSH44, Codex has not drawn it. Only a
    // sent Enter rules the last out, so without one the take-back goes behind
    // it all the same (no key of the user's), and it is still not typed again.
    const leftOnItsOwn = async (held: string | null): Promise<{ answer: ComposerSubmitResult; cleared: boolean } | null> => {
      if (!(turn || entered) || !(held === '' || (t.slash === true && !entered && held === '/'))) return null
      const behind = !entered && !theirs()
      if (behind) deps.write(takeBack)
      log(behind ? 'the composer does not show the text; its take-back goes behind it, and it is not typed again'
        : 'the composer holds none of the text; nothing taken back and nothing typed again')
      if (behind && await seenGone(held as string)) return answer(promptAfterWrite())
      return answer(entered ? { delivered: true } : { delivered: false, reason, typed: true })
    }
    const goneAtFirst = await leftOnItsOwn(draft)
    if (goneAtFirst) return goneAtFirst
    if (draft === null || !holdsOnlyOwnText(draft, own, folded)) {
      log(draft === null
        ? 'the text was not confirmed and what the composer holds cannot be read; nothing taken back'
        : 'the text was not confirmed and the composer holds more than it typed; nothing taken back')
      return answer(notDelivered(reason))
    }
    // #853: keys the user pressed can be drawn late, so the box is read once
    // more, a poll later, before a key that clears it.
    await deps.sleep(SUBMIT_CONFIRM_POLL_MS)
    if (!deps.live()) return answer(notDelivered('session-gone'))
    const again = patient ? await readBox(true) : await read()
    if (again === null) return answer(notDelivered('session-gone'))
    if (stateOf(again) === 'blocked') {
      log('the text was not confirmed and a prompt is up; nothing taken back')
      return answer(promptAfterWrite())
    }
    const still = codexPromptBoxText(again.lines, models)
    const goneSince = await leftOnItsOwn(still)
    if (goneSince) return goneSince
    if (still === null || !holdsOnlyOwnText(still, own, folded)) {
      log('the text was not confirmed and the composer changed as it was to be taken back; nothing taken back')
      return answer(notDelivered(reason))
    }
    if (theirs()) return keptForTheUser()
    deps.write(takeBack)
    // SLSH44: the clear is waited for from the first read begun after the keys,
    // so a stall of the app's right after them costs none of the wait, and on
    // while the box still draws more or less of the text (Codex is still taking
    // it in), no longer than the text may take to draw.
    let latest = deps.now() + submitFoldedConfirmMs(codePoints, readsAsKeys)
    let until: number | null = null
    let cleared = false
    /** What the box held on the last read after the keys, and the last it could be read as. */
    let left: string | null = draft
    let drawn = still
    for (;;) {
      await deps.sleep(SUBMIT_CONFIRM_POLL_MS)
      if (!deps.live()) return answer(notDelivered('session-gone'))
      const from = deps.now()
      const screen = await read()
      // The turn rule's: a read with no screen says nothing. It neither starts nor
      // ends a clock of the clear; only the press's longest wait ends the look.
      if (patient && !screen.lines) {
        deps.late?.()
        if (from >= pressLatest()) break
        continue
      }
      if (until === null) {
        until = from + SUBMIT_CLEAR_VERIFY_MS
        if (patient) latest = from + submitFoldedConfirmMs(codePoints, readsAsKeys)
      }
      // Ready is ready AND empty (readyState).
      const state = stateOf(screen, turn)
      // For a first-prompt command, a box read empty under Codex's start-up row is cleared.
      if (state === 'ready' || state === 'turn' || (opts.firstReady && state === 'waiting' && codexPromptBoxText(screen.lines, models) === '')) { cleared = true; break }
      if (state === 'blocked') {
        log('a prompt came up as the text was taken back; no further key sent')
        // The merge into beta.37 (merge check NIT): the prompt may have taken
        // the keys, so unless the composer was read empty first, a part of the
        // text may still be in it: `typed`, as the answers after the write say.
        return answer(left === '' ? notDelivered(reason) : { delivered: false, reason, typed: true })
      }
      left = screen.lines ? codexPromptBoxText(screen.lines, models) : null
      if (stillMoving(left, drawn, own, folded)) { drawn = left as string; until = from + SUBMIT_CLEAR_VERIFY_MS }
      if (from >= until || deps.now() >= latest) break
    }
    // #853: a key of the user's since the take-back may have sent the text
    // ahead of it, and the box reads empty either way.
    if (cleared && theirs()) return keptForTheUser()
    if (cleared) return { answer: notDelivered(reason), cleared }
    log('the text was taken back (Ctrl+U) but the cleared composer was not seen in time')
    // #864: a box not read empty since may still hold it, and the answer says so.
    return { answer: left === '' ? notDelivered(reason) : { delivered: false, reason, typed: true }, cleared }
  }

  const asksFullAccess = (lines: ScreenLine[]): boolean => lines.some((l) => FULL_ACCESS_RE.test(l.text))
  const textAtPrompt = (reason: SubmitNotDeliveredReason, typed: boolean): SubmitTextResult => ({ delivered: false, reason, why: 'text-at-prompt', ...(typed ? { typed: true as const } : {}) })

  /** The app's own "/" back out: one Backspace, only while no question is up,
   *  the composer holds nothing but that "/" and the user pressed no key since
   *  it was written (`atSlash`, their keys then). SLSH44: an empty composer is
   *  no proof the "/" has gone, as it may not be drawn yet, so the Backspace
   *  goes behind it all the same (Codex takes keys in the order they came),
   *  unless one already stands there (`behind`). Reads that give no screen are
   *  waited out (readBox). `clear`: whether the composer is clear again;
   *  `held`: what the read before the Backspace showed in the box; `asked`: a
   *  question of Codex's is up, so the answer says that one is. */
  const removeSlash = async (atSlash: number, behind = false): Promise<{ clear: boolean; held: string | null; asked?: true }> => {
    const shot = await readBox(true)
    const held = shot?.lines ? codexPromptBoxText(shot.lines, models) : null
    const not = { clear: false, held }
    if (!shot?.lines) return not
    if (stateOf(shot) === 'blocked') return { ...not, asked: true }
    // No composer on screen is not a clear one.
    if (held !== '' && held !== '/') return not
    if (userKeys() !== atSlash) {
      log('the user pressed a key since the "/" was written; no Backspace')
      return not
    }
    if (held === '' && behind) { const now = stateOf(shot, true); return { clear: now === 'ready' || now === 'turn', held } }
    deps.write(TAKE_BACK_JOIN_KEY)
    // The wait counts from the first read begun after the key that gives a screen, as a take-back's does (step 6), and
    // only such a read ends it; with no screen, the press's longest wait does.
    let until: number | null = null
    for (;;) {
      await deps.sleep(SUBMIT_CONFIRM_POLL_MS)
      if (!deps.live()) return not
      const from = deps.now()
      const after = await read()
      if (after.lines) until ??= from + SUBMIT_CLEAR_VERIFY_MS
      else deps.late?.()
      const state = stateOf(after, true)
      if (state === 'ready' || state === 'turn') return { clear: true, held }
      if (state === 'blocked') return { ...not, asked: true }
      if (from >= (after.lines ? until as number : pressLatest())) return not
    }
  }
  /** The answer where the "/" was not seen taken back. */
  const unsent = (back: { asked?: true }): SubmitTextResult => notDelivered(back.asked ? 'prompt-on-screen' : 'not-drawn')

  /** #853, #851: the turn rule. `atRest`: typed at a prompt that read ready,
   *  with no turn running. In the last two answers what it typed is taken back:
   *  'later', the text goes once the turn has ended (a "/" missing on a box
   *  read in time, or a text too tall for this view), a counted try; `again`,
   *  it is typed again inside this turn, `again` being the answer if it is
   *  given up, and `counted` whether this try counts (the head's rule). */
  const typeIntoTurn = async (atRest: boolean): Promise<ComposerSubmitResult | 'later' | { again: ComposerSubmitResult; counted: boolean }> => {
    const turn = { working: true }
    const written = `${TAKE_BACK_JOIN_KEY}${PASTE_START}${body}${PASTE_END}`
    const own = [body, kept.text, `${PASTE_START}${body}${PASTE_END}`.split(String.fromCharCode(27)).join('')]

    const holdMs = readsAsKeys ? TURN_HOLD_KEYS_MS : TURN_HOLD_MS

    // "/" first. Each clock runs from the start of the read or write it
    // belongs to: a slow one counts against it. #853: the user's keys are
    // counted from here too: one pressed since may not be drawn on a read
    // that shows the "/" alone, and a Backspace would then take it.
    // SLSH44: at a prompt at rest the plain way's clock counts for the "/" and
    // for a long text's Backspace. A turn's hold is for a question that comes
    // up in a running turn, so it counts from a read that shows one running (a
    // question ends the rule at any read). The read a key goes on is never
    // older than the hold, at rest too.
    let turned = !atRest
    const clock = (): number => (turned ? holdMs : SUBMIT_EXACT_CONFIRM_MS)
    const atSlash = userKeys()
    let unseenAt = deps.now()
    firstSlashAt ??= unseenAt
    deps.write('/')
    let until = unseenAt + SUBMIT_EXACT_CONFIRM_MS
    /** When the read that showed the "/" began. */
    let slashAt = unseenAt
    let seen = false
    /** What the last box read inside the "/" clock held: no "/", or the "/" not yet shown as typed. */
    let looked: string | null = null
    for (;;) {
      await deps.sleep(SUBMIT_CONFIRM_POLL_MS)
      if (!deps.live()) return notDelivered('session-gone')
      const from = deps.now()
      const shot = await read()
      if (stateOf(shot) === 'blocked') {
        log('a question came up as the "/" was typed; no further key sent')
        return notDelivered('prompt-on-screen')
      }
      turned ||= turnRunning(shot, models)
      if (codexCommandTyped(shot.lines, '/', models, shot.title, turn)) { slashAt = from; seen = true; break }
      // #868: a screen with no box to read is no reading.
      const held = codexPromptBoxText(shot.lines, models)
      if (held !== null) {
        if (held !== '' && held !== '/') {
          log('the composer holds more than the "/" (the user typed); nothing more typed')
          return textAtPrompt('busy-timeout', false)
        }
        unseenAt = from
        if (deps.now() <= until) looked = held
      }
      if (deps.now() >= until) break
    }
    if (!seen || deps.now() - slashAt > holdMs || (turned && (deps.now() - unseenAt > holdMs || deps.now() >= until)) || !wanted()) {
      // Clear here only after this call's Backspace, so only then is it said taken back.
      const back = await removeSlash(atSlash)
      log(back.clear ? 'the "/" was not shown in time; taken back' : 'the "/" was not shown in time; not seen taken back')
      if (!wanted()) return withdrawn()
      if (!back.clear) return unsent(back)
      // A view that does not take the "/": missing on a box read in time, and the take-back read none either.
      if (!seen && looked === '' && back.held !== '/') return 'later'
      // A "/" that stood on a box read in time and never read as typed counts; one read late does not.
      return { again: notDelivered('not-drawn'), counted: !seen && looked === '/' }
    }

    // Then Backspace and the text as one paste; a long text's Backspace first
    // (TURN_ONE_WRITE_BYTES), its paste once the "/" is read gone.
    const theirKey = (): ComposerSubmitResult => {
      log('the user pressed a key since the "/" was written; no Backspace and no text typed')
      return textAtPrompt('busy-timeout', false)
    }
    let wroteAt: number
    /** The user's keys as the text was written. */
    let keys: number
    /** How long after the last read before it the text went, for the log. */
    let textAfter: number
    if (Buffer.byteLength(written) <= TURN_ONE_WRITE_BYTES) {
      if (userKeys() !== atSlash) return theirKey()
      wroteAt = deps.now()
      keys = userKeys()
      textAfter = wroteAt - unseenAt
      // Nothing waits between the last asking and this write: its caller is told the text goes.
      wanted(true)
      deps.write(written)
    } else {
      // The paste goes only after a read that shows the composer itself with
      // the "/" gone, and soon enough after the last one that showed it.
      let stillAt = slashAt
      let goneAt = slashAt
      const backAt = deps.now()
      if (userKeys() !== atSlash) return theirKey()
      deps.write(TAKE_BACK_JOIN_KEY)
      for (;;) {
        await deps.sleep(SUBMIT_CONFIRM_POLL_MS)
        if (!deps.live()) return notDelivered('session-gone')
        const from = deps.now()
        const shot = await read()
        if (stateOf(shot) === 'blocked') {
          log('a question came up before the text; no further key sent')
          return notDelivered('prompt-on-screen')
        }
        turned ||= turnRunning(shot, models)
        const gone = stateOf(shot, true)
        if (gone === 'ready' || gone === 'turn') { goneAt = from; break }
        if (codexPromptBoxText(shot.lines, models) === '/') stillAt = from
        if (deps.now() >= backAt + clock()) {
          log('the "/" was not shown gone in time; no text typed')
          // Counted only where the read that ends the wait shows the "/" still standing and came in time: Codex did
          // not take the Backspace. A read with no screen, or one before the Backspace, says nothing of that.
          const counted = stillAt === from && deps.now() - from <= holdMs
          const back = await removeSlash(atSlash, true)
          return back.clear ? { again: notDelivered('not-drawn'), counted } : unsent(back)
        }
      }
      if (deps.now() - goneAt > holdMs || deps.now() - stillAt > clock()) {
        log('the screen was read too long ago; no text typed')
        const back = await removeSlash(atSlash, true)
        return back.clear ? { again: notDelivered('not-drawn'), counted: false } : unsent(back)
      }
      if (!wanted(true)) return withdrawn()
      wroteAt = deps.now()
      keys = userKeys()
      textAfter = wroteAt - stillAt
      deps.write(written.slice(TAKE_BACK_JOIN_KEY.length))
    }
    unseenAt = wroteAt
    // What the box held as the text went: the "/", or nothing where the Backspace went first.
    const wait = textWait(wroteAt, own, Buffer.byteLength(written) <= TURN_ONE_WRITE_BYTES ? '/' : '')
    let tallest = 0
    let shownSince: number | null = null
    let wasShown = false
    let sent: ComposerSubmitResult | null = null
    let inTurn = false
    for (;;) {
      await deps.sleep(shownSince === null ? SUBMIT_CONFIRM_POLL_MS : Math.max(1, shownSince + SUBMIT_ENTER_AFTER_SHOWN_MS - deps.now()))
      if (!deps.live()) return notDelivered('session-gone')
      const from = deps.now()
      const shot = await read()
      if (stateOf(shot) === 'blocked') {
        log('a question came up before the text was confirmed; no further key sent')
        return promptAfterWrite()
      }
      if (wait.theirs(keys)) break
      tallest = Math.max(tallest, codexComposerRows(shot.lines, models) ?? 0)
      const shown = shownBy(shot, turn)
      if (shown) {
        wasShown = true
        shownSince ??= deps.now()
        if (deps.now() - shownSince >= SUBMIT_ENTER_AFTER_SHOWN_MS) { sent = shown; inTurn = turnRunning(shot, models); break }
        continue
      }
      shownSince = null
      // #868: a screen with no box to read is no reading.
      const held = codexPromptBoxText(shot.lines, models)
      if (held !== null) {
        // Shown, and gone before the app's Enter: the user sent it or cleared
        // it. It is not typed again.
        if (wasShown && held === '') {
          log('the text left the composer before its Enter (the user sent or cleared it); nothing more typed')
          return { delivered: false, reason: 'not-drawn', typed: true }
        }
        if (held !== '/' && !holdsOnlyOwnText(held, own, folded)) {
          log('the composer holds more than the text (the user typed); no Enter')
          return textAtPrompt('not-drawn', true)
        }
        unseenAt = from
        wait.found(held)
      }
      if (wait.over()) break
    }
    if (!sent || deps.now() - unseenAt > holdMs) {
      log('the text was not shown in time; no Enter')
      // Read a hold or less ago and still not the whole text: Codex did not show it.
      const counted = deps.now() - unseenAt <= holdMs
      const back = await takeBackText({ wroteAt, own, entered: false, tallest, turn: true, keys, slash: true })
      if (!back.cleared) return { ...back.answer, typed: true } as ComposerSubmitResult
      // SLSH44: no second try once the text's longest wait is over.
      if (pressEnds !== null && deps.now() >= pressEnds) return back.answer
      // A text too tall for this view is no late read.
      if (!back.answer.delivered && back.answer.reason === 'too-tall') return 'later'
      return { again: back.answer, counted }
    }

    // Then Delete and Enter. Delivered only once the composer reads without
    // the text (a command: or its own picker or full-access question).
    log(`${inTurn ? 'typed into a turn' : 'typed, the "/" first'}: the text went ${textAfter} ms and its Enter ${deps.now() - unseenAt} ms after the read before (the hold before an Enter is ${holdMs} ms); the text ${wroteAt - slashAt} ms after the read that showed the "/" began`, 'codex-typed')
    deps.write(TURN_ENTER)
    if ('leftOut' in sent) log(`the composer dropped ${sent.leftOut} character(s) outside the BMP from the paste; the rest was sent without them`)
    const enteredAt = deps.now()
    let lastDraft: string | null = null
    for (;;) {
      await deps.sleep(SUBMIT_CONFIRM_POLL_MS)
      // The run ended before a read showed the text gone: not said to be sent.
      if (!deps.live()) return { delivered: false, reason: 'session-gone', typed: true }
      const shot = await read(true)
      if (shot.lines && stateOf(shot) === 'blocked') {
        if (opts.command === true && (codexPickerShown(shot.lines) || asksFullAccess(shot.lines))) return sent
        log('a question came up at the Enter; no further key sent')
        return promptAfterWrite()
      }
      const draft = shot.lines ? codexComposerDraft(shot.lines, models) : null
      if (draft !== null) {
        if (!stillHolds(draft, own, folded)) return sent
        lastDraft = draft
      } else if (opts.command === true && shot.lines && codexPickerShown(shot.lines)) return sent
      // SLSH44: a busy Codex takes the Enter seconds late.
      if (deps.now() - enteredAt >= (slow ? SUBMIT_STILL_COMING_MS : SUBMIT_EXACT_CONFIRM_MS)) break
    }
    if (lastDraft === null) {
      log('no composer on screen to read after the Enter; not delivered, no further key')
      return { delivered: false, reason: 'not-drawn', typed: true }
    }
    log('the composer still holds the text after its Enter; not delivered')
    // Its Enter is out, and Codex may still act on it: whatever the take-back
    // reads, this text is never typed again on its own.
    const back = await takeBackText({ wroteAt, own, entered: true, tallest, turn: true, keys, slash: true })
    return back.answer.delivered ? sent : { ...back.answer, typed: true }
  }

  // 2. The ready, empty composer (or, for a text the turn takes, the empty
  // composer of a running turn), on two reads, never past the caller's
  // readyBy (time spent queued behind another submission counts against it).
  // A text that waits for a turn does not count the turn's time.
  const readyBy = typeof opts.readyBy === 'number' && Number.isFinite(opts.readyBy) ? opts.readyBy : Number.POSITIVE_INFINITY
  if (deps.now() >= readyBy) {
    log('its wait ran out before it began (queued behind another submission); nothing typed')
    return notDelivered('busy-timeout')
  }
  // #880: one way to type where a turn may take the text: the "/" first, at a
  // ready prompt too, which proves that keys reach the prompt; never the plain
  // write after it. Where Codex reads a paste as keys and does not yet hold a
  // question back, a text with a digit, a tab or a line break waits out a turn.
  const turnWay = opts.whileWorking === 'take'
  const waitsForTurn = turnWay && readsAsKeys && !codexVersionAtLeast(deps.startedVersion?.(), CODEX_HOLDS_QUESTIONS_MIN_VERSION) && /[0-9\t\r\n]/.test(body)
  let rule: 'take' | 'after' | null = opts.whileWorking ?? null
  let turnTries = 0
  const says = opts.whileWorking !== undefined || opts.explain === true
  let told = false
  const tellWaiting = (): void => {
    if (told) return
    told = true
    try { opts.onWaiting?.() } catch { /* the caller's own */ }
  }
  const timedOut = (state: Ready, shot: Shot): SubmitTextResult => {
    log(`the wait for a ready prompt gave up: ${waitHeldBy(shot, models, deps.titleClock?.())}; nothing typed`)
    if (state === 'blocked') return notDelivered('prompt-on-screen')
    return says ? { delivered: false, reason: 'busy-timeout', why: whyNot(shot, models) } : notDelivered('busy-timeout')
  }
  /** How many times a text was taken back to be typed again in the turn (the pauses grow), and when its longest wait in this turn ends. */
  let againTries = 0
  let againBy: number | null = null
  /** The pause before a text is typed again inside the turn, the run's keys
   *  given up. It ends early once the turn that ran has ended (the text then
   *  goes at the prompt), and once nothing is left to wait for. */
  const pauseInTurn = async (until: number, turnRan: boolean): Promise<void> => {
    const over = async (): Promise<boolean> => !deps.live() || !wanted() || deps.now() >= until || (turnRan && stateOf(await read()) === 'ready')
    if (deps.whileWaiting) return deps.whileWaiting(over, true)
    while (!(await over())) await deps.sleep(SUBMIT_READY_POLL_MS)
  }
  let waitUntil = Math.min(deps.now() + Math.max(0, opts.readyWaitMs), readyBy)
  const typeable = (state: Ready): boolean => state === 'ready' || state === 'turn'
  let startBy: number | null = null
  /** The screen as the plain write found it: the messages already on it. */
  let atWrite: ScreenLine[] | null = null
  for (;;) {
    if (!deps.live()) return notDelivered('session-gone')
    if (!wanted()) return withdrawn()
    let shot = await read()
    if (firstTaken(shot)) return interrupted()
    if (rule === 'take' && waitsForTurn && turnRunning(shot, models)) rule = 'after'
    let state = stateOf(shot, rule === 'take')
    // #880: Codex's start is waited for past the door's own wait, and said.
    if (state === 'waiting' && readCodexScreen(shot.lines, models).screen === 'starting') {
      tellWaiting()
      startBy ??= deps.now() + CODEX_START_WAIT_MS
      waitUntil = Math.min(Math.max(waitUntil, startBy), readyBy)
    }
    if (typeable(state)) {
      await deps.sleep(SUBMIT_READY_SECOND_READ_MS)
      if (!deps.live()) return notDelivered('session-gone')
      shot = await read()
      if (firstTaken(shot)) return interrupted()
      if (rule === 'take' && waitsForTurn && turnRunning(shot, models)) rule = 'after'
      state = stateOf(shot, rule === 'take')
      if (typeable(state)) {
        // 3. A visible text must fit the composer to be confirmed at all.
        if (!folded) {
          const { cols, rows } = deps.size()
          if (estimateComposerRows(body, cols) > rows - COMPOSER_ROW_MARGIN) return notDelivered('too-tall')
        }
        if (state === 'ready' && !turnWay) { atWrite = shot.lines; break }
        if (!wanted()) return withdrawn()
        const turnRan = turnRunning(shot, models)
        const typed = await typeIntoTurn(state === 'ready')
        if (typed !== 'later' && !('again' in typed)) return typed
        wanted(false) // taken back: not written while it waits, so its caller may still take it off
        if ((typed === 'later' || typed.counted) && ++turnTries >= TURN_TRIES) {
          if (typed === 'later') return timedOut(state, shot)
          log(`Codex did not show it though it was read in time, ${turnTries} times; not typed again`)
          return typed.again
        }
        if (typed === 'later') {
          rule = 'after'
          tellWaiting()
          waitUntil = Math.min(deps.now() + Math.max(0, opts.readyWaitMs), readyBy)
          continue
        }
        // It stays a text for this turn, and the tab says that it waits.
        tellWaiting()
        againBy ??= pressLatest()
        const pause = TURN_AGAIN_PAUSES_MS[Math.min(againTries++, TURN_AGAIN_PAUSES_MS.length - 1)]
        log(`${typed.counted ? 'Codex did not show it though it was read in time' : 'read late'}; the text is tried again after a pause of ${pause} ms`)
        await pauseInTurn(Math.min(deps.now() + pause, againBy, readyBy), turnRan)
        if (!deps.live()) return notDelivered('session-gone')
        if (!wanted()) return withdrawn()
        if (deps.now() >= Math.min(againBy, readyBy)) {
          log('its longest wait is over; not typed again')
          return typed.again
        }
        waitUntil = Math.min(deps.now() + Math.max(0, opts.readyWaitMs), againBy, readyBy)
        continue
      }
    }
    if (rule === 'after' && turnRunning(shot, models)) {
      if (deps.now() >= readyBy) return timedOut(state, shot)
      tellWaiting()
      // A wait for the turn's end: the longest wait of what is typed after it starts again.
      pressEnds = againBy = firstSlashAt = null
      againTries = 0
      const from = deps.now()
      const over = async (): Promise<boolean> => !deps.live() || !wanted() || deps.now() >= readyBy || !turnRunning(await read(), models)
      if (deps.whileWaiting) await deps.whileWaiting(over)
      else await deps.sleep(SUBMIT_READY_POLL_MS)
      waitUntil = Math.min(waitUntil + Math.max(0, deps.now() - from), readyBy)
      continue
    }
    // Once a text was taken back to be typed again in its turn, a read with no screen says nothing of the prompt: the
    // door's wait for it starts again from there, and only the longest wait ends it.
    if (againBy !== null && !shot.lines) {
      deps.late?.()
      waitUntil = Math.min(deps.now() + Math.max(0, opts.readyWaitMs), againBy, readyBy)
    }
    if (deps.now() >= waitUntil) return timedOut(state, shot)
    await deps.sleep(SUBMIT_READY_POLL_MS)
  }

  // 4. One write, then one read before any further key.
  if (!wanted(true)) return withdrawn()
  // 2.1.3-beta.44: a command with a "/" in its words meets codexTypedText's
  // gap too, the later "/" taking the list's first command. Its name and space
  // go first, the rest once the name stands with no command list up.
  const name = CODEX_COMMAND_NAME.exec(body)?.[0] ?? ''
  const head = !folded && name && body[name.length] === ' ' && body.includes('/', name.length) ? `${name} ` : ''
  const rest = body.slice(head.length)
  const written = marked ? `${PASTE_START}${rest}${PASTE_END}` : rest
  // 2.1.3-beta.31 (#538): every form this paste can take in the composer,
  // the paste less the characters a composer drops among them.
  const own = marked ? [body, kept.text, `${head}${written}`.split(String.fromCharCode(27)).join('')] : [body]
  let keys = userKeys()
  if (opts.firstReady) watched = own
  if (head) {
    deps.write(head)
    const headAt = deps.now()
    const headWait = textWait(headAt, [head], '')
    for (;;) {
      await deps.sleep(SUBMIT_CONFIRM_POLL_MS)
      if (!deps.live()) return notDelivered('session-gone')
      const shot = await read()
      if (stateOf(shot) === 'blocked') return promptAfterWrite()
      if (userKeys() === keys && codexTextTyped(shot.lines, head, models, shot.title, { working: true }) && !codexCommandListed(shot.lines, name, atWrite)) break
      headWait.found(codexPromptBoxText(shot.lines, models))
      if (userKeys() !== keys || headWait.over()) {
        // #880 here too: a box that cannot be read holds nothing back (a command list still over the name does), and the Enter then goes by its own rule.
        if (unread(shot, keys) && !codexCommandListed(shot.lines, name, atWrite)) {
          if (asking()) return promptAfterWrite()
          log('no prompt to read after the command\'s name, and no question or list came up; the rest goes all the same')
          break
        }
        log('the command\'s name was not shown alone with no list over it; the rest is not typed')
        return (await takeBackText({ wroteAt: headAt, own, entered: false, tallest: 0, turn: false, keys, name })).answer
      }
    }
  }
  deps.write(written)
  if (marked) log(`a text of ${codePoints} code points written as one bracketed paste`)
  const wroteAt = deps.now()
  if (!deps.live()) return notDelivered('session-gone')
  if (stateOf(await read()) === 'blocked') {
    log('a prompt came up as the text was typed; no further key sent')
    return promptAfterWrite()
  }

  // 5. Confirm, then Enter. CODEX177: only once the text is still shown
  // SUBMIT_ENTER_AFTER_SHOWN_MS after the first read that showed it, past
  // Codex's paste-burst Enter window; a read that no longer shows it starts
  // that wait again.
  const wait = textWait(wroteAt, own, '')
  let tallest = 0
  let shownSince: number | null = null
  /** The user's keys at the first read of the text's wait before Enter. */
  let shownKeys = 0
  let sent: ComposerSubmitResult | null = null
  // #853: Codex's start-up row came up over the text (only a first-prompt
  // command acts on it, below).
  let startupRow = false
  // A turn that shows only once the text stands at the prompt holds it there
  // (`parked`, from the first such read); `waiting`: the last read found the
  // turn, or a question, still in the way.
  const holds = !opts.firstReady && opts.command !== true && opts.takeBack !== false
  let parked = false
  let waiting = false
  /** A question came up over the held text. */
  let questioned = false
  // A held text gone from the prompt was sent or deleted by the user: only a
  // message of it that was not there before the write says sent.
  let sentBefore = codexSentCount(atWrite, body)
  let sentBeforeKept = codexSentCount(atWrite, kept.text)
  const sentAs = (lines: ScreenLine[] | null): ComposerSubmitResult | null => codexSentCount(lines, body) > sentBefore
    ? { delivered: true } : kept.removed > 0 && codexSentCount(lines, kept.text) > sentBeforeKept ? { delivered: true, leftOut: kept.removed } : null
  let emptiedAt: number | null = null
  const gone = (): SubmitTextResult => {
    log('the held text left the prompt and no message of it came up; not delivered, no key sent')
    return { delivered: false, reason: 'not-drawn', typed: true }
  }
  // As long as the caller's wait, and never less than the confirm step alone.
  const heldUntil = (): number => Math.max(waitUntil, wroteAt + confirmFor)
  for (;;) {
    const from = deps.now()
    await deps.sleep(shownSince !== null ? Math.max(1, shownSince + SUBMIT_ENTER_AFTER_SHOWN_MS - deps.now()) : waiting ? SUBMIT_READY_POLL_MS : SUBMIT_CONFIRM_POLL_MS)
    if (!deps.live()) return notDelivered('session-gone')
    const screen = await read()
    if (parked && !wanted()) {
      log('its caller no longer wants it; the text held for the turn is taken back')
      const back = await takeBackText({ wroteAt, own, entered: false, tallest, turn: true, keys })
      return back.cleared ? notDelivered('session-gone') : { delivered: false, reason: 'session-gone', typed: true }
    }
    const blocked = stateOf(screen) === 'blocked'
    // A question over the held text: the keys pressed until it is back are the question's own.
    if (blocked && parked) questioned = true
    const box = holds && !blocked ? codexPromptBoxText(screen.lines, models) : null
    // The keys pressed while a question was up were its own: with the whole
    // text, and only it, back at the prompt, they changed nothing of it.
    if (questioned && box && own.some((t) => t.replace(/\s+/g, '') === box)) {
      keys = userKeys()
      questioned = false
    }
    // A running turn holds nothing back, so a held text holds nobody back:
    // whatever else is asked of the run gets its keys. Not while its prompt is
    // empty (that is being told sent or not), nor once the reply is over and
    // only it is there (its Enter is next).
    const mine = !!box && holdsOnlyOwnText(box, own, folded)
    // An earlier message of the same words may scroll off while the text is held: never counted as more than is shown.
    if (mine) {
      sentBefore = Math.min(sentBefore, codexSentCount(screen.lines, body))
      sentBeforeKept = Math.min(sentBeforeKept, codexSentCount(screen.lines, kept.text))
    }
    if (parked && box !== '' && !(mine && !turnRunning(screen, models)) && deps.now() < heldUntil() && deps.whileWaiting && deps.keysWanted?.()) {
      // Taken back first only where nothing of the user's can be cleared with it.
      const takeItBack = mine && userKeys() === keys
      if (takeItBack) {
        log('something else waits for the keys; the held text is taken back and typed again after it')
        const back = await takeBackText({ wroteAt, own, entered: false, tallest, turn: true, keys })
        if (!back.cleared) return back.answer
        wanted(false) // taken back: not written while it waits, so its caller may still take it off
      } else log('something else waits for the keys; the held text stays where it is meanwhile')
      await deps.whileWaiting(async () => true)
      if (!deps.live()) return notDelivered('session-gone')
      if (takeItBack) return submitToCodexComposer(text, deps, { ...opts, ...(rule === 'after' ? {} : { readyBy: waitUntil }), ...(told ? { onWaiting: undefined } : {}) }, tries)
      if (rule === 'after' && !blocked) waitUntil = Math.min(waitUntil + Math.max(0, deps.now() - from), readyBy)
      shownSince = null
      wait.restart()
      waiting = true
      continue
    }
    if (blocked) {
      if (!parked) {
        log('a prompt came up before the text was confirmed; no further key sent')
        return promptAfterWrite()
      }
      // A reply often asks to run something: no key while it is up.
      if (emptiedAt !== null && deps.now() - emptiedAt >= SUBMIT_CLEAR_VERIFY_MS) return gone()
      if (deps.now() >= heldUntil()) {
        log('a prompt came up over the held text and is still up; no further key sent')
        return promptAfterWrite()
      }
      shownSince = null
      waiting = true
      continue
    }
    // SLSH44: not for a text once held for a turn: keys pressed meanwhile are the held text's own to judge.
    if (!parked && wait.theirs(keys)) break
    tallest = Math.max(tallest, codexComposerRows(screen.lines, models) ?? 0)
    if (readCodexScreen(screen.lines, models).screen === 'starting') startupRow = true
    if (parked && box === '') {
      const sentNow = sentAs(screen.lines)
      if (sentNow) {
        log('the held text left the prompt and stands as a message; delivered')
        return sentNow
      }
      emptiedAt ??= deps.now()
      if (deps.now() - emptiedAt >= SUBMIT_CLEAR_VERIFY_MS) return gone()
      shownSince = null
      waiting = false
      continue
    }
    if (box) emptiedAt = null
    if (mine && turnRunning(screen, models)) {
      if (!parked) log('a turn runs with the text at the prompt; held until it ends')
      parked = true
      waiting = true
      tellWaiting()
      if (rule === 'after') waitUntil = Math.min(waitUntil + Math.max(0, deps.now() - from), readyBy)
      shownSince = null
      wait.restart()
      if (deps.now() >= heldUntil()) break
      continue
    }
    waiting = false
    wait.found(codexPromptBoxText(screen.lines, models))
    const shown = shownBy(screen)
    if (!shown) shownSince = null
    else if (shownSince === null) { shownSince = deps.now(); shownKeys = userKeys() }
    if (shown && deps.now() - (shownSince ?? deps.now()) >= SUBMIT_ENTER_AFTER_SHOWN_MS) {
      if (userKeys() === shownKeys) { sent = shown; break }
      // A key of theirs came meanwhile and may not be drawn yet: the wait starts again, and the next read decides.
      shownSince = deps.now()
      shownKeys = userKeys()
    }
    if (!shown && wait.over()) {
      if (!parked && !startupRow && unread(screen, keys)) {
        // Words the screen cannot name, and Codex's own report that it is asking: no Enter.
        if (asking()) { log('no prompt to read after the text, and Codex says it is asking; no Enter'); return promptAfterWrite() }
        log('no prompt to read after the text, and no question or list came up; its Enter goes all the same')
        sent = { delivered: true }
      }
      break
    }
  }

  // CODEX177 (step 5, after Enter): delivered only once the composer reads
  // empty, or holds none of this text. Still holding it (Codex took the Enter
  // as a line break): not delivered, and taken back below with a round for
  // that line break. A composer that cannot be read on any read meanwhile (a
  // prompt up, the run ended): delivered, as the door said before this check;
  // a command ends at the first read that shows its picker (round 4).
  let entered = false
  if (sent) {
    deps.write(ENTER)
    if ('leftOut' in sent) log(`the composer dropped ${sent.leftOut} character(s) outside the BMP from the paste; the rest was sent without them`)
    const enteredAt = deps.now()
    // The last READABLE reading decides (CODEX177 round 4): a read that cannot
    // be read (its settle not drawn in time, a prompt just up) never undoes
    // what an earlier read showed.
    let lastDraft: string | null = null
    for (;;) {
      await deps.sleep(SUBMIT_CONFIRM_POLL_MS)
      if (!deps.live()) return sent
      const shot = await read(true)
      const draft = shot.lines ? codexComposerDraft(shot.lines, models) : null
      if (draft !== null) {
        if (!stillHolds(draft, own, folded)) return sent
        lastDraft = draft
      } else if (opts.command === true && shot.lines && ((lastDraft === null && stateOf(shot) === 'blocked') || codexPickerShown(shot.lines))) {
        // A command's own picker (or a question of Codex's) in place of the
        // composer: the command ran (round 4). A question counts only while no
        // readable read after the Enter has held the text (the round 4
        // recheck): after one did, the last readable reading decides, as for
        // a plain text. Codex's picker opens only when the command ran.
        log('the command opened a picker or a question of Codex\'s; delivered')
        return sent
      }
      // SLSH44: a busy Codex takes the Enter seconds late.
      if (deps.now() - enteredAt >= (slow ? SUBMIT_STILL_COMING_MS : SUBMIT_EXACT_CONFIRM_MS)) break
    }
    if (lastDraft === null) {
      log('no composer on screen to read after Enter (a prompt or a picker is up, or the screen was not drawn); delivered, no further key')
      return sent
    }
    log('the composer still holds the text after its Enter (Codex took it as a line break); not delivered')
    entered = true
  }

  const back = await takeBackText({ wroteAt, own, entered, tallest, turn: parked, keys })
  if (back.answer.delivered) return sent ?? back.answer
  // SLSH44: a text that had its Enter, which Codex may still act on, is never
  // answered as nothing typed, and never typed again on its own.
  const answer = entered ? { ...back.answer, typed: true as const } : back.answer
  if (!opts.firstReady) return answer
  // The user's text, a key of theirs or a turn was in the way: said as that
  // (a question of Codex's is said as itself), and not typed again.
  if (inTheWay || userKeys() !== keys) {
    if (answer.reason !== 'prompt-on-screen') try { opts.firstReady.interrupted() } catch { /* the caller's own */ }
    return answer
  }
  if (entered || !startupRow || !back.cleared) return answer
  // Erased: typed again at the next ready prompt, within the same wait.
  if (tries < CODEX_FIRST_COMMAND_TRIES) return submitToCodexComposer(text, deps, { ...opts, readyBy: waitUntil }, tries + 1)
  return { ...answer, why: 'starting' }
}
