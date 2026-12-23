// 2.1.3-beta.43 (#849): what happened since the last reading of the minute line
// (log-minute.ts): a count for each kind, so a step in the figures can be read
// beside what was done. A closed list of kinds; a detail is a number or a word
// of a closed list, never a text of anybody's.

/** The kinds. A kind with a `count` is written with how often; the others by what they say, once. */
export type MarkKind =
  | 'paste' | 'canvas' | 'page' | 'compaction' | 'account switch' | 'sign-in' | 'sign-out'
  | 'display' | 'locked' | 'unlocked' | 'window hidden' | 'window shown'

const COUNTED: ReadonlySet<MarkKind> = new Set<MarkKind>(['paste', 'canvas', 'compaction', 'account switch', 'sign-in', 'sign-out'])

/** What happened since the last take, in the order it first happened. */
const marks = new Map<string, { kind: MarkKind; times: number; kb: number }>()

/** One more of `kind`. `detail`: a paste's size in KB, a page's id, the word a change of displays is said with. */
export function mark(kind: MarkKind, detail?: number | string): void {
  const key = (kind === 'page' || kind === 'display') && detail !== undefined ? `${kind} ${detail}` : kind
  let of = marks.get(key)
  if (!of) marks.set(key, of = { kind, times: 0, kb: 0 })
  of.times++
  if (kind === 'paste' && typeof detail === 'number' && Number.isFinite(detail) && detail > 0) of.kb += Math.round(detail)
}

/** What happened since the last take, each in the words of the line, and the count starts again. */
export function takeMarks(): string[] {
  const out = [...marks].map(([key, of]) => {
    if (COUNTED.has(of.kind)) return `${key} ${of.times}${of.kb > 0 ? ` (${of.kb} KB)` : ''}`
    return of.times > 1 ? `${key} x${of.times}` : key
  })
  marks.clear()
  return out
}

// ── The window ──────────────────────────────────────────────────────────────

export type WindowState = 'front' | 'behind' | 'hidden'

/** The window's state from its own three answers: hidden when it is not visible or is minimised (or cannot be
 *  asked), else in front or behind by its focus. */
export function windowStateOf(win: { isVisible(): boolean; isMinimized(): boolean; isFocused(): boolean }): WindowState {
  try {
    if (!win.isVisible() || win.isMinimized()) return 'hidden'
    return win.isFocused() ? 'front' : 'behind'
  } catch { return 'hidden' }
}

let windowState: WindowState | null = null

/** The window is now in `state` (index.ts, from the window's own events). Going out of sight and back are marks. */
export function noteWindowState(state: WindowState): void {
  if (state === windowState) return
  if (windowState !== null) {
    if (state === 'hidden') mark('window hidden')
    else if (windowState === 'hidden') mark('window shown')
  }
  windowState = state
}

export function windowStateNow(): WindowState {
  return windowState ?? 'hidden'
}

/** Test seam. */
export function _resetLogMarksForTest(): void {
  marks.clear()
  windowState = null
}
