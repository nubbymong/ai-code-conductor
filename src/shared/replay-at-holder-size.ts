/**
 * A restored terminal's replay written at its holder's size (2.1.3-beta.15,
 * plan section C8 (planned for beta.14)).
 *
 * A Windows console's output is right only at the size it was made for. A
 * restored tab at another size than its holder (its window changed size
 * between the two runs) is told, on its own channel
 * (ptyReplayAtHolderSizeChannel), the holder's size and the length of its
 * next output chunk, which is that replay. The tab's terminal takes that
 * size for the chunk, writes it, and is fitted to the tab once it is parsed;
 * the tab then gives main its size, and the holder hears it only then
 * (main/session-helper/helper-pty.ts). Any other chunk is written as it comes.
 * Main says REPLAY_OVER on the same channel once that screen is over (#877).
 */

/** The most columns or rows a size here may have: the helper protocol's own
 *  bound on a terminal's size (LAUNCH_LIMITS.termCells). */
export const REPLAY_SIZE_MAX = 1000

/** A replay written at its holder's size waits at most this long, from when
 *  it is shown, for the tab's size, which the tab gives once it has written
 *  the replay and fitted itself; then main goes on without it, with the tab's
 *  last size (main/session-helper/helper-pty.ts, which logs it; a tab torn
 *  down meanwhile gives none). 2.1.3-beta.15, plan section C8 (planned for
 *  beta.14). */
export const FIT_WAIT_MAX_MS = 3_000

export interface ReplayAtHolderSize {
  /** The holder's size, which the tab's terminal takes for the chunk. */
  cols: number
  rows: number
  /** The chunk's length, as a string's length: the tab's next chunk is the
   *  replay only when it is this long. */
  length: number
}

/** Main's word that the old screen is over: all of it has been sent and the tab's size has gone out, or no more of it can come. */
export const REPLAY_OVER = Object.freeze({ over: true as const })
export type ReplayOver = typeof REPLAY_OVER
export const isReplayOver = (value: unknown): boolean => (value as Partial<ReplayOver> | null | undefined)?.over === true

/** A notice as the tab reads it: whole numbers, the size within
 *  REPLAY_SIZE_MAX, the length at least 1; anything else is none. */
export function readReplayAtHolderSize(value: unknown): ReplayAtHolderSize | null {
  if (typeof value !== 'object' || value === null) return null
  const { cols, rows, length } = value as Record<string, unknown>
  const isCells = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= REPLAY_SIZE_MAX
  if (!isCells(cols) || !isCells(rows)) return null
  if (typeof length !== 'number' || !Number.isInteger(length) || length < 1) return null
  return { cols, rows, length }
}
