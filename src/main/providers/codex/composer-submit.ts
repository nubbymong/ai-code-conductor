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
import {
  readCodexScreen, codexTextTyped, codexCommandTyped, codexPastedContentShown, codexComposerRows, codexComposerDraft,
  type ScreenLine,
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

const ENTER = String.fromCharCode(13)
/** Ctrl+U: the only take-back key (PB9). */
export const TAKE_BACK_KEY = String.fromCharCode(0x15)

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
 *  never be confirmed). Defence in depth beside each caller's own check. */
export function submitTextRefusal(text: unknown): 'refused-text' | null {
  if (typeof text !== 'string' || text.length === 0 || text.trim() === '') return 'refused-text'
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c < 0x20 || (c >= 0x7f && c <= 0x9f)) return 'refused-text'
    if (c >= 0xd800 && c <= 0xdfff) return 'refused-text'
  }
  return null
}

/** The display width of one BMP code point: 2 for the wide East Asian ranges,
 *  else 1 (an upper bound is what the fit check needs). */
function cellWidth(code: number): number {
  if (
    (code >= 0x1100 && code <= 0x115f) || (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xac00 && code <= 0xd7a3)
    || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe30 && code <= 0xfe4f) || (code >= 0xff00 && code <= 0xff60)
    || (code >= 0xffe0 && code <= 0xffe6)
  ) return 2
  return 1
}

/** An upper bound on the composer rows a visible text takes in a pane `cols`
 *  wide. Codex word-wraps after its two-cell prompt; a wrap can waste up to a
 *  word's width per row, so this counts the text's cells against a narrower
 *  row and adds a row of slack: a text it says fits does fit. */
export function estimateComposerRows(text: string, cols: number): number {
  let cells = 0
  for (const ch of text) cells += cellWidth(ch.codePointAt(0) ?? 0)
  const usable = Math.max(1, Math.floor(cols) - 2 - 8)
  return Math.ceil(cells / usable) + 1
}

export interface ComposerSubmitDeps {
  /** The session's live screen now; null when it cannot be read. */
  readScreen: () => ScreenLine[] | null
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
  models?: readonly string[] | null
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
}

type Ready = 'ready' | 'blocked' | 'waiting'

/** One read: the screen, and the window title taken with it (B2). */
interface Shot { lines: ScreenLine[] | null; title: string | null }

/** For a first-ready-only text (ComposerSubmitOptions.firstReady): whether a
 *  read shows the user's typing in the composer or a turn running on screen,
 *  read without the window title (its spinner alone is Codex starting too). */
function firstPromptTaken({ lines }: Shot, models: readonly string[] | null): boolean {
  if (!lines) return false
  const read = readCodexScreen(lines, models)
  return read.screen === 'busy' || ((read.screen === 'ready' || read.screen === 'unrecognised') && read.text !== '')
}

function readyState({ lines, title }: Shot, models: readonly string[] | null): Ready {
  const read = readCodexScreen(lines, models, { title })
  if (read.screen === 'blocked') return 'blocked'
  return read.screen === 'ready' && read.text === '' ? 'ready' : 'waiting'
}

const notDelivered = (reason: SubmitNotDeliveredReason): SubmitTextResult => ({ delivered: false, reason })

/** Codex's paste placeholder as codexComposerDraft reads it (spaces dropped). */
const PASTED_DRAFT_RE = /^\[PastedContent\d{1,7}chars\]$/

/** 2.1.3-beta.10 section A2 (PR #746 review): whether a composer holding
 *  `draft` (codexComposerDraft's reading) holds nothing but what this
 *  submission typed, so a take-back clears only the app's own text: nothing,
 *  a contiguous part of the text (a draw still partial, or a composer at its
 *  full height with its first rows hidden), or, for a folded text, Codex's
 *  paste placeholder alone. Anything else is someone else's typing too (the
 *  user typed beside it), and Ctrl+U would clear that as well. */
function holdsOnlyOwnText(draft: string, text: string, folded: boolean): boolean {
  if (draft === '') return true
  if (folded && PASTED_DRAFT_RE.test(draft)) return true
  return text.replace(/\s+/g, '').includes(draft)
}

/**
 * Type `text` into the session's composer and submit it, confirmed on screen.
 *
 * 1. Refuses an empty text, a control character or a character outside the
 *    BMP, before anything is typed.
 * 2. Waits, within `readyWaitMs` and never past `readyBy`, for Codex's ready,
 *    EMPTY composer, ready on two reads SUBMIT_READY_SECOND_READ_MS apart;
 *    never while the trust prompt, the sandbox menu or the MCP approval form
 *    is on screen, never while a composer is drawn with a prompt (the shared
 *    reading calls every such screen blocked), and never while a turn runs,
 *    by its row or (B2) by the window title's spinner, so a note sent while a
 *    reply streams waits for the reply to end and is not typed into Codex's
 *    queue and taken back. On time out: not
 *    delivered, `prompt-on-screen` when a prompt was up, else `busy-timeout`
 *    (also when `readyBy` has passed before the first read). A caller's
 *    `stillWanted` that says no, at any poll or just before the write: not
 *    delivered, `session-gone`, nothing typed.
 * 3. A text up to 1,000 code points is typed only when it fits the composer
 *    (the pane's rows minus 4, by an upper-bound estimate); one that does not
 *    is refused untyped as `too-tall`.
 * 4. Writes the text in ONE write, then re-reads the screen once before any
 *    further key: a prompt there (the race window between the second ready
 *    read and the write) stops it with no further key.
 * 5. Enter, as its own write, only once the screen confirms the text: the
 *    exact mode (up to 1,000 code points) when codexTextTyped reads the whole
 *    text at the composer, polled within SUBMIT_EXACT_CONFIRM_MS; the folded
 *    mode (from 1,001) when the placeholder names exactly the text's code
 *    points, within SUBMIT_FOLDED_CONFIRM_MS. Neither confirms while a turn
 *    runs (its row, or B2 the title's spinner). A prompt appearing meanwhile
 *    stops it with no further key.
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
 * Never sends Ctrl+C. A run that ends meanwhile: `session-gone`, nothing more.
 */
export async function submitToCodexComposer(text: string, deps: ComposerSubmitDeps, opts: ComposerSubmitOptions): Promise<SubmitTextResult> {
  const models = deps.models ?? null
  const log = (msg: string): void => { try { deps.log?.(msg) } catch { /* a log line never breaks the rule */ } }
  if (submitTextRefusal(text)) return notDelivered('refused-text')
  const codePoints = [...text].length
  const folded = codePoints > SUBMIT_EXACT_MAX_CODE_POINTS
  // Every read waits for the screen to draw what the session has already
  // sent: a prompt that arrived just before a read is on it (ADR-009 round 1).
  // A screen not drawn in time gives no reading. B2: each read takes the
  // window title with the screen.
  const read = async (): Promise<Shot> => {
    if (deps.settle) {
      let drawn = false
      try { drawn = (await deps.settle()) === true } catch { drawn = false }
      if (!drawn) return { lines: null, title: null }
    }
    let title: string | null = null
    try { title = deps.readTitle?.() ?? null } catch { title = null }
    try { return { lines: deps.readScreen(), title } } catch { return { lines: null, title } }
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
    if (estimateComposerRows(text, cols) > rows - COMPOSER_ROW_MARGIN) return notDelivered('too-tall')
  }

  // 4. One write, then one read before any further key.
  if (!wanted()) return withdrawn()
  deps.write(text)
  const wroteAt = deps.now()
  if (!deps.live()) return notDelivered('session-gone')
  if (readyState(await read(), models) === 'blocked') {
    log('a prompt came up as the text was typed; no further key sent')
    return notDelivered('prompt-on-screen')
  }

  // 5. Confirm, then Enter.
  const confirmUntil = wroteAt + (folded ? SUBMIT_FOLDED_CONFIRM_MS : SUBMIT_EXACT_CONFIRM_MS)
  let tallest = 0
  for (;;) {
    await deps.sleep(SUBMIT_CONFIRM_POLL_MS)
    if (!deps.live()) return notDelivered('session-gone')
    const screen = await read()
    if (readyState(screen, models) === 'blocked') {
      log('a prompt came up before the text was confirmed; no further key sent')
      return notDelivered('prompt-on-screen')
    }
    tallest = Math.max(tallest, codexComposerRows(screen.lines, models) ?? 0)
    const confirmed = opts.command === true
      ? codexCommandTyped(screen.lines, text, models, screen.title)
      : folded ? codexPastedContentShown(screen.lines, codePoints, models, screen.title) : codexTextTyped(screen.lines, text, models, screen.title)
    if (confirmed) {
      deps.write(ENTER)
      return { delivered: true }
    }
    if (deps.now() >= confirmUntil) break
  }

  // 6. Take it back: Ctrl+U, after the ingestion window, in the same run, with
  // no prompt up; then the clear is read on screen.
  const { rows } = deps.size()
  const reason: SubmitNotDeliveredReason = !folded && tallest >= rows - COMPOSER_ROW_MARGIN ? 'too-tall' : 'not-drawn'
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
    return notDelivered('prompt-on-screen')
  }
  // 2.1.3-beta.10 section A2 (PR #746 review): Ctrl+U clears the whole
  // composer, so it is sent only while the composer holds nothing but this
  // submission's own text. The user typed beside it, or what it holds cannot
  // be read: nothing taken back, and their text stays as they left it.
  const draft = codexComposerDraft(before.lines, models)
  if (draft === null || !holdsOnlyOwnText(draft, text, folded)) {
    log(draft === null
      ? 'the text was not confirmed and what the composer holds cannot be read; nothing taken back'
      : 'the text was not confirmed and the composer holds more than it typed; nothing taken back')
    return notDelivered(reason)
  }
  deps.write(TAKE_BACK_KEY)
  const clearUntil = deps.now() + SUBMIT_CLEAR_VERIFY_MS
  for (;;) {
    await deps.sleep(SUBMIT_CONFIRM_POLL_MS)
    if (!deps.live()) return notDelivered('session-gone')
    const screen = await read()
    // Ready is ready AND empty (readyState).
    if (readyState(screen, models) === 'ready') break
    if (deps.now() >= clearUntil) {
      log('the text was taken back (Ctrl+U) but the cleared composer was not seen in time')
      break
    }
  }
  return notDelivered(reason)
}
