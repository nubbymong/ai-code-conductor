/**
 * Lane L18b of plan 2.1.3-beta.32: the reader of the capture
 * run's border recordings (border-name-claude-*
 * and border-rename-claude-*, Claude Code with a session name of 200
 * characters, longer than the row, set with --name and with /rename; and
 * border-fit-*, names that fit the row or only just do not, set with
 * --name). It replays a recording's chunks up to a mark in a headless xterm
 * of the recording's size and reads the screen as the app reads Claude
 * Code's screen (readXtermScreen: each row's text, the same with every dim
 * cell a space, and with every cell that is not inverse a space), and the
 * prompt box's top border on it, cell by cell. Pure but for the replay. Read
 * by tests/unit/shared/claude-screen-border-name.test.ts from the recordings
 * committed under tests/fixtures/b32-capture/linux-x64-border-name/ and
 * tests/fixtures/b32-capture/linux-x64-border-fit/.
 */
import { Terminal } from '@xterm/headless'
import { readXtermScreen, type ScreenLine } from '../../src/renderer/components/terminal/screenRegistry'
import { chunksOf, markAt, type Recording } from './b32-capture-lib'

// The names the recordings were made with, and what was typed at the prompt (the capture run's driver set
// them; it was removed with its CI input in 2.1.3-beta.45, so the values are kept here for the tests).

/** A session name of 200 characters, longer than the row: words `nNNN` that each give the index of their `n`. */
export const LONG_NAME = (() => {
  let s = 'B32-HEAD'
  for (let k = 0; k < 36; k++) s += ` n${String(s.length + 1).padStart(3, '0')}`
  s += ' B32-TAILEND'
  if (s.length !== 200) throw new Error(`the long session name is ${s.length} characters, not 200`)
  return s
})()

/** How many cells short of the row each name that fits (or only just does not) is. */
export const FIT_SHORTFALLS: readonly number[] = Object.freeze([2, 3, 4, 5, 6, 7, 8, 9, 10, 11])

/** A session name of exactly `n` characters: the start of LONG_NAME, then a space, "L" and `n` in three digits,
 *  so a row says which name it holds and whether its end was drawn. No space at either end. */
export function fitName(n: number): string {
  const tail = ` L${String(n).padStart(3, '0')}`
  let head = LONG_NAME.slice(0, n - tail.length)
  if (head.endsWith(' ')) head = `${head.slice(0, -1)}-`
  const s = `${head}${tail}`
  if (s.length !== n || s.trim() !== s) throw new Error(`the name of ${n} characters came out as ${JSON.stringify(s)}`)
  return s
}

/** What the border recordings type at the prompt. */
export const BORDER_TYPED = 'check the CI runs'

/** One cell of a row: its characters, its width (2 for a wide character),
 *  and whether it is drawn dim or inverse. */
export interface BorderCell { ch: string; width: number; dim: boolean; inverse: boolean }

/** A screen at a mark: the rows as the app reads them, each row's cells,
 *  and the screen the driver kept at that mark (its text rows). */
export interface MarkScreen {
  rows: ScreenLine[]
  cells: BorderCell[][]
  kept: string[]
}

/** The screen at mark `label` of `rec`, replayed from its chunks (every
 *  chunk written up to the mark's time), or null when the recording has no
 *  such mark. */
export async function screenAtMark(rec: Recording, label: string): Promise<MarkScreen | null> {
  const at = markAt(rec, label)
  if (at === undefined) return null
  const term = new Terminal({ cols: rec.cols, rows: rec.rows, scrollback: 10000, allowProposedApi: true })
  try {
    for (const c of chunksOf(rec)) {
      if (c.t > at) break
      await new Promise<void>((r) => term.write(c.text, r))
    }
    const rows = readXtermScreen(term)
    const buf = term.buffer.active
    const cells: BorderCell[][] = []
    for (let y = buf.baseY; y < buf.baseY + term.rows; y++) {
      const line = buf.getLine(y)
      const row: BorderCell[] = []
      for (let x = 0; line && x < term.cols; x++) {
        const cell = line.getCell(x)
        if (!cell || cell.getWidth() === 0) continue
        row.push({ ch: cell.getChars() || ' ', width: cell.getWidth(), dim: !!cell.isDim(), inverse: !!cell.isInverse() })
      }
      cells.push(row)
    }
    const kept = (rec.events.find((e) => e.ev === 'mark' && e.label === label)?.screen ?? '').split('\n')
    return { rows, cells, kept }
  } finally {
    term.dispose()
  }
}

/** The prompt box's top border on a screen, as the reader of the driver
 *  (borderReading) takes it: the row over the lowest prompt row (the mark at
 *  the row's start, then a space, a no-break space or nothing) that has a
 *  bottom border (eight or more rules and nothing else) within 24 rows under
 *  it. Its index, its text, its cells with their trailing blanks dropped, the
 *  leading run of rules, what is between it and the trailing run, and the
 *  trailing run. Null: no prompt box. */
export interface TopBorder {
  at: number
  text: string
  cells: BorderCell[]
  leadingRules: number
  middle: string
  trailingRules: number
}

const PROMPT_ROW = /^ {0,2}[❯>](?:[ \u00a0]|$)/
const BOTTOM_ROW = /^ {0,2}─{8,} *$/

export function topBorderOf(screen: MarkScreen): TopBorder | null {
  const texts = screen.rows.map((r) => r.text)
  for (let i = texts.length - 1; i > 0; i--) {
    if (!PROMPT_ROW.test(texts[i]) || !texts.slice(i + 1, i + 25).some((r) => BOTTOM_ROW.test(r))) continue
    const text = texts[i - 1]
    const lead = /^ *─*/.exec(text)![0].replace(/^ */, '').length
    const body = text.replace(/^ *─*/, '')
    const trail = body === '' ? 0 : /─*$/.exec(body)![0].length
    const cells = [...screen.cells[i - 1]]
    while (cells.length > 0 && cells[cells.length - 1].ch.trim() === '') cells.pop()
    return { at: i - 1, text, cells, leadingRules: lead, middle: body.slice(0, body.length - trail), trailingRules: trail }
  }
  return null
}
