/**
 * The sidebar's search (2.1.3-beta.33 lane SB; the approved "Sidebar and title
 * bar" mockup v8, canvas 5b62f2d2c19a90a247b94b0e, its .t-search and .t-sug).
 * It is there only while the list that shows holds more than the panel can
 * show (read by ListEdges, never a count of its rows), or while it has
 * something typed in it. It dims what does not match, so nothing moves, and
 * names up to six matches under the field: the colour, the name with the
 * typed part in bold, the machine. Enter or a click goes to one; Escape
 * clears it.
 */

/** How many names the suggestions list at most (v8 suggest: slice(0, 6)). */
export const SUGGEST_MAX = 6

/** One thing the search can go to: a saved entry or a running session. */
export interface SearchItem {
  id: string
  name: string
  /** Where it runs: "Local", or the machine's own name. */
  machine: string
  /** Its own colour (a CSS colour). */
  colour?: string
}

export interface Suggestion extends SearchItem {
  /** Where the typed text starts in the name. */
  at: number
  rank: number
}

/** The typed text as it is matched: trimmed, any case. */
export function searchKey(q: string): string {
  return q.trim().toLowerCase()
}

/**
 * How well a name matches: a name that starts with what was typed comes
 * first (0), then one with a word that does (1), then one that has it
 * anywhere (2); -1 when it does not have it (v8 rank).
 */
export function matchRank(name: string, q: string): number {
  const key = searchKey(q)
  if (!key) return -1
  const n = name.toLowerCase()
  const i = n.indexOf(key)
  if (i < 0) return -1
  if (i === 0) return 0
  return /[^a-z0-9]/.test(n.charAt(i - 1)) ? 1 : 2
}

/** Whether a row stays at full strength while `q` is typed. */
export function matchesName(name: string, q: string): boolean {
  const key = searchKey(q)
  return !key || name.toLowerCase().includes(key)
}

/** The suggestions for what was typed: best first, in list order within a
 *  rank, at most SUGGEST_MAX; none while nothing is typed. */
export function suggestionsFor(items: readonly SearchItem[], q: string): Suggestion[] {
  const key = searchKey(q)
  if (!key) return []
  return items
    .map((it, order) => ({ it, order, rank: matchRank(it.name, key) }))
    .filter((x) => x.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .slice(0, SUGGEST_MAX)
    .map(({ it, rank }) => ({ ...it, rank, at: it.name.toLowerCase().indexOf(key) }))
}
