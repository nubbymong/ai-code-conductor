/**
 * Reading Claude Code's TUI from its screen. Pure: the rows of a terminal's
 * live screen in, what they show out. The status strip's Compact, model and
 * effort controls type into Claude Code only when this reads its ready, empty
 * prompt (src/renderer/lib/claudePrompt.ts), the rule the strip keeps for the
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
  const not = (screen: ClaudeScreenKind, why: Exclude<ClaudeNotReadyWhy, 'text-at-prompt'>, footerRows = 0, text = ''): ClaudeScreenReading => ({ screen, text, why, rows, footerRows })
  if (!lines || lines.length === 0) return not('no-prompt', 'no-rows')
  if (lines.slice(0, 2).some((l) => COPY_MODE_POSITION_RE.test(l.text))) return not('scrolled-back', 'scrolled-back')
  const box = promptBox(lines)
  if (!box) return hasBlockingWords(lines) ? not('blocked', 'blocking-words') : not('no-prompt', 'no-prompt-box')
  if (hasBlockingWords(lines.slice(box.top))) return not('blocked', 'blocking-words')
  const below = lines.slice(box.bottom + 1).filter(nonBlank)
  const footerRows = below.length
  if (below.some((l) => BLOCKING_ROW_RE.some((re) => re.test(l.text)))) return not('blocked', 'blocking-row', footerRows)
  if (below.length > MAX_FOOTER_ROWS) return not('no-prompt', 'footer-too-tall', footerRows)
  if (!onlyFooterBelow(lines, box.bottom)) return not('no-prompt', 'not-footer-row', footerRows)
  if (below.some((l) => VIM_COMMAND_MODE_RE.test(l.text))) return not('no-prompt', 'vim-mode', footerRows)
  const text = promptText(lines.slice(box.top + 1, box.bottom))
  if (pointerDim(lines[box.top + 1])) return not('busy', 'busy', footerRows, text)
  if (lines.some((l) => BUSY_RE.test(l.text))) return not('busy', 'busy', footerRows, text)
  const near = [...rowsAboveBox(lines, box.top), ...below]
  if (near.some((l) => BUSY_NEAR_RE.some((re) => re.test(l.text)))) return not('busy', 'busy', footerRows, text)
  return { screen: 'ready', text, why: null, rows, footerRows }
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

/**
 * QWARN40: whether Claude Code's screen shows a turn running (the busy reading
 * of readClaudeScreen: its busy row, or the dim pointer). The close dialog and
 * the Restart warning say "working" by it (renderer/lib/sessionSign.ts, through
 * the descriptor's turnOnScreen). False for a ready prompt, a question or a
 * picker, and where no prompt box is drawn.
 */
export function claudeTurnOnScreen(lines: readonly ScreenRow[] | null | undefined): boolean {
  return readClaudeScreen(lines).screen === 'busy'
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

// ---------------------------------------------------------------------------
// Claude Code's exit question (issue 803).
//
// With background work running (a background shell, a Monitor, a background
// agent or workflow, a scheduled task) `/exit` does not end Claude Code. It
// replaces the prompt with a question and waits (2.1.351 on a headless pane,
// CI run 50233665447; in the CLI since 2.1.203):
//
//   Background work is running
//   The following will stop when you exit:
//   shell . qx background
//   > 1. Exit and stop tasks
//     2. Move to background and exit
//     3. Stay
//   enter to confirm . esc to cancel
//
// The quit's keys stopped at `/exit`, so a tab with such work waited out the
// 5 s cap and was killed. Answering it is Enter on choice 1, the only choice
// that leaves nothing running (choice 2 hands the session to a background
// worker that outlives the app), and Enter typed into anything else is a risk
// (a permission question's "Yes"), so this reads the screen strictly and
// fails closed: only this question, only with choice 1 marked, only as the
// last thing drawn.
// ---------------------------------------------------------------------------

/** The question's title row, the whole row. */
const EXIT_QUESTION_HEADER_RE = new RegExp(`^[ ${NO_BREAK_SPACE}]{0,4}Background work is running *$`)
/** Its last row, the key hint: "enter to confirm", one mark (a middle dot), "esc to cancel". */
const EXIT_QUESTION_HINT_RE = new RegExp(`^[ ${NO_BREAK_SPACE}]{0,4}enter to confirm [^\\w\\s]{1,2} esc to cancel *$`, 'i')
/** A choice with the pointer on it: "> 1. Exit and stop tasks" (the pointer is U+276F, or ">"). */
const EXIT_CHOICE_MARKED_RE = new RegExp(`^[ ${NO_BREAK_SPACE}]{0,4}[${POINTER}>][ ${NO_BREAK_SPACE}](\\d{1,2})\\. (\\S.*?) *$`)
/** A choice without it: its number, drawn where the marked one's pointer is. */
const EXIT_CHOICE_RE = new RegExp(`^[ ${NO_BREAK_SPACE}]{1,8}(\\d{1,2})\\. (\\S.*?) *$`)
/** A row led by the pointer: a picker's focused row, never one of the tasks listed. */
const POINTER_LED_RE = new RegExp(`^[ ${NO_BREAK_SPACE}]{0,4}[${POINTER}>]`)
/** How many tasks it may list before its choices, and how many rows under its title in all. */
const EXIT_QUESTION_MAX_TASK_ROWS = 24
const EXIT_QUESTION_MAX_ROWS = EXIT_QUESTION_MAX_TASK_ROWS + 8
/** The marked choice that is answered. */
const EXIT_QUESTION_ANSWER = '1. Exit and stop tasks'

/**
 * Whether the question's title row ("Background work is running", the whole
 * row) is anywhere on the screen, whatever else is drawn. Only for the one
 * line the quit logs when its cap kills a tab it did not answer (ExitKey's
 * titleOnScreen): with readClaudeExitQuestion false, a title seen is a reader
 * to look at, a title not seen is a screen that never showed the question.
 * A yes or no; never a row of the screen.
 */
export function claudeExitQuestionTitleShown(lines: readonly ScreenRow[] | null | undefined): boolean {
  if (!lines || lines.length === 0) return false
  return lines.some((l) => EXIT_QUESTION_HEADER_RE.test(l.text))
}

/**
 * Whether Claude Code's screen shows its exit question ("Background work is
 * running") with "1. Exit and stop tasks" marked, so that Enter answers it.
 * True only when the LAST title row is followed, with nothing else drawn
 * below it but blank rows, by the tasks it lists (rows not led by a pointer),
 * two or more numbered choices of which exactly one is marked, that one being
 * "1. Exit and stop tasks", and the key hint as the last row. False for any
 * other marked choice, a prompt box, a permission question, an
 * AskUserQuestion dialog, a history view (tmux's copy mode), the words quoted
 * in the conversation with anything under them, and a screen cut before the
 * question is whole.
 */
export function readClaudeExitQuestion(lines: readonly ScreenRow[] | null | undefined): boolean {
  if (!lines || lines.length === 0) return false
  if (lines.slice(0, 2).some((l) => COPY_MODE_POSITION_RE.test(l.text))) return false
  let head = -1
  for (let i = lines.length - 1; i >= 0; i--) {
    if (EXIT_QUESTION_HEADER_RE.test(lines[i].text)) { head = i; break }
  }
  if (head < 0) return false
  let end = lines.length
  while (end > head + 1 && lines[end - 1].text.trim() === '') end--
  const body = lines.slice(head + 1, end)
  if (body.length < 3 || body.length > EXIT_QUESTION_MAX_ROWS) return false
  if (!EXIT_QUESTION_HINT_RE.test(body[body.length - 1].text)) return false
  const rows = body.slice(0, -1)
  const first = rows.findIndex((l) => EXIT_CHOICE_MARKED_RE.test(l.text) || EXIT_CHOICE_RE.test(l.text))
  if (first < 0 || first > EXIT_QUESTION_MAX_TASK_ROWS) return false
  if (rows.slice(0, first).some((l) => POINTER_LED_RE.test(l.text))) return false
  let choices = 0
  let marked = 0
  let answer = ''
  for (const l of rows.slice(first)) {
    if (l.text.trim() === '') continue
    const m = EXIT_CHOICE_MARKED_RE.exec(l.text)
    if (m) { marked++; choices++; answer = `${m[1]}. ${m[2]}`; continue }
    if (!EXIT_CHOICE_RE.test(l.text)) return false
    choices++
  }
  return choices >= 2 && marked === 1 && answer === EXIT_QUESTION_ANSWER
}
