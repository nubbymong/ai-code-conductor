/**
 * Smart copy (plan 2.1.3-beta.32, D53; planning #563).
 *
 * Claude Code and the second CLI break a long line themselves: each row they
 * go on to is a line of its own to xterm, after the CLI's own newline and its
 * continuation indent. Fact F15 (tests/fixtures/b32-capture/, run 48072645785)
 * measured it at 80 and at 120 columns, in prose, in a code block and on a `!`
 * line: xterm wraps none of those rows. xterm's own copy joins only the rows it
 * wrapped itself, so a long command copied from a tab came out as pieces, and
 * pasted it ran as pieces.
 *
 * `smartCopy` is the pure part: the selected rows, the terminal's width and
 * the tab's CLI's row of the table (`TuiWrap`; TerminalView keys the rows by
 * provider) in, the copied text out. Two rows are joined only when BOTH hold:
 *  1. what the CLI moves to a row whole could not have fitted on the row
 *     before it, inside the CLI's wrap width (the terminal's width less its
 *     right margin). That is the next row's first word; for a CLI that breaks
 *     after a mark (F15: the second CLI), its first piece, up to and including
 *     the first mark it can cut after (below, at NO_CUT_AFTER_SLASH). After a
 *     space it needed one cell more; right after a mark (a row that ends in a
 *     mark the CLI can cut after, and a next row whose first character that
 *     cut can go on with) none;
 *  2. the next row starts with the CLI's continuation indent: exactly that
 *     many spaces, then a character.
 * The indent is dropped. A space goes between the two unless the CLI broke
 * inside a word: after a mark, or at the wrap width in a word (a piece) longer
 * than a row has room for. F15 is why "filled to the width" alone is not
 * enough: Claude Code's row 11 at 80 columns ends at column 80 with `-Filter`,
 * and `b32.log` starts the next row; only the long token is cut at the width,
 * and it is longer than a row.
 *
 * Never joined: a row the CLI drew rather than wrote (a rule, a box, a
 * table's borders, a tool result's corner) on either side. A tab with no row
 * (Terminal only) gets no join: xterm's own text. A blank row, a row that ends
 * short, and a line that only starts with a long word stay as they are.
 *
 * What the screen cannot tell (each pinned in smart-copy.test.ts):
 *  - a line that ends near the width, followed by a line of its own that
 *    starts at the indent with a word too long for the gap left, draws the
 *    same rows as one line wrapped, at any width. In a reply every line sits
 *    at the indent, a code block's included, so those two lines join. F15's
 *    code block at 80 columns is that case (its `-AutoSize` row ends at column
 *    76, and `Write-Output` starts its second line);
 *  - for a CLI that breaks after a mark, a break at the space after a word
 *    that ends in a mark (`src/ dest/`, `./ dist`) draws the same rows as a
 *    cut after the mark inside one word: it joins with no space;
 *  - a word exactly as long as a row has room for, filling a row from the
 *    indent, draws the same rows as a longer word cut at the width: the next
 *    row's first word joins it with no space.
 *
 * "Copy one line" (`oneLine`) is the user's own choice: every selected line
 * trimmed, joined with single spaces, whatever the table says. "Copy as
 * shown" (`copySelectionAsShown`) is the other: xterm's own text, as every
 * copy was before smart copy, for what the screen cannot tell.
 */

/** How one CLI breaks a long line of its own (fact F15). */
export interface TuiWrap {
  /** Columns the CLI leaves free at the right edge: it wraps at the
   *  terminal's width less these. */
  readonly margin: number
  /** Spaces the CLI starts each row it goes on to with. */
  readonly indent: number
  /** It also breaks inside a word, right after a mark (`-` or `/`). */
  readonly breaksAfterMark: boolean
}

/** Claude Code 2.1.332, at 80 and 120 columns (F15). */
export const CLAUDE_CODE_WRAP: TuiWrap = Object.freeze({ margin: 0, indent: 2, breaksAfterMark: false })

/** The second CLI, its pinned version, at 80 and 120 columns (F15): its `!`
 *  line's second row ends after `/` at column 79, and the long token's first
 *  row after its `-` at column 11. */
export const SECOND_CLI_WRAP: TuiWrap = Object.freeze({ margin: 0, indent: 2, breaksAfterMark: true })

/*
 * Where the second CLI cuts inside a word. F15 saw it cut after `-` and `/`;
 * the rule is its line breaker's. Its pinned version wraps with textwrap
 * 0.16.2: first fit, the Unicode line-break rules (UAX #14, textwrap's default
 * word separator) and the hyphen splitter. textwrap drops UAX #14's breaks
 * after `-` and splits at a `-` only between two letters or digits. A break
 * after `/` (UAX #14's class SY) does not depend on what comes before it, a
 * space included (LB13 forbids a break between a space and `/`, so a row can
 * end in ` /` only after a cut, or at a space after it). It is blocked only
 * before a digit (LB25, SY x NU), before `. , : ; ! ? ) ] }` and `/` (LB13),
 * before a quote (LB19), and before `-` or `|` (LB21).
 */
const WORD_CHAR = /[\p{L}\p{N}]/u
const NO_CUT_AFTER_SLASH = /[\p{Nd}.,:;!?)\]}\/"'\p{Pi}\p{Pf}|-]/u
/** What a CLI draws rather than writes: box drawing and block elements (a
 *  rule, a prompt's box, a table's borders) and Claude Code's tool-result
 *  corner. Never a line's text, so never joined. */
const DRAWING = /[\u23bf\u2500-\u259f]/u
const NBSP = /\u00a0/g

/** One selected row of the terminal. */
export interface CopyRow {
  /** The whole row, one entry per cell from column 0: the cell's character,
   *  '' for the second cell of a wide character, ' ' for an empty cell. */
  readonly cells: readonly string[]
  /** The part of the row that is selected, as xterm's own copy takes it. */
  readonly text: string
  /** xterm wrapped this row on from the row above: one line, as xterm
   *  copies it. */
  readonly wrapped: boolean
}

interface Measure {
  /** Cells up to and including the row's last one that is not blank; 0 for
   *  a blank row. */
  readonly end: number
  /** Blank cells before the row's first character. */
  readonly indent: number
  /** Cells of the row's first word, after the indent. */
  readonly first: number
  /** Cells of the row's first piece: its first word up to and including the
   *  first mark the CLI can cut after (`cutAt`). */
  readonly firstPiece: number
  /** Cells of the row's last word. */
  readonly last: number
  /** Cells of the row's last piece: its last word from just after the last
   *  mark the CLI can cut after, inside the row. */
  readonly lastPiece: number
  /** The row's last character, when it is a mark the CLI can cut after as far
   *  as the row shows (`markEnds`): whether it did depends on the next row's
   *  first character (`goesOn`). */
  readonly lastMark: string | undefined
  /** The row's first character after the indent. */
  readonly firstChar: string | undefined
  /** The row's last character, or its first, is drawing. */
  readonly drawnEnd: boolean
  readonly drawnStart: boolean
}

/** The character before cell `i`, past the second cells of wide ones. */
function charBefore(cells: readonly string[], i: number): string | undefined {
  let j = i - 1
  while (j >= 0 && cells[j] === '') j--
  return j >= 0 ? cells[j] : undefined
}

/** The character after cell `i`. */
function charAfter(cells: readonly string[], i: number): string | undefined {
  let j = i + 1
  while (j < cells.length && cells[j] === '') j++
  return j < cells.length ? cells[j] : undefined
}

/** Cell `i` is a mark the second CLI can cut after, as far as what comes
 *  before it says: `-` right after a letter or a digit, `/` after anything. */
function markEnds(cells: readonly string[], i: number): boolean {
  if (cells[i] === '/') return true
  return cells[i] === '-' && WORD_CHAR.test(charBefore(cells, i) ?? ' ')
}

/** A cut after `mark` can go on with `next`: for `-`, a letter or a digit;
 *  for `/`, any character but a space and those UAX #14 keeps on the row. */
function goesOn(mark: string, next: string | undefined): boolean {
  if (next === undefined || next === ' ' || next === '') return false
  return mark === '-' ? WORD_CHAR.test(next) : !NO_CUT_AFTER_SLASH.test(next)
}

/** The second CLI can cut right after cell `i`, the cell after it in the
 *  same row: one test for the first piece, the last piece and the join. */
function cutAt(cells: readonly string[], i: number): boolean {
  return markEnds(cells, i) && goesOn(cells[i], charAfter(cells, i))
}

function measure(cells: readonly string[]): Measure {
  let end = cells.length
  while (end > 0 && cells[end - 1] === ' ') end--
  let indent = 0
  while (indent < end && cells[indent] === ' ') indent++
  let first = 0
  while (indent + first < end && cells[indent + first] !== ' ') first++
  let firstPiece = 0
  while (firstPiece < first) {
    firstPiece++
    if (cutAt(cells, indent + firstPiece - 1)) break
  }
  let last = 0
  while (end - last > indent && cells[end - last - 1] !== ' ') last++
  let lastPiece = 0
  while (lastPiece < last && !(lastPiece > 0 && cutAt(cells, end - lastPiece - 1))) lastPiece++
  const lastChar = end === 0 ? undefined : cells[end - 1] === '' ? charBefore(cells, end - 1) : cells[end - 1]
  const firstChar = end === 0 ? undefined : cells[indent]
  return {
    end, indent, first, firstPiece, last, lastPiece,
    lastMark: end > 0 && markEnds(cells, end - 1) ? cells[end - 1] : undefined,
    firstChar,
    drawnEnd: lastChar !== undefined && DRAWING.test(lastChar),
    drawnStart: firstChar !== undefined && DRAWING.test(firstChar),
  }
}

/** How the next row goes on from the row before it: joined with a space,
 *  joined with nothing (a word the CLI cut), or not at all. */
type Join = 'space' | 'tight' | null

function joinOf(prev: Measure, next: Measure, wrapWidth: number, wrap: TuiWrap): Join {
  if (prev.end === 0 || next.end === 0) return null
  // Condition 2: the CLI's continuation indent, exactly.
  if (next.indent !== wrap.indent) return null
  // A rule, a box or a table the CLI drew is not a line it wrapped.
  if (prev.drawnEnd || next.drawnStart) return null
  // What the CLI moves to the next row whole: a word, or a piece of one.
  const first = wrap.breaksAfterMark ? next.firstPiece : next.first
  const last = wrap.breaksAfterMark ? prev.lastPiece : prev.last
  // Condition 1 for a cut right after a mark: the piece could not have fitted
  // with no space before it.
  if (wrap.breaksAfterMark && prev.lastMark !== undefined && goesOn(prev.lastMark, next.firstChar) && prev.end + first > wrapWidth) return 'tight'
  // Condition 1 for a break at a space: not with the space either.
  if (prev.end + 1 + first <= wrapWidth) return null
  // A word is cut at the width only when it is longer than a row has room
  // for; a word that merely ended there keeps the space after it.
  if (prev.end >= wrapWidth && last + first > wrapWidth - wrap.indent) return 'tight'
  return 'space'
}

/**
 * D53: the selected rows as one text, `\n` between its lines. `cols` is the
 * terminal's width; `wrap` is the tab's CLI's row, `undefined` for a tab with
 * none (then the text is xterm's own).
 */
export function smartCopy(rows: readonly CopyRow[], cols: number, wrap: TuiWrap | undefined): string {
  const lines: string[] = []
  let prev: Measure | null = null
  for (const row of rows) {
    const now = measure(row.cells)
    const join = wrap && prev && lines.length > 0 && !row.wrapped ? joinOf(prev, now, cols - wrap.margin, wrap) : null
    if (lines.length === 0) {
      lines.push(row.text)
    } else if (row.wrapped) {
      lines[lines.length - 1] += row.text
    } else if (join && wrap) {
      const rest = row.text.slice(wrap.indent)
      const head = lines[lines.length - 1].trimEnd()
      lines[lines.length - 1] = head + (join === 'space' && rest ? ' ' : '') + rest
    } else {
      lines.push(row.text)
    }
    prev = now
  }
  return lines.join('\n')
}

/** "Copy one line": every line of `text` (xterm's own copy) trimmed, the
 *  blank ones left out, joined with single spaces. */
export function oneLine(text: string): string {
  return text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '').join(' ')
}

/** The part of xterm's buffer cell the reader needs. */
export interface CopyCell {
  getChars(): string
  getWidth(): number
}

/** The part of xterm's buffer line the reader needs. */
export interface CopyBufferLine {
  readonly isWrapped: boolean
  translateToString(trimRight?: boolean, startColumn?: number, endColumn?: number): string
  /** With `cell`, xterm fills that cell in place of a new one. */
  getCell(x: number, cell?: CopyCell): CopyCell | undefined
}

/** The part of xterm's Terminal the reader needs. */
export interface CopyTerminal {
  readonly cols: number
  readonly buffer: { readonly active: { getLine(y: number): CopyBufferLine | undefined; getNullCell(): CopyCell } }
  getSelection(): string
  getSelectionPosition(): { start: { x: number; y: number }; end: { x: number; y: number } } | undefined
}

/** `into` is the one cell every cell of the selection is read into
 *  (`getNullCell()`), so a long selection allocates no cell per cell. */
function cellsOf(line: CopyBufferLine, cols: number, into: CopyCell): string[] {
  // A row of printable ASCII that fills every column: one character a cell.
  const whole = line.translateToString(false)
  if (whole.length === cols && /^[\x20-\x7e]*$/.test(whole)) return whole.split('')
  const cells: string[] = []
  for (let x = 0; x < cols; x++) {
    const cell = line.getCell(x, into)
    if (!cell) cells.push(' ')
    else if (cell.getWidth() === 0) cells.push('')
    else cells.push(cell.getChars().replace(NBSP, ' ') || ' ')
  }
  return cells
}

/** The selected rows, read the way xterm's own copy reads them
 *  (SelectionService.selectionText: the first row from the selection's start
 *  column, the last to its end column, trailing empty cells left out). */
export function selectedRows(term: CopyTerminal): CopyRow[] | null {
  const at = term.getSelectionPosition()
  if (!at) return null
  const rows: CopyRow[] = []
  const into = term.buffer.active.getNullCell()
  for (let y = at.start.y; y <= at.end.y; y++) {
    const line = term.buffer.active.getLine(y)
    if (!line) return null
    const from = y === at.start.y ? at.start.x : 0
    const to = y === at.end.y ? at.end.x : undefined
    rows.push({
      cells: cellsOf(line, term.cols, into),
      text: line.translateToString(true, from, to).replace(NBSP, ' '),
      wrapped: y !== at.start.y && line.isWrapped,
    })
  }
  return rows
}

/** Copy, smart: the terminal's selection as `smartCopy` joins it, with the
 *  line break xterm's own copy uses. xterm's own text when the tab has no
 *  row, or when the rows read here are not exactly what xterm copies (a
 *  column selection, say). */
export function copySelection(term: CopyTerminal, wrap: TuiWrap | undefined): string {
  const raw = term.getSelection()
  if (!raw || !wrap) return raw
  const rows = selectedRows(term)
  const eol = raw.includes('\r\n') ? '\r\n' : '\n'
  if (!rows || smartCopy(rows, term.cols, undefined).split('\n').join(eol) !== raw) return raw
  return smartCopy(rows, term.cols, wrap).split('\n').join(eol)
}

/** "Copy one line" from the terminal's selection. */
export function copySelectionOneLine(term: Pick<CopyTerminal, 'getSelection'>): string {
  return oneLine(term.getSelection())
}

/** "Copy as shown": the terminal's selection exactly as xterm copies it, its
 *  rows and its line break, as every copy path did before smart copy. */
export function copySelectionAsShown(term: Pick<CopyTerminal, 'getSelection'>): string {
  return term.getSelection()
}
