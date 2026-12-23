/**
 * The earlier lines of a terminal, as main hands them to the window (#848). The window keeps 1,000 lines a terminal;
 * main keeps a copy of the newest 2 MiB of the text it sent that terminal (src/main/session-copy.ts), and answers
 * `pty:earlier` with it: the copy in pieces (`part`), then one `end`, on that terminal's own channel. The window draws
 * it in a second, read-only terminal (components/terminal/terminalReader.ts).
 */

/** One piece of the copy. A piece is at most 64 KiB. */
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
