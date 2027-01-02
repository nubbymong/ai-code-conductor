/**
 * The earlier lines of a terminal, as main hands them to the window (#848). The window keeps 1,000 lines a terminal;
 * main keeps a copy of the newest 8 MiB of the text it sent that terminal (src/main/session-copy.ts), and answers
 * `pty:earlier` with it: the copy in pieces (`part`), then one `end`, on that terminal's own channel. The window draws
 * it in a second, read-only terminal (components/terminal/terminalReader.ts). The first question is answered with the
 * newest 2 MiB of it, so it is quick; one that passes `all` (true and nothing else) with the whole copy.
 */

/** The text a first question is answered with, in whole pieces from the newest. */
export const EARLIER_FIRST_BYTES = 2 * 1024 * 1024

/** A piece is at most this many bytes of text. */
export const EARLIER_PART_BYTES = 64 * 1024

/** The line standing where output is missing: main writes it before a replay that came after a gap (helper-pty.ts), and
 *  the reader writes it first where the copy's oldest text is gone and there is no row for the conversation. */
export const EARLIER_NOT_HELD = '[Earlier output of this terminal is no longer held, so it is not shown.]'

/** One piece of the copy. A piece is at most EARLIER_PART_BYTES. */
export interface EarlierPart {
  /** The text as the window was sent it. */
  text: string
  /** The size of the window's terminal when it drew it. */
  cols: number
  rows: number
  /** When it came (the piece's first byte); a sized piece's is when its size was sent. */
  at: number
  /** A size went to the program where this piece starts. */
  sized: boolean
  /** A replay drawn at its holder's size: the console repaint aligner leaves it alone. */
  asIs: boolean
  /** The chunk this piece is of goes on in the next piece: the two are one write. */
  more: boolean
}

/** `whole`: nothing is missing. `gap`: the program's terminal no longer held some of its output, so the text has a line
 *  saying so. `dropped`: the oldest text is past the copy's bound. */
export type EarlierWord = 'whole' | 'gap' | 'dropped'

export interface EarlierEnd {
  word: EarlierWord
  /** The alternate screen was on where the copy starts (its switch left with older text). */
  alternate: boolean
}

export type EarlierMessage = ({ kind: 'part' } & EarlierPart) | ({ kind: 'end' } & EarlierEnd)

const whole = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0

/** A message on the tab's earlier-lines channel, or null when it is none. */
export function readEarlierMessage(raw: unknown): EarlierMessage | null {
  if (!raw || typeof raw !== 'object') return null
  const m = raw as Record<string, unknown>
  if (m.kind === 'end') {
    return (m.word === 'whole' || m.word === 'gap' || m.word === 'dropped') && typeof m.alternate === 'boolean'
      ? { kind: 'end', word: m.word, alternate: m.alternate }
      : null
  }
  if (m.kind !== 'part' || typeof m.text !== 'string' || !whole(m.cols) || !whole(m.rows) || typeof m.at !== 'number') return null
  return { kind: 'part', text: m.text, cols: m.cols, rows: m.rows, at: m.at, sized: m.sized === true, asIs: m.asIs === true, more: m.more === true }
}
