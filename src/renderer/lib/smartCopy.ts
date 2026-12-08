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
 *  1. the next row's first word could not have fitted on the row before it,
 *     inside the CLI's wrap width (the terminal's width less its right
 *     margin). For a CLI that breaks after a mark, a row that ends in a mark
 *     counts as filled;
 *  2. the next row starts with the CLI's continuation indent: exactly that
 *     many spaces, then a character.
 * The indent is dropped. A space goes between the two unless the CLI broke
 * inside a word: after a mark, or at the wrap width in a word longer than a
 * row has room for. F15 is why "filled to the width" alone is not enough:
 * Claude Code's row 11 at 80 columns ends at column 80 with `-Filter`, and
 * `b32.log` starts the next row; only the long token is cut at the width,
 * and it is longer than a row.
 *
 * A tab with no row (Terminal only) gets no join: xterm's own text. A blank
 * row, a row that ends short, the lines of a code block and a line that only
 * starts with a long word stay as they are.
 *
 * What the screen cannot tell: a line that ends within one word of the width,
 * followed by a line of its own that starts at the indent with a word too long
 * for that gap, draws the same rows as one line wrapped. F15's code block at
 * 80 columns is that case (its `-AutoSize` row ends at column 76, and
 * `Write-Output` starts its second line): those two lines join.
 *
 * "Copy one line" (`oneLine`) is the user's own choice: every selected line
 * trimmed, joined with single spaces, whatever the table says.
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

/** The marks F15 saw the second CLI break after. */
const MARKS: ReadonlySet<string> = new Set(['-', '/'])
const WORD_CHAR = /[\p{L}\p{N}]/u
const NBSP = / /g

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
  /** Cells of the row's last word. */
  readonly last: number
  /** The row ends in a mark right after a letter or a digit: where a CLI that
   *  breaks after a mark cuts a word. */
  readonly endsInMark: boolean
}

function measure(cells: readonly string[]): Measure {
  let end = cells.length
  while (end > 0 && cells[end - 1] === ' ') end--
  let indent = 0
  while (indent < end && cells[indent] === ' ') indent++
  let first = 0
  while (indent + first < end && cells[indent + first] !== ' ') first++
  let last = 0
  while (end - last > indent && cells[end - last - 1] !== ' ') last++
  const before = cells[end - 2] === '' ? cells[end - 3] : cells[end - 2]
  const endsInMark = end >= 2 && MARKS.has(cells[end - 1]) && before !== undefined && WORD_CHAR.test(before)
  return { end, indent, first, last, endsInMark }
}

/** How the next row goes on from the row before it: joined with a space,
 *  joined with nothing (a word the CLI cut), or not at all. */
type Join = 'space' | 'tight' | null

function joinOf(prev: Measure, next: Measure, wrapWidth: number, wrap: TuiWrap): Join {
  if (prev.end === 0 || next.end === 0) return null
  // Condition 2: the CLI's continuation indent, exactly.
  if (next.indent !== wrap.indent) return null
  const cutAfterMark = wrap.breaksAfterMark && prev.endsInMark
  const filled = cutAfterMark || prev.end >= wrapWidth
  // Condition 1: the next row's first word could not have fitted.
  if (!filled && prev.end + 1 + next.first <= wrapWidth) return null
  if (cutAfterMark) return 'tight'
  // A word is cut at the width only when it is longer than a row has room
  // for; a word that merely ended there keeps the space after it.
  if (prev.end >= wrapWidth && prev.last + next.first > wrapWidth - wrap.indent) return 'tight'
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

/** The part of xterm's buffer line the reader needs. */
export interface CopyBufferLine {
  readonly isWrapped: boolean
  translateToString(trimRight?: boolean, startColumn?: number, endColumn?: number): string
  getCell(x: number): { getChars(): string; getWidth(): number } | undefined
}

/** The part of xterm's Terminal the reader needs. */
export interface CopyTerminal {
  readonly cols: number
  readonly buffer: { readonly active: { getLine(y: number): CopyBufferLine | undefined } }
  getSelection(): string
  getSelectionPosition(): { start: { x: number; y: number }; end: { x: number; y: number } } | undefined
}

function cellsOf(line: CopyBufferLine, cols: number): string[] {
  // A row of printable ASCII that fills every column: one character a cell.
  const whole = line.translateToString(false)
  if (whole.length === cols && /^[\x20-\x7e]*$/.test(whole)) return whole.split('')
  const cells: string[] = []
  for (let x = 0; x < cols; x++) {
    const cell = line.getCell(x)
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
  for (let y = at.start.y; y <= at.end.y; y++) {
    const line = term.buffer.active.getLine(y)
    if (!line) return null
    const from = y === at.start.y ? at.start.x : 0
    const to = y === at.end.y ? at.end.x : undefined
    rows.push({
      cells: cellsOf(line, term.cols),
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
