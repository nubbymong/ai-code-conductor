/**
 * Reading Codex's TUI from its screen (P3.8 rounds 1 to 4; moved here in P3.10
 * so the main process can read it too). Pure: the rows of a terminal's live
 * screen in, what they show out. Main's typing into Codex
 * (src/main/providers/codex/composer-submit.ts), the Watchdog's send gate for a
 * Codex session (src/main/watchdog/codex-patterns.ts) and the window's footer
 * reading (src/renderer/providers/codex/composer.ts) all read the screen with these,
 * so they never disagree about what Codex shows.
 *
 * Evidence (the P3.8 VM probe of the real 0.153.4 and 0.155.1 TUIs, and the
 * strings of their binaries), in short:
 *  - ready: the screen's last line is the footer "<model> <effort> . <folder>"
 *    and the line above it (blank lines aside) is the composer;
 *  - the composer's placeholder is one of two dim texts; anything else in it,
 *    dim or not, is content;
 *  - once a command is typed its popup replaces the footer.
 * P3.10: Codex's "Hooks need review" screens (its startup review of the
 * app's hooks, and the /hooks view it opens) are blocking screens too.
 * WP2 PR 4, P4.1: so are its MCP approval form and its sandbox set-up menu
 * (by title as well as footer); and main's submit primitive
 * (src/main/providers/codex/composer-submit.ts) reads a long paste's
 * placeholder and the composer's height from here. 2.1.3-beta.25: and so is
 * its offer of a newer model, the screen after the hooks review in an
 * account's first session. 2.1.3-beta.37 (CODEX177): Codex 0.174.0 and later
 * draw the composer between two rules where the terminal does not say its
 * background colour; every reader takes that pair off first (shownRows). And
 * the cell after an emoji that xterm.js draws one cell wide, which Codex
 * never writes, is marked by readXtermScreen (ScreenLine.staleCells) and left
 * out of the composer and the rows under it by every reader here.
 */
import type { ScreenRunning } from './hook-types'
import { isCodexModelId } from './model-registry'

/** One row of a terminal's live screen. */
export interface ScreenLine {
  /** The row's text, trailing spaces trimmed. */
  text: string
  /** The same row with every dim cell (a placeholder) as a space, trimmed. */
  typed: string
  /** The same row with every cell that is NOT drawn inverse as a space,
   *  trimmed (a cursor block a TUI paints itself is inverse). Absent when the
   *  reader does not know which cells are. */
  inverse?: string
  /** The row's width in cells, and the cell just past its last non-blank one
   *  (P3.8 round 4: where a right-aligned segment ends). Absent when the
   *  reader does not know them. */
  width?: number
  end?: number
  /** CODEX177 (2.1.3-beta.37): the cells Codex never wrote, each as the
   *  [start, end) of its characters in `text` (`typed` and `inverse` hold as
   *  many for each cell): the cell after an emoji this terminal drew one cell
   *  wide, which Codex draws two wide (readXtermScreen). That cell keeps
   *  whatever an earlier frame drew there. Codex's readers leave these cells
   *  out of the composer and the rows under it (codexRowLessStaleCells);
   *  every other reader reads the row as drawn. Absent when there is none. */
  staleCells?: Array<[number, number]>
}

/** CODEX177: a character Codex measures two cells wide that xterm.js's default
 *  widths (Unicode 6, the app's terminals and main's headless screens) draw
 *  one wide: one code point of Emoji_Presentation, a regional indicator aside
 *  (a flag's two letters fill the two cells Codex measures for it). Codex's
 *  renderer never writes the cell after a character two cells wide
 *  (codex-rs/tui/src/custom_terminal.rs at rust-v0.177.1, diff_buffers:
 *  ratatui's diff skips that cell, and the draw moves the cursor past it). */
const NARROW_DRAWN_WIDE_RE = new RegExp('^(?![\\u{1F1E6}-\\u{1F1FF}])\\p{Emoji_Presentation}$', 'u')
/** CODEX177 round 3: U+231A, the first code point of Emoji_Presentation. A
 *  cell whose first UTF-16 unit is below it is never NARROW_DRAWN_WIDE_RE's,
 *  so readXtermScreen checks this before the regex: it reads a whole screen
 *  on every poll of every session, Claude's too. */
const FIRST_EMOJI_PRESENTATION = 0x231a
/** CODEX177: a skin tone. xterm.js's default widths draw it in the cell after
 *  its emoji, as part of the character Codex wrote there, so that cell is
 *  not one Codex left. */
const EMOJI_MODIFIER_RE = new RegExp('^\\p{Emoji_Modifier}', 'u')

/** The subset of xterm's API a reader needs (typed loosely: the buffer's
 *  line and cell shapes, not the whole Terminal). The renderer's xterm and
 *  the main process's headless one both have it. */
export interface XtermLike {
  rows: number
  cols: number
  buffer: { active: {
    baseY: number
    getLine(y: number): { getCell(x: number): { getChars(): string; getWidth(): number; isDim(): number | boolean; isInverse?(): number | boolean } | undefined } | undefined
  } }
}

/** The live screen of an xterm terminal: the `rows` rows from the top of the
 *  active screen (below any scrollback), whichever buffer is active.
 *  CODEX177: with the cells Codex never wrote marked (staleCells): the cell
 *  after an emoji drawn one cell wide (NARROW_DRAWN_WIDE_RE), unless it holds
 *  that emoji's skin tone. */
export function readXtermScreen(term: XtermLike): ScreenLine[] {
  const buf = term.buffer.active
  const out: ScreenLine[] = []
  for (let y = buf.baseY; y < buf.baseY + term.rows; y++) {
    const line = buf.getLine(y)
    if (!line) { out.push({ text: '', typed: '', width: term.cols, end: 0 }); continue }
    let text = ''
    let typed = ''
    let inverse = ''
    let knowsInverse = false
    let end = 0
    const stale: Array<[number, number]> = []
    let afterNarrowWide = false
    for (let x = 0; x < term.cols; x++) {
      const cell = line.getCell(x)
      if (!cell) break
      if (cell.getWidth() === 0) continue // the second half of a wide character
      const ch = cell.getChars() || ' '
      const at = text.length
      text += ch
      if (afterNarrowWide && !EMOJI_MODIFIER_RE.test(ch)) stale.push([at, text.length])
      afterNarrowWide = !afterNarrowWide && cell.getWidth() === 1 && ch.charCodeAt(0) >= FIRST_EMOJI_PRESENTATION && NARROW_DRAWN_WIDE_RE.test(ch)
      typed += cell.isDim() ? ' '.repeat(ch.length) : ch
      if (typeof cell.isInverse === 'function') {
        knowsInverse = true
        inverse += cell.isInverse() ? ch : ' '.repeat(ch.length)
      } else {
        inverse += ' '.repeat(ch.length)
      }
      if (ch.trim() !== '') end = x + Math.max(1, cell.getWidth())
    }
    const shown = text.replace(/\s+$/, '')
    const staleCells = stale.filter(([at]) => at < shown.length)
    out.push({
      text: shown,
      typed: typed.replace(/\s+$/, ''),
      ...(knowsInverse ? { inverse: inverse.replace(/\s+$/, '') } : {}),
      width: term.cols,
      end,
      ...(staleCells.length > 0 ? { staleCells } : {}),
    })
  }
  return out
}

/** CODEX177 (2.1.3-beta.37): `row` less the cells Codex never wrote
 *  (ScreenLine.staleCells): its text, typed and inverse readings cut at the
 *  same cells, as Codex drew the row; `row` itself when it has none. Its
 *  width and end are the terminal's cells, kept. */
export function codexRowLessStaleCells(row: ScreenLine): ScreenLine {
  const cells = row.staleCells
  if (!cells || cells.length === 0) return row
  const cut = (s: string): string => {
    let kept = ''
    let from = 0
    for (const [start, stop] of cells) {
      kept += s.slice(from, start)
      from = stop
    }
    return (kept + s.slice(from)).replace(/\s+$/, '')
  }
  return {
    text: cut(row.text),
    typed: cut(row.typed),
    ...(typeof row.inverse === 'string' ? { inverse: cut(row.inverse) } : {}),
    ...(row.width !== undefined ? { width: row.width } : {}),
    ...(row.end !== undefined ? { end: row.end } : {}),
  }
}

/** What the live screen shows, in more detail than the state (round 2, WW):
 *  'unrecognised' is a glyph row with a footer somewhere under it that is not
 *  its own (a reply, or a popup of an older Codex, stands between). */
export type CodexScreenKind = 'ready' | 'busy' | 'blocked' | 'no-prompt' | 'unrecognised' | 'starting' | 'sandbox-setup'

/** Codex's prompt glyphs: the composer's, and the one it draws at ultra. */
const GLYPHS = String.fromCharCode(0x203a) + String.fromCharCode(0xbb)
const MIDDLE_DOT = String.fromCharCode(0xb7)
/** The composer row: a prompt glyph, then a space or nothing. "!" is the
 *  glyph of its shell mode (chat_composer.rs, render_with_options, at
 *  rust-v0.179.0): what stands there runs as a command. */
const COMPOSER_RE = new RegExp(`^[${GLYPHS}!](?: |$)`)
const GLYPH_PREFIX_RE = new RegExp(`^[${GLYPHS}] ?`)
/** The efforts the footer names: Codex's levels, and "default" when the
 *  model's own applies (VM: gpt-5.2 and gpt-5.3-codex launched with none).
 *  CXF38: and "persistent", a level of Codex 0.177.4's (GPT-6.3-Astra lists
 *  it; codex-rs/protocol/src/openai_models.rs ReasoningEffort::Persistent at
 *  rust-v0.177.4, drawn as its as_str by chatwidget/status_controls.rs). */
/** #881: Persistent, the mode Codex keeps as a level of its own. */
export const CODEX_PERSISTENT_LEVEL = 'persistent'
const FOOTER_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', CODEX_PERSISTENT_LEVEL, 'default']
/** CXF38: the processing tier Codex adds after the level when one is chosen
 *  (chatwidget/status_surfaces.rs model_with_reasoning_display_name,
 *  "{model} {label}{service_tier_label}", the tier's name in lower case, from
 *  rust-v0.172.0 on): the bundled list's one tier, Fast, and Flex, which the
 *  same code names itself. Only these words, and only after a level. */
const FOOTER_TIERS = ['fast', 'flex']
/** A model as the footer can show it, when the session's are not known: an
 *  id, or a display name of two words ("GPT-6.1 Terra", Codex 0.172.0). */
const MODEL_WORD = '[A-Za-z0-9][A-Za-z0-9._:/-]*'
const ANY_MODEL = `${MODEL_WORD}(?: ${MODEL_WORD})?`
/** A pattern no row matches: a footer models value that lets no name pass. */
const NO_MODEL = '(?!)'
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')
/** An escaped model id whose letters match in either case. */
const anyCase = (s: string): string => s.replace(/[A-Za-z]/g, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`)
/** A listed model name as the footer can show it: its letters in either case,
 *  and each hyphen or space a hyphen or a space (CXF38: a display name's
 *  space too, so "GPT-6.1 Terra" and "gpt-6.1-terra" read each other's
 *  footer). */
const listedModel = (m: string): string => anyCase(escapeRe(m).replace(/\\-| /g, '[- ]'))

/** CXF38: the most characters a name may have to reach a footer pattern. */
export const CODEX_FOOTER_NAME_MAX = 64
/** CXF38: a model name as a footer can carry it: words of the model charset
 *  (MODEL_WORD), one space between two. */
const FOOTER_NAME_RE = new RegExp(`^${MODEL_WORD}(?: ${MODEL_WORD})*$`)
/** CXF38: whether `v` is a name that may reach a footer pattern: at most
 *  CODEX_FOOTER_NAME_MAX characters of the model charset and single spaces.
 *  Any other name is left out, never repaired (a control or bidi character,
 *  a quote, a shell character, a path that starts with a slash or holds a
 *  backslash). */
export function codexFooterName(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= CODEX_FOOTER_NAME_MAX && FOOTER_NAME_RE.test(v)
}

/**
 * CXF38: the model names a footer may carry, the one type every reader that
 * takes `models` reads (null or absent: any model in the any-model shape, the
 * rule main's own doors read every run on this computer by). A footer is
 * Codex's by its shape and its place (footerRe, layout): this says only which
 * model names pass.
 */
export interface CodexFooterModels {
  /** Names Codex lists for the tab: each Codex row's id and display name
   *  (the live list, the installed list, the shipped rows) and the tab's own
   *  (its reading, its config's), each matched in either case, a hyphen or a
   *  space alike, of any number of words. One that is not codexFooterName's
   *  is left out. */
  readonly listed: readonly string[]
  /** Whether a name on no list passes too, in the any-model shape (one or
   *  two words of the model charset): every run on this computer, and a run
   *  on another machine before Codex there has reported a model. */
  readonly unlisted: boolean
}

/** CXF38: a CodexFooterModels of `names` (deduplicated; the bound is
 *  applied where a pattern is built). */
export function codexFooterModels(names: Iterable<string | null | undefined>, opts: { unlisted: boolean }): CodexFooterModels {
  const listed: string[] = []
  for (const n of names) if (typeof n === 'string' && n.length > 0 && !listed.includes(n)) listed.push(n)
  return { listed, unlisted: opts.unlisted }
}

/** CXF38: the footer's model part for `models`: each listed name that may
 *  reach a pattern, and the any-model shape where a name on no list passes;
 *  no names and no any-model step: none (the row is no footer). */
function footerModelPattern(models: CodexFooterModels | null | undefined): string {
  if (!models) return ANY_MODEL
  const listed = Array.isArray(models.listed) ? models.listed.filter(codexFooterName) : []
  const alts = [...new Set(listed)].map(listedModel)
  if (models.unlisted === true) alts.push(ANY_MODEL)
  return alts.length > 0 ? `(?:${alts.join('|')})` : NO_MODEL
}
/** The footer (round 2, FT): "<model> <effort> . <folder>", the model one of
 *  `models` when they are given, its letters in either case (2.1.3-beta.17
 *  C8): Codex 0.157.1 names a model its own catalogue
 *  knows by the catalogue's display name, so a session on gpt-5.5 shows
 *  "GPT-5.5 medium" (the test machine, on a stand-in model server that
 *  serves no model list), and one on a model it does not know shows the id
 *  as given ("p19-probe default", probe P19's recordings). A display name can
 *  also hold a space where the id has a hyphen: Codex 0.172.0 shows a session
 *  on gpt-6.1-terra as "GPT-6.1 Terra low" (the beta.17 release smoke), so a
 *  listed id's hyphen matches a hyphen or a space, and with no list the model
 *  may be two words. Codex's own hint lines ("enter select . esc back", "MCP
 *  servers . 2 enabled", "Git . main") name no level after a model, so they
 *  never match. CXF38: the model is one of `models` (CodexFooterModels: a
 *  listed name, or one in the any-model shape where a name on no list
 *  passes); the shape and the place are the same for every model. The model
 *  and the level are the row's named groups (codexFooterReading). */
function footerRe(models?: CodexFooterModels | null): RegExp {
  const model = footerModelPattern(models)
  const cached = FOOTER_RE_CACHE.get(model)
  if (cached) return cached
  // The dot may end the row: a folder too long for it goes whole onto the next.
  const footer = new RegExp(`^ {0,8}(?<model>${model}) (?<level>${FOOTER_EFFORTS.join('|')})(?: (?:${FOOTER_TIERS.join('|')}))? ${MIDDLE_DOT}(?: |$)`)
  FOOTER_RE_CACHE.set(model, footer)
  while (FOOTER_RE_CACHE.size > FOOTER_RE_CACHE_MAX) {
    const oldest = FOOTER_RE_CACHE.keys().next().value
    if (oldest === undefined) break
    FOOTER_RE_CACHE.delete(oldest)
  }
  return footer
}
/** CXF38: the footer patterns built last, by their model part (a reader runs
 *  several times a second for each shown tab): at most this many kept. */
const FOOTER_RE_CACHE_MAX = 16
const FOOTER_RE_CACHE = new Map<string, RegExp>()
/** The footer of any model. */
const ANY_FOOTER_RE = footerRe(null)
/** On screen means the composer is not the one taking keys: the trust
 *  prompt, Codex's pickers and notices, and (round 2, defence in depth; not
 *  reachable on the VM without a working model) its approval requests, as the
 *  binaries of 0.153.4 and 0.155.1 word them. */
const BLOCKING_RE = [
  /Do you trust the contents of this directory/i,
  // 2.1.3-beta.31 (the F6 check's CI run on macOS, Codex 0.157.1): the trust
  // prompt as 0.157.1 words it ("Folder access", "Trust this folder? Codex can
  // read, edit, and run files here", "1. Trust and continue", "2. Quit",
  // "enter continue · esc quit").
  /Trust this folder\?/i,
  /Press enter to continue/i,
  /Press enter to confirm or esc to go back/i,
  /Would you like to run the following command/i,
  /Would you like to send input to (?:the existing )?terminal/i,
  /Do you want to approve network access/i,
  /Would you like to grant these permissions/i,
  /Would you like to make the following edits/i,
  /needs your approval/i,
  // P3.10 (the VM probe of both versions): Codex's review of new or changed
  // hooks at start-up ("Hooks need review ... Trust all and continue"), and
  // the /hooks view its first option opens ("Press t to trust all; enter to
  // review hooks; esc to close"). Nothing is typed into either.
  /Hooks need review/i,
  /\bhooks? needs? review before\b/i,
  /Press t to trust/i,
  // 2.1.3-beta.42 (#853, #851): the question Codex asks before it gives full
  // access (its /permissions list, and a permissions line for full access).
  /Enable full access\?/i,
  // 2.1.3-beta.42 (#853, #851): Codex's question with choices (its header
  // while one is unanswered, its key hint row, with or without its note field
  // open) and the step that asks before a turn's answers are sent unanswered,
  // as the conformance job recorded them on 0.179.0. Each as a whole row, so a
  // reply that only speaks of them is none.
  /^\s*Question \d{1,3}\/\d{1,3} \(\d{1,3} unanswered\)\s*$/i,
  /^\s*(?:(?:tab to add notes|tab or esc to clear notes) \| )?enter to submit (?:answer|all)(?: \| .*)?\s*$/i,
  /^\s*tab or esc to clear notes(?: \| .*)?\s*$/i,
  /^\s*Submit with unanswered questions\?\s*$/i,
  // WP2 PR 4, P4.1 (the PR 4 VM probes PB2 and PB4, both versions): Codex's
  // MCP approval form ('Allow the <server> MCP server to run tool "<name>"?'),
  // which takes a digit as its answer at once, and the title of its sandbox
  // set-up menu (its footer above is matched already; the title is defence in
  // depth for a pane that wraps or clips the footer).
  /\bAllow the .{1,80}? MCP server to run tool\b/i,
  /Set up the Codex agent sandbox/i,
  // 2.1.3-beta.25 (the remote paste check's CI runs on Codex 0.157.1; probes
  // P11 and b25-PR2): Codex's offer of a model newer than the session's, the
  // second screen of an account's first session after the hooks review
  // ("Meet <model>", "1. Try new model", "2. Use existing model", "enter/esc
  // confirm"). It is a question of Codex's like the others, so a prompt sent
  // meanwhile is told so ("Codex was showing a question of its own") and not
  // that Codex was "still working". Only its option rows count, each the whole
  // row as the menu draws it (the selection mark or two spaces, the number and
  // a dot, the text and nothing after it), so a sentence or a list item of
  // someone's that merely says "use existing model" is not it.
  /^\s*(?:\u203a\s*)?\d\.\s+(?:Try new model|Use existing model)\s*$/i,
]
/** A turn running (its status row). */
const BUSY_RE = /esc to interrupt/i
/** 2.1.3-beta.13 B2: a turn running, by the window title.
 *  Probe P19's second run (helper/fixtures/screens/, Codex 0.157.1 and
 *  0.170.0): on Windows (both ConPTYs) and Linux, each screen of a reply
 *  streaming, and of the queue hint under a draft typed then, ends with an
 *  OSC 0 title that starts with a braille spinner (U+2800 to U+28FF) and a
 *  space; each screen after the reply, and each ready one, ends without it.
 *  While a reply streams it is the only busy sign: Codex draws its "esc to
 *  interrupt" row once, after Enter, and not while the reply streams. On
 *  macOS no mid-reply or queue-hint recording ends with it (0.157.1 spun it
 *  for under 100 ms after Enter, 0.170.0 not at all), so there a reply still
 *  reads as before. Codex also spins it for a moment as it starts (1 to 27
 *  ms in the corpus, mostly before its footer is drawn): a caller that waits
 *  for the first ready screen waits through it
 *  (composer-submit.ts). 0.170.0's title at rest is the
 *  thread's title, taken from the first prompt: a prompt that itself starts
 *  with a braille character and a space reads busy at rest, so the app types
 *  nothing into that session while that title stands (the safe side). */
export function codexTitleBusy(title: string | null | undefined): boolean {
  if (typeof title !== 'string' || title.length < 2) return false
  const first = title.charCodeAt(0)
  return first >= 0x2800 && first <= 0x28ff && title.charCodeAt(1) === 0x20
}

/** 2.1.3-beta.42 (lane MACP41, stage 3): how long a spinner title may stand with nothing setting a title
 *  before it is no longer a turn running. The Windows legs of the picture check (runs 50574675586 on
 *  arm64 and 50587885101 on x64) read an idle Codex prompt as busy for the whole wait: the x64 run's
 *  stream of titles ended on the title reset to the folder's name at the turn's end, then one more
 *  spinner frame, then nothing for 366 s. A turn that runs sets its title again every few hundred
 *  milliseconds (its spinner), so 15 s is long against that and short against a wait for a prompt.
 *  It counts from the last time a title was SET, not from the last output: the screen Codex draws
 *  after a key or a picture is output too, and counting that made the 15 s start again at the first
 *  key the app pressed (the picture waited 10 s for its placeholder, the text 5 s, both under the limit). */
export const CODEX_TITLE_STALE_MS = 15_000

/** 2.1.3-beta.42 (#859): how long ONE spinner title that follows a title at rest may stand, with no
 *  other title, before it is no turn. On Windows a turn's end can print the title at rest and then a frame
 *  or two more and nothing after them (the stream above), and 15 s of that held back a picture or a Snap,
 *  whose wait for a free prompt is 5 s, at a composer that was ready. At a turn's start the next frame
 *  comes within some hundred milliseconds, and Codex draws its "esc to interrupt" row too, which stays a
 *  busy sign whatever the title says. */
export const CODEX_TITLE_LONE_MS = 2_000
/** #859: frames set this soon after a title at rest are one leftover of the turn that ended: two were recorded,
 *  12 and 98 ms after it. A turn that runs goes on setting its title. */
const CODEX_TITLE_LEFTOVER_MS = 300

/** The title a reader is given (codexTitleBusy's reader, readCodexScreen's `title`): the title, or none
 *  when it is a spinner frame and `sinceSetMs`, the time since a title was last set, is
 *  CODEX_TITLE_STALE_MS or more, or, where it stands `alone` after a title at rest (#859),
 *  CODEX_TITLE_LONE_MS or more. A title that is not a spinner is returned as it is, however long it
 *  has stood. `sinceSetMs` unknown (null, undefined, not a number, below 0): the title as it is, the
 *  safe side. */
export function codexTitleStanding(title: string | null | undefined, sinceSetMs: number | null | undefined, alone = false): string | null {
  if (typeof title !== 'string') return null
  if (typeof sinceSetMs !== 'number' || !Number.isFinite(sinceSetMs) || sinceSetMs < 0) return title
  return codexTitleBusy(title) && sinceSetMs >= (alone ? CODEX_TITLE_LONE_MS : CODEX_TITLE_STALE_MS) ? null : title
}

/** A session's window title clock (lane MACP41, stage 3): when a title was last SET, which is what
 *  codexTitleStanding needs to tell a spinner that runs from one left standing. 2.1.3-beta.42 (#859):
 *  it also counts the spinner titles the output set since the last title at rest (those within
 *  CODEX_TITLE_LEFTOVER_MS of it as one), so that one alone is held for CODEX_TITLE_LONE_MS only. */
export interface CodexTitleWatch {
  /** The session's output, a chunk at a time, in order. Stamps the clock when the chunk ends a window
   *  title (OSC 0 or 2, ended by BEL or by ST), also when the sequence is split over any number of
   *  chunks, at any byte. Nothing else stamps it: not output of any other kind, and not a title that
   *  was begun and never ended. Each chunk is looked at once, and nothing is kept but a few flags and the
   *  text of the last title that ended (at most CODEX_TITLE_TEXT_MAX characters). */
  feed(data: string): void
  /** `title`, as a reader read it from the session's screen (the holder's, or main's own pane), as the
   *  reader should take it: the title, or none for a spinner left standing. The clock holds the moment the
   *  title was SET: the output knows it, and a read only helps where the output never showed the change.
   *  So a title that differs from the one read last stamps the clock only when it is not the text of the
   *  last title the output set (feed() keeps that text, at most CODEX_TITLE_TEXT_MAX characters; a longer
   *  title is not kept, so a look that sees it times it from the read, the side that holds a session back):
   *  a title set where the output was not seen is timed from the read that saw it. A title the output did
   *  set, read later, is timed from the output, however much later and however many looks came between: the
   *  turn that ends on a spinner frame, then a paste a minute on; also a look whose answer was taken before
   *  that frame reached feed(). A session kept while the app was away is timed from when the app took it
   *  back: the run's clock starts at its opening, and its replay stamps it when that carries titles; the
   *  first read has none to differ from, so it stamps nothing, and a read stamps only a later change the
   *  output did not show. A read that gave no screen is not a read (the readers return before they ask).
   *  One case no text can tell: a title the output never showed that is the very text the output set last
   *  (the title went back to it where no output saw) is taken for the output's, and timed from the output. */
  read(title: string | null | undefined): string | null
  /** The same rule for a look that is not the run's own: it records nothing and stamps nothing. */
  standing(title: string | null | undefined): string | null
  /** How long since a title was last set, in ms (since the opening, until one is). */
  sinceSetMs(): number
  /** Whether the last title the output set is a spinner left alone after a title at rest, with no change unseen since. */
  alone(): boolean
}

/** The characters that end a title's text: BEL, and ESC (the start of ST, or of whatever follows: the parser
 *  ends the string at it either way), which dispatch it; CAN and SUB, which drop it. */
const TITLE_END = /[\x07\x1b\x18\x1a]/g
const ESC_CODE = 0x1b
const BEL_CODE = 0x07
/** How many characters of a title's text the clock keeps (the last title the output set, to tell it from a
 *  title the output never showed). A title longer than this, or one that is begun and never ended, keeps
 *  nothing that grows: its text is not kept. Codex's titles are a spinner frame and a name. */
export const CODEX_TITLE_TEXT_MAX = 1_024

/** The clock of `now` (default Date.now, read at each use so a test can move it). It starts at its
 *  opening, so a session opened a moment ago, read before it has set a title, is not stale at once. */
export function createCodexTitleWatch(now: () => number = () => Date.now()): CodexTitleWatch {
  let setAt = now()
  /** The last title read from the screen (undefined: none yet). */
  let lastRead: string | null | undefined
  /** The text of the last title the output set (undefined: none yet, or one longer than CODEX_TITLE_TEXT_MAX). */
  let lastSet: string | undefined
  /** The spinner titles the output set since the last title at rest (undefined: none at rest yet, one too long to
   *  keep, or a change the output did not show since), and when that title was set. */
  let spins: number | undefined
  let restAt = 0
  /** The text of the title in progress (at 4), and whether it has outgrown CODEX_TITLE_TEXT_MAX. */
  let text = ''
  let over = false
  /** Where a title sequence stood at the end of the last chunk: 0 none, 1 after ESC, 2 after ESC ], 3 after
   *  ESC ] 0 or ESC ] 2, 4 inside the title's text. */
  let at = 0
  // Alone only where it is the very title the output set: a look that sees another one is not timed by this.
  const standing = (seen: string | null): string | null => codexTitleStanding(seen, now() - setAt, spins === 1 && seen === lastSet)
  return {
    feed(data) {
      const n = data.length
      let i = 0
      while (i < n) {
        if (at === 0) {
          // The next ESC ] anywhere in the chunk; none, and the chunk ends on ESC: the next chunk may begin with ].
          const j = data.indexOf('\x1b]', i)
          if (j < 0) { if (data.charCodeAt(n - 1) === ESC_CODE) at = 1; return }
          at = 2
          i = j + 2
        } else if (at === 1) {
          if (data.charCodeAt(i) === 0x5d) { at = 2; i++ } else at = 0
        } else if (at === 2) {
          const c = data.charCodeAt(i)
          if (c === 0x30 || c === 0x32) { at = 3; i++ } else at = 0
        } else if (at === 3) {
          if (data.charCodeAt(i) === 0x3b) { at = 4; text = ''; over = false; i++ } else at = 0
        } else {
          TITLE_END.lastIndex = i
          const m = TITLE_END.exec(data)
          const stop = m ? m.index : n
          if (!over) {
            if (text.length + (stop - i) > CODEX_TITLE_TEXT_MAX) { over = true; text = '' } else text += data.slice(i, stop)
          }
          if (!m) return
          const c = data.charCodeAt(m.index)
          at = 0
          if (c === BEL_CODE || c === ESC_CODE) {
            setAt = now()
            lastSet = over ? undefined : text
            if (lastSet === undefined) spins = undefined
            else if (!codexTitleBusy(lastSet)) { spins = 0; restAt = setAt }
            // A frame within CODEX_TITLE_LEFTOVER_MS of the title at rest is the same leftover as the one before it.
            else if (spins === 0 || (spins !== undefined && setAt - restAt > CODEX_TITLE_LEFTOVER_MS)) spins++
          }
          text = ''
          // An ESC begins what follows (the backslash of ST, or a new sequence): looked at again from it.
          i = c === ESC_CODE ? m.index : m.index + 1
        }
      }
    },
    read(title) {
      const seen = typeof title === 'string' ? title : null
      // A change the output showed was timed when the output set it; only one it never showed is timed from here.
      // The run's first read has no earlier title to differ from, so it stamps nothing; a title on it that the output
      // did not set ends the count all the same (#859).
      if (seen !== lastRead && seen !== lastSet) {
        if (lastRead !== undefined) setAt = now()
        spins = undefined
      }
      lastRead = seen
      return standing(seen)
    },
    standing: (title) => standing(typeof title === 'string' ? title : null),
    sinceSetMs: () => now() - setAt,
    alone: () => spins === 1,
  }
}
/**
 * QWARN40: whether Codex shows a turn running: the busy reading of its screen,
 * its status row or queue hint, or the title's spinner (above). The close
 * dialog and the Restart warning say "working" by it (renderer/lib/sessionSign.ts,
 * through the descriptor's turnOnScreen). The title counts: a warning that
 * misses a turn is worse than one a start-up flicker (1 to 27 ms) raises. The
 * model is read in any shape, as the footer is for a count of nothing. It
 * takes the rows as a descriptor hands them (read only) and reads a copy, as
 * Codex's readers take an array of their own (round 2: no cast at the call).
 */
export function codexTurnOnScreen(lines: readonly ScreenLine[] | null | undefined, title?: string | null): boolean {
  return readCodexScreen(lines ? [...lines] : lines, null, { title }).screen === 'busy'
}
/** A turn's status row or queue hint on screen, Codex's start-up row aside.
 *  Read row by row, so it is seen under a command's popup too, which stands in
 *  the footer's place. */
export function codexTurnRowShown(lines: readonly ScreenLine[] | null | undefined): boolean {
  return !!lines && (lines.some((l) => BUSY_RE.test(l.text) && !STARTING_RE.test(l.text)) || queueHintShown(lines))
}
/** The queue hint, in a row under the composer. */
function queueHintShown(lines: readonly ScreenLine[]): boolean {
  const i = composerIndex(lines)
  return i >= 0 && lines.slice(i + 1).some((l) => QUEUE_HINT_RE.test(l.text))
}
/** The screen shows a turn running: its status row, its queue hint, or the title (above). */
const turnShown = (lines: ScreenLine[], title?: string | null): boolean => codexTitleBusy(title) || lines.some((l) => BUSY_RE.test(l.text)) || queueHintShown(lines)
/** Codex still starting (round 3, V1): 0.153.4 boots its MCP servers after
 *  drawing its prompt, under a status row that reads like a turn ("Booting
 *  MCP server: conductor (0s . esc to interrupt)"); the binaries also say
 *  "Starting MCP servers". Not busy, and not the user's doing. */
const STARTING_RE = /\b(?:Booting MCP server|Starting MCP servers?)\b/i
/** Codex's start screen: the composer is drawn before the session can take
 *  anything, and a question can still follow. Older versions draw a header box
 *  with a loading row; 0.179.0 (startup_draft.rs) its header, the folder or
 *  "loading", what it resumes, and no footer. Read only where no footer shows. */
const LOADING_RE = new RegExp(`^\\s*${String.fromCharCode(0x2502)}\\s*(?:model|directory):\\s+loading\\b`)
const START_HEADER_RE = /^ {0,4}>_ OpenAI Codex\b/
const START_ROW_RE = /^ {2,}(?:loading|(?:Resuming|Forking) session\u2026)\s*$/
const START_HINT_RE = /^ {1,4}Waiting for startup\b/
const SHORTCUTS_RE = /^ {1,4}\? for shortcuts\s*$/
/** The composer's placeholders (the binaries' strings), drawn dim. */
const PLACEHOLDERS = ['Ask Codex to do anything', 'Ask a follow-up question']
/** A row of the slash-command popup under a typed command. */
const POPUP_ROW_RE = /^ {1,8}\/[a-z][\w-]*(?: |$)/
/** 2.1.3-beta.42, as the conformance job recorded it (Codex 0.153.4 and
 *  0.155.1): with a draft typed while a turn runs, the queue hint stands IN
 *  PLACE of the footer, the context left at the right of the row; in Plan mode
 *  the mode's name stands after the hint. The readers take it for the footer
 *  of that composer. In a very narrow pane the hint is shorter ("tab to queue"),
 *  or has only one space before the context left. */
const QUEUE_FOOTER_RE = new RegExp(`^ {1,8}tab to queue(?: message)?(?: ${MIDDLE_DOT} Plan mode)? +(?:100|[1-9]?\\d)% context left$`)
/** The queue hint in a row under the composer: a turn runs (it stands in the
 *  footer's place, or in the row under it, 0.153.4 to 0.179.0). */
const QUEUE_HINT_RE = new RegExp(`^ {1,8}tab to queue(?: message)?(?:$| ${MIDDLE_DOT}| {2}| (?:100|[1-9]?\\d)% context left$)`)
/** `text` is the row the composer stands on: the footer, or (in a turn) the
 *  queue hint where Codex draws it in the footer's place. */
const standsOn = (text: string, footer: RegExp): boolean => footer.test(text) || QUEUE_FOOTER_RE.test(text)
/** A row Codex wraps the composer's text onto: indented under the text. */
const WRAPPED_ROW_RE = /^ {2,}\S/
/** Plan mode's name as Codex draws it at the right of the footer or of the row
 *  under it: bare, or with the key that leaves it (written out or as the shift
 *  glyph), and the warning count after it where there is one (the conformance
 *  job's recordings on Linux, Windows and macOS). */
const PLAN_MODE_RE = new RegExp(`(?<=^| )Plan mode(?: \\((?:shift\\+tab|${String.fromCharCode(0x21e7)}tab) to cycle\\))?(?: ${MIDDLE_DOT} ${String.fromCharCode(0x26a0)} [1-9]\\d{0,3}(?: warnings? ${MIDDLE_DOT} f2 to view| ${MIDDLE_DOT} f2))?$`)
/** Codex draws what stands at the right of a row a fixed number of cells from
 *  the edge: two on the footer, one on the row under it (the raw bytes). Held
 *  to it where the reader knows the row's width. */
const FOOTER_RIGHT_MARGIN = 2
const UNDER_FOOTER_RIGHT_MARGIN = 1
/** Whether `row` names Plan mode at its right, `margin` cells from the edge
 *  (round 4, E4: Codex draws it right-aligned): alone, three blank cells after
 *  the rest, or one after the mark where Codex cut the footer's folder. */
function planModeIn(row: ScreenLine, margin: number): boolean {
  const found = PLAN_MODE_RE.exec(row.text)
  if (!found) return false
  const left = row.text.slice(0, found.index).trimEnd()
  const gap = found.index - left.length
  if (left !== '' && gap < 3 && !(gap === 1 && left.endsWith(ELLIPSIS))) return false
  return row.width === undefined || row.end === undefined || row.end === row.width - margin
}

/** #880: the composer on screen and what it stands on. Under its glyph row come
 *  the rows Codex wraps a text onto, then the footer (model and level), or the
 *  queue hint in its place. What stands beside the footer or under it is not
 *  looked at: a goal, a mode, a warning or a row the app does not know is no
 *  reason not to type. Where no such footer is under it (a status line the user
 *  set, a footer Codex changed) the composer is the one Codex draws between
 *  blank rows, or its two rules. */
interface ComposerBox {
  /** The rows of the text after the glyph row. */
  wrapped: ScreenLine[]
  /** The footer row; null for the queue hint in its place, and where none shows. */
  footer: ScreenLine | null
  /** The rows after the footer (after the composer where none shows). */
  under: ScreenLine[]
  /** Whether it stands on a footer, or the queue hint in its place. */
  onFooter: boolean
}
/** The composer of `shown` (shownRows of `lines`), its glyph row `i`, or null
 *  where that row is no composer: something else stands under it (a list's
 *  other rows, a popup, a reply). */
function composerBox(lines: ScreenLine[], shown: ScreenLine[], i: number, footer: RegExp): ComposerBox | null {
  let at = -1
  for (let j = i + 1; j < shown.length; j++) {
    const text = shown[j].text
    if (standsOn(text, footer)) at = j
    else if (!WRAPPED_ROW_RE.test(text)) break
  }
  if (at >= 0) return { wrapped: shown.slice(i + 1, at), footer: footer.test(shown[at].text) ? shown[at] : null, under: shown.slice(at + 1), onFooter: true }
  // No footer: read in the screen as drawn, where blank rows are kept.
  const row = composerIndex(lines)
  const edge = (l: ScreenLine | undefined): boolean => !l || l.text.trim() === '' || COMPOSER_RULE_RE.test(l.text)
  if (row < 0 || !edge(lines[row - 1])) return null
  // A command's popup right under it is no row of a draft.
  const command = composerContent(lines[row]).startsWith('/')
  const drafted = (l: ScreenLine | undefined): boolean => !!l && WRAPPED_ROW_RE.test(l.text) && !(command && POPUP_ROW_RE.test(l.text))
  // A glyph row with nothing on it, not even the placeholder, is a draft whose first line is empty: its
  // text is past the blank lines. It is drawn bright; what Codex writes under the prompt is dim.
  const bare = lines[row].text.replace(GLYPH_PREFIX_RE, '').trim() === ''
  let end = row + 1
  for (let next = end; ; ) {
    while (drafted(lines[next]) && !edge(lines[next])) next++
    end = next
    while (next < lines.length && lines[next].text.trim() === '') next++
    if (!bare || !drafted(lines[next]) || lines[next].typed.trim() === '') break
  }
  if (!edge(lines[end])) return null
  return { wrapped: lines.slice(row + 1, end).map(codexRowLessStaleCells), footer: null, under: lines.slice(end).filter(nonBlank).map(codexRowLessStaleCells), onFooter: false }
}
/** The composer row's content and the rows it wraps onto, every space dropped. */
const draftOf = (row: ScreenLine, wrapped: ScreenLine[]): string => [composerContent(row), ...wrapped.map((l) => l.text)].join('').replace(/\s+/g, '')

/** Whether the composer `box` at `i` is Codex's start screen: 'loading', a row
 *  says so; 'shown', only its shape does (a session with no model footer looks
 *  the same, so a door takes it after a while: readCodexScreen startOver). */
function startScreen(lines: ScreenLine[], shown: ScreenLine[], i: number, box: ComposerBox): 'loading' | 'shown' | null {
  if (lines.some((l) => LOADING_RE.test(l.text))) return 'loading'
  let head = i - 1
  while (head >= 0 && head > i - 4 && !START_HEADER_RE.test(shown[head].text)) head--
  if (head < 0 || !START_HEADER_RE.test(shown[head].text)) return null
  const rows = shown.slice(head + 1, i)
  if (rows.some((l) => START_ROW_RE.test(l.text)) || box.under.some((l) => START_HINT_RE.test(l.text))) return 'loading'
  const bare = rows.length === 1 && box.wrapped.length === 0 && composerContent(shown[i]) === ''
  return bare && box.under.length === 1 && SHORTCUTS_RE.test(box.under[0].text) ? 'shown' : null
}

const nonBlank = (l: ScreenLine): boolean => l.text.trim() !== ''
const blocked = (lines: ScreenLine[]): boolean => lines.some((l) => BLOCKING_RE.some((re) => re.test(l.text))) || codexSandboxScreen(lines) !== null || codexFolderQuestion(lines) || codexDialogShown(lines)

/** #880: one of Codex's centred confirmation popups (resume a paused goal,
 *  replace a goal, stop and retry): a marked numbered choice and the one
 *  beside it, both where Codex centres a popup (app/owned_transcript.rs
 *  paint_centered_dialog: as wide as the window less four, 72 at most). A
 *  numbered list in a reply carries no mark there. */
const DIALOG_CHOICE_RE = new RegExp(`^[${GLYPHS}] (\\d{1,2})\\. \\S`)
const DIALOG_ROWS_APART = 6
/** A letter of two columns: the wide East Asian ranges. */
export function isWideLetter(code: number): boolean {
  return (code >= 0x1100 && code <= 0x115f) || (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xac00 && code <= 0xd7a3)
    || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe30 && code <= 0xfe4f) || (code >= 0xff00 && code <= 0xff60)
    || (code >= 0xffe0 && code <= 0xffe6) || (code >= 0x20000 && code <= 0x3fffd)
}
/** What stands on a row from screen column `col` on. A row's text holds one letter for each glyph, not for each column,
 *  so every place in it that can stand at that column is given: a wide letter takes two, a combining mark none, and a
 *  symbol or picture one or two, as terminals differ. */
function textAtColumn(row: string, col: number): string[] {
  let least = 0
  let most = 0
  return [...row].flatMap((ch, i, letters) => {
    const here = least <= col && col <= most ? [letters.slice(i).join('')] : []
    const none = /[\p{Mn}\p{Me}\u200b-\u200f\ufe00-\ufe0f]/u.test(ch)
    const wide = isWideLetter(ch.codePointAt(0) ?? 0)
    least += none ? 0 : wide ? 2 : 1
    most += none ? 0 : wide || /[\u2300-\u2bff\u{1f000}-\u{1faff}]/u.test(ch) ? 2 : 1
    return here
  })
}
export function codexDialogShown(lines: ScreenLine[] | null | undefined): boolean {
  return (lines ?? []).some((l, k) => {
    const cols = l.width ?? 0
    const x = (cols - Math.max(Math.min(cols - 4, 72), Math.min(cols, 8))) >> 1
    const mark = x < 2 ? null : textAtColumn(l.text, x).map((t) => DIALOG_CHOICE_RE.exec(t)).find((m) => m !== null)
    if (!mark) return false
    const n = Number(mark[1])
    const beside = new RegExp(`^ {2}(?:${n - 1}|${n + 1})\\. \\S`)
    return (lines as ScreenLine[]).slice(Math.max(0, k - DIALOG_ROWS_APART), k + DIALOG_ROWS_APART + 1).some((o) => textAtColumn(o.text, x).some((t) => beside.test(t)))
  })
}

/** CXSB (2.1.3-beta.35): Codex's three Windows sandbox screens, by the words
 *  codex-rs/tui/src/chatwidget/windows_sandbox_prompts.rs gives them
 *  (rust-v0.153.4, the same at rust-v0.172.0 and rust-v0.177.1). No runner
 *  shows these screens, so their layout is built from that source; each of
 *  the words is pinned in the real programs' own binaries by the conformance
 *  job (CODEX_SANDBOX_SCREEN_WORDS), so a rewording goes red there.
 *  `setup-running`: its setup under way, the status row "Setting up
 *  sandbox..." ("Hang tight, this may take a few minutes") over the
 *  composer's "Input disabled until setup completes.";
 *  `setup-failed`: "Couldn't set up your sandbox with Administrator
 *  permissions" with "Try setting up admin sandbox again" and "Use Codex with
 *  non-admin sandbox"; `setup-menu`: "Set up the Codex agent sandbox ..."
 *  with "Set up default sandbox (requires Administrator permissions)" and
 *  "Use non-admin sandbox (higher risk if prompt injected)". Each screen by
 *  two of its rows, each read by a part short enough to stay on one row of a
 *  narrow pane, and only in the screen's bottom rows, where Codex draws them:
 *  a reply in the transcript that quotes one line of them is not one.
 *  Nothing is ever typed into any of them (blocked). */
export type CodexSandboxScreen = 'setup-running' | 'setup-failed' | 'setup-menu'
export const CODEX_SANDBOX_SCREEN_WORDS = {
  running: ['Setting up sandbox...', 'Hang tight, this may take a few minutes', 'Input disabled until setup completes.'],
  failed: ['Couldn\'t set up your sandbox with Administrator permissions', 'Try setting up admin sandbox again', 'Use Codex with non-admin sandbox'],
  menu: ['Set up the Codex agent sandbox', 'Set up default sandbox (requires Administrator permissions)', 'Use non-admin sandbox (higher risk if prompt injected)'],
} as const
/** The rows of each screen; two of a screen's rows read it. */
const SANDBOX_SCREEN_RE: ReadonlyArray<[CodexSandboxScreen, readonly RegExp[]]> = [
  ['setup-running', [/^\W{0,6}Setting up sandbox\.\.\./i, /Hang tight, this may take a few/i, /Input disabled until setup/i]],
  ['setup-failed', [/Couldn.t set up your sandbox/i, /Try setting up admin sandbox/i, /Use Codex with non-admin/i]],
  ['setup-menu', [/Set up the Codex agent sandbox/i, /Set up default sandbox \(/i, /Use non-admin sandbox \(/i]],
]
const SANDBOX_SCREEN_ROWS_NEEDED = 2
/** How many of the screen's last non-blank rows a sandbox screen is read in:
 *  its popup, the status row, the composer and the footer. */
const SANDBOX_SCREEN_ROWS = 16

/** CXSB: Codex's words when a command cannot run in its MXC sandbox
 *  (codex-rs/sandboxing/src/manager.rs at rust-v0.162.0 to rust-v0.177.1:
 *  "failed to prepare MXC sandbox: {err}", whose err is "native MXC is
 *  unavailable on this executor" where Windows offers none). Codex runs no
 *  command of the session then, and never falls back to another sandbox.
 *  Pinned in the real programs' binaries by the conformance job. */
export const CODEX_MXC_FAILURE_WORDS = ['failed to prepare MXC sandbox', 'native MXC is unavailable'] as const
/** Review round 2: a row of Codex's own shape that carries the words: after
 *  its glyphs and indent, only Codex's own error words before them. On a
 *  session's own command (rust-v0.172.0 source, not a recording) the error
 *  reaches the command's output as "execution error: {err:?}"
 *  (core/src/tools/events.rs), its err UnsupportedOperation(<the MXC err>)
 *  (sandboxing/src/lib.rs); the shared exec path prefixes "failed to
 *  prepare process sandbox: " (exec-server/src/process_sandbox.rs). So a
 *  command's output that shows this repo's own code (a grep row, a diff row,
 *  a comment) is not read as one. Case as Codex writes it. */
const MXC_FAILURE_ROW_RE = /^\W{0,6}(?:(?:execution error|unsupported operation|failed to prepare process sandbox|error): |[A-Z][A-Za-z]{2,40}\("?)*(?:failed to prepare MXC sandbox|native MXC is unavailable)/

/** Review round 3: a command's output block as Codex's preview draws it
 *  (tui/src/tool_output.rs and exec_cell/render.rs at rust-v0.172.0): its
 *  first row after two spaces, the corner glyph (U+2514) and a space; each
 *  further row, a wrapped part of an output line or the next line, exactly
 *  four spaces in; three rows at most (Codex cuts the rest and says how
 *  many lines it left out). */
const OUTPUT_FIRST_ROW_RE = /^ {2}\u2514 /
const OUTPUT_NEXT_ROW_RE = /^ {4}\S/
const OUTPUT_PREVIEW_ROWS = 3

/** The first row of the live screen that carries Codex's MXC failure words
 *  in its own row shape (MXC_FAILURE_ROW_RE), trimmed (its own words, for
 *  the log), or null. Read anywhere on the screen: Codex prints them in the
 *  transcript, with the command. Review round 3: in a pane narrower than
 *  Codex's row, Codex wraps it at a space, inside the words, onto the next
 *  rows of the command's output block; the rows of one block are read as
 *  one row too, joined at one space, from each of its rows (the words can
 *  be on any line of the output), the fewest rows that carry them. */
export function codexMxcFailureRow(lines: ScreenLine[] | null | undefined): string | null {
  if (!lines) return null
  for (let i = 0; i < lines.length; i++) {
    let end = i + 1
    if (OUTPUT_FIRST_ROW_RE.test(lines[i].text)) {
      while (end < lines.length && end - i < OUTPUT_PREVIEW_ROWS && OUTPUT_NEXT_ROW_RE.test(lines[end].text)) end++
    }
    for (let from = i; from < end; from++) {
      let joined = lines[from].text
      for (let to = from; to < end; to++) {
        if (to > from) joined += ` ${lines[to].text.trim()}`
        if (MXC_FAILURE_ROW_RE.test(joined)) return joined.replace(/\s+/g, ' ').trim().slice(0, 300)
      }
    }
  }
  return null
}

/** Which of Codex's sandbox screens the live screen shows, or null. */
export function codexSandboxScreen(lines: ScreenLine[] | null | undefined): CodexSandboxScreen | null {
  if (!lines || lines.length === 0) return null
  const bottom = lines.filter(nonBlank).slice(-SANDBOX_SCREEN_ROWS)
  for (const [kind, res] of SANDBOX_SCREEN_RE) {
    if (res.filter((re) => bottom.some((l) => re.test(l.text))).length >= SANDBOX_SCREEN_ROWS_NEEDED) return kind
  }
  return null
}

/** The words of Codex's questions about the folder it was started in: a new
 *  folder (0.153.4, 0.155.1; 0.157.1's "Trust this folder?"), and from 0.179.0
 *  the "Folder access" screen it shows at every start in a folder its user said
 *  no to. As recorded on the real CLI. */
const FOLDER_QUESTION_RE = /^\s*Folder access\s*$|Do you trust the contents of this directory\?|Trust this folder\?/
/** The first choice of each, with the selection mark or without it. */
const FOLDER_CHOICE_RE = /^\s*(?:[\u203a\u00bb]\s*)?1\. (?:Open restricted|Yes, continue|Trust and continue)\s*$/
const FOLDER_KEYS_RE = /\benter (?:to )?continue\b/i

/** #861: whether the live screen is one of Codex's questions about its folder,
 *  which waits for a key before the conversation starts and so before any hook.
 *  All three of its words, its first choice and its key hint as the bottom rows
 *  (two, where a narrow terminal wraps it): a reply that only quotes the screen
 *  has the composer and the footer under it. */
export function codexFolderQuestion(lines: ScreenLine[] | null | undefined): boolean {
  const rows = (lines ?? []).filter(nonBlank).map((l) => l.text)
  return rows.some((t) => FOLDER_QUESTION_RE.test(t)) && rows.some((t) => FOLDER_CHOICE_RE.test(t)) && FOLDER_KEYS_RE.test(rows.slice(-2).map((t) => t.trim()).join(' '))
}

/** #861: what the live screen says of a question, for a tab's Needs you mark.
 *  A question of its folder is one no hook of Codex tells of. 'composer': the
 *  composer is on screen, so the questions of a start are behind the run, and
 *  words of a question above it are a reply's own (#871): Codex's questions
 *  take the composer's place. */
export function codexQuestionReading(lines: ScreenLine[] | null | undefined, models?: CodexFooterModels | null): { shows: 'question' | 'none' | null; unhooked?: true; composer?: true } {
  if (codexFolderQuestion(lines) || codexDialogShown(lines)) return { shows: 'question', unhooked: true }
  // A composer with no footer under it says nothing: a row like it can stand in a view of the conversation.
  if (layout(lines, models).footerless) return { shows: null }
  const { screen } = readCodexScreen(lines, models)
  if (screen === 'ready' || screen === 'busy') return { shows: 'none', composer: true }
  // Its start-up row stands directly above the composer, so the composer is on screen there too. Its start screen says
  // nothing of the composer: a question can still follow it.
  if (screen === 'unrecognised' || (screen === 'starting' && lines!.some((l) => STARTING_RE.test(l.text)))) return { shows: null, composer: true }
  if (screen !== 'blocked') return { shows: null }
  // The typing rule takes a question's words wherever they stand; whether the composer is still under them is read apart.
  // A prompt row with no footer under it is no composer to go by here either.
  const under = composerLayout(lines as ScreenLine[], models)
  return under.screen === 'no-prompt' || under.footerless ? { shows: 'question' } : { shows: 'question', composer: true }
}

/** The index of the composer row: the last row with the prompt glyph. */
function composerIndex(lines: readonly ScreenLine[]): number {
  for (let i = lines.length - 1; i >= 0; i--) if (COMPOSER_RE.test(lines[i].text)) return i
  return -1
}

/** CODEX177 (2.1.3-beta.37): a rule Codex draws around its composer, U+2500
 *  from the row's first cell. Codex 0.174.0 and later (openai/codex PR 63741;
 *  codex-rs/tui/src/bottom_pane/chat_composer.rs at rust-v0.177.1,
 *  render_with_options) draw the composer's top and bottom padding rows,
 *  which 0.172.0 draws blank on a filled background, as gray rules where the
 *  terminal does not say its background colour (the composer block's top and
 *  bottom borders, across the composer from its left edge). xterm headless
 *  answers no background query, so the F6 check's CI run (Codex 0.177.1) drew
 *  them on Linux and macOS: a rule, the composer row (and the rows Codex wraps
 *  a draft onto), a rule, then the footer. */
const COMPOSER_RULE_RE = new RegExp(`^${String.fromCharCode(0x2500)}+$`)
/** CODEX177: the rows of the live screen that are not blank, less the pair of
 *  rules Codex draws around its composer (COMPOSER_RULE_RE), so each reader
 *  reads the composer, the rows under it and the row above it as it reads
 *  Codex 0.172.0's: the top rule directly above the composer row, and the
 *  bottom rule the first row under it past the rows Codex wraps a text onto
 *  (WRAPPED_ROW_RE) and before any footer row. Only that pair is taken: one
 *  rule alone, an indented one (a draft's own line of rules, under the
 *  glyph's two cells), or a rule anywhere else stays a row of the screen, and
 *  is read as before. The composer row and the rows under it (the part of the
 *  screen Codex's renderer draws by changed cells) are read less the cells
 *  Codex never wrote (codexRowLessStaleCells); a row above them (Codex writes
 *  its history rows whole) is read as drawn. */
function shownRows(lines: ScreenLine[]): ScreenLine[] {
  const rows = lines.filter(nonBlank)
  const i = composerIndex(rows)
  const shown = i < 0 ? rows : rows.map((l, k) => (k < i ? l : codexRowLessStaleCells(l)))
  if (i < 1 || !COMPOSER_RULE_RE.test(shown[i - 1].text)) return shown
  for (let j = i + 1; j < shown.length; j++) {
    const row = shown[j].text
    if (COMPOSER_RULE_RE.test(row)) return shown.filter((_, k) => k !== i - 1 && k !== j)
    if (!WRAPPED_ROW_RE.test(row) || ANY_FOOTER_RE.test(row)) break
  }
  return shown
}

/** A composer row's content: '' only for nothing or one of Codex's dim
 *  placeholders; anything else there, dim or not, is content (round 2, FT). */
function composerContent(row: ScreenLine): string {
  // Shell mode is never an empty prompt.
  if (row.text.startsWith('!')) return row.text.trim()
  const all = row.text.replace(GLYPH_PREFIX_RE, '').trim()
  if (all === '') return ''
  const typed = row.typed.replace(GLYPH_PREFIX_RE, '').trim()
  if (typed === '' && PLACEHOLDERS.includes(all)) return ''
  return all
}

/** A composer row caught as Codex draws it in parts: the beginning of a placeholder, all dim, and not the whole of one.
 *  It is no reading of the box: never the user's text (which is never dim), and never an empty prompt. */
function halfPlaceholder(row: ScreenLine | undefined): boolean {
  const words = row?.text.replace(GLYPH_PREFIX_RE, '').trim()
  return !!words && row!.typed.replace(GLYPH_PREFIX_RE, '').trim() === '' && PLACEHOLDERS.some((p) => p !== words && p.startsWith(words))
}

/** What layout() finds. `composer`: the composer itself is on screen;
 *  `footerless`: with no footer under it. */
interface Layout { screen: CodexScreenKind; text: string; footer: ScreenLine | null; composer?: boolean; footerless?: boolean; planMode?: boolean }
/** The screen's structure: what it shows, the composer's content, and the
 *  footer row under it (composerBox; null where the queue hint stands in its
 *  place, or no footer shows). Codex's start-up row (round 4, E3) counts only
 *  in its own place, the status row directly above the composer. `title` (B2):
 *  the terminal's window title; a spinner there reads busy (codexTitleBusy). */
function layout(lines: ScreenLine[] | null | undefined, models?: CodexFooterModels | null, title?: string | null, startOver?: boolean): Layout {
  if (!lines || lines.length === 0) return { screen: 'no-prompt', text: '', footer: null }
  // CXSB: Codex's sandbox setup under way is its own kind (not ready, not
  // busy: its status row is no turn); its failure and its menu are blocked.
  if (codexSandboxScreen(lines) === 'setup-running') return { screen: 'sandbox-setup', text: '', footer: null }
  if (blocked(lines)) return { screen: 'blocked', text: '', footer: null }
  return composerLayout(lines, models, title, startOver)
}

/** layout() past the screens nothing is typed into: what the composer and the rows under it show. */
function composerLayout(lines: ScreenLine[], models?: CodexFooterModels | null, title?: string | null, startOver?: boolean): Layout {
  const shown = shownRows(lines)
  const i = composerIndex(shown)
  const first = i < 0 ? '' : composerContent(shown[i])
  if (i > 0 && STARTING_RE.test(shown[i - 1].text)) return { screen: 'starting', text: first, footer: null }
  if (i < 0) return { screen: 'no-prompt', text: '', footer: null }
  const footer = footerRe(models)
  const box = composerBox(lines, shown, i, footer)
  const start = box && !box.onFooter ? startScreen(lines, shown, i, box) : null
  if (start === 'loading' || (start === 'shown' && !startOver)) return { screen: 'starting', text: first, footer: null }
  // With no footer, a list's marked row is no composer.
  if (box && (box.onFooter || !codexListShown(lines, models))) {
    // What the composer holds: a text Codex draws on a later row too is not an empty prompt.
    const text = box.wrapped.length === 0 ? first : [first, ...box.wrapped.map((l) => l.text.trim())].join(' ').trim()
    const last = box.under[box.under.length - 1]
    return { screen: turnShown(shown, title) ? 'busy' : 'ready', text, footer: box.footer, composer: box.wrapped.length === 0, footerless: !box.onFooter, planMode: !!last && planModeIn(last, UNDER_FOOTER_RIGHT_MARGIN) }
  }
  if (queueHintShown(shown)) return { screen: 'busy', text: first, footer: null }
  if (shown.slice(i + 1).some((l) => footer.test(l.text))) return { screen: codexTitleBusy(title) ? 'busy' : 'unrecognised', text: first, footer: null }
  return { screen: 'no-prompt', text: first, footer: null }
}

/** What the live screen shows, and the composer's content when there is one.
 *  `title`
 *  (B2): the terminal's window title now; absent or null, the screen alone is
 *  read. `working` (2.1.3-beta.42): for typing while a turn runs, a busy
 *  screen also says whether its composer stands on the footer (`composer`;
 *  false for a draft Codex wraps, a popup, or a footer anywhere else).
 *  `startOver`: a start screen that says nothing of loading is taken as the
 *  prompt (a door that has waited for it). */
export function readCodexScreen(lines: ScreenLine[] | null | undefined, models?: CodexFooterModels | null, opts: { title?: string | null; working?: boolean; startOver?: boolean } = {}): { screen: CodexScreenKind; text: string; composer?: boolean } {
  const { screen, text, composer } = layout(lines, models, opts.title, opts.startOver)
  return opts.working && screen === 'busy' ? { screen, text, composer: composer === true } : { screen, text }
}

/** #880: whether the composer on screen has no footer under it, so that the
 *  screen alone may not say that Codex is asking. */
export function codexComposerWithoutFooter(lines: ScreenLine[] | null | undefined, models?: CodexFooterModels | null): boolean {
  return layout(lines, models).footerless === true
}

/** #868: one typing's reads of the screen. A half-drawn placeholder is no reading, nor, once one of them showed the
 *  composer on its footer, is a composer with none: a screen Codex has half drawn is null, so it is looked at again. A
 *  command's popup and the queue hint stand in the footer's place and are read, as is the screen while Codex asks
 *  (`asked`). A session with no footer from the start is read as it is. */
export function codexFootedReads(models?: CodexFooterModels | null): (lines: ScreenLine[] | null, asked?: boolean) => ScreenLine[] | null {
  let footed = false
  return (lines, asked) => {
    const { footerless } = layout(lines, models)
    footed ||= footerless === false
    const half = !!lines && halfPlaceholder(lines[composerIndex(lines)])
    return half || (footed && footerless && !asked && !lines!.some((l) => POPUP_ROW_RE.test(l.text)) && !queueHintShown(lines!)) ? null : lines
  }
}

/** What a reader that confirms a typed text is told of a turn: `working`
 *  (2.1.3-beta.42), the app types while one may run, so the turn's status
 *  row, its title's spinner and its queue hint are not in the way. */
export interface CodexConfirmOptions { working?: boolean }
/** A turn that is in the way of confirming: any, unless the app types into one. */
const turnInTheWay = (lines: ScreenLine[], title: string | null | undefined, opts: CodexConfirmOptions | undefined): boolean => !opts?.working && turnShown(lines, title)
/** The composer a confirming reader takes, with its glyph row: null when a
 *  question is up, a turn is in the way, or there is no composer. */
function confirming(lines: ScreenLine[] | null | undefined, models: CodexFooterModels | null | undefined, title: string | null | undefined, opts: CodexConfirmOptions | undefined): { shown: ScreenLine[]; i: number; box: ComposerBox | null } | null {
  if (!lines || lines.length === 0 || blocked(lines) || turnInTheWay(lines, title, opts) || codexListShown(lines, models)) return null
  const shown = shownRows(lines)
  const i = composerIndex(shown)
  return i < 0 ? null : { shown, i, box: composerBox(lines, shown, i, footerRe(models)) }
}

/** Whether the screen shows `command` typed at the composer with nothing in
 *  the way (round 2, G5): no blocking prompt, no turn running (by its row,
 *  or by `title`, B2), and the composer holding exactly the command (under it
 *  its popup, where Codex draws one there). */
export function codexCommandTyped(lines: ScreenLine[] | null | undefined, command: string, models?: CodexFooterModels | null, title?: string | null, opts?: CodexConfirmOptions): boolean {
  const at = confirming(lines, models, title, opts)
  if (!at || composerContent(at.shown[at.i]) !== command) return false
  return at.box ? at.box.wrapped.length === 0 : at.shown.slice(at.i + 1).every((l) => POPUP_ROW_RE.test(l.text))
}

/** A command's name as a text's first word: "/", a letter, then letters,
 *  digits, "_" or "-", ended by white space or the end of the text. Every
 *  command of Codex's own has such a name; a path with a second slash does
 *  not. */
export const CODEX_COMMAND_NAME = /^\/[A-Za-z][A-Za-z0-9_-]*(?=\s|$)/

/** Whether Codex's command list is up with a row for `name`: the name, two or more spaces and its words, on a row
 *  that `before` (the screen kept just before the text was typed) did not show, so a reply listing commands is none.
 *  The list stands over the composer with the footer still under it (0.180.0), or in the footer's place. */
export const codexCommandListed = (lines: ScreenLine[] | null, name: string, before: ScreenLine[] | null): boolean => {
  const row = new RegExp(`^(?:[${GLYPHS}] | {1,8})${escapeRe(name)} {2,}\\S`)
  return !!lines?.some((l) => row.test(l.text) && !before?.some((b) => b.text === l.text))
}

/** P3.15 round 1 (F8): whether the screen shows `text` typed at the composer,
 *  over the composer row and the rows Codex wraps it onto in a narrow pane
 *  (each indented under the text), with nothing in the way: no blocking
 *  prompt, no turn running (by its row, or by `title`, B2). The rows are read
 *  together with their spaces dropped, because a wrap may fall at a space
 *  (which the wrap takes) or inside a word. With no footer under it, a text
 *  with a blank line goes on past where the composer is read to end, so it is
 *  read row by row until it is whole; a bright row right under it then is
 *  more in the box than the text. */
export function codexTextTyped(lines: ScreenLine[] | null | undefined, text: string, models?: CodexFooterModels | null, title?: string | null, opts?: CodexConfirmOptions): boolean {
  const want = text.replace(/\s+/g, '')
  const at = want === '' ? null : confirming(lines, models, title, opts)
  if (!at || !at.box) return false
  const row = at.shown[at.i]
  if (at.box.onFooter) return draftOf(row, at.box.wrapped) === want
  // A popup under it is a command's: codexCommandTyped reads that.
  if (at.shown.slice(at.i + 1).some((l) => POPUP_ROW_RE.test(l.text))) return false
  let read = composerContent(row).replace(/\s+/g, '')
  const under = lines!.slice(composerIndex(lines!) + 1).map(codexRowLessStaleCells)
  for (const [k, next] of under.entries()) {
    if (next.text.trim() === '') continue
    // Past the whole text, a bright indented row is more in the box, unless it stands last past a blank row: the
    // session's own status row. With no footer under the composer, words the user adds past a blank line of their own
    // read the same way.
    if (read === want) return !WRAPPED_ROW_RE.test(next.text) || next.typed.trim() === '' || (under[k - 1]?.text.trim() === '' && !under.slice(k + 1).some(nonBlank))
    if (!want.startsWith(read) || !WRAPPED_ROW_RE.test(next.text)) break
    read += next.text.replace(/\s+/g, '')
  }
  return read === want
}

/** 2.1.3-beta.10 section A2 (PR #746 review): what the composer holds now,
 *  read as codexTextTyped reads it (the composer row and the rows Codex wraps
 *  it onto, together with every space dropped); '' for nothing or Codex's
 *  placeholder. Null when what it holds cannot be read: a prompt up, or no
 *  composer (composerBox), or a placeholder drawn only in part. A turn under way does not hide it, unless `opts`
 *  says otherwise with the window's `title` (#885, where a text is confirmed). */
export function codexComposerDraft(lines: ScreenLine[] | null | undefined, models?: CodexFooterModels | null, title: string | null = null, opts: CodexConfirmOptions = { working: true }): string | null {
  const at = confirming(lines, models, title, opts)
  return at?.box && !halfPlaceholder(at.shown[at.i]) ? draftOf(at.shown[at.i], at.box.wrapped) : null
}

/** #880: whether the screen shows a list of Codex's that takes keys (its
 *  model or resume picker, any numbered choices, a panel such as /status)
 *  where no composer stands on a footer: the glyph on one row among numbered
 *  rows, or a list's or a panel's key hints at the bottom. A numbered text at
 *  a composer with its footer is the user's. */
export function codexListShown(lines: ScreenLine[] | null | undefined, models?: CodexFooterModels | null): boolean {
  if (!lines || lines.length === 0) return false
  if (codexPickerShown(lines)) return true
  const shown = shownRows(lines)
  const i = composerIndex(shown)
  if (i >= 0 && composerBox(lines, shown, i, footerRe(models))?.onFooter) return false
  const bottom = lines.filter(nonBlank).slice(-1)[0]
  if (bottom && (LIST_HINT_RE.test(bottom.text) || PANEL_HINT_RE.test(bottom.text))) return true
  const row = composerIndex(lines)
  return row >= 0 && LIST_CHOICE_RE.test(lines[row].text) && [lines[row - 1], lines[row + 1]].some((l) => !!l && LIST_SIBLING_RE.test(l.text))
}
/** A list's key hint ("enter resume ... esc exit"). */
const LIST_HINT_RE = /^\s{0,6}enter \S.*\besc \S/i
/** A panel's key hints, parted by dots, the last one leaving it ("... c copy all . esc close"). */
const PANEL_HINT_RE = new RegExp(`^ {1,8}\\S.*? ${MIDDLE_DOT} esc (?:close|back|exit)\\s*$`)
/** A numbered choice with the selection mark, and one beside it without. */
const LIST_CHOICE_RE = new RegExp(`^[${GLYPHS}] \\d{1,2}\\. `)
const LIST_SIBLING_RE = /^ {2}\d{1,2}\. /

/** #868 (2.1.3-beta.42): what Codex's prompt box holds, every space dropped,
 *  for a reader that asks whether someone else typed into it: the draft as
 *  codexComposerDraft reads it, or the one row over a command's popup (which
 *  takes the footer's place). Null where the screen shows no box to read:
 *  Codex redraws in parts, and a half-drawn screen can end at a row of the
 *  conversation that carries the prompt glyph, which says nothing about what
 *  the box holds. */
export function codexPromptBoxText(lines: ScreenLine[] | null | undefined, models?: CodexFooterModels | null): string | null {
  const draft = codexComposerDraft(lines, models)
  if (draft !== null || !lines || lines.length === 0 || blocked(lines)) return draft
  // A command's popup under the composer, where Codex draws it there.
  const shown = shownRows(lines)
  const i = composerIndex(shown)
  const below = i < 0 ? [] : shown.slice(i + 1)
  return below.length > 0 && below.every((l) => POPUP_ROW_RE.test(l.text)) ? composerContent(shown[i]).replace(/\s+/g, '') : null
}

/** CODEX177 (2.1.3-beta.37, round 4): the hint row of Codex's compact
 *  selection lists, "enter select", a middle dot, "esc back" for the default keys
 *  (codex-rs/tui/src/bottom_pane/popup_consts.rs, picker_hint_line_for_keymap,
 *  at rust-v0.177.1; as recorded under the 0.172.0 model picker, "Select Model
 *  and Effort", in helper/fixtures/screens/codex172-windows-system-ready.json),
 *  at the picker's own indent. The merge into beta.37 (the round 4 recheck):
 *  a list draws its selected item's own hint when that item has a second
 *  action (ListSelectionView::active_footer_hint, list_selection_view.rs at
 *  rust-v0.177.1), and the model picker opens on the current model. Every
 *  model with one reasoning effort has one (model_popups.rs), worded by
 *  session_model_shortcut (session_model_selection.rs): "enter default",
 *  "s session", "esc back"; "enter apply" in place of "enter default" for an
 *  Ultra effort; "enter session", "esc back" where a selection is for the
 *  session only. Each with the default keys; those four rows are read. */
const PICKER_HINT_RE = new RegExp(`^ {1,4}enter (?:select|session|(?:default|apply) ${MIDDLE_DOT} s session) ${MIDDLE_DOT} esc back\\s*$`)

/** The list of conversations (`/resume`, `/fork`) ends in TWO rows of key
 *  hints (codex-rs/tui/src/resume_picker.rs, footer_hint_lines, at
 *  rust-v0.180.0), each one space in, the hints three spaces apart: "enter
 *  resume", its archive key, "esc exit" and more; under it the control key
 *  with o (the list's density) and more. A narrow window has shorter words or
 *  the keys alone, and drops the last hints; the control key reads as
 *  "ctrl+", "^" or its own sign by the system (key_hint.rs). */
const RESUME_ACCEPT_HINT_RE = /^ enter(?: (?:resume|restore|fork))?(?= {3}).*? {3}esc(?: |$)/
const RESUME_VIEW_HINT_RE = /^ (?:\u2303|\^|ctrl\+)o(?: |$)/

/** CODEX177 (round 4): whether the screen shows one of Codex's lists in place
 *  of the composer (the model pill's bare `/model` opens one, `/resume` the
 *  list of conversations): a selection list's hint row as the last row of the
 *  screen, with rows above it, or the conversation list's two as the last two.
 *  A composer on screen ends in its footer or one of its hint rows, never in
 *  these, so a reply that quotes them above a composer is none. Keys rebound by the
 *  user give another hint, and read as no picker: the answers that ask are
 *  then as slow as before, never wrong. Pickers worded as BLOCKING_RE words
 *  them (the older "Press enter to confirm or esc to go back") read as
 *  blocked screens already. */
export function codexPickerShown(lines: ScreenLine[] | null | undefined): boolean {
  if (!lines || lines.length === 0) return false
  const rows = lines.filter(nonBlank)
  if (rows.length < 2) return false
  const last = rows[rows.length - 1].text
  return PICKER_HINT_RE.test(last) || (RESUME_VIEW_HINT_RE.test(last) && RESUME_ACCEPT_HINT_RE.test(rows[rows.length - 2].text))
}

/** A message's first row: the prompt glyph once it is sent, or the arrow of
 *  Codex's lists of messages waiting to go into a turn or after it. */
const MESSAGE_ROW_RE = new RegExp(`^(?:[${GLYPHS}] |\\s+\\u21b3 )(?=\\S)`)
/** The hint under the list of queued messages: never more of a message. */
const QUEUE_EDIT_RE = /edit last queued message\s*$/
const messageGoesOn = (row: string): boolean => WRAPPED_ROW_RE.test(row) && !MESSAGE_ROW_RE.test(row) && !QUEUE_EDIT_RE.test(row)

/** 2.1.3-beta.43: how many messages above the composer, sent or waiting, are
 *  the whole of `text`: each its first row and the rows it wraps onto, together
 *  with every space dropped. One more row of it straight under is another text. */
export function codexSentCount(lines: ScreenLine[] | null | undefined, text: string): number {
  const want = text.replace(/\s+/g, '')
  if (!lines || want === '') return 0
  const end = composerIndex(lines)
  let count = 0
  for (let i = 0; i < end; i++) {
    const mark = MESSAGE_ROW_RE.exec(lines[i].text)
    if (!mark) continue
    let read = lines[i].text.slice(mark[0].length).replace(/\s+/g, '')
    let j = i + 1
    for (; read !== want && want.startsWith(read) && j < end; j++) {
      if (lines[j].text.trim() === '') continue
      if (!messageGoesOn(lines[j].text)) break
      read += lines[j].text.replace(/\s+/g, '')
    }
    if (read === want && !(j < end && messageGoesOn(lines[j].text))) count++
  }
  return count
}

/** WP2 PR 4, P4.1 (PB9): how many rows the composer takes on screen now, the
 *  row with the prompt glyph and those Codex wraps a text onto, or null when
 *  there is no composer (composerBox). Codex's composer is at most the pane's
 *  rows minus 4 high, and a taller text scrolls inside it (its first rows
 *  hidden), so a composer this tall holds a text that cannot be confirmed on
 *  screen. */
export function codexComposerRows(lines: ScreenLine[] | null | undefined, models?: CodexFooterModels | null): number | null {
  if (!lines || lines.length === 0) return null
  const shown = shownRows(lines)
  const i = composerIndex(shown)
  const box = i < 0 ? null : composerBox(lines, shown, i, footerRe(models))
  return box ? 1 + box.wrapped.length : null
}

/** CXF38 (2.1.3-beta.38): what Codex's own footer names. `model`: the model
 *  as Codex shows it (its display name, or the id it was given), null when
 *  the name is not one a pattern takes (over 64 characters, or out of the
 *  model charset: codexFooterName); `level`: its reasoning level, null for
 *  "default" (the model's own applies); `planMode`: whether Codex's footer
 *  shows its Plan mode, read only from the footer row under the composer (the
 *  screen's own structure, the session's models when given) and the row under
 *  it, and only from what stands at their right (rowParts), so neither a
 *  folder named "Plan mode" nor a footer-shaped line elsewhere reads as it
 *  (rounds 2 and 3; PM1, T19). */
export interface CodexFooterReading {
  readonly model: string | null
  readonly level: string | null
  readonly planMode: boolean
  /** #881: the level the footer showed before it showed Persistent, this run. */
  readonly before?: string
}

/** CXF38: the footer reading, from the one footer row the typing gate reads
 *  (layout: the row under the composer, Codex's shape and place, nothing
 *  blocking). 2.1.3-beta.42 (#845): a footer Codex wrapped onto more rows
 *  gives its first one, so the model, the level and Plan mode (that row, or
 *  the row under the footer) are read there too. Display only: nothing is
 *  typed by it. null when no footer shows there. */
export function codexFooterReading(lines: ScreenLine[] | null | undefined, models?: CodexFooterModels | null): CodexFooterReading | null {
  const { screen, footer, planMode } = layout(lines, models)
  if ((screen !== 'ready' && screen !== 'busy') || footer === null) return null
  const groups = footerRe(models).exec(footer.text)?.groups
  if (!groups) return null
  return {
    model: codexFooterName(groups.model) ? groups.model : null,
    level: groups.level === 'default' ? null : groups.level,
    planMode: planMode === true || planModeIn(footer, FOOTER_RIGHT_MARGIN),
  }
}

/**
 * WP2 PR 4, P4.3 (section 10 question 6, default A): the text Codex's prompt
 * keeps, and how many characters it would have dropped. Codex's composer
 * drops every character outside the Basic Multilingual Plane (emoji, some
 * rare CJK, mathematical letters) on both supported versions, written plainly
 * or as a bracketed paste (PB3, PB4); everything else arrives. So before a
 * question is typed into it they are removed here, and counted, so the app
 * can say so; a lone surrogate (not a character at all) goes too. Argv keeps
 * them (PB4), so the launch argument is never passed through this.
 */
export function codexPromptKeeps(text: string): { text: string; removed: number } {
  let kept = ''
  let removed = 0
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1)
      if (d >= 0xdc00 && d <= 0xdfff) { removed++; i++; continue }
    }
    if (c >= 0xd800 && c <= 0xdfff) { removed++; continue }
    kept += text[i]
  }
  return { text: kept, removed }
}

/** 2.1.3-beta.38 (lane PICKM38; ADR-053): Codex's first version whose /model
 *  takes a model and a reasoning level on its line ("/model <slug>
 *  --reasoning=<level>", and "/model --reasoning=<level>" for the level
 *  alone), applied at once. Before it, and where the version is not known,
 *  the strip's Model and Effort open Codex's own /model picker instead. */
export const CODEX_MODEL_LINE_MIN_VERSION = '0.164.0'

/** From this version a conversation resumed by a start that names no rights
 *  keeps its approval setting, its reviewer and full access (Codex's
 *  tui/src/resume_permissions.rs); its sandbox otherwise comes from
 *  config.toml again. */
export const CODEX_KEEPS_RIGHTS_ON_RESUME_VERSION = '0.160.0'

/** A reasoning level the strip writes on a /model line: lower case, a letter
 *  first, at most 32 characters, no space, no "=" and no quote, so it can
 *  never end the flag or start another. */
export const CODEX_REASONING_LEVEL_RE = /^[a-z][a-z0-9_-]{0,31}$/

/**
 * The /model line a pick in the strip's Model or Effort menu types into a
 * live Codex 0.164.0 or later (CODEX_MODEL_LINE_MIN_VERSION), or null when
 * the pick builds no line. The text goes into a live terminal with no schema
 * in front of it, so every part is held twice: to its charset, and to what
 * the menu drew.
 *  - A model pick (`slug` set): the slug must pass isCodexModelId and be one
 *    of `offered.slugs` (the rows drawn), else null. The record's level
 *    (`level`) rides along as --reasoning=<level> only when it passes
 *    CODEX_REASONING_LEVEL_RE and the picked model runs it (`offered.levels`,
 *    that model's); otherwise the line is the model alone.
 *  - A level pick (`slug` null): the level must pass the rule and be one of
 *    the running model's levels (`offered.levels`), else null.
 * Only the "=" form is written: "--reasoning <level>" would let a level be
 * read as a word of its own.
 */
export function codexModelLine(slug: string | null, level: string | null, offered: { slugs: readonly string[]; levels: readonly string[] }): string | null {
  const levelOk = typeof level === 'string' && CODEX_REASONING_LEVEL_RE.test(level) && offered.levels.includes(level)
  if (slug === null) return levelOk ? `/model --reasoning=${level}` : null
  if (!isCodexModelId(slug) || !offered.slugs.includes(slug)) return null
  return levelOk ? `/model ${slug} --reasoning=${level}` : `/model ${slug}`
}

// ── background terminals (#857) ─────────────────────────────────────────────
// The commands Codex keeps running in the background. Codex says their number
// on a line of its own (codex-rs tui/src/bottom_pane/unified_exec_footer.rs,
// the same at rust-v0.153.4, 0.155.1, 0.177.1 and 0.179.0),
// "N background terminal(s) running . /ps to view . /stop to close", wholly dim:
// while nothing runs, a row above the composer, two cells in and cut at the
// pane's width; while a turn runs, in the status row after its elapsed time,
// where a running hook's message may follow it. A row counts only when what it
// says from the number on is that summary, or its start as Codex cuts it, and
// none of that, the number included, is in normal weight.

const BACKGROUND_WORDS = 'background terminal'
const BULLET = String.fromCharCode(0x2022)
const ELLIPSIS = String.fromCharCode(0x2026)
/** The line of its own: two cells in, then what it says from the number on. */
const BACKGROUND_IDLE_RE = new RegExp(`^  (([1-9]\\d{0,3}) ${BACKGROUND_WORDS}.*)$`)
/** The status row: its header from the first cell, the elapsed time Codex
 *  writes (with the interrupt key where it has one), then the summary. The
 *  first such time is Codex's: what follows the summary gives no number. */
const BACKGROUND_STATUS_RE = new RegExp(`^\\S.*?\\((?:\\d{1,4}h \\d\\dm \\d\\ds|\\d{1,4}m \\d\\ds|\\d{1,2}s)(?: ${BULLET} [^()]{1,40} to interrupt)?\\) ${MIDDLE_DOT} (([1-9]\\d{0,3}) ${BACKGROUND_WORDS}.*)$`)
/** The rows Codex may draw between that line and its composer: the previews of
 *  what waits to be sent and their wrapped rows, approvals and questions
 *  waiting, the status row's details and tip, attached images, and the model
 *  offer of a resumed conversation (from the first cell, its star and its
 *  separator; rust-v0.179.0 tui/src/app/model_welcome.rs). Any other row is
 *  the conversation, and the search stops there. */
const BACKGROUND_BETWEEN_RE = new RegExp(`^(?:${BULLET} (?:Messages to be submitted|Queued follow-up inputs)| {2}(?:${String.fromCharCode(0x21b3)} |${String.fromCharCode(0x2514)} |! |\\? |\\[Image #\\d)| {4}| {2}(?:.*\\s)?immediately\\)$|${String.fromCharCode(0x2736)} .{1,80} ${MIDDLE_DOT} )`)
/** How far above the composer the line is looked for. */
const BACKGROUND_ROWS_ABOVE = 24

/** The number one row says, or 0. */
function backgroundRowCount(row: ScreenLine): number {
  const status = BACKGROUND_STATUS_RE.exec(row.text)
  const found = status ?? BACKGROUND_IDLE_RE.exec(row.text)
  if (!found) return 0
  const said = found[1]
  // Somebody's words (not dim) say none: `typed` holds the cells that are not
  // dim at the places `text` has them.
  if (row.typed.slice(row.text.length - said.length).trim() !== '') return 0
  const n = Number(found[2])
  const summary = `${n} ${BACKGROUND_WORDS}${n === 1 ? '' : 's'} running ${MIDDLE_DOT} /ps to view ${MIDDLE_DOT} /stop to close`
  if (said === summary) return n
  // The status row: a hook's message after the whole summary, or the summary's
  // start where Codex cut the row, with an ellipsis.
  if (status) return said.startsWith(`${summary} ${MIDDLE_DOT} `) || (said.endsWith(ELLIPSIS) && summary.startsWith(said.slice(0, -1))) ? n : 0
  // The line of its own: the summary's start, cut at the pane's edge.
  if (!summary.startsWith(said)) return 0
  return row.width !== undefined && row.text.length < row.width - 1 ? 0 : n
}

/** 2.1.3-beta.44: what Codex's screen says it keeps running: its background
 *  terminals, the app's shells, and nothing of agents or watchers. null where it
 *  cannot say: with no composer on it (a question or a list covers it) a count
 *  the app holds stands, and so do its shells where their line is cut too short
 *  to read. */
export function codexRunningOnScreen(lines: readonly ScreenLine[] | null | undefined): ScreenRunning | null {
  const screen = lines ? readCodexScreen([...lines]).screen : null
  if (screen !== 'ready' && screen !== 'busy' && screen !== 'starting') return null
  const n = backgroundLine(lines)
  return { agents: null, shells: n, watchers: null, total: n ?? 0 }
}

/** #857: how many commands Codex keeps running in the background, as its own
 *  line above its composer says it; 0 when it says none, when the composer is
 *  not on the screen, or when a narrow pane leaves no number to trust. */
export function codexBackgroundTerminals(lines: readonly ScreenLine[] | null | undefined): number {
  return backgroundLine(lines) ?? 0
}

/** The status row's header up to the elapsed time, where the row is cut. */
const BACKGROUND_STATUS_HEAD_RE = /^\S.*?\((?:\d{1,4}h \d\dm \d\ds|\d{1,4}m \d\ds|\d{1,2}s)/

/** The separator between the status row's header and what says the number. */
const BACKGROUND_AFTER_HEAD_RE = new RegExp(`^ ?${MIDDLE_DOT}? ?`)

/** Whether a row is the line that names the terminals, cut before its words are
 *  whole: a line of its own at the pane's edge, dim, or the status row cut with
 *  an ellipsis before or inside what says the number. */
function backgroundRowCut(row: ScreenLine): boolean {
  const own = /^ {2}(([1-9]\d{0,3}) .*)$/.exec(row.text)
  if (own) {
    return row.width !== undefined && row.text.length >= row.width - 1
      && `${own[2]} ${BACKGROUND_WORDS}`.startsWith(own[1]) && row.typed.slice(row.text.length - own[1].length).trim() === ''
  }
  const head = BACKGROUND_STATUS_HEAD_RE.exec(row.text)
  if (!head || !row.text.endsWith(ELLIPSIS)) return false
  const close = row.text.indexOf(')', head[0].length)
  if (close < 0) return true
  const rest = row.text.slice(close + 1, -1).replace(BACKGROUND_AFTER_HEAD_RE, '')
  const n = /^[1-9]\d{0,3}/.exec(rest)?.[0]
  return rest === '' || (n !== undefined && `${n} ${BACKGROUND_WORDS}`.startsWith(rest))
}

/** What the line above the composer says: its number, 0 where there is none,
 *  null where it is there but cut too short to read. */
function backgroundLine(lines: readonly ScreenLine[] | null | undefined): number | null {
  if (!lines) return 0
  const rows = shownRows([...lines])
  const composer = composerIndex(rows)
  for (let k = composer - 1; k >= 0 && k >= composer - BACKGROUND_ROWS_ABOVE; k--) {
    const row = codexRowLessStaleCells(rows[k])
    const n = backgroundRowCount(row)
    if (n > 0) return n
    if (backgroundRowCut(row)) return null
    if (!BACKGROUND_BETWEEN_RE.test(row.text)) break
  }
  return 0
}
