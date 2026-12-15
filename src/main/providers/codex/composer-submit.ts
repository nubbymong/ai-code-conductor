// The submit primitive (WP2 PR 4, P4.1; completion plan 9.4 P4.1 and the PR 4
// VM probes PB3 and PB9): the one way main types a text into a Codex session's
// composer and submits it. The canvas marker queue uses it for a Codex
// session, and Ask Conductor's carrier (P4.3) reuses it, as do a command bar
// prompt button (#333), since 2.1.3-beta.10 section A2 the Watchdog's retry
// (both through src/main/session-input), and since 2.1.3-beta.21 (ADR-032)
// the clipboard paste for the sentence after a picture's placeholder
// (./session-screen.ts, pasteClipboardIntoCodexComposer), which asks for no
// take-back. (The 2.1.3-beta.17 C6 image path rule that used it the same way
// went with the path route in 2.1.3-beta.22: aicc_planning#459.)
//
// PURE: the rule only. The session's screen, its writer, its liveness and the
// clock are injected (the driver is ./session-screen.ts, which reads a bounded
// headless pane fed by the session's own output, or, from 2.1.3-beta.14 B2,
// the screen of the session helper's holder for a session it holds). Built from the two
// copies of this rule that existed: the renderer's typeIntoCodexComposer
// (src/renderer/lib/codexComposer.ts), which stays as it is, and the
// Watchdog's submitCodex, which section A2 removed.
//
// The rule, from the probes of the real 0.153.4 and 0.155.1 TUIs:
//  - one write of a text and Enter never submits; the text in one write, then
//    Enter as its own write once the text is drawn, submits byte-exact (PB3);
//  - up to 1,000 code points the text is drawn in the composer (wrapped in a
//    narrow pane); from 1,001 it is folded into "[Pasted Content N chars]",
//    N in code points (PB9);
//  - the composer is at most the pane's rows minus 4 high; a taller text
//    scrolls inside it and cannot be confirmed on screen (PB9);
//  - a draw can take up to about 2.9 s at 8,000 code points, and the composer
//    looks empty meanwhile; an Enter sent before the draw is swallowed (PB9);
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
// 2.1.3-beta.31 (aicc_planning#538 change 4, plan 3.5): a caller that asks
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
  readCodexScreen, codexTextTyped, codexCommandTyped, codexPastedContentShown, codexComposerRows, codexComposerDraft,
  codexPromptKeeps, codexPickerShown, type CodexFooterModels, type ScreenLine,
} from '../../../shared/codex-screen'
import type { SubmitNotDeliveredReason, SubmitTextResult } from '../../../shared/types'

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
/** How long the folded mode waits for the placeholder: at least 5 s (PB9
 *  drew it in under 2.9 s at 8,000 code points). */
export const SUBMIT_FOLDED_CONFIRM_MS = 6_000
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
/** CODEX177: Enter goes this long after the first read that shows the whole
 *  text. Codex draws a text only once it has taken in its last key, so an
 *  Enter sent this long after that read arrives past the window above; 30 ms
 *  over it, for the timers' and clocks' granularity. */
export const SUBMIT_ENTER_AFTER_SHOWN_MS = CODEX_PASTE_ENTER_WINDOW_MS + 30

const ENTER = String.fromCharCode(13)
/** Ctrl+U: the only take-back key (PB9). It clears the composer's line the
 *  cursor is on, to its start (F6, 2.1.3-beta.31: a two-line draft kept its
 *  first line after one Ctrl+U), so a draft of several lines is taken back a
 *  line at a time, with TAKE_BACK_JOIN_KEY between (step 6). */
export const TAKE_BACK_KEY = String.fromCharCode(0x15)
/** Backspace (DEL, as a terminal sends it): between two Ctrl+U of a
 *  take-back, it joins the line the cursor is on to the one before. */
export const TAKE_BACK_JOIN_KEY = String.fromCharCode(0x7f)

/** How long Codex may still be taking a write in, by its length in code
 *  points (PB9: 0.25 s at 200, 0.62 s at 1,000, 0.88 s at 2,000, 1.48 s at
 *  4,000, 2.85 s at 8,000), with room to spare. A clear is verified, and a
 *  take-back key sent, only after it: until then the composer looks empty
 *  while a write is still arriving. */
export function submitIngestionWindowMs(codePoints: number): number {
  const n = Number.isFinite(codePoints) && codePoints > 0 ? codePoints : 0
  return 1_000 + Math.ceil(n * 0.45)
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

/** The display width of one code point: 2 for the wide East Asian ranges and
 *  for a character outside the BMP (most are emoji), else 1 (an upper bound
 *  is what the fit check needs). */
function cellWidth(code: number): number {
  if (
    (code >= 0x1100 && code <= 0x115f) || (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xac00 && code <= 0xd7a3)
    || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe30 && code <= 0xfe4f) || (code >= 0xff00 && code <= 0xff60)
    || (code >= 0xffe0 && code <= 0xffe6) || code > 0xffff
  ) return 2
  return 1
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
  /** 2.1.3-beta.13 B2 (aicc_planning#370): the session's window title now,
   *  read with each screen. While a turn runs Codex puts a braille spinner at
   *  the start of it, its one busy sign while a reply streams (codexTitleBusy).
   *  Absent or null: not known, and the screen alone is read. */
  readTitle?: () => string | null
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
  /** The models the footer may name; none: any model with a Codex level. */
  models?: CodexFooterModels | null
  now: () => number
  sleep: (ms: number) => Promise<void>
  log?: (msg: string) => void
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
   *  "its incident is still the one it was sent for". */
  stillWanted?: () => boolean
  /** ADR-032 decision 6 (2.1.3-beta.21 review round 2, R2-1): whether a
   *  text that was typed but not confirmed is taken back with Ctrl+U (step
   *  6). Absent or true: it is, as for every caller before 2.1.3-beta.21.
   *  False: nothing is taken back and no further key is sent; the answer is
   *  `not-drawn` or `too-tall` as it would have been. The clipboard paste's
   *  sentence sets it: Ctrl+U clears Codex's whole composer, the picture's
   *  placeholder with it, and that rule takes nothing back. */
  takeBack?: boolean
  /** 2.1.3-beta.25 plan phase 3 (aicc_planning#481): the text is one of
   *  Codex's own commands (`/plan`), whose popup replaces the footer once it
   *  is typed: it is confirmed as the app's Codex commands are
   *  (codexCommandTyped: the composer holding exactly it, and under it only
   *  its popup or the footer). Absent or false: a text, confirmed as one. */
  command?: boolean
  /** 2.1.3-beta.25 plan phase 3, fix round 1: the text is for the CLI's
   *  FIRST ready prompt only (a Plan mode launch's /plan on another machine),
   *  as the renderer's rule on this computer types it (typeWhenCodexComposerReady):
   *  once a read before it is typed shows anything in the composer (the
   *  user's typing) or a turn running on screen (its row or the queue hint;
   *  the window title's spinner alone is waited out, since Codex spins it as
   *  it starts), nothing is typed, `interrupted` is told, and the answer is
   *  `session-gone`, as a withdrawn one's. Absent: the wait goes on. */
  firstReady?: { interrupted: () => void }
  /** 2.1.3-beta.31 (aicc_planning#538 change 4): a text holding a line
   *  break, a tab or a character outside the BMP is written as ONE bracketed
   *  paste (its line breaks as LF, pasteBody) instead of being refused, and
   *  confirmed as any text is: on the composer's rows up to 1,000 code
   *  points, by the paste placeholder from 1,001, or (plan D24) as either
   *  shows it less the characters outside the BMP the composer dropped, sent
   *  without them (`leftOut`). Absent or false: such a text is refused
   *  untyped, as before. Only the command bar's prompt door sets it. */
  paste?: boolean
}

type Ready = 'ready' | 'blocked' | 'waiting'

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

function readyState({ lines, title }: Shot, models: CodexFooterModels | null): Ready {
  const read = readCodexScreen(lines, models, { title })
  // CXSB (2.1.3-beta.35): Codex's sandbox setup under way holds a prompt as
  // its questions do (its notice is that state, never "still working").
  if (read.screen === 'blocked' || read.screen === 'sandbox-setup') return 'blocked'
  return read.screen === 'ready' && read.text === '' ? 'ready' : 'waiting'
}

/** The submit primitive's answer. 2.1.3-beta.31 (aicc_planning#538, F6;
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

/** 2.1.3-beta.10 section A2 (PR #746 review): whether a composer holding
 *  `draft` (codexComposerDraft's reading) holds nothing but what this
 *  submission typed, so a take-back clears only the app's own text: nothing,
 *  a contiguous part of the text (a draw still partial, or a composer at its
 *  full height with its first rows hidden), or, for a folded text, Codex's
 *  paste placeholder alone. Anything else is someone else's typing too (the
 *  user typed beside it), and Ctrl+U would clear that as well.
 *  2.1.3-beta.31 (#538): `own` is every form this submission's own write
 *  can take in the composer: the text, and for a bracketed paste the text
 *  less the characters a composer drops (codexPromptKeeps) and the write as
 *  keys would type it, its marks' printable part included. */
function holdsOnlyOwnText(draft: string, own: readonly string[], folded: boolean): boolean {
  if (draft === '') return true
  if (folded && PASTED_DRAFT_RE.test(draft)) return true
  return own.some((t) => t.replace(/\s+/g, '').includes(draft))
}

/** Codex's paste placeholder anywhere in codexComposerDraft's reading. */
const PASTED_IN_DRAFT_RE = /\[PastedContent\d{1,7}chars\]/

/** CODEX177 (2.1.3-beta.37): whether a composer holding `draft`
 *  (codexComposerDraft's reading), read after the Enter, still holds this
 *  submission's text: a part of it and nothing else (holdsOnlyOwnText, an
 *  empty composer aside), one of its forms whole among more, or, for a
 *  folded text, Codex's paste placeholder. */
function stillHolds(draft: string, own: readonly string[], folded: boolean): boolean {
  if (draft === '') return false
  if (holdsOnlyOwnText(draft, own, folded)) return true
  if (folded && PASTED_IN_DRAFT_RE.test(draft)) return true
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
 * 4. Writes the text in ONE write (with `paste`, one bracketed paste for a
 *    text that needs it), then re-reads the screen once before any further
 *    key: a prompt there (the race window between the second ready
 *    read and the write) stops it with no further key.
 * 5. Enter, as its own write, only once the screen confirms the text: the
 *    exact mode (up to 1,000 code points) when codexTextTyped reads the whole
 *    text at the composer, polled within SUBMIT_EXACT_CONFIRM_MS; the folded
 *    mode (from 1,001) when the placeholder names exactly the text's code
 *    points, within SUBMIT_FOLDED_CONFIRM_MS. Neither confirms while a turn
 *    runs (its row, or B2 the title's spinner). A prompt appearing meanwhile
 *    stops it with no further key. 2.1.3-beta.31 (#538, F6, plan D24): a paste
 *    holding characters outside the BMP is confirmed too by the composer
 *    showing it less those characters (codexPromptKeeps: its rows, or the
 *    placeholder naming the rest's code points), as Codex on Windows draws
 *    it; it is sent so, and the answer counts them (`leftOut`).
 *    CODEX177 (2.1.3-beta.37): Enter goes only once the text is still shown
 *    SUBMIT_ENTER_AFTER_SHOWN_MS after the first read that showed it, past
 *    Codex's paste-burst Enter window (CODEX_PASTE_ENTER_WINDOW_MS); a read
 *    that no longer shows it starts that wait again. Then the answer waits,
 *    within SUBMIT_CLEAR_VERIFY_MS, for the composer to read empty: read
 *    empty, or holding none of the text, delivered. Still holding the text
 *    (or a part of it, or its placeholder) at the end: not delivered
 *    (`not-drawn`), and the text is taken back as in step 6, with a round for
 *    the line break the Enter may have made. The last READABLE reading after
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
 *    2.1.3-beta.31 (#538): a paste of several lines is taken back a line at
 *    a time (Ctrl+U, then Backspace and Ctrl+U for each line before it), each
 *    next key only once the last one's change is read (a line of nothing but
 *    white space, or of characters the composer drops, shows no change: its
 *    round is read once and passed) and while the composer still holds
 *    nothing but a part of the text. A composer read empty with only such
 *    blank lines left (a paste that began with empty lines) gets their
 *    rounds' keys before it stops.
 * Never sends Ctrl+C. A run that ends meanwhile: `session-gone`, nothing more.
 */
export async function submitToCodexComposer(text: string, deps: ComposerSubmitDeps, opts: ComposerSubmitOptions): Promise<ComposerSubmitResult> {
  const models = deps.models ?? null
  const log = (msg: string): void => { try { deps.log?.(msg) } catch { /* a log line never breaks the rule */ } }
  // 2.1.3-beta.31 (#538): with `paste`, a text holding a line break, a tab
  // or a character outside the BMP goes as one bracketed paste; `body` is
  // what is written between its marks, and what every step below reads.
  const paste = opts.paste === true && submitTextRefusal(text, { paste: true }) === null && needsBracketedPaste(text)
  if (!paste && submitTextRefusal(text)) return notDelivered('refused-text')
  const body = paste ? pasteBody(text) : text
  const codePoints = [...body].length
  const folded = codePoints > SUBMIT_EXACT_MAX_CODE_POINTS
  // 2.1.3-beta.31 (#538, F6, plan D24): the paste less every character
  // outside the BMP, as Codex on Windows takes it in (on Linux and macOS it
  // keeps them), and how many those are.
  const kept = paste ? codexPromptKeeps(body) : { text: body, removed: 0 }
  // Every read waits for the screen to draw what the session has already
  // sent: a prompt that arrived just before a read is on it (ADR-009 round 1).
  // A screen not drawn in time gives no reading. B2: each read takes the
  // window title with the screen.
  const read = async (afterEnter = false): Promise<Shot> => {
    if (deps.settle) {
      let drawn = false
      try { drawn = (await deps.settle()) === true } catch { drawn = false }
      if (!drawn) return { lines: null, title: null }
    }
    let title: string | null = null
    try { title = deps.readTitle?.() ?? null } catch { title = null }
    try { return { lines: afterEnter && deps.readScreenAfterEnter ? deps.readScreenAfterEnter() : deps.readScreen(), title } } catch { return { lines: null, title } }
  }

  // The caller's own say: still wanted (asked before each poll of the ready
  // wait and before the write).
  const wanted = (): boolean => {
    if (!opts.stillWanted) return true
    try { return opts.stillWanted() === true } catch { return false }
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

  // 2. The ready, empty composer, on two reads, never past the caller's
  // readyBy (time spent queued behind another submission counts against it).
  const readyBy = typeof opts.readyBy === 'number' && Number.isFinite(opts.readyBy) ? opts.readyBy : Number.POSITIVE_INFINITY
  if (deps.now() >= readyBy) {
    log('its wait ran out before it began (queued behind another submission); nothing typed')
    return notDelivered('busy-timeout')
  }
  const waitUntil = Math.min(deps.now() + Math.max(0, opts.readyWaitMs), readyBy)
  let last: Ready = 'waiting'
  for (;;) {
    if (!deps.live()) return notDelivered('session-gone')
    if (!wanted()) return withdrawn()
    let shot = await read()
    if (firstTaken(shot)) return interrupted()
    last = readyState(shot, models)
    if (last === 'ready') {
      await deps.sleep(SUBMIT_READY_SECOND_READ_MS)
      if (!deps.live()) return notDelivered('session-gone')
      shot = await read()
      if (firstTaken(shot)) return interrupted()
      last = readyState(shot, models)
      if (last === 'ready') break
    }
    if (deps.now() >= waitUntil) return notDelivered(last === 'blocked' ? 'prompt-on-screen' : 'busy-timeout')
    await deps.sleep(SUBMIT_READY_POLL_MS)
  }

  // 3. A visible text must fit the composer to be confirmed at all.
  if (!folded) {
    const { cols, rows } = deps.size()
    if (estimateComposerRows(body, cols) > rows - COMPOSER_ROW_MARGIN) return notDelivered('too-tall')
  }

  // 4. One write, then one read before any further key.
  if (!wanted()) return withdrawn()
  const written = paste ? `${PASTE_START}${body}${PASTE_END}` : body
  deps.write(written)
  if (paste) log(`a text of ${codePoints} code points written as one bracketed paste`)
  const wroteAt = deps.now()
  if (!deps.live()) return notDelivered('session-gone')
  if (readyState(await read(), models) === 'blocked') {
    log('a prompt came up as the text was typed; no further key sent')
    return promptAfterWrite()
  }

  // 2.1.3-beta.31 (#538): every form this paste can take in the composer,
  // the paste less the characters a composer drops among them.
  const own = paste ? [body, kept.text, written.split(String.fromCharCode(27)).join('')] : [body]

  // 5. Confirm, then Enter. CODEX177: only once the text is still shown
  // SUBMIT_ENTER_AFTER_SHOWN_MS after the first read that showed it, past
  // Codex's paste-burst Enter window; a read that no longer shows it starts
  // that wait again.
  const confirmUntil = wroteAt + (folded ? SUBMIT_FOLDED_CONFIRM_MS : SUBMIT_EXACT_CONFIRM_MS)
  let tallest = 0
  let shownSince: number | null = null
  let sent: ComposerSubmitResult | null = null
  for (;;) {
    await deps.sleep(shownSince === null ? SUBMIT_CONFIRM_POLL_MS : Math.max(1, shownSince + SUBMIT_ENTER_AFTER_SHOWN_MS - deps.now()))
    if (!deps.live()) return notDelivered('session-gone')
    const screen = await read()
    if (readyState(screen, models) === 'blocked') {
      log('a prompt came up before the text was confirmed; no further key sent')
      return promptAfterWrite()
    }
    tallest = Math.max(tallest, codexComposerRows(screen.lines, models) ?? 0)
    const confirmed = opts.command === true
      ? codexCommandTyped(screen.lines, text, models, screen.title)
      : folded ? codexPastedContentShown(screen.lines, codePoints, models, screen.title) : codexTextTyped(screen.lines, body, models, screen.title)
    // Plan D24: the composer shows the paste less the characters outside the
    // BMP it dropped, the rest whole (its rows, or the placeholder naming the
    // rest's code points): it is sent without them, and the answer counts
    // them. The whole text, read first, is what a composer that keeps them
    // shows.
    const shown: ComposerSubmitResult | null = confirmed ? { delivered: true }
      : kept.removed > 0 && opts.command !== true && (
        codexTextTyped(screen.lines, kept.text, models, screen.title)
        || codexPastedContentShown(screen.lines, codePoints - kept.removed, models, screen.title)
      ) ? { delivered: true, leftOut: kept.removed } : null
    if (!shown) shownSince = null
    else if (shownSince === null) shownSince = deps.now()
    if (shown && deps.now() - (shownSince ?? deps.now()) >= SUBMIT_ENTER_AFTER_SHOWN_MS) { sent = shown; break }
    if (!shown && deps.now() >= confirmUntil) break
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
      } else if (opts.command === true && shot.lines && ((lastDraft === null && readyState(shot, models) === 'blocked') || codexPickerShown(shot.lines))) {
        // A command's own picker (or a question of Codex's) in place of the
        // composer: the command ran (round 4). A question counts only while no
        // readable read after the Enter has held the text (the round 4
        // recheck): after one did, the last readable reading decides, as for
        // a plain text. Codex's picker opens only when the command ran.
        log('the command opened a picker or a question of Codex\'s; delivered')
        return sent
      }
      if (deps.now() - enteredAt >= SUBMIT_CLEAR_VERIFY_MS) break
    }
    if (lastDraft === null) {
      log('no composer on screen to read after Enter (a prompt or a picker is up, or the screen was not drawn); delivered, no further key')
      return sent
    }
    log('the composer still holds the text after its Enter (Codex took it as a line break); not delivered')
    entered = true
  }

  // 6. Take it back: Ctrl+U, after the ingestion window, in the same run, with
  // no prompt up; then the clear is read on screen.
  const { rows } = deps.size()
  const reason: SubmitNotDeliveredReason = !entered && !folded && tallest >= rows - COMPOSER_ROW_MARGIN ? 'too-tall' : 'not-drawn'
  // ADR-032 decision 6 (review round 2, R2-1): a caller that takes nothing
  // back gets its answer here, with no key sent. The last read above had no
  // prompt up.
  if (opts.takeBack === false) {
    log('the text was not confirmed; nothing taken back (the clipboard route)')
    return notDelivered(reason)
  }
  const ingested = wroteAt + submitIngestionWindowMs(codePoints)
  if (deps.now() < ingested) await deps.sleep(ingested - deps.now())
  if (!deps.live()) return notDelivered('session-gone')
  const before = await read()
  // ADR-009 round 2: no reading is no proof that no prompt is up; nothing is
  // taken back, and the text is reported not drawn.
  if (before.lines === null) {
    log('the text was not confirmed and the screen cannot be read; nothing taken back')
    return notDelivered('not-drawn')
  }
  if (readyState(before, models) === 'blocked') {
    log('the text was not confirmed and a prompt is up; nothing taken back')
    return promptAfterWrite()
  }
  // 2.1.3-beta.10 section A2 (PR #746 review): Ctrl+U clears the whole
  // composer, so it is sent only while the composer holds nothing but this
  // submission's own text. The user typed beside it, or what it holds cannot
  // be read: nothing taken back, and their text stays as they left it.
  const draft = codexComposerDraft(before.lines, models)
  if (draft === null || !holdsOnlyOwnText(draft, own, folded)) {
    log(draft === null
      ? 'the text was not confirmed and what the composer holds cannot be read; nothing taken back'
      : 'the text was not confirmed and the composer holds more than it typed; nothing taken back')
    return notDelivered(reason)
  }
  // 2.1.3-beta.31 (#538, F6): Ctrl+U clears the line the cursor is on, so a
  // paste of several lines is taken back a line at a time: Ctrl+U, then, while
  // the composer still holds a part of the text and the last key's change was
  // read, Backspace (the line break before the cursor) and Ctrl+U again. A
  // folded paste is one placeholder, cleared by one Ctrl+U. Fix round 1 (the
  // review): the reading drops every space, so clearing a line of nothing but
  // white space (an empty line between two paragraphs, or after a last line
  // break) shows no change; its round is read once, not waited on, and the
  // next round goes on while the composer still holds only this text.
  // Fix round 2 (the recheck): a line shows nothing when, less the characters
  // a composer may drop (codexPromptKeeps), it is nothing but white space: a
  // line of emoji alone is blank on Windows, where the composer drops them.
  // Keys are taken in order, so passing such a line after one read is safe
  // whether or not this composer kept its emoji. And a composer read empty
  // while lines above are still to come, all of them blank, still holds their
  // line breaks (a paste that began with empty lines): their rounds are sent
  // before it stops. CODEX177: after an Enter Codex took as a line break, one
  // more line, blank, at the end: its round is read once and passed, so the
  // take-back is the same whether or not that line break was made.
  const lines = [...(paste && !folded ? body.split('\n') : [body]), ...(entered ? [''] : [])]
  const rounds = lines.length
  const blank = (line: string): boolean => (paste ? codexPromptKeeps(line).text : line).replace(/\s+/g, '') === ''
  let held = draft
  let cleared = false
  for (let round = 0; round < rounds && !cleared; round++) {
    const more = round + 1 < rounds
    // Ctrl+U this round clears the line `rounds - 1 - round` (a Backspace
    // first joins it to the cleared one after it).
    const shows = !blank(lines[rounds - 1 - round])
    if (round > 0) {
      deps.write(TAKE_BACK_JOIN_KEY)
      await deps.sleep(SUBMIT_CONFIRM_POLL_MS)
      if (!deps.live()) return notDelivered('session-gone')
    }
    deps.write(TAKE_BACK_KEY)
    const clearUntil = deps.now() + SUBMIT_CLEAR_VERIFY_MS
    let next: string | null = held
    for (;;) {
      await deps.sleep(SUBMIT_CONFIRM_POLL_MS)
      if (!deps.live()) return notDelivered('session-gone')
      const screen = await read()
      // Ready is ready AND empty (readyState).
      const state = readyState(screen, models)
      if (state === 'ready') { cleared = true; break }
      if (state === 'blocked') {
        log('a prompt came up as the text was taken back; no further key sent')
        // The merge into beta.37 (merge check NIT): the prompt may have taken
        // the key, so unless the composer was read empty first, a part of the
        // text may still be in it: `typed`, as the answers after the write say.
        return next === '' ? notDelivered(reason) : { delivered: false, reason, typed: true }
      }
      next = screen.lines ? codexComposerDraft(screen.lines, models) : null
      if (more && next !== null && (next !== held || !shows)) break
      if (deps.now() >= clearUntil) break
    }
    if (!more) break
    if (cleared || next === '') {
      // Read empty: the lines above that remain are blank ones (a paste that
      // began with empty lines, or with lines of emoji a composer dropped).
      // Their line breaks (and any white space) are still in the composer, so
      // their rounds go, a Backspace and a Ctrl+U each, as a round does; both
      // keys do nothing in an empty composer. Never with a line above that
      // shows something: the composer would not read empty then.
      if (lines.slice(0, rounds - 1 - round).every(blank)) {
        for (let left = rounds - 1 - round; left > 0; left--) {
          deps.write(TAKE_BACK_JOIN_KEY)
          await deps.sleep(SUBMIT_CONFIRM_POLL_MS)
          if (!deps.live()) return notDelivered('session-gone')
          deps.write(TAKE_BACK_KEY)
        }
        log('the composer read empty with only blank lines left of the paste; their line breaks were taken back too')
        cleared = true
      }
      break
    }
    // Another line only while the last key changed the composer (or cleared
    // a line that shows nothing) and what it holds is still nothing but a
    // part of this submission's own text.
    if (next === null || (shows && next === held) || !holdsOnlyOwnText(next, own, folded)) break
    held = next
  }
  if (!cleared) log('the text was taken back (Ctrl+U) but the cleared composer was not seen in time')
  return notDelivered(reason)
}
