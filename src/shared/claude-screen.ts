/**
 * Reading Claude Code's TUI from its screen. Pure: the rows of a terminal's
 * live screen in, what they show out. The status strip's Compact, model and
 * effort controls type into Claude Code only when this reads its ready, empty
 * prompt (src/renderer/providers/claude/prompt.ts), the rule the strip keeps for the
 * other agent CLI it types into.
 *
 * Evidence (the strings of the Claude Code 2.1.294 to 2.1.296 builds, the
 * folder-trust screen of 2.1.280 recorded on a test VM, and the render shapes
 * the Watchdog's send gate is tested against), in short:
 *  - the prompt is a box drawn with only its top and bottom borders, two rows
 *    of U+2500 (the top one may end in the session's agent's name: 2.1.332
 *    with --agent; or in the session's own name, at any length, the run of
 *    rules before it shorter as the name nears the row's width and the name
 *    cut with an ellipsis when it does not fit: TOP_BORDER_ROW_RE), and
 *    between them the prompt row: the pointer (U+276F, or ">" where Claude
 *    Code takes the terminal not to support Unicode, as in a Windows console
 *    outside Windows Terminal), a no-break space (U+00A0), then what is
 *    typed;
 *  - the pointer is drawn dim while a turn runs (its colour follows Claude
 *    Code's loading state), and plain at the prompt that takes keys;
 *  - an empty prompt holds nothing after the pointer, or a dim placeholder (a
 *    hint, a suggested next prompt) whose first character carries the cursor
 *    block, drawn inverse rather than dim (a typed character before a dim
 *    completion, with no cursor block drawn, looks the same but for that
 *    inverse cell, so the placeholder is taken as empty only when the reader
 *    reports the cell inverse); with the terminal not focused, or Claude
 *    Code's native cursor on, no cursor block is drawn and the whole
 *    placeholder is dim, which reads empty too (2.1.296's placeholder
 *    renderer inverts the first character only when focused);
 *  - under the prompt box only its footer is drawn, two columns in (the mode,
 *    the shortcuts hint, the status line, notices, vim mode's indicator); a
 *    row nearer the edge under it is not the footer (an earlier frame's box
 *    left above a shell, a password prompt or a question), except tmux's own
 *    status bar on the screen's last row;
 *  - vim mode's indicator names INSERT or VISUAL mode, where keys are text or
 *    commands; it names no mode in NORMAL mode, which therefore cannot be
 *    told from the plain prompt (a build that names it is read as no prompt);
 *  - a question Claude Code asks (before a command runs or a file is written,
 *    the folder-trust screen) and its pickers take the prompt's place, so no
 *    prompt box is drawn, and name themselves in words and key hints ("Do you
 *    want to proceed?", "Yes, I trust this folder", "Enter to confirm", "Esc
 *    to cancel");
 *  - a running turn says "esc to interrupt" (a narrow pane can wrap or cut
 *    that row, which leaves the dim pointer to tell).
 * A screen this does not recognise reads as no prompt: nothing is typed.
 */
import type { ScreenRunning } from './hook-types'

/** One row of a terminal's live screen, as the app's screen reader reports
 *  it: the text, the same text with every dim cell as a space, and (when the
 *  reader knows) the same text with every cell that is not inverse as a space
 *  (all with trailing spaces trimmed). */
export interface ScreenRow {
  text: string
  typed: string
  inverse?: string
}

/** What the live screen shows. 'ready': the prompt takes keys (empty or not:
 *  see `text`). 'busy': a turn is running. 'blocked': a question or a picker
 *  is up. 'scrolled-back': a view of the history (tmux's copy mode) rather
 *  than the live screen. 'no-prompt': anything else. */
export type ClaudeScreenKind = 'ready' | 'busy' | 'blocked' | 'scrolled-back' | 'no-prompt'

/**
 * 2.1.3-beta.31 (RC1; plan section 3.4): why the screen does
 * not read as Claude Code's ready prompt, in one word, so a log line can say
 * which rule held a marker or a paste back without carrying any screen text:
 *  - 'no-rows': no screen was read (no reader, or a hidden batch not parsed);
 *  - 'scrolled-back': a view of the history;
 *  - 'blocking-words': a question's or a picker's words or key hints, in the
 *    prompt box, under it, or anywhere on a screen with no prompt box;
 *  - 'no-prompt-box': no prompt box (its two borders with the prompt row
 *    under the top one) within reach;
 *  - 'blocking-row': a question's or a picker's row under the prompt box;
 *  - 'footer-too-tall': more rows under the box than any footer has;
 *  - 'not-footer-row': a row under the box that is not drawn two columns in;
 *  - 'vim-mode': vim mode's NORMAL, VISUAL or REPLACE mode;
 *  - 'busy': a turn is running;
 *  - 'text-at-prompt': the prompt is ready but holds text (only for a reader
 *    that needs it ready and empty, claudeReadyEmptyWhy).
 */
export type ClaudeNotReadyWhy =
  | 'no-rows'
  | 'scrolled-back'
  | 'blocking-words'
  | 'no-prompt-box'
  | 'blocking-row'
  | 'footer-too-tall'
  | 'not-footer-row'
  | 'vim-mode'
  | 'busy'
  | 'text-at-prompt'

/** Every why word, for a reader that checks one it was handed. */
export const CLAUDE_NOT_READY_WHYS: readonly ClaudeNotReadyWhy[] = [
  'no-rows', 'scrolled-back', 'blocking-words', 'no-prompt-box', 'blocking-row',
  'footer-too-tall', 'not-footer-row', 'vim-mode', 'busy', 'text-at-prompt',
]

/** A reading with its why: the kind and the prompt's text as
 *  readClaudeScreen gives them, the why word (null when the prompt reads
 *  ready), how many rows were read, and how many non-blank rows are under
 *  the prompt box (0 when there is none). Counts and a word only: no text of
 *  the screen but the prompt's own, which a log line never carries. */
export interface ClaudeScreenReading {
  screen: ClaudeScreenKind
  text: string
  why: Exclude<ClaudeNotReadyWhy, 'text-at-prompt'> | null
  rows: number
  footerRows: number
  /** On a reading that is not ready: a prompt box is drawn all the same, with
   *  rows under it or with none (#871). A ready one says so itself. */
  box?: true
}

const POINTER = String.fromCharCode(0x276f)
const RULE = String.fromCharCode(0x2500)
const SIDE = String.fromCharCode(0x2502)
const NO_BREAK_SPACE = String.fromCharCode(0xa0)

/** The prompt row: the pointer at the row's start, then a space (U+00A0 as
 *  the build draws it, or a plain one) or nothing. */
const PROMPT_ROW_RE = new RegExp(`^ {0,2}[${POINTER}>](?:[ ${NO_BREAK_SPACE}]|$)`)
const PROMPT_PREFIX_RE = new RegExp(`^ {0,2}[${POINTER}>][ ${NO_BREAK_SPACE}]?`)
const POINTER_RE = new RegExp(`[${POINTER}>]`)
/** A border of the prompt box: a run of U+2500 and nothing else. The bottom
 *  border is always this. */
const BORDER_ROW_RE = new RegExp(`^ {0,2}${RULE}{8,} *$`)
/** A name in the prompt box's top border: no U+2500 in it, and no space at
 *  either end. Any length the row holds (2.1.3-beta.32 lane
 *  L18): the row is the bound, not a count. Until then it was at most 80
 *  characters, and Claude Code draws the session's own name there too, so a
 *  tab named past that (the owner's, 108 characters) read as no prompt box,
 *  and every prompt button and Announce on it was refused. */
const BORDER_NAME = `[^\\s${RULE}](?:[^${RULE}]*[^\\s${RULE}])?`
/**
 * The prompt box's top border: a plain border, or
 * (2.1.3-beta.31 lane L16) one that carries a name at its right end, as
 * Claude Code 2.1.332 draws the agent a session was started with (--agent):
 * a run of U+2500, a space, the name, a space, then one to three U+2500 to
 * the row's end (measured on the remote helper e2e job's linux-x64 leg, run
 * 47954513018: 103 of them, " aicc-e2e-agent ", one, on a 120-column
 * screen). Until then such a tab read as no prompt box, so its prompt
 * buttons, Announce and canvas markers were all held back. Only at the right
 * end: a title set in the middle of a rule (a long run after it) is not the
 * top border, and the bottom border stays plain. The session's name sits in
 * the same place, at any length the row holds (BORDER_NAME).
 *
 * Claude Code fills the row (2.1.3-beta.32 lane L18b; 2.1.332
 * on the same leg at 80 and 120 columns, capture runs 48125486280 and
 * 48139820044, names set with --name and with /rename): the run before a
 * name of n characters on a row of w columns is w - n - 3 (a space, the
 * name, a space, one rule). So a name of w - 11 leaves eight, w - 10 to
 * w - 4 leave seven down to one, and w - 3 leaves none: the row is a space,
 * the whole name, a space and one rule. A longer name does not fit and is
 * cut: a space, its first w - 4 characters, an ellipsis (U+2026), a space
 * and one rule, the same shape with the ellipsis as the name's last
 * character. Each length from w - 2 to w - 11 was recorded at both widths.
 * A run of fewer than eight is read as drawn and no wider: at the row's
 * start (never drawn further in), one space before the name, and exactly
 * one rule after it. More than three rules after a name, a rule inside it,
 * no rule after it, or a long run after it (a title set in the middle of a
 * rule) is still not the top border.
 */
export const TOP_BORDER_ROW_RE = new RegExp(`^(?: {0,2}${RULE}{8,}(?: ${BORDER_NAME} ${RULE}{1,3})?|${RULE}{0,7} ${BORDER_NAME} ${RULE}) *$`)
/** The most rows the prompt's text may wrap onto. */
const MAX_PROMPT_ROWS = 24
/** The most rows under the prompt box: its footer (the mode, the shortcuts
 *  hint, a status line of a few rows, notices). More is not the prompt.
 *  2.1.3-beta.31 (RC1 candidate b): it was 12, and a footer
 *  that lists background agents, one row each beside a status line of a few
 *  rows, passes that while the prompt takes keys; every row of it must still
 *  be drawn two columns in (onlyFooterBelow), so this bound only keeps a
 *  far-off earlier frame's box from being read as the prompt. */
export const MAX_FOOTER_ROWS = 32
/** A row of the footer: drawn two columns in. */
const FOOTER_ROW_RE = /^ {2}/
/** tmux's own status bar (on when a host's tmux settings turn it on; the app
 *  turns it off), as tmux draws it by default: "[session] 0:window" at the
 *  left and '"host" 12:01 11-Oct-26' at the right. Read only on the screen's
 *  last row, and only whole: a shell prompt that starts "[venv] 12:01" is not
 *  the bar. A bar drawn any other way (a host's own format, a pane too narrow
 *  for its right part) is not the footer either, so nothing is typed. */
const TMUX_STATUS_BAR_RE = /^\[[^\]]{1,40}\] \d+:\S.*"[^"]*" \d{2}:\d{2} \d{2}-[^\s"-]{2,8}-\d{2}$/
/** Vim mode's indicator for a mode in which keys are commands, not text. */
const VIM_COMMAND_MODE_RE = /(?:^|\s)-- (?:NORMAL|VISUAL(?: LINE| BLOCK)?|REPLACE) --(?:\s|$)/

/** Anywhere on screen, the prompt is not the one taking keys: the words and
 *  key hints only Claude Code's questions and pickers draw. Not "Esc to go
 *  back": Claude Code's own error advice in the conversation says "double
 *  press esc to go back" while its prompt takes keys (and a narrow pane can
 *  wrap the row between "press" and "esc"), and the one key hint with those
 *  words ("Press Esc to go back") is on a screen with no prompt box. */
const BLOCKING_WORDS_RE: RegExp[] = [
  /\bIs this a project you created or one you trust\b/,
  /\bYes, I trust this folder\b/,
  /\bNo, continue without these permissions\b/,
  /\bDo you trust the files in this folder\b/,
  /\btell Claude what to do differently\b/,
  // L16.4: the warning Claude Code (2.1.332)
  // shows before a session that loads --dangerously-load-development-channels,
  // its title and its option to go on (in screen-reader mode, the same words
  // as a y/n question). A typed digit or y would choose an option.
  /\bWARNING: Loading development channels\b/,
  /\bI am using this for local development\b/,
  /\bEnter to (?:confirm|select|approve|continue|apply|submit)\b/i,
  /\bEsc to (?:cancel|exit)\b/i,
]
/** Rows of a question or a picker that the conversation above the prompt can
 *  also hold (an answer's paragraph asking "Do you want to ...?", the user's
 *  own message): they block under the prompt box. A question that takes the
 *  prompt's place leaves no prompt box, which reads as no prompt. The space
 *  after a picker's pointer may be a no-break space, as on the prompt row. */
const BLOCKING_ROW_RE: RegExp[] = [
  // "Do you want to proceed?", "Do you want to create notes.txt?",
  // "Do you want to make this edit to x?", "Do you want to allow ...?"
  new RegExp(`^[ ${SIDE}]*Do you want to\\b`),
  // A numbered picker's focused row ("> 1. Yes").
  new RegExp(`^[ ${SIDE}]*[${POINTER}>][ ${NO_BREAK_SPACE}]?\\d{1,2}\\. \\S`),
  // Any picker's focused row, inside side borders or not.
  new RegExp(`^[ ${SIDE}]*[${POINTER}>][ ${NO_BREAK_SPACE}]\\S`),
]
/** A turn running, anywhere on screen: its status row's hint. */
const BUSY_RE = /\besc to interrupt\b/i
/** A turn running, read only next to the prompt box (the rows just above it
 *  and its footer): its retry status, and a wait for background agents. The
 *  same words in a command's output further up are not a turn running. */
const BUSY_NEAR_RE: RegExp[] = [
  /\battempt \d+\/\d+/i,
  /\bwaiting for \d+ background agents? to finish\b/i,
]
/** How many rows above the prompt box BUSY_NEAR_RE reads: a status row, a
 *  second row it wraps onto, and the blank row under it. */
const BUSY_ROWS_ABOVE = 3
/** 2.1.3-beta.34 (the approved "Ask Conductor with mods" v2): a row of the
 *  band the Ask Conductor mod draws directly above the prompt box, led by
 *  its mark (ask-conductor/mod/view.mjs bandRows). The band pushes the status
 *  row up and is not one of the BUSY_ROWS_ABOVE: up to BAND_ROWS_MAX of its
 *  rows are passed over, so a retry or a wait for background agents still
 *  reads busy under it. */
const BAND_ROW_RE = /^ {0,4}\u258E /
const BAND_ROWS_MAX = 2
/** tmux's copy mode draws its position, "[line/history]", at the right of
 *  the pane's top row (and, after a search, the result count): the screen's
 *  first row, or its second under a tmux status bar drawn at the top. */
const COPY_MODE_POSITION_RE = /\[\d+\/\d+\](?: \([^)]*\))?$/

/** A rule, however it is drawn: a run of the box's line long enough to be one. */
const RULE_RUN_RE = new RegExp(`${RULE}{8,}`)
/** Claude Code's own words as it exits to the shell. */
const EXITED_RE = /^\s*Resume this session with\b/
/** The end of a row that waits for an answer or a command: a question, a
 *  password's or a shell's prompt (PowerShell, cmd, sh, zsh, a REPL). */
const WAITING_ROW_RE = new RegExp(`(?:[?:$#>]|(?<!\\d)%|${POINTER}|[[(][yn]/[yn][)\\]])\\s*$|^\\s*\u279c`, 'i')

const nonBlank = (l: ScreenRow): boolean => l.text.trim() !== ''

/** The BUSY_ROWS_ABOVE rows above the prompt box whose top border is row
 *  `top`, nearest first, the band's rows (BAND_ROW_RE) passed over. */
function rowsAboveBox(lines: readonly ScreenRow[], top: number): ScreenRow[] {
  const out: ScreenRow[] = []
  let passed = 0
  for (let i = top - 1; i >= 0 && out.length < BUSY_ROWS_ABOVE; i--) {
    if (passed < BAND_ROWS_MAX && BAND_ROW_RE.test(lines[i].text)) { passed++; continue }
    out.push(lines[i])
  }
  return out
}

/** The prompt box nearest the bottom: the rows of its top and bottom borders,
 *  with the prompt row directly under the top one. Null when there is none,
 *  or when the lowest prompt row has no bottom border in reach. */
function promptBox(lines: readonly ScreenRow[]): { top: number; bottom: number } | null {
  for (let i = lines.length - 1; i > 0; i--) {
    if (!PROMPT_ROW_RE.test(lines[i].text) || !TOP_BORDER_ROW_RE.test(lines[i - 1].text)) continue
    for (let j = i + 1; j < lines.length && j <= i + MAX_PROMPT_ROWS; j++) {
      if (BORDER_ROW_RE.test(lines[j].text)) return { top: i - 1, bottom: j }
    }
    return null
  }
  return null
}

/** What the prompt holds: '' for nothing, or for a dim placeholder (whose
 *  first character may carry the cursor block, the one cell of it not dim);
 *  anything else, the user's own text. */
function promptText(rows: readonly ScreenRow[]): string {
  const [first, ...rest] = rows
  const lead = PROMPT_PREFIX_RE.exec(first.text)?.[0].length ?? 0
  const shown = first.text.slice(lead)
  const all = [shown, ...rest.map((r) => r.text)].map((s) => s.trim()).filter((s) => s !== '').join(' ')
  const inkFirst = (first.typed ?? '').slice(lead)
  if (rest.some((r) => (r.typed ?? '').trim() !== '')) return all
  if (inkFirst.trim() === '') return ''
  // `typed` is `text` with its dim cells blanked, cell for cell, so when the
  // only ink is at the first shown character, that character is the cursor
  // block on a dim placeholder. Not when a space follows it: that is a typed
  // character, then the cursor block (an inverse space), then a completion.
  // And only when the reader reports that character's cell inverse: a typed
  // character right before a dim completion, with no cursor block drawn (a
  // terminal not focused), has the same cells but for that one.
  const at = shown.length - shown.trimStart().length
  const cursorAt = lead + at
  const cursorDrawn = typeof first.inverse === 'string'
    && first.inverse.charAt(cursorAt) !== ''
    && first.inverse.charAt(cursorAt) === first.text.charAt(cursorAt)
  const cursorOnly = shown.trim().length > 1
    && shown.charAt(at + 1).trim() !== ''
    && inkFirst.slice(0, at).trim() === ''
    && inkFirst.slice(at + 1).trim() === ''
    && cursorDrawn
  return cursorOnly ? '' : all
}

/** Whether every row under the prompt box is its footer: drawn two columns
 *  in, or tmux's status bar on the screen's last row. */
function onlyFooterBelow(lines: readonly ScreenRow[], bottom: number): boolean {
  for (let i = bottom + 1; i < lines.length; i++) {
    const text = lines[i].text
    if (text.trim() === '' || FOOTER_ROW_RE.test(text)) continue
    if (i === lines.length - 1 && TMUX_STATUS_BAR_RE.test(text)) continue
    return false
  }
  return true
}

/** Whether the prompt row's pointer is drawn dim (no ink at its cell): a
 *  turn is running. */
function pointerDim(row: ScreenRow): boolean {
  const at = row.text.search(POINTER_RE)
  return at < 0 || (row.typed ?? '').charAt(at).trim() === ''
}

/** A question's row of keys is one of this many last rows: it may wrap. Higher up it is what an ended program left. */
const QUESTION_KEYS_ROWS = 2
const hasBlockingWords = (rows: readonly ScreenRow[]): boolean => rows.some((l) => BLOCKING_WORDS_RE.some((re) => re.test(l.text)))

/**
 * What Claude Code's live screen shows, what its prompt holds when the prompt
 * is up ('' for empty), and why it does not read ready (ClaudeNotReadyWhy).
 *
 * 2.1.3-beta.31 (RC1 candidate a): a question's words and key
 * hints are read in the prompt box and under it, and anywhere only on a
 * screen with no prompt box. A question or a picker takes the prompt's place
 * (or is drawn under an earlier frame's box), so the same words in the
 * conversation above the prompt box (an answer that quotes "Enter to
 * confirm") are not a question, and no longer hold every marker and paste
 * back while the prompt takes keys.
 */
export function readClaudeScreenWhy(lines: readonly ScreenRow[] | null | undefined): ClaudeScreenReading {
  const rows = lines?.length ?? 0
  let drawn: true | undefined
  const not = (screen: ClaudeScreenKind, why: Exclude<ClaudeNotReadyWhy, 'text-at-prompt'>, footerRows = 0, text = ''): ClaudeScreenReading => ({ screen, text, why, rows, footerRows, box: drawn })
  if (!lines || lines.length === 0) return not('no-prompt', 'no-rows')
  if (lines.slice(0, 2).some((l) => COPY_MODE_POSITION_RE.test(l.text))) return not('scrolled-back', 'scrolled-back')
  const box = promptBox(lines)
  if (!box) return hasBlockingWords(lines) ? not('blocked', 'blocking-words') : not('no-prompt', 'no-prompt-box')
  drawn = true
  const below = lines.slice(box.bottom + 1).filter(nonBlank)
  const footerRows = below.length
  if (hasBlockingWords(lines.slice(box.top))) return not('blocked', 'blocking-words', footerRows)
  if (below.some((l) => BLOCKING_ROW_RE.some((re) => re.test(l.text)))) return not('blocked', 'blocking-row', footerRows)
  if (below.length > MAX_FOOTER_ROWS) return not('no-prompt', 'footer-too-tall', footerRows)
  if (!onlyFooterBelow(lines, box.bottom)) return not('no-prompt', 'not-footer-row', footerRows)
  if (below.some((l) => VIM_COMMAND_MODE_RE.test(l.text))) return not('no-prompt', 'vim-mode', footerRows)
  return upReading(lines, box, below)
}

/** The reading of a prompt that is up, its box and the non-blank rows under
 *  it given: ready, or busy with a turn, and what the prompt holds. */
function upReading(lines: readonly ScreenRow[], box: { top: number; bottom: number }, below: readonly ScreenRow[]): ClaudeScreenReading {
  const text = promptText(lines.slice(box.top + 1, box.bottom))
  const busy = pointerDim(lines[box.top + 1])
    || lines.some((l) => BUSY_RE.test(l.text))
    || [...rowsAboveBox(lines, box.top), ...below].some((l) => BUSY_NEAR_RE.some((re) => re.test(l.text)))
  return { screen: busy ? 'busy' : 'ready', text, why: busy ? 'busy' : null, rows: lines.length, footerRows: below.length }
}

/** A box whose borders are not read as Claude Code's own: the lowest pointer
 *  row with a rule, however drawn, directly over it and one under it. */
function unreadBox(lines: readonly ScreenRow[]): { top: number; bottom: number } | null {
  for (let i = lines.length - 1; i > 0; i--) {
    if (!PROMPT_ROW_RE.test(lines[i].text)) continue
    if (!RULE_RUN_RE.test(lines[i - 1].text)) return null
    for (let j = i + 1; j < lines.length && j <= i + MAX_PROMPT_ROWS; j++) {
      if (RULE_RUN_RE.test(lines[j].text)) return { top: i - 1, bottom: j }
    }
    return null
  }
  return null
}

/** A row under the box drawn from its first column: a shell's, not the
 *  footer's, which is drawn in from it. */
const FIRST_COLUMN_RE = /^\S/
/** A shell prompt that may start a column in: a row holding a powerline separator, not drawn in as the footer is
 *  (a status line of the user's own with the same arrows is). */
const POWERLINE_PROMPT_RE = /^(?! {2}).*[\ue0b0-\ue0b6]/

/** #880: the reading the app TYPES by. A row under the box that it does not
 *  know, more rows there than any footer, or borders drawn another way do not
 *  stop it: it looks for a reason not to type, and only for that. A question
 *  or a picker, vim's command modes, a view of the history and no prompt at
 *  all stay reasons, as does the sign that the program has left: its own words
 *  on exit, or a row under the box in the first column or, not drawn as its
 *  footer, waiting for an answer or a command. The same as readClaudeScreenWhy everywhere else. */
export function readClaudeForTyping(lines: readonly ScreenRow[] | null | undefined): ClaudeScreenReading {
  const read = readClaudeScreenWhy(lines)
  if (read.why !== 'no-prompt-box' && read.why !== 'footer-too-tall' && read.why !== 'not-footer-row') return read
  const rows = lines as readonly ScreenRow[]
  const framed = promptBox(rows)
  const box = framed ?? unreadBox(rows)
  if (!box) return read
  // A box only guessed at is taken while it is empty: its rows of text may be
  // a picker's.
  if (!framed && promptText(rows.slice(box.top + 1, box.bottom)) !== '') return read
  const under = rows.slice(box.bottom + 1)
  const gone = under.some((l, i) => EXITED_RE.test(l.text)
    || (!(i === under.length - 1 && TMUX_STATUS_BAR_RE.test(l.text))
      && (FIRST_COLUMN_RE.test(l.text) || POWERLINE_PROMPT_RE.test(l.text) || (!FOOTER_ROW_RE.test(l.text) && WAITING_ROW_RE.test(l.text)))))
  if (gone || under.some((l) => BLOCKING_ROW_RE.some((re) => re.test(l.text)))) return read
  if (under.some((l) => VIM_COMMAND_MODE_RE.test(l.text))) return { ...read, why: 'vim-mode' }
  return upReading(rows, box, under.filter(nonBlank))
}

/** What Claude Code's live screen shows, and what its prompt holds when the
 *  prompt is up ('' for empty). */
export function readClaudeScreen(lines: readonly ScreenRow[] | null | undefined): { screen: ClaudeScreenKind; text: string } {
  const read = readClaudeScreenWhy(lines)
  return { screen: read.screen, text: read.text }
}

/** Why the screen does not show Claude Code's ready, EMPTY prompt (the one a
 *  marker or a status strip control is typed into), or null when it does. */
export function claudeReadyEmptyWhy(read: ClaudeScreenReading): ClaudeNotReadyWhy | null {
  if (read.why !== null) return read.why
  return read.text === '' ? null : 'text-at-prompt'
}

/** One log fragment for a reading that is not ready: its why word and its row
 *  counts, never any screen text (plan section 3.4, A15). */
export function claudeScreenWhyLog(why: ClaudeNotReadyWhy, read: Pick<ClaudeScreenReading, 'rows' | 'footerRows'>): string {
  return `${why} (${read.rows} rows read, ${read.footerRows} under the prompt box)`
}

/** A why word and its counts as the renderer's answer to main carries them,
 *  after its words for the user (claudeWhyTag), read back by claudeWhyOfTag. */
export interface ClaudeWhyTagged {
  why: ClaudeNotReadyWhy
  rows: number
  footerRows: number
}

/** The tag the renderer puts after a not-ready answer's words, so main's log
 *  names the rule that held a marker or a paste back (plan section 3.4). */
export function claudeWhyTag(why: ClaudeNotReadyWhy, read: Pick<ClaudeScreenReading, 'rows' | 'footerRows'>): string {
  return `(why: ${claudeScreenWhyLog(why, read)})`
}

const WHY_TAG_RE = /\(why: ([a-z-]{1,20}) \((\d{1,5}) rows read, (\d{1,5}) under the prompt box\)\)$/

/** The why word and counts at the end of an answer's words, or null: only a
 *  word CLAUDE_NOT_READY_WHYS lists is read back, never other text. */
export function claudeWhyOfTag(text: unknown): ClaudeWhyTagged | null {
  if (typeof text !== 'string' || text.length > 400) return null
  const m = WHY_TAG_RE.exec(text)
  if (!m || !(CLAUDE_NOT_READY_WHYS as readonly string[]).includes(m[1])) return null
  return { why: m[1] as ClaudeNotReadyWhy, rows: Number(m[2]), footerRows: Number(m[3]) }
}

/** A why word handed over as a value (the one a prompt
 *  button's refusal carries to the renderer), or null for anything that is
 *  not a word CLAUDE_NOT_READY_WHYS lists. */
export function claudeNotReadyWhyOf(value: unknown): ClaudeNotReadyWhy | null {
  return typeof value === 'string' && (CLAUDE_NOT_READY_WHYS as readonly string[]).includes(value) ? value as ClaudeNotReadyWhy : null
}

/** 2.1.3-beta.31 (plan S28): why a pasted picture was not seen, in plain
 *  words for the paste hint, by the why word of the last reading of the
 *  session's prompt. */
export const CLAUDE_NOT_READY_WORDS: Readonly<Record<ClaudeNotReadyWhy, string>> = {
  'no-rows': 'the app could not read the session\'s screen',
  'scrolled-back': 'the session was showing its history, not its prompt',
  'blocking-words': 'the session was asking a question',
  'no-prompt-box': 'the session\'s prompt was not on its screen',
  'blocking-row': 'the session was asking a question',
  'footer-too-tall': 'too many lines were under the session\'s prompt for the app to read it',
  'not-footer-row': 'other output was under the session\'s prompt',
  'vim-mode': 'the session\'s prompt was in vim\'s normal mode',
  busy: 'the session was busy with a turn',
  'text-at-prompt': 'something was already typed at the session\'s prompt',
}

/** Claude Code's notice that it installed an update of itself,
 *  which applies once it is started again ("Update installed", a separator,
 *  "/restart to apply" or "Restart to apply"), in any case and with the row
 *  wrapped where a narrow pane cuts it. 2.1.3-beta.34 (Restart session v2,
 *  D7): and its other wording, "Restart to update", on its own or after
 *  "Update installed" or "Update available" (the owner's second screen). */
const UPDATE_INSTALLED_RE = /\bupdate (?:installed|available)\b[^a-z0-9]{1,8}\/?restart to (?:apply|update)\b|\brestart to update\b/i

/** 2.1.3-beta.34 (Restart session v2, D3): Claude Code's footer count of the
 *  work it runs in the background ("2 background tasks", "1 background
 *  agent", "3 shells"), and the wait for background agents near its prompt. */
const BACKGROUND_COUNT_RE = /\b(\d{1,3}) (?:background (?:tasks?|agents?|shells?)|shells?|bash(?:es)?)\b/i
const BACKGROUND_WAIT_RE = /\bwaiting for (\d{1,3}) background agents? to finish\b/i

/**
 * Whether Claude Code's screen shows that it installed an
 * update of itself that applies once it is started again (the owner's
 * screen: "Update installed (a middle dot) /restart to apply"). Read only
 * in its footer: the rows under the prompt box drawn two columns in, as one
 * text, so a notice wrapped onto two rows still reads, and the same words in
 * the conversation above the prompt (a message that quotes them) never do.
 * False where no prompt box is drawn (a question or a picker is up).
 */
export function claudeUpdateInstalled(lines: readonly ScreenRow[] | null | undefined): boolean {
  if (!lines || lines.length === 0) return false
  const box = promptBox(lines)
  if (!box) return false
  const footer = lines.slice(box.bottom + 1, box.bottom + 1 + MAX_FOOTER_ROWS).filter((l) => FOOTER_ROW_RE.test(l.text)).map((l) => l.text.trim())
  return UPDATE_INSTALLED_RE.test(footer.join(' ').replace(/\s+/g, ' '))
}

/**
 * 2.1.3-beta.34 (Restart session v2, D3): how many background tasks Claude
 * Code's screen says it runs, read only in its footer (the rows under the
 * prompt box, as claudeUpdateInstalled reads them) and in the rows just
 * above the box (its wait for background agents); 0 where it says none, or
 * no prompt box is drawn. A restart ends them, so the warning names them.
 */
export function claudeBackgroundTasks(lines: readonly ScreenRow[] | null | undefined): number {
  if (!lines || lines.length === 0) return 0
  const box = promptBox(lines)
  if (!box) return 0
  const footer = lines.slice(box.bottom + 1, box.bottom + 1 + MAX_FOOTER_ROWS).filter((l) => FOOTER_ROW_RE.test(l.text)).map((l) => l.text.trim()).join(' ').replace(/\s+/g, ' ')
  const near = lines.slice(Math.max(0, box.top - BUSY_ROWS_ABOVE), box.top).map((l) => l.text.trim()).join(' ').replace(/\s+/g, ' ')
  const counted = BACKGROUND_COUNT_RE.exec(footer)
  const waited = BACKGROUND_WAIT_RE.exec(near) ?? BACKGROUND_WAIT_RE.exec(footer)
  return Math.max(counted ? Number(counted[1]) : 0, waited ? Number(waited[1]) : 0)
}

/** The monitors the footer counts, apart from its background tasks ("2 monitors"). */
const MONITOR_COUNT_RE = /\b(\d{1,3}) monitors?\b/i
/** The footer's count of shells by name ("1 shell", "2 bashes"). */
const SHELL_COUNT_RE = /\b(\d{1,3}) (?:background )?(?:shells?|bash(?:es)?)\b/i
/** A count of another kind, or of none: Claude Code names one kind only where all it counts are of it, else it says
 *  "background tasks". */
const OTHER_COUNT_RE = /\b\d{1,3} (?:(?:background|local|dynamic) )?(?:tasks?|agents?|workflows?|teams?|cloud sessions?|MCP tasks?)\b/i
/** A count of agents by name. */
const AGENT_COUNT_RE = /\b(\d{1,3}) (?:(?:background|local) )?agents?\b/i
/** The counts of agents and of workflows by name. */
const AGENTS_COUNT_RE = /\b\d{1,3} (?:(?:background|local|dynamic) )?(?:agents?|workflows?)\b/gi
/** Every count the footer's count rows hold, of any kind: its total is their sum. */
const ANY_COUNT_RE = /\b(\d{1,3}) (?:(?:background|local|dynamic) )?(?:tasks?|agents?|workflows?|teams?|cloud sessions?|MCP tasks?|shells?|bash(?:es)?|monitors?)\b/gi
/** The footer's hint that there is something to manage (a down arrow and these words). */
const MANAGE_RE = /\u2193 to manage\b/i
/** A wait for workflows near the prompt, beside the one for agents (BACKGROUND_WAIT_RE). */
const WORKFLOW_WAIT_RE = /\bwaiting for \d{1,3} (?:dynamic )?workflows? to finish\b/i
/** A task row under the footer, led by its mark: its words are the session's own, and count nothing. */
const TASK_ROW_RE = /^[\u25c9\u25cb\u25cf\u25ef] /
/** The footer row that carries the counts, by how it starts (no row of a list in the footer's place starts so): the
 *  mode's name behind its glyph, the shortcuts hint, vim's mode mark, or a count. */
const COUNT_ROW_RE = /^(?:(?:[^ -~]{1,2}|>>|\|\|) )?(?:(?:(?:auto-)?accept edits|(?:auto|plan|manual|delegate) mode|bypass permissions|don.t ask) on\b|\? for shortcuts\b|-- [A-Z][A-Z ]* --|\d{1,3} (?:(?:background|local) (?:tasks?|agents?|shells?|workflows?)|(?:dynamic )?workflows?|cloud sessions?|MCP tasks?|shells?|bash(?:es)?|monitors?)\b)/
/** A row cut short by a narrow pane: an ellipsis ends its left part, or a count drawn further right. */
const countCut = (row: string): boolean => row.split(/ {2,}/).some((part, i) => part.endsWith('\u2026') && (i === 0 || /^\d/.test(part)))

/**
 * 2.1.3-beta.44: what Claude Code's screen says runs under the session.
 *
 * By kind: the shells and monitors its footer counts, and agents where it
 * counts them by that name. A kind the footer does not name is none only where
 * the row that carries the count is drawn whole and counts no other kind (or
 * agents and workflows alone, by name: no shell and no monitor then), else null
 * (a menu, the help or a file list in its place, a cut row, "background
 * tasks").
 *
 * `whole`: `total` is Claude Code's own count of everything that runs, a
 * workflow as one, and 0 says nothing runs. So where the count row is drawn
 * whole and either counts agents, workflows or tasks ("7 background tasks"),
 * or lists none of them under the footer: no task row, no wait for one near the
 * prompt and no "to manage" hint with no count. A version that lists them there
 * without counting them speaks only of its shells and monitors.
 *
 * All 0 after its own words as it exits to a shell. null where no prompt box is
 * drawn (another view, a shell's prompt); undefined where a question or a picker stands in its place, as it says nothing
 * of what runs, and the program is there.
 */
export function claudeRunningOnScreen(lines: readonly ScreenRow[] | null | undefined): ScreenRunning | null | undefined {
  if (!lines || lines.length === 0) return null
  const box = promptBox(lines)
  if (lines.slice(box ? box.bottom + 1 : 0).some((l) => EXITED_RE.test(l.text))) return { agents: 0, shells: 0, watchers: 0, total: 0, whole: true }
  if (!box) {
    const last = lines.filter(nonBlank).slice(-QUESTION_KEYS_ROWS)
    // A shell's prompt under it says the program is gone.
    return hasBlockingWords(last) && !WAITING_ROW_RE.test(last[last.length - 1].text) ? undefined : null
  }
  const rows = lines.slice(box.bottom + 1, box.bottom + 1 + MAX_FOOTER_ROWS).filter((l) => FOOTER_ROW_RE.test(l.text)).map((l) => l.text.trim())
  const under = rows.filter((text) => !TASK_ROW_RE.test(text))
  const footer = under.join(' ').replace(/\s+/g, ' ')
  const shells = SHELL_COUNT_RE.exec(footer)?.[1]
  const watchers = MONITOR_COUNT_RE.exec(footer)?.[1]
  const at = under.findIndex((row) => COUNT_ROW_RE.test(row))
  // The rows from that one on: a count the pane wrapped onto the next row may be the cut one.
  const counts = at >= 0 && !under.slice(at).some(countCut) ? under.slice(at).join(' ').replace(/\s+/g, ' ') : null
  const agents = counts === null ? undefined : AGENT_COUNT_RE.exec(counts)?.[1]
  const own = counts === null ? 0 : Array.from(counts.matchAll(ANY_COUNT_RE), (m) => Number(m[1])).reduce((sum, n) => sum + n, 0)
  // Where all it counts are agents and workflows by name, none of it is a shell or a monitor either.
  const agentsAlone = counts !== null && own > 0 && counts.replace(AGENTS_COUNT_RE, '').search(ANY_COUNT_RE) < 0
  const unnamed = counts !== null && (agentsAlone || !OTHER_COUNT_RE.test(footer)) ? 0 : null
  const near = lines.slice(Math.max(0, box.top - BUSY_ROWS_ABOVE), box.top).map((l) => l.text.trim()).join(' ').replace(/\s+/g, ' ')
  const waited = Number((BACKGROUND_WAIT_RE.exec(near) ?? BACKGROUND_WAIT_RE.exec(footer))?.[1] ?? 0)
  const listedBelow = rows.length > under.length || (own === 0 && (MANAGE_RE.test(footer) || WORKFLOW_WAIT_RE.test(near)))
  const whole = counts !== null && waited <= own && (OTHER_COUNT_RE.test(counts) || !listedBelow)
  return {
    agents: agents === undefined ? null : Number(agents),
    shells: shells === undefined ? unnamed : Number(shells),
    watchers: watchers === undefined ? unnamed : Number(watchers),
    total: whole ? own : Math.max(own, claudeBackgroundTasks(lines) + Number(watchers ?? 0)),
    ...(whole ? { whole: true as const } : {}),
  }
}

/** A row that says a wait for agents and gives no other sign of a turn. */
const waitAlone = (text: string): boolean => BUSY_NEAR_RE[1].test(text) && !BUSY_NEAR_RE[0].test(text) && !BUSY_RE.test(text)

/**
 * QWARN40: whether Claude Code's screen shows a turn running (the busy reading
 * of readClaudeScreen: its busy row, or the dim pointer). The close dialog and
 * the Restart warning say "working" by it (renderer/lib/sessionSign.ts, through
 * the descriptor's turnOnScreen). False for a ready prompt, a question or a
 * picker, and where no prompt box is drawn. `silentAtLimit`: the account ran
 * out and the tab has printed nothing since, so a row that only says it waits
 * for agents was left there.
 */
export function claudeTurnOnScreen(lines: readonly ScreenRow[] | null | undefined, silentAtLimit = false): boolean {
  const read = silentAtLimit ? lines?.map((l) => (waitAlone(l.text) ? { ...l, text: '', typed: '' } : l)) : lines
  return readClaudeScreen(read).screen === 'busy'
}

/** How many of Claude Code's image placeholders ("[Image #N]") a prompt's
 *  text holds (ADR-032: the clipboard paste reads a new one after its key,
 *  from the session's terminal view on this computer and from the holder's
 *  screen in a tab through the session helper on its machine). */
export function claudeImagePlaceholders(text: string): number {
  return (text.match(/\[Image #\d{1,3}\]/g) ?? []).length
}

/** The image placeholders Claude Code's prompt holds on a screen, or null
 *  when no prompt box is found there (ready, or busy with a turn): a
 *  question, a picker, the history view or anything else. */
export function claudePromptImages(lines: readonly ScreenRow[] | null | undefined): number | null {
  const read = readClaudeScreen(lines)
  return read.screen === 'ready' || read.screen === 'busy' ? claudeImagePlaceholders(read.text) : null
}

// #882: auto mode's "Run anyway?" box, drawn above the prompt box when Claude Code stops without a command auto mode blocked.
// It leaves the prompt free and no hook tells of it. It is one run of rows with no blank row in it, right above the prompt box:
// its question first, at the start of its row (after an indent or one mark of a frame), the reason's words with their colon, and
// its row of keys last, a row under the question's that begins with a key. A reply that speaks of it, or the same words in a
// draft or under the prompt, is no box.
const CARD_QUESTION_RE = /^(?:Run anyway\?|Allow Claude to run this command\?)/
const CARD_REASON_RE = /(?:Auto mode blocked it|Blocked by auto mode):/
/** A key of the box, ctrl+x and one letter: any letter, as a release may add or change one. */
const CARD_KEY_RE = /\bctrl\+x [a-z](?![a-z+])/i
/** A row that begins with a key, as the box's row of keys does: a key named in a sentence is none. */
const CARD_KEY_ROW_RE = /^ctrl\+x [a-z](?![a-z+])/i
/** The keys are on one of this many of the box's last rows: their row may wrap. */
const CARD_KEY_ROWS = 3
/** The rows above the prompt box the box may take. */
const CARD_ROWS_MAX = 24
/** A row of nothing but a frame's side or edge (a blank row is another thing: it ends the box). */
const CARD_BARE_ROW_RE = /^[\s|\u2500-\u257f\u23a1-\u23a6]*$/
/** A row's indent and the mark of the box's frame. */
const CARD_MARK_RE = /^\s*(?:[+|\u2500-\u257f\u23a1-\u23a6]\s*)?/

/** What a canvas note held by that box answers, for the log: the window's reading and the session helper's alike. */
export const CLAUDE_QUESTION_OVER_PROMPT = 'a question over the prompt'

/** Whether auto mode's "Run anyway?" box stands above the screen's prompt box. */
export function claudeRunAnywayBox(lines: readonly ScreenRow[] | null | undefined): boolean {
  const box = lines ? promptBox(lines) : null
  if (!lines || !box) return false
  const run: string[] = []
  let bands = 0
  for (let i = box.top - 1; i >= 0; i--) {
    const row = lines[i].text
    // The band an app's own mod draws above the prompt (the Ask Conductor line).
    if (!run.length && bands < BAND_ROWS_MAX && BAND_ROW_RE.test(row)) { bands++; continue }
    if (!row.trim()) { if (run.length) break; continue }
    if (box.top - i > CARD_ROWS_MAX) return false
    if (!CARD_BARE_ROW_RE.test(row)) run.unshift(row.replace(CARD_MARK_RE, ''))
  }
  const words = run.join(' ')
  return CARD_QUESTION_RE.test(words) && CARD_REASON_RE.test(words)
    && run.some((r, i) => i > 0 && CARD_KEY_ROW_RE.test(r)) && run.slice(-CARD_KEY_ROWS).some((r) => CARD_KEY_RE.test(r))
}
