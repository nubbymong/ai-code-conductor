// The figures group of a harness (Tokenomics): where its usage is on this computer, which files hold it, how one is
// read on from where an earlier read stopped, and whose usage it is. Each package's part is in
// providers/<id>/figures.ts, and compose-figures.ts is the list of them.
//
// A part is loaded by the usage worker, a program of its own: what a part imports must pull in no app code and nothing
// of Electron.
//
// Cost: a reader gives each turn the name its package's price list is asked by (TkEvent.priceModel); the prices are
// the package's (core/package.ts, pricing), and the figures database multiplies the two. A cost that an assistant's
// own program states has no place yet: a turn carries none and the database keeps none.
import type { ProviderId } from '../../../shared/providers/ids'
import type { TkEvent } from '../../tokenomics/tk-types'
import type { TranscriptFormat } from '../../tokenomics/tk-parse'

/** What an earlier read of a file learned of it, kept on its progress row: whose session it is, the folder it works
 *  in and the model then in use. */
export interface UsageSeed { sessionId?: string; cwd?: string; model?: string }

/** A file read a line at a time: each line is understood on its own. */
export interface LineReader {
  readonly by: 'line'
  /** The folder a line says its session works in, or null. */
  folderOf(line: string): string | null
  /** The turn a line counts, or null. */
  turnOf(line: string, priceKeys: string[]): TkEvent | null
}

/** A file read a piece at a time: what a turn is (its session, its model) is said by earlier lines, and carried from
 *  one read of the file to the next. */
export interface PieceReader {
  readonly by: 'piece'
  /** What a log line calls one of these files. */
  readonly noun: string
  /** The most one read takes of a file, and the longest line it decodes. */
  readonly pieceBytes: number
  readonly maxLineBytes: number
  /** How many of a file's first bytes are read to learn whose it is, when a read starts past them. */
  readonly headBytes: number
  /** Could this line matter: asked of its bytes, before any decoding. */
  wants(line: Buffer): boolean
  /** The lines of a file's first bytes that say whose it is, joined, or null when they hold none. */
  headOf(head: Buffer): string | null
  /** What `lines` say of the file, beside what was already known. */
  identityOf(lines: string[], seed: UsageSeed): UsageSeed
  /** The turns of a piece's wanted lines, from the turn numbered `startOrdinal`; `turnLines` is given the line of
   *  `text` (empty lines apart) each one was read from. */
  turnsOf(text: string, priceKeys: string[], startOrdinal: number, seed?: UsageSeed, turnLines?: number[]): TkEvent[]
  /** The key a session's turn of this number is stored under, once only. */
  keyOf(sessionId: string, ordinal: number): string
}

export interface FiguresPart {
  readonly id: ProviderId
  /** Where this computer's usage files are, below the user's home folder. */
  readonly home: readonly string[]
  /** Which files below a usage folder are usage files, by name. */
  readonly files: { readonly startsWith: string; readonly endsWith: string }
  /**
   * Whose usage a file is:
   * - 'session': the files say no account. The app says which account each session runs under. A session's own file is
   *   named `files.startsWith`, its session id, `files.endsWith`: it is read under the old account before an account
   *   change.
   * - 'folder': each account the app manages keeps its files in a folder of its own (the accounts service names
   *   them), and the home folder above is this computer's own sign-in. Such files start with a prefix of their own
   *   (`files.startsWith` is not empty): a progress row is told to be one of theirs by it.
   */
  readonly owner: 'session' | 'folder'
  /** The folder, inside a session's own, that holds its sub-agents' files; left out where there is none. */
  readonly subagents?: string
  readonly reader: LineReader | PieceReader
  /** The format a copy of one of these files, of another machine's conversation, is noted under
   *  (logging/machine-copies.ts); left out where no such copies are made. How such a copy's lines are cut is
   *  tk-parse.ts's, by the same name. */
  readonly copyFormat?: TranscriptFormat
}
