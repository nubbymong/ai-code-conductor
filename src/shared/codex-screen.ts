/**
 * Reading Codex's TUI from its screen (P3.8 rounds 1 to 4; moved here in P3.10
 * so the main process can read it too). Pure: the rows of a terminal's live
 * screen in, what they show out. Main's typing into Codex
 * (src/main/providers/codex/composer-submit.ts), the Watchdog's send gate for a
 * Codex session (src/main/watchdog/codex-patterns.ts) and the window's footer
 * reading (src/renderer/lib/codexComposer.ts) all read the screen with these,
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
 *  'unrecognised' is a composer with a footer under it that is not the last
 *  row (a narrow window wraps it in a way not recorded, or a row is drawn
 *  under it), Codex's one row under the footer aside (HINT_ROWS, and C7's
 *  warning row), and the footer's second row where Codex wraps it as
 *  recorded (footerWrapped). */
export type CodexScreenKind = 'ready' | 'busy' | 'blocked' | 'no-prompt' | 'unrecognised' | 'starting' | 'sandbox-setup'

/** Codex's prompt glyphs: the composer's, and the one it draws at ultra. */
const GLYPHS = String.fromCharCode(0x203a) + String.fromCharCode(0xbb)
const MIDDLE_DOT = String.fromCharCode(0xb7)
/** The composer row: a prompt glyph, then a space or nothing. */
const COMPOSER_RE = new RegExp(`^[${GLYPHS}](?: |$)`)
const GLYPH_PREFIX_RE = new RegExp(`^[${GLYPHS}] ?`)
/** The efforts the footer names: Codex's levels, and "default" when the
 *  model's own applies (VM: gpt-5.2 and gpt-5.3-codex launched with none).
 *  CXF38: and "persistent", a level of Codex 0.177.4's (GPT-6.3-Astra lists
 *  it; codex-rs/protocol/src/openai_models.rs ReasoningEffort::Persistent at
 *  rust-v0.177.4, drawn as its as_str by chatwidget/status_controls.rs). */
const FOOTER_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent', 'default']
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
  const head = `^ {0,8}(?<model>${model}) (?<level>${FOOTER_EFFORTS.join('|')})(?: (?:${FOOTER_TIERS.join('|')}))? ${MIDDLE_DOT}`
  const footer = new RegExp(`${head} \\S`)
  FOOTER_NO_FOLDER.set(footer, new RegExp(`${head}$`))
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
/** #582 review round 4: beside each footerRe, the footer's first row where
 *  Codex's wrap moved the whole folder onto row two: the same model and
 *  effort, the dot, and nothing after it (footerWrapped). Never a footer on
 *  its own: only with that row two under it, or as a footer row the screen
 *  does not read (layout's unrecognised). */
const FOOTER_NO_FOLDER = new WeakMap<RegExp, RegExp>()
const footerNoFolderRe = (footer: RegExp): RegExp | null => FOOTER_NO_FOLDER.get(footer) ?? null
/** The footer of any model: what the footer's second row is never
 *  (footerWrapped). */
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
  /^\s*(?:tab to add notes \| )?enter to submit answer(?: \| esc to interrupt)?\s*$/i,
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
 *  other title, before it is no turn. On Windows a turn's end can print the title at rest and then one
 *  more frame and nothing after it (the stream above), and 15 s of that held back a picture or a Snap,
 *  whose wait for a free prompt is 5 s, at a composer that was ready. At a turn's start the next frame
 *  comes within some hundred milliseconds, and Codex draws its "esc to interrupt" row too, which stays a
 *  busy sign whatever the title says. */
export const CODEX_TITLE_LONE_MS = 2_000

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
 *  it also counts the spinner titles the output set since the last title at rest, so that one frame
 *  alone after a title at rest is held for CODEX_TITLE_LONE_MS only. */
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
  /** Whether the last title the output set is one spinner frame after a title at rest, with no change unseen since. */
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
   *  keep, or a change the output did not show since). */
  let spins: number | undefined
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
            else if (!codexTitleBusy(lastSet)) spins = 0
            else if (spins !== undefined) spins++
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
  return !!lines && lines.some((l) => (BUSY_RE.test(l.text) && !STARTING_RE.test(l.text)) || QUEUE_FOOTER_RE.test(l.text))
}
/** The screen shows a turn running: its status row, or the title (above). */
const turnShown = (lines: ScreenLine[], title?: string | null): boolean => codexTitleBusy(title) || lines.some((l) => BUSY_RE.test(l.text))
/** Codex still starting (round 3, V1): 0.153.4 boots its MCP servers after
 *  drawing its prompt, under a status row that reads like a turn ("Booting
 *  MCP server: conductor (0s . esc to interrupt)"); the binaries also say
 *  "Starting MCP servers". Not busy, and not the user's doing. */
const STARTING_RE = /\b(?:Booting MCP server|Starting MCP servers?)\b/i
/** The composer's placeholders (the binaries' strings), drawn dim. */
const PLACEHOLDERS = ['Ask Codex to do anything', 'Ask a follow-up question']
/** A row of the slash-command popup under a typed command. */
const POPUP_ROW_RE = /^ {1,8}\/[a-z][\w-]*(?: |$)/
/** A key as Codex writes it before a hint's words (key_hint.rs): "esc",
 *  "ctrl+c", "^c", 0.153.4's "ctrl + c", or a chord of two. */
const KEY_WORDS = String.raw`(?:\S+ \+ )*\S+(?: (?:\S+ \+ )*\S+)?`
/** 2.1.3-beta.42 (#845): the words that begin a row of Codex's own under its
 *  footer, so such a row is never more of a wrapped footer's title. From
 *  Codex's source at rust-v0.153.4, rust-v0.155.1 and rust-v0.179.0: the side
 *  conversation (app/side.rs, footer.rs side_conversation_context_line), a
 *  paste on its way (chat_composer/passive_hints.rs), and, each after a key,
 *  "to interrupt", "to queue", the quit and edit reminders, "for agents" and
 *  "for shortcuts" (passive_hints.rs, footer.rs), and the history search
 *  (footer.rs). A title that itself begins a row with such words refuses the
 *  screen too: the safe side. Where the words are ordinary English ("for ...",
 *  "to queue", "react to latest", "to stop & leave") they count only where
 *  Codex's row goes on as it can: to its end or to a middle dot; "to switch"
 *  and "to cycle" only before a dot, as Codex's row always goes on so. "to
 *  close" and "to archive" are not listed: Codex's row ends with them, and so
 *  can a title's ("fails to close"). footer.rs draws its quit and edit
 *  reminders whatever the width, so a narrow pane cuts them: read cut too.
 *  Only the rows of these files are listed: another row of Codex's under a
 *  title that ends whole near the edge can still read as title. */
const CODEX_ROW_START_RE = new RegExp(
  String.raw`^(?:Side (?:\d+/\d+ )?from (?:main|parent)(?![\w-])|Paste pending\.|reverse-i-search:` +
  String.raw`|${KEY_WORDS} (?:to interrupt|again to quit)(?![\w-])` +
  String.raw`|${KEY_WORDS} (?:for (?:side|Dot|agents|shortcuts)|react to latest|to queue(?: message)?|to stop & leave)(?= ${MIDDLE_DOT}|$)` +
  String.raw`|${KEY_WORDS} to (?:switch|cycle)(?= ${MIDDLE_DOT})` +
  String.raw`|${KEY_WORDS} (?:again to(?: q[a-z]{0,2})?|to edit(?: p(?:re?|rev[a-z]*)?(?: m[a-z]*)?)?)$)`,
)
/** 2.1.3-beta.10 C5: the hint Codex draws on the row
 *  under its footer while the composer is empty, at the footer's indent
 *  (Codex's TUI at rust-v0.157.1, bottom_pane/footer.rs, left_side_line). It
 *  is there when the footer has a row of its own, as 0.157.1's fullscreen
 *  transcript gives it by default (tui.fullscreen_transcript; off by default
 *  in 0.156.1). Only this exact row counts. */
const SHORTCUTS_HINT = '? for shortcuts'
/** 2.1.3-beta.12 C3: the other rows probe P19's second
 *  run recorded there, each as recorded (helper/fixtures/screens/, Codex
 *  0.157.1 and 0.170.0): 0.170.0's own ready row (laid out by
 *  chat_composer/passive_hints.rs at the rust-v0.170.0 tag; agents_navigation.rs
 *  says when the agents label shows), the shortcuts key rebound to F6 in both
 *  versions, and the queue hint. The warning count at the right of the row
 *  is read since 2.1.3-beta.17 C7 (WARNING_COUNT_RE, below). */
const AGENTS = `${String.fromCharCode(0x2190)} for agents ${MIDDLE_DOT} `
/** One row Codex draws under the footer, at the footer's indent. `busy`:
 *  Codex draws it only while a turn runs (its queue hint, under a draft typed
 *  then; 0.179.0's hint about agents while a reply streams, as the
 *  conformance job recorded it). */
interface HintRow { text: string; busy?: true }
const HINT_ROWS: readonly HintRow[] = [
  { text: SHORTCUTS_HINT },
  { text: 'f6 for shortcuts' },
  { text: `${String.fromCharCode(0x2190)} for agents` },
  { text: `${AGENTS}${SHORTCUTS_HINT}` },
  { text: `${AGENTS}f6 for shortcuts` },
  { text: 'tab to queue message', busy: true },
  { text: `${AGENTS}esc to interrupt`, busy: true },
  { text: `tab to queue message ${MIDDLE_DOT} esc to interrupt`, busy: true },
]
/** 2.1.3-beta.42, as the conformance job recorded it (Codex 0.153.4 and
 *  0.155.1): with a draft typed while a turn runs, the queue hint stands IN
 *  PLACE of the footer, the context left at the right of the row; in Plan mode
 *  the mode's name stands after the hint. The readers take it for the footer
 *  of that composer. */
const QUEUE_FOOTER_RE = new RegExp(`^ {1,8}tab to queue message(?: ${MIDDLE_DOT} Plan mode)? {2,}(?:100|[1-9]?\\d)% context left$`)
/** `text` is the row the composer stands on: the footer, or (in a turn) the
 *  queue hint where Codex draws it in the footer's place. */
const standsOn = (text: string, footer: RegExp, inTurn = true): boolean => footer.test(text) || (inTurn && QUEUE_FOOTER_RE.test(text))
/** 2.1.3-beta.17 C7: the warning count Codex draws at
 *  the right of the row under its footer, "<warning sign> N warning(s) .
 *  f2 to view", ending one cell from the row's right edge (both versions; a
 *  tool server that cannot start, --strict-config, or on Windows with
 *  0.161.0+ the app run as administrator; Codex's snapshot test
 *  warning_notice_styles, chat_composer/warning_notice_tests.rs at
 *  rust-v0.157.1 and rust-v0.170.0). Probe P19 recorded it twice:
 *  - at an empty composer, at the right of the hint row ("? for shortcuts"
 *    on 0.157.1, the agents form on 0.170.0), at rest and while a reply
 *    streams (P19's second run, helper/fixtures/screens/);
 *  - ALONE under the footer once a text is typed at an idle composer: a
 *    draft, a draft Codex wraps onto two rows, its paste placeholder, a
 *    draft typed after a reply (C7's recording hold, Codex 0.157.1 on both
 *    Windows ConPTYs, 3 runs each: codex-windows-*-warning-draft.json).
 *  A count of 1 says "warning", more say "warnings" (2 recorded after the
 *  first reply). Taken without a recording of the pair, each part being
 *  recorded: the count beside "f6 for shortcuts" (both forms), a count
 *  above 2, and Codex 0.170.0's count alone under a draft (its snapshot test
 *  says the same row). Not recorded, so still read as no row of Codex's: the
 *  count with any other key than f2, or alone under an empty composer.
 *  2.1.3-beta.42: beside a hint a turn draws, the row reads busy (the
 *  conformance job's recording, Codex 0.179.0 on Windows, a reply
 *  streaming).
 *  2.1.3-beta.42 (#845), from the layout in 0.179.0's chat_composer/
 *  passive_hints.rs and warning_notice.rs: where the row does not fit, the
 *  shortcuts hint goes first and the agents label stands by itself (under 58
 *  columns for one warning), and under 40 columns the count is "<warning
 *  sign> N . f2", with no word. The conformance job recorded both at 40 and
 *  50 columns (run 51115403201). */
const WARNING_COUNT_RE = new RegExp(`(?<=^| )${String.fromCharCode(0x26a0)} ([1-9]\\d{0,3})(?: (warnings?) ${MIDDLE_DOT} f2 to view| ${MIDDLE_DOT} f2)$`)
/** Plan mode's name as Codex draws it at the right of a row under its
 *  composer: bare, or with the key that leaves it, written out or as the shift
 *  glyph (the conformance job's recordings on Linux, Windows and macOS). */
const PLAN_MODE_END_RE = new RegExp(`(?<=^| )Plan mode(?: \\((?:shift\\+tab|${String.fromCharCode(0x21e7)}tab) to cycle\\))?$`)
/** What stands at the right of a row under the composer, read by its parts in
 *  this one place: Plan mode's name, the warning count, or both with the
 *  middle dot between. `left` is the rest of the row (a hint, the footer's
 *  words, or nothing) and `gap` the blank cells after it. */
interface RowParts { left: string; gap: number; mode: boolean; count: boolean }
function rowParts(row: string): RowParts {
  let rest = row.trimEnd()
  const warning = WARNING_COUNT_RE.exec(rest)
  // The short form names no word to agree with the number.
  const count = warning !== null && (warning[2] === undefined || (warning[1] === '1') === (warning[2] === 'warning'))
  if (count) rest = rest.slice(0, warning.index)
  const dot = ` ${MIDDLE_DOT} `
  // Beside the count the name stands only with the dot between.
  const before = !count ? rest : rest.endsWith(dot) ? rest.slice(0, -dot.length) : null
  const named = before === null ? null : PLAN_MODE_END_RE.exec(before)
  if (before !== null && named) rest = before.slice(0, named.index)
  const left = rest.replace(/ +$/, '')
  return { left, gap: rest.length - left.length, mode: named !== null, count }
}
/** Codex draws what stands at the right of a row a fixed number of cells from
 *  the edge: two on the footer, one on the row under it (the raw bytes). Held
 *  to it where the reader knows the row's width. */
const FOOTER_RIGHT_MARGIN = 2
const UNDER_FOOTER_RIGHT_MARGIN = 1
const atRightEdge = (row: ScreenLine, margin: number): boolean => row.width === undefined || row.end === undefined || row.end === row.width - margin
/** What one row under the footer is: one of HINT_ROWS (`busy` its own), with
 *  or without what stands at its right (rowParts); `countAlone`: the right
 *  part with nothing at its left (C7's warning count, or Plan mode's name once
 *  a text is typed); `planMode`: the row names Plan mode. */
interface UnderFooterRow { busy: boolean; countAlone: boolean; planMode: boolean }
/** Which row Codex draws under the footer `row` is, at the indent of the
 *  footer row above it: one of HINT_ROWS as it is, or one with the warning
 *  count, Plan mode's name or both at its right, or that right part alone. */
function underFooterRowOf(row: ScreenLine, footerRow: ScreenLine): UnderFooterRow | null {
  const indent = /^ */.exec(footerRow.text)?.[0] ?? ''
  if (!row.text.startsWith(indent)) return null
  const body = row.text.slice(indent.length)
  const { left, gap, mode, count } = rowParts(body)
  if (!mode && !count) {
    const hint = HINT_ROWS.find((h) => body === h.text)
    return hint ? { busy: hint.busy === true, countAlone: false, planMode: false } : null
  }
  if (!atRightEdge(row, UNDER_FOOTER_RIGHT_MARGIN)) return null
  if (left.trim() === '') return { busy: false, countAlone: true, planMode: mode }
  // The count stands a cell or more after a hint, the mode's name three or more.
  if (gap < (mode ? 3 : 1)) return null
  const hint = HINT_ROWS.find((h) => left === h.text)
  return hint ? { busy: hint.busy === true, countAlone: false, planMode: mode } : null
}
/** #436: the footer's title after its folder, a second " . " and a word. */
const TITLE_AFTER_FOLDER_RE = new RegExp(` ${MIDDLE_DOT} \\S`)
/** The same on a further row of the footer, where the dot may start the row. */
const TITLE_ON_ROW_RE = new RegExp(`(?:^| )${MIDDLE_DOT} \\S`)
/** 2.1.3-beta.19 section 4: Codex 0.170.0 and 0.172.0
 *  add the thread's title to the footer once a prompt is sent ("<model>
 *  <effort> . <folder> . <title>"), and where that does not fit across the
 *  pane Codex wraps it at a word onto more rows, each at the footer's indent
 *  (Codex's TUI at the rust-v0.170.0 and rust-v0.172.0 tags:
 *  bottom_pane/status_line.rs, wrap_rows, wraps the footer to the width of its
 *  area less the two cells footer.rs's inset_footer_hint_area takes at the
 *  left). Probe P19 recorded it after its short prompt, on two rows: Codex
 *  0.170.0 on macOS and both Windows ConPTYs (codex170-*-after-reply,
 *  -mid-reply and -queue-hint) and Codex 0.172.0 on both ConPTYs
 *  (codex172-*-wrapped-after-reply), in helper/fixtures/screens/. Only that
 *  shape is read, matched whole as the hint rows are: `first` is the footer
 *  with the title begun after its folder (a second " . " and a word), cut at
 *  the pane's edge (row two's first word, with the space the wrap took, would
 *  have passed the row's last cell: Codex's own rule, which every recording
 *  meets; the word is counted in code points, not cells, so a first word of
 *  wide characters counts short and that wrap can stay refused), and
 *  `second` is the rest of the title at the footer's own indent,
 *  and none of Codex's other rows (a footer of any model, a hint row, the
 *  warning row, a popup row). Neither row holds two spaces in a row past the
 *  indent (a row laid out in parts, not a title wrapped at a word).
 *  2.1.3-beta.35: the same wrap rule (wrapping.rs,
 *  adaptive_wrap_line_to_width, at rust-v0.172.0: textwrap's Unicode line
 *  breaks, first fit) also breaks a word where no space is: after a "/"
 *  that no digit follows, and at a hyphen between letters or digits. So a
 *  folder too long for the row wraps inside itself, as the F6 check's CI run
 *  on macOS recorded at Codex's empty composer (run 48808193108: the folder
 *  cut after "ccc-f6-Jo05L0/", "work" on row two, Codex 0.172.0). That shape
 *  is read too: `first` is the footer with no title begun, its folder cut
 *  at one of those two breaks, at the pane's edge (row two's first part, up
 *  to its own first break or space, would have passed the row's last cell,
 *  with no space between: Codex's own rule), and `second` the rest of the
 *  folder (and the title after it, once there is one) under the same rules
 *  as the title's row two.
 *  Review round 4 (#582): on Windows Codex shows a folder under the user
 *  folder as "~\..." and its wrap takes no break at a backslash between
 *  letters and digits (UAX #14 keeps a "\" with the letters and digits
 *  beside it: LB24, LB25), so such a folder with no hyphen or space is one
 *  part; where it does not fit after the dot, first fit moves it whole onto
 *  row two. That shape is read too: `first` is the footer with the dot and
 *  nothing after it (footerNoFolderRe), at the pane's edge (row two's first
 *  part, to its own first break or space, with the space the wrap took,
 *  would have passed the row's last cell), and `second` the folder (and the
 *  title after it, once there is one) under the same rules as the title's
 *  row two. Built by the model of Codex's rule, not recorded.
 *  Review round 5 (#582): any other folder is shown in full ("F:\Projects\...",
 *  "D:\src\...", "\\server\share\..."), and there UAX #14 does allow a
 *  break: between "F:" and "\" (an IS, then a PR: no rule keeps them
 *  together, LB31), and between two backslashes. So first fit puts "F:" on
 *  row one and the rest, with no hyphen or space, on row two. That is read
 *  too, as every cut at a break with no space is (folderCutPart), by the
 *  break table below, which is unicode-linebreak 0.1.5's own for the ASCII
 *  characters of a folder. Built by the model of Codex's rule, not recorded.
 *  2.1.3-beta.42: the wrap between the folder and the title's dot is read
 *  too, as the codex-conformance job recorded it (Codex 0.179.0 on macOS):
 *  the folder fills row one and the dot starts row two, so `first` is the
 *  footer with no title begun, at the pane's edge (the dot, with the space
 *  the wrap took, would have passed the row's last cell).
 *  2.1.3-beta.42 (#845): and onto three rows or more, as the job recorded it
 *  on 0.179.0 in a pane of 50 and of 40 columns: `rows` are the footer's
 *  rows, its first as above and each further one what the rules above put
 *  under the row before it (footerRowFollows), at the footer's indent; once
 *  the title has begun, the rule for the rows after it is the title's.
 *  Not recorded, so still refused: a part longer than a row, which Codex cuts
 *  at the row's edge, a wrap at a space inside the folder (it reads the same
 *  as a cut Codex never makes, between two letters), a wrap after that dot
 *  (the title whole on the next row), a cut
 *  beside a character
 *  past ASCII that is not a letter to Codex (the break table lists the
 *  ASCII characters only and takes EVERY other character as one letter, so
 *  it misses the break Codex makes anywhere between Chinese or Japanese
 *  characters, and the one after a dash such as U+2013 or U+2014; a folder
 *  holding any character past ASCII may be cut where the reader does not
 *  expect), a row that holds two spaces in a row, and a row whose width the
 *  reader does not know. */
function footerWrapped(rows: readonly ScreenLine[], footer: RegExp): boolean {
  const first = rows[0]
  const start = footer.exec(first.text)
  const noFolder = start ? false : footerNoFolderRe(footer)?.test(first.text) === true
  if (!start && !noFolder) return false
  let titled = start !== null && TITLE_AFTER_FOLDER_RE.test(first.text.slice(start[0].length))
  const indent = /^ */.exec(first.text)?.[0] ?? ''
  for (let k = 1; k < rows.length; k++) {
    if (!footerRowFollows(rows[k - 1], rows[k], indent, titled, noFolder && k === 1)) return false
    titled ||= TITLE_ON_ROW_RE.test(rows[k].text.slice(indent.length))
  }
  return true
}
/** Whether Codex's wrap put `next` under `row` in its footer. `titled`: the thread's title has begun.
 *  `bare`: `row` is the footer's first row with the dot and nothing after it. */
function footerRowFollows(row: ScreenLine, next: ScreenLine, indent: string, titled: boolean, bare: boolean): boolean {
  if (row.width === undefined || row.end === undefined || !next.text.startsWith(indent)) return false
  const one = row.text.slice(indent.length)
  const two = next.text.slice(indent.length)
  // Codex cuts only the last row of its footer that it draws, so nothing stands under a row ending in the ellipsis.
  if (two === '' || two.startsWith(' ') || one.includes('  ') || two.includes('  ') || one.endsWith(ELLIPSIS)) return false
  if (ANY_FOOTER_RE.test(next.text) || POPUP_ROW_RE.test(next.text) || CODEX_ROW_START_RE.test(two) || underFooterRowOf(next, row) !== null) return false
  // The next row's first word, with the space the wrap took, would not have fitted.
  const wordWrapped = row.end + 1 + [...two.split(' ')[0]].length > row.width
  if (titled) return wordWrapped
  if (bare) return row.end + 1 + [...partFrom(two, 0)].length > row.width
  // Between the folder and the title, before its dot.
  if (two.startsWith(`${MIDDLE_DOT} `)) return wordWrapped
  const part = folderCutPart(one, two)
  return part !== null && row.end + [...part].length > row.width
}
/** #582: a letter or a digit, as Rust's char::is_alphanumeric reads one. */
const ALNUM_RE = /^[\p{L}\p{N}]$/u
/** #582 review round 5: the Unicode line-break (UAX #14) class of each ASCII
 *  character a folder can hold, as LineBreak.txt (Unicode 15.0.0) has it:
 *  IS , . : ; (infix separators), PR $ + \ (prefixes), PO % (postfix), OP
 *  ( [ { (opening), CP ) ] and CL } (closing), EX ! ? , SY / , BA | , NU the
 *  digits, HY - , QU " ' . Every other character is a letter (AL) here:
 *  the ASCII ones that are not listed are, and a character past ASCII is
 *  taken as one (a cut between two characters Codex breaks anywhere, such as
 *  Chinese or Japanese ones, or after a dash, is not read: the Feature
 *  Guide's known issue says so in plain words). */
const LINE_BREAK_CLASS = new Map<string, string>(
  ([['IS', ',.:;'], ['PR', '$+\\'], ['PO', '%'], ['OP', '([{'], ['CP', ')]'], ['CL', '}'], ['EX', '!?'], ['SY', '/'], ['BA', '|'], ['NU', '0123456789'], ['HY', '-'], ['QU', '"\'']] as const)
    .flatMap(([cls, chars]) => [...chars].map((c) => [c, cls] as const)),
)
/** #582 review round 5: after a character of the class on the left, with no
 *  space between, UAX #14 allows a break before one of the classes on the
 *  right, and before no other: unicode-linebreak 0.1.5's pair table (the
 *  crate textwrap 0.16.2 takes its break opportunities from, at Codex's
 *  rust-v0.172.0), read for the ASCII classes above. After "/" (SY) that is
 *  before a letter, "$", "+", "\", "%" or an opening bracket, never before a
 *  digit (LB25), . , ; : (IS), "/", ! ? (EX), a closing bracket (LB13), a
 *  hyphen, "|" (LB21) or a quotation mark (LB19), and after ":" or "." that
 *  is before a "\" (IS then PR, LB31): the break after a drive letter.
 *  Not after a letter or a digit, an opening bracket or a quotation mark,
 *  and not after a hyphen (textwrap drops that break and leaves the hyphen to
 *  its HyphenSplitter, see breaksAfter). */
const LINE_BREAK_BEFORE: Readonly<Record<string, readonly string[]>> = {
  IS: ['PR', 'PO', 'OP'],
  PR: ['PR', 'PO'],
  PO: ['PR', 'PO'],
  CP: ['OP'],
  CL: ['AL', 'NU', 'OP'],
  EX: ['AL', 'NU', 'PR', 'PO', 'OP'],
  SY: ['AL', 'PR', 'PO', 'OP'],
  BA: ['AL', 'NU', 'PR', 'PO', 'OP'],
}
const lineBreakClass = (c: string): string => LINE_BREAK_CLASS.get(c) ?? 'AL'
/** #582: whether Codex's footer wrap may break `text` right after index
 *  `i` with no space: where the break table above allows one, or after a
 *  hyphen with a letter or digit on each side (textwrap's HyphenSplitter;
 *  textwrap leaves every other break after a hyphen out). */
function breaksAfter(text: string, i: number): boolean {
  const next = text[i + 1]
  if (next === undefined || next === ' ') return false
  if (text[i] === '-') return i > 0 && ALNUM_RE.test(text[i - 1]) && ALNUM_RE.test(next)
  return LINE_BREAK_BEFORE[lineBreakClass(text[i])]?.includes(lineBreakClass(next)) === true
}
/** #582: the part of `text` from index `from` that Codex's first fit
 *  places whole: up to its own first such break (that break's character
 *  with it) or its first space, else all the rest. */
function partFrom(text: string, from: number): string {
  for (let i = from; i < text.length; i++) {
    if (text[i] === ' ') return text.slice(from, i)
    if (breaksAfter(text, i)) return text.slice(from, i + 1)
  }
  return text.slice(from)
}
/** #582: where row one (`one`) ends at such a break, row two's (`two`)
 *  first part, the piece Codex's first fit could not place on row one
 *  (partFrom). Null where row one does not end at one. */
function folderCutPart(one: string, two: string): string | null {
  const text = one + two
  if (!breaksAfter(text, one.length - 1)) return null
  return partFrom(text, one.length)
}
/** `rows` less the further rows of Codex's footer wrapped onto more rows at
 *  their end (footerWrapped), so a reader takes the footer's first row as the
 *  footer; and whether it was. That row is the last one shaped like a footer:
 *  a draft's rows stand above it. Review round 4 (#582): where it holds no
 *  folder (the folder moved whole onto row two), the readers take those two
 *  rows joined at the space the wrap took, the footer they are. */
function lessWrap(rows: ScreenLine[], footer: RegExp): { rows: ScreenLine[]; wrapped: boolean } {
  const noFolder = footerNoFolderRe(footer)
  let at = rows.length - 2
  while (at >= 0 && !footer.test(rows[at].text) && noFolder?.test(rows[at].text) !== true) at--
  if (at < 0 || !footerWrapped(rows.slice(at), footer)) return { rows, wrapped: false }
  const first = rows[at]
  const head = footer.test(first.text) ? first : { ...first, text: `${first.text} ${rows[at + 1].text.trimStart()}` }
  return { rows: [...rows.slice(0, at), head], wrapped: true }
}
/** The rows under the composer row `i` of `shown`, less one row Codex draws
 *  under its footer when it is the last row, at the indent of the row above
 *  it (that row's own reader checks it is the footer), whatever the
 *  composer's height; and which row it was. The draft and height readers so
 *  read a draft Codex wraps onto more rows over the queue hint, or (C7) over
 *  the warning count alone, too, and composer-submit can take it back. The
 *  count alone is taken only under a composer that holds something, as
 *  recorded. Given `footer` (#436), less the footer's second row too where
 *  Codex wraps it as recorded (lessWrap), and `wrapped` says so. The screen's
 *  state (layout()) reads ready or busy only when one row is left, the
 *  footer: the row under the footer of a one-row composer. */
function rowsUnder(shown: ScreenLine[], i: number, footer?: RegExp): { under: ScreenLine[]; hint: UnderFooterRow | null; wrapped: boolean } {
  const below = shown.slice(i + 1)
  let hint = below.length >= 2 ? underFooterRowOf(below[below.length - 1], below[below.length - 2]) : null
  if (hint?.countAlone && composerContent(shown[i]) === '') hint = null
  const rest = hint ? below.slice(0, -1) : below
  const { rows: under, wrapped } = footer ? lessWrap(rest, footer) : { rows: rest, wrapped: false }
  return { under, hint, wrapped }
}
/** C7: `below` (the rows under the composer row) less Codex's warning count
 *  alone as the last row, directly under a footer row (#436: or under the
 *  second row of a footer Codex wraps as recorded): the one row the readers
 *  that confirm a typed text take under the footer (Codex hides its hint rows
 *  once a text is typed, and keeps the count). */
function lessCountAlone(below: ScreenLine[], footer: RegExp): ScreenLine[] {
  if (below.length < 2) return below
  const above = below.slice(0, -1)
  if (!footer.test(above[above.length - 1].text) && !lessWrap(above, footer).wrapped) return below
  return underFooterRowOf(below[below.length - 1], above[above.length - 1])?.countAlone ? above : below
}
/** #436: the rows under the composer row `i` of `shown` as the readers that
 *  confirm a typed text take them: less Codex's warning count alone
 *  (lessCountAlone), then less the second row of a footer Codex wraps as
 *  recorded (lessWrap), so the footer is one row, the last. */
function rowsToConfirm(shown: ScreenLine[], i: number, footer: RegExp): ScreenLine[] {
  return lessWrap(lessCountAlone(shown.slice(i + 1), footer), footer).rows
}

/** 2.1.3-beta.17 C9: `lines` with Codex's warning count
 *  alone under its footer as a blank row, where the readers take it
 *  (rowsUnder: the last row, the count alone at the footer's indent, one cell
 *  from the right edge, under a composer that holds something); `lines`
 *  itself otherwise. Main's Codex image rule reads the composer past its
 *  image placeholder (./codex-image-screen.ts, codexScreenPastPlaceholder):
 *  with the placeholder cut the composer reads empty, and the count alone
 *  under an empty composer is not recorded, so the readers would refuse the
 *  screen Codex really shows (the placeholder, the count alone under it). */
export function codexScreenLessCountAlone(lines: ScreenLine[]): ScreenLine[] {
  const shown = shownRows(lines)
  const i = composerIndex(shown)
  if (i < 0 || !rowsUnder(shown, i).hint?.countAlone) return lines
  const at = lines.lastIndexOf(shown[shown.length - 1])
  const row = lines[at]
  const out = lines.slice()
  out[at] = {
    text: '',
    typed: '',
    ...(typeof row.inverse === 'string' ? { inverse: '' } : {}),
    ...(row.width !== undefined ? { width: row.width } : {}),
    ...(row.end !== undefined ? { end: 0 } : {}),
  }
  return out
}

const nonBlank = (l: ScreenLine): boolean => l.text.trim() !== ''
const blocked = (lines: ScreenLine[]): boolean => lines.some((l) => BLOCKING_RE.some((re) => re.test(l.text))) || codexSandboxScreen(lines) !== null || codexFolderQuestion(lines)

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
  if (codexFolderQuestion(lines)) return { shows: 'question', unhooked: true }
  const { screen } = readCodexScreen(lines, models)
  if (screen === 'ready' || screen === 'busy') return { shows: 'none', composer: true }
  // Its start-up row stands directly above the composer, so the composer is on screen there too.
  if (screen === 'unrecognised' || screen === 'starting') return { shows: null, composer: true }
  if (screen !== 'blocked') return { shows: null }
  // The typing rule takes a question's words wherever they stand; whether the composer is still under them is read apart.
  const under = composerLayout(lines as ScreenLine[], models).screen
  return under === 'no-prompt' ? { shows: 'question' } : { shows: 'question', composer: true }
}

/** The index of the composer row: the last row with the prompt glyph. */
function composerIndex(lines: ScreenLine[]): number {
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
/** The footer row of any model with no folder after its dot (the 2.1.3-beta.35 folder-wrap rule). */
const ANY_FOOTER_NO_FOLDER_RE = footerNoFolderRe(ANY_FOOTER_RE)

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
    if (!WRAPPED_ROW_RE.test(row) || ANY_FOOTER_RE.test(row) || ANY_FOOTER_NO_FOLDER_RE?.test(row) === true) break
  }
  return shown
}

/** A composer row's content: '' only for nothing or one of Codex's dim
 *  placeholders; anything else there, dim or not, is content (round 2, FT). */
function composerContent(row: ScreenLine): string {
  const all = row.text.replace(GLYPH_PREFIX_RE, '').trim()
  if (all === '') return ''
  const typed = row.typed.replace(GLYPH_PREFIX_RE, '').trim()
  if (typed === '' && PLACEHOLDERS.includes(all)) return ''
  return all
}

/** The screen's structure: what it shows, the composer's content, and the
 *  footer row under the composer when that is the last row (or has only one
 *  of Codex's rows under it, HINT_ROWS or C7's warning row; its queue hint
 *  reads busy). #436: a footer Codex wraps onto two rows as recorded
 *  (footerWrapped) reads as the footer too. 2.1.3-beta.42 (#845): the footer
 *  handed out for it is its first row, which holds the model and the level
 *  (lessWrap); null only where the queue hint stands in the footer's place.
 *  Codex's start-up row (round 4, E3) counts only in its own place, the status
 *  row directly above the composer. `title` (B2): the terminal's window title; a
 *  spinner there reads busy where the footer is under the composer, last or
 *  not (codexTitleBusy). */
function layout(lines: ScreenLine[] | null | undefined, models?: CodexFooterModels | null, title?: string | null): { screen: CodexScreenKind; text: string; footer: ScreenLine | null; composer?: boolean; planMode?: boolean } {
  if (!lines || lines.length === 0) return { screen: 'no-prompt', text: '', footer: null }
  // CXSB: Codex's sandbox setup under way is its own kind (not ready, not
  // busy: its status row is no turn); its failure and its menu are blocked.
  if (codexSandboxScreen(lines) === 'setup-running') return { screen: 'sandbox-setup', text: '', footer: null }
  if (blocked(lines)) return { screen: 'blocked', text: '', footer: null }
  return composerLayout(lines, models, title)
}

/** layout() past the screens nothing is typed into: what the composer and the rows under it show. */
function composerLayout(lines: ScreenLine[], models?: CodexFooterModels | null, title?: string | null): { screen: CodexScreenKind; text: string; footer: ScreenLine | null; composer?: boolean; planMode?: boolean } {
  const shown = shownRows(lines)
  const i = composerIndex(shown)
  const text = i < 0 ? '' : composerContent(shown[i])
  if (i > 0 && STARTING_RE.test(shown[i - 1].text)) return { screen: 'starting', text, footer: null }
  if (i < 0) return { screen: 'no-prompt', text: '', footer: null }
  const footer = footerRe(models)
  const { under, hint } = rowsUnder(shown, i, footer)
  if (under.length === 1 && standsOn(under[0].text, footer)) {
    const queued = QUEUE_FOOTER_RE.test(under[0].text)
    return { screen: queued || hint?.busy || turnShown(shown, title) ? 'busy' : 'ready', text, footer: queued ? null : under[0], composer: true, planMode: hint?.planMode === true }
  }
  // #582 review round 4: a footer's first row with no folder after its dot
  // is a footer row too, read only where footerWrapped takes it.
  const noFolder = footerNoFolderRe(footer)
  if (shown.slice(i + 1).some((l) => QUEUE_FOOTER_RE.test(l.text))) return { screen: 'busy', text, footer: null }
  if (shown.slice(i + 1).some((l) => footer.test(l.text) || noFolder?.test(l.text) === true)) return { screen: codexTitleBusy(title) ? 'busy' : 'unrecognised', text, footer: null }
  return { screen: 'no-prompt', text, footer: null }
}

/** What the live screen shows, and the composer's content when there is one.
 *  `title`
 *  (B2): the terminal's window title now; absent or null, the screen alone is
 *  read. `working` (2.1.3-beta.42): for typing while a turn runs, a busy
 *  screen also says whether its composer stands on the footer (`composer`;
 *  false for a draft Codex wraps, a popup, or a footer anywhere else). */
export function readCodexScreen(lines: ScreenLine[] | null | undefined, models?: CodexFooterModels | null, opts: { title?: string | null; working?: boolean } = {}): { screen: CodexScreenKind; text: string; composer?: boolean } {
  const { screen, text, composer } = layout(lines, models, opts.title)
  return opts.working && screen === 'busy' ? { screen, text, composer: composer === true } : { screen, text }
}

/** What a reader that confirms a typed text is told of a turn: `working`
 *  (2.1.3-beta.42), the app types while one may run, so the turn's status
 *  row, its title's spinner and its queue hint are not in the way. */
export interface CodexConfirmOptions { working?: boolean }
/** A turn that is in the way of confirming: any, unless the app types into one. */
const turnInTheWay = (lines: ScreenLine[], title: string | null | undefined, opts: CodexConfirmOptions | undefined): boolean => !opts?.working && turnShown(lines, title)
/** The rows under the composer row `i` that a confirming reader takes: while
 *  a turn may run, less whichever one row Codex draws under the footer, its
 *  queue hint too. */
const confirmRows = (shown: ScreenLine[], i: number, footer: RegExp, opts: CodexConfirmOptions | undefined): ScreenLine[] =>
  opts?.working ? rowsUnder(shown, i, footer).under : rowsToConfirm(shown, i, footer)

/** Whether the screen shows `command` typed at the composer with nothing in
 *  the way (round 2, G5): no blocking prompt, no turn running (by its row,
 *  or by `title`, B2), the composer holding exactly the command, and under it
 *  only its popup or the footer (C7: and Codex's warning count alone under
 *  the footer, as the last row; #436: the footer wrapped onto two rows as
 *  recorded, as the last rows, rowsToConfirm). */
export function codexCommandTyped(lines: ScreenLine[] | null | undefined, command: string, models?: CodexFooterModels | null, title?: string | null, opts?: CodexConfirmOptions): boolean {
  if (!lines || lines.length === 0 || blocked(lines) || turnInTheWay(lines, title, opts)) return false
  const shown = shownRows(lines)
  const i = composerIndex(shown)
  if (i < 0 || composerContent(shown[i]) !== command) return false
  const footer = footerRe(models)
  return confirmRows(shown, i, footer, opts).every((l) => POPUP_ROW_RE.test(l.text) || standsOn(l.text, footer, opts?.working === true))
}

/** A row Codex wraps the composer's text onto: indented under the text. */
const WRAPPED_ROW_RE = /^ {2,}\S/

/** P3.15 round 1 (F8): whether the screen shows `text` typed at the composer,
 *  over the composer row and the rows Codex wraps it onto in a narrow pane
 *  (each indented under the text), with nothing in the way: no blocking
 *  prompt, no turn running (by its row, or by `title`, B2), and under it only
 *  those rows and then the footer (C7: and Codex's warning count alone under
 *  the footer, as the last row; #436: the footer wrapped onto two rows as
 *  recorded, rowsToConfirm).
 *  The rows are read together with their spaces dropped, because a wrap may
 *  fall at a space (which the wrap takes) or inside a word. */
export function codexTextTyped(lines: ScreenLine[] | null | undefined, text: string, models?: CodexFooterModels | null, title?: string | null, opts?: CodexConfirmOptions): boolean {
  const want = text.replace(/\s+/g, '')
  if (want === '' || !lines || lines.length === 0 || blocked(lines) || turnInTheWay(lines, title, opts)) return false
  const shown = shownRows(lines)
  const i = composerIndex(shown)
  if (i < 0) return false
  const footer = footerRe(models)
  const below = confirmRows(shown, i, footer, opts)
  if (below.length === 0 || !standsOn(below[below.length - 1].text, footer, opts?.working === true)) return false
  const wrapped = below.slice(0, -1)
  if (!wrapped.every((l) => WRAPPED_ROW_RE.test(l.text))) return false
  return [composerContent(shown[i]), ...wrapped.map((l) => l.text)].join('').replace(/\s+/g, '') === want
}

/** 2.1.3-beta.10 section A2 (PR #746 review): what the composer holds now,
 *  read as codexTextTyped reads it (the composer row and the rows Codex wraps
 *  it onto, each indented under the text, together with every space dropped);
 *  '' for nothing or Codex's placeholder. Null when what it holds cannot be
 *  read: a prompt up, no composer, or anything but those rows between it and
 *  the footer (a popup, say; one of Codex's rows under the footer, as the
 *  last row, is read whatever the composer's height: HINT_ROWS, the queue
 *  hint too, and C7's warning row, the count alone under a draft; #436: and
 *  the footer wrapped onto two rows as recorded). */
export function codexComposerDraft(lines: ScreenLine[] | null | undefined, models?: CodexFooterModels | null): string | null {
  if (!lines || lines.length === 0 || blocked(lines)) return null
  const shown = shownRows(lines)
  const i = composerIndex(shown)
  if (i < 0) return null
  const footer = footerRe(models)
  const { under } = rowsUnder(shown, i, footer)
  if (under.length === 0 || !standsOn(under[under.length - 1].text, footer)) return null
  const wrapped = under.slice(0, -1)
  if (!wrapped.every((l) => WRAPPED_ROW_RE.test(l.text))) return null
  return [composerContent(shown[i]), ...wrapped.map((l) => l.text)].join('').replace(/\s+/g, '')
}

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

/** CODEX177 (round 4): whether the screen shows one of Codex's selection
 *  lists in place of the composer (the model pill's bare `/model` opens one):
 *  its hint row as the last row of the screen, with rows above it. A composer
 *  on screen ends in its footer or one of its hint rows, never in this row, so
 *  a reply that quotes the hint above a composer is none. Keys rebound by the
 *  user give another hint, and read as no picker: the answers that ask are
 *  then as slow as before, never wrong. Pickers worded as BLOCKING_RE words
 *  them (the older "Press enter to confirm or esc to go back") read as
 *  blocked screens already. */
export function codexPickerShown(lines: ScreenLine[] | null | undefined): boolean {
  if (!lines || lines.length === 0) return false
  const rows = lines.filter(nonBlank)
  return rows.length >= 2 && PICKER_HINT_RE.test(rows[rows.length - 1].text)
}

/** The placeholder Codex draws in its composer for a long paste: the count is
 *  the paste's length in code points (PB3, PB9). */
const PASTED_CONTENT_RE = /^\[Pasted Content (\d{1,7}) chars\]$/

/** WP2 PR 4, P4.1 (PB9): whether the screen shows Codex's paste placeholder
 *  for exactly `codePoints` at the composer, with nothing in the way: no
 *  blocking prompt, no turn running (by its row, or by `title`, B2), the
 *  composer holding only the placeholder, and under it only the footer (C7:
 *  and Codex's warning count alone under it, as recorded; #436: the footer
 *  wrapped onto two rows as recorded, rowsToConfirm). Codex folds a text
 *  into it from 1,001 code points on, both supported versions, every width
 *  probed. */
export function codexPastedContentShown(lines: ScreenLine[] | null | undefined, codePoints: number, models?: CodexFooterModels | null, title?: string | null, opts?: CodexConfirmOptions): boolean {
  if (!Number.isInteger(codePoints) || codePoints < 1) return false
  if (!lines || lines.length === 0 || blocked(lines) || turnInTheWay(lines, title, opts)) return false
  const shown = shownRows(lines)
  const i = composerIndex(shown)
  if (i < 0) return false
  const m = PASTED_CONTENT_RE.exec(composerContent(shown[i]))
  if (!m || Number(m[1]) !== codePoints) return false
  const footer = footerRe(models)
  const below = confirmRows(shown, i, footer, opts)
  return below.length === 1 && standsOn(below[0].text, footer, opts?.working === true)
}

/** WP2 PR 4, P4.1 (PB9): how many rows the composer takes on screen now, from
 *  the row with the prompt glyph down to the row above the footer (the rows
 *  Codex wraps a text onto included), or null when no composer stands on a
 *  footer. Codex's composer is at most the pane's rows minus 4 high, and a
 *  taller text scrolls inside it (its first rows hidden), so a composer this
 *  tall holds a text that cannot be confirmed on screen. 2.1.3-beta.12 C3:
 *  one of Codex's rows under the footer, as the last row, is not counted,
 *  whatever the composer's height (HINT_ROWS; since 2.1.3-beta.17 C7 the
 *  warning row too), nor (#436) the further rows of a footer Codex wraps as
 *  recorded. */
export function codexComposerRows(lines: ScreenLine[] | null | undefined, models?: CodexFooterModels | null): number | null {
  if (!lines || lines.length === 0) return null
  const shown = shownRows(lines)
  const i = composerIndex(shown)
  if (i < 0) return null
  const footer = footerRe(models)
  const { under } = rowsUnder(shown, i, footer)
  if (under.length === 0 || !standsOn(under[under.length - 1].text, footer)) return null
  return under.length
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

/** #853: whether a row under the composer says Codex is in its Plan mode: at
 *  the right of the footer, or of the row under it (0.179.0), or in the queue
 *  hint that stands in the footer's place. A question with choices can come up
 *  in a turn of that mode. */
export function codexPlanModeUnderComposer(lines: ScreenLine[] | null | undefined): boolean {
  if (!lines || lines.length === 0) return false
  const shown = shownRows(lines)
  const i = composerIndex(shown)
  if (i < 0) return false
  return shown.slice(i + 1).some((l) => (QUEUE_FOOTER_RE.test(l.text)
    ? l.text.includes(`${MIDDLE_DOT} Plan mode`)
    : planModeIn(l, ANY_FOOTER_RE.test(l.text) ? FOOTER_RIGHT_MARGIN : UNDER_FOOTER_RIGHT_MARGIN)))
}

/** Whether `row` names Plan mode at its right, `margin` cells from the edge
 *  (round 4, E4: Codex draws it right-aligned): alone, three blank cells after
 *  the rest, or one after the mark where Codex cut the footer's folder. */
function planModeIn(row: ScreenLine, margin: number): boolean {
  const { left, gap, mode } = rowParts(row.text)
  return mode && (left === '' || gap >= 3 || (gap === 1 && left.endsWith(String.fromCharCode(0x2026)))) && atRightEdge(row, margin)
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

/** #857: how many commands Codex keeps running in the background, as its own
 *  line above its composer says it; 0 when it says none, when the composer is
 *  not on the screen, or when a narrow pane leaves no number to trust. */
export function codexBackgroundTerminals(lines: readonly ScreenLine[] | null | undefined): number {
  if (!lines) return 0
  const rows = shownRows([...lines])
  const composer = composerIndex(rows)
  for (let k = composer - 1; k >= 0 && k >= composer - BACKGROUND_ROWS_ABOVE; k--) {
    const row = codexRowLessStaleCells(rows[k])
    const n = backgroundRowCount(row)
    if (n > 0) return n
    if (!BACKGROUND_BETWEEN_RE.test(row.text)) break
  }
  return 0
}
