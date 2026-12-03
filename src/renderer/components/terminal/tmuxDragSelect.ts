/**
 * tmuxDragSelect.ts -- planning #512: a drag-select that goes past the top or
 * bottom edge of an SSH session wrapped in tmux scrolls tmux's history, and the
 * copy takes the lines the drag scrolled over, not only the rows on screen.
 * Only lines that were checked are ever copied, and the highlight shows
 * exactly what a copy takes.
 *
 * THE GAP. CCC keeps `mouse off` on its own tmux session (#546), so xterm.js
 * does the selecting. A tmux client draws in the outer terminal's ALTERNATE
 * screen (src/shared/tmux-wheel.ts), and xterm 6's alternate buffer holds
 * exactly one screen. xterm's drag past an edge (SelectionService
 * `_dragScroll`) scrolls xterm's OWN viewport, which there has nothing to
 * scroll, and pins the selection to the first or last row. tmux's history is
 * reachable only through copy-mode, which nothing brought on screen, so a copy
 * held the visible rows only. A local session, a bare SSH session and a helper
 * tab write into xterm's normal buffer, with scrollback, and were never
 * affected: this is armed only where the #85 wheel is, and only while xterm is
 * on its alternate screen.
 *
 * HOW. When the pointer first goes past an edge, CCC drives tmux copy-mode with
 * the #85 wheel keys, through the wheel's own controller (tmuxWheelScroll.ts,
 * `stepFromDrag`), so the pacer and the copy-mode belief stay one. It takes the
 * drag over from xterm (`select` ends xterm's drag: SelectionService
 * setSelection removes its listeners and its interval), keeps the selection in
 * tmux LINES rather than screen rows, highlights the part on screen with
 * `select`, and a copy returns the text from its own record of the lines.
 *
 * WHAT IS CHECKED. Nothing is taken on trust from a single look at the screen:
 *  - The anchor is the line pressed, followed through any output that scrolled
 *    it before the pointer reached the edge (an xterm marker); if it has left
 *    the screen, the drag stays xterm's.
 *  - The screen is read for the entry only once nothing has been written for
 *    SETTLE_MS, so the look it starts from is one a second look would match.
 *  - A step asks tmux to move N lines, and its keys redraw one at a time. A
 *    redraw is accepted at once only when the new screen equals the old one
 *    moved by exactly N on every row already recorded. A shorter distance is
 *    accepted only once the step's wait has run out with it the only fit (tmux
 *    stops short at the top or bottom of its history), never while a later
 *    key's redraw may still be on its way. Only 0 fitting: the top or the
 *    bottom is reached. No distance, or more than one, that fits: the drag
 *    stops. Rows that are all blank are no evidence.
 *  - Row 0 is never compared or recorded while tmux is in copy-mode: tmux draws
 *    its `[n/m]` position marker over its right end. A line is recorded from a
 *    look below row 0. The one exception is row 0 at the entry, taken from the
 *    look before the entry only when the part the marker leaves uncovered still
 *    shows the same.
 *  - A line is copied only once it has been seen the same in two looks at least
 *    SETTLE_MS apart (where it was, or moved by a checked step), so a redraw
 *    read half-drawn is never what a copy takes. Lines not yet seen twice are
 *    left out of the copy, never guessed.
 *  - Entering copy-mode: the rows from the anchor up must look the same before
 *    and after the entry. If they do not (output moved them), tmux is sent the
 *    leave key and the drag stays xterm's, as before #512 (tmux's marker is
 *    not left on row 0 for xterm's own selection to take).
 *  - A check that fails stops the drag where it is, and the lines whose only
 *    evidence was two looks in place (not yet seen moved by a checked step) are
 *    dropped, since the redraw that failed may have been drawing them.
 *
 * THE INVARIANT, in every phase. A copy never takes a line whose row on the
 * screen, read at the moment of the copy, shows other text than was checked.
 * It holds in every phase there is (nothing pressed, pressed, entering, owned
 * while stepping, held on the live screen, let go before the selection settled,
 * settled, frozen by a failed check), and whether or not the write that changed
 * the row has been looked at yet: `text()` reads the screen itself, each time,
 * and cuts the copy, from the anchor outward, at the first checked line that is
 * on the screen and does not show its checked text on its row there. A copy can
 * only be SHORTER than what was checked (or empty), never different from the
 * screen. Where CCC holds no selection (nothing pressed, pressed, entering) a
 * copy is xterm's own selection, which xterm reads from its buffer. What is
 * compared, exactly:
 *  - each checked line that is on the screen, against its row at the view as
 *    the record has it (`up`). A line scrolled off the screen cannot be read
 *    again and stays as it was checked;
 *  - row 0 while tmux is in copy-mode, only the part left of its `[n/m]` marker;
 *    a row 0 with no marker to be found is not checked, so it is not taken;
 *  - a screen of another size, or a copy none of whose lines is on the screen:
 *    the copy is empty.
 * A step tmux is still drawing has moved the screen past the record: until the
 * step is accepted (the redraw read and fitted, or STEP_TIMEOUT_MS at the top
 * or bottom of the history) a copy is empty or short.
 *
 * THE HIGHLIGHT IS THE COPY, once the look has run. When the drag ends (let go
 * and every line on screen checked, or a check failed) the highlight is drawn
 * again over exactly the lines a copy takes, and if no part of what is left can
 * be shown on screen the selection goes: nothing highlighted, nothing copied.
 * Anything that moves tmux's view under the highlight (a wheel notch, typing or
 * a command leaving copy-mode, a reset, a resize, a disarm) lets the selection
 * go the same way. Until the drag has ended the highlight follows the pointer
 * over the whole span on screen, lines not yet checked included. And between a
 * write and the look it is NOT yet corrected: xterm keeps it on the same cells
 * when a row is redrawn in place, so for up to SETTLE_MS of quiet (MAX_WAIT_MS
 * under steady output) it can cover a row that now shows other text, and while
 * a step is out it is on the rows the view had before the step. A copy in that
 * time is cut by the screen as above and never takes such a row; it can be
 * shorter than the highlight.
 *
 * THE LOOK. Each write wakes one look, once the screen has been quiet for
 * SETTLE_MS (at the latest MAX_WAIT_MS after the first unread write). A
 * selection that ends on the live screen (a drag down past the bottom, where
 * tmux leaves copy-mode) sits under rows the remote app redraws in place (a
 * spinner, a timer, a reply drawn again). For a selection that has ended the
 * look is the one that ended the drag (`finish`): it reads, it sends no key, it
 * runs on no repeating timer, and a row that no longer shows its recorded text
 * leaves both the highlight and the copy for good (it never comes back if the
 * text returns). A copy asked for before the look is due runs that same look
 * at once, so the highlight and the copy leave the row together. Before the
 * drag has ended the copy only reads (the record and the highlight stay as the
 * look last left them). A line feed that scrolls the screen moves every row
 * under the record and reads the same way: the selection goes. Where the view
 * holds still (copy-mode: expected, and listed below as something only a live
 * host can show) the look changes nothing.
 *
 * THE WATCHDOG. Keys go out only while the button is held past an edge, one
 * step at a time: a step waits for its redraw (or STEP_TIMEOUT_MS) before the
 * next. Letting go, the window losing focus or going hidden, typing, a reset, a
 * disarm or a resize ends the stepping. After that the one key that can still go out is
 * the leave key for an entry that was already out and fails its check (at
 * most STEP_TIMEOUT_MS later, once); nothing is ever sent on a repeating timer.
 * The look after the drag has ended sends no key at all.
 *
 * WHAT ONLY A LIVE HOST CAN SHOW. tmux's copy-mode redraw shape (that a
 * scroll-up redraws as the screen moved down with the marker on row 0, and that
 * the marker is drawn up to the very last cell of the row, where `markerStart`
 * looks for it), how far apart the redraws of one step's keys arrive, that the view holds still
 * while claude writes during a drag, that a redraw does not reach xterm with
 * a gap longer than SETTLE_MS in the middle of it, that output scrolls the
 * pane in a way an xterm marker follows, that claude redrawing the live screen
 * after a down-drag has settled leaves the highlight and the copy as the look
 * after it expects, and that the step pacing works at the default
 * `escape-time` of 500. The checks above are built so that a redraw
 * of any other shape stops the drag instead of being copied.
 *
 * Free of xterm imports, like tmuxWheelScroll: the state machine takes an
 * injected host, and the installer takes the terminal structurally.
 */

import { PACE_MS, type TmuxDragStopReason } from './tmuxWheelScroll'

/** Quiet after xterm parses a write before the screen is read: a redraw can arrive in pieces. */
export const SETTLE_MS = 60
/** Under steady output, the screen is still read at least this often. */
export const MAX_WAIT_MS = 4 * SETTLE_MS
/** How long a step waits for its redraw before it settles on what the screen shows. */
export const STEP_TIMEOUT_MS = 1500
/** At least this long between the starts of two steps (4x the wheel's pace). */
export const STEP_GAP_MS = 4 * PACE_MS
/** Rechecks in a row that found a line still changing before the drag gives up on it. */
const MAX_CHANGING_LOOKS = 10

/** xterm 6's drag-scroll constants (SelectionService.ts), for the same edge rule. */
const DRAG_SCROLL_MAX_THRESHOLD = 50
const DRAG_SCROLL_MAX_SPEED = 15

/** One screen row as xterm holds it, enough to copy any part of it as xterm would. */
export interface DragRow {
  /** Per column, the text xterm copies for a cell: ' ' for one never written,
   *  '' for the right half of a wide character. */
  cells: string[]
  /** xterm's trimmed length: up to the end of the last written cell. */
  end: number
  /** xterm's isWrapped: this row continues the row above it. */
  wrapped: boolean
  /** The whole row as xterm copies it (cells up to `end`). */
  text: string
}

/** A cell on the screen: its row (0 = the top of the screen) and column. */
export interface ScreenCell {
  row: number
  col: number
}

export type DragMode = 'char' | 'word' | 'line'

/** What the state machine needs from the terminal and the wheel controller. */
export interface DragSelectHost {
  /** The screen as xterm holds it now, top row first. */
  screen(): DragRow[]
  /** The wheel controller's copy-mode belief. */
  inCopyMode(): boolean
  /** The wheel controller still has keys going out. */
  busy(): boolean
  /** One step: the lines asked of tmux, 0 for the entry key alone, -1 when nothing was sent. */
  step(direction: 'up' | 'down', keys: number): number
  /** Leave copy-mode (an entry that failed its check): the leave key, if in copy-mode. */
  leave(): void
  /** Highlight `length` cells from (col, row) on screen; 0 clears the highlight. */
  highlight(col: number, row: number, length: number): void
  /** Rows the pressed line has moved on screen since the press (output scrolled
   *  it; up is negative), or null when it has left the screen. Absent: a press
   *  never moves. */
  anchorMoved?(): number | null
  /** CCC holds the selection and what a copy takes is now `text` ('' when none
   *  of it is checked): when the takeover starts (always ''), and each time a
   *  look has drawn the highlight again over exactly what a copy takes. For
   *  the Linux primary selection (see `installTmuxDragSelect`). */
  taken?(text: string): void
  /** CCC let go of the selection it held (nothing is highlighted or copied). */
  released?(): void
  /** The line break a copy joins lines with (xterm's: CRLF on Windows). */
  newline: string
}

export interface TmuxDragSelect {
  /** The left button pressed on the screen. `range`: the word or line a double
   *  or triple press selected, in screen cells. */
  press(at: ScreenCell, mode?: DragMode, range?: { start: ScreenCell; end: ScreenCell }): void
  /** The pointer moved while pressed: the cell under it (clamped to the screen)
   *  and xterm's drag-scroll amount (0 inside, < 0 above, > 0 below). */
  move(at: ScreenCell, amount: number): void
  /** The button let go (or the drag lost the window). */
  release(): void
  /** xterm parsed a write. */
  written(): void
  /** Forget everything. Leaves xterm's highlight to the caller. */
  clear(): void
  /** CCC holds the selection: a copy must take `text()`. */
  owned(): boolean
  /** The button is held and the drag is CCC's (or about to be). */
  dragging(): boolean
  /** The selection's checked text, '' when there is none. */
  text(): string
}

/** xterm's drag-scroll amount for a pointer `offset` px below the screen's
 *  top, on a screen `height` px tall (SelectionService _getMouseEventScrollAmount). */
export function edgeScrollAmount(offset: number, height: number): number {
  if (offset >= 0 && offset <= height) return 0
  let o = offset > height ? offset - height : offset
  o = Math.min(Math.max(o, -DRAG_SCROLL_MAX_THRESHOLD), DRAG_SCROLL_MAX_THRESHOLD) / DRAG_SCROLL_MAX_THRESHOLD
  return o / Math.abs(o) + Math.round(o * (DRAG_SCROLL_MAX_SPEED - 1))
}

/** The cell a selection takes for a pointer at (x, y) px inside a screen of
 *  `width` x `height` px: xterm's getCoords with `isSelection` (the right half
 *  of a cell selects up to the next one), clamped to the screen. */
export function pointerCell(x: number, y: number, width: number, height: number, cols: number, rows: number): ScreenCell {
  const cw = width / cols
  const ch = height / rows
  const col = Math.min(Math.max(Math.ceil((x + cw / 2) / cw), 1), cols + 1) - 1
  const row = Math.min(Math.max(Math.ceil(y / ch), 1), rows) - 1
  return { row, col }
}

/** Keys per step for a drag-scroll amount: farther past the edge, faster, as
 *  xterm's own drag is. Capped so a step always leaves rows to compare. */
export function keysForDrag(amount: number, rows: number): number {
  const mag = Math.abs(amount)
  const want = mag > 10 ? 3 : mag > 5 ? 2 : 1
  return Math.max(1, Math.min(want, Math.floor((rows - 3) / 3)))
}

/** Part of a row as xterm copies it: cells `from` up to `to`, trimmed at its end. */
export function sliceRow(row: DragRow, from: number, to?: number): string {
  return row.cells.slice(from, Math.min(to ?? row.cells.length, row.end)).join('')
}

/** The column tmux's `[n/m]` position marker starts at, drawn over the right
 *  end of a row, or -1 when the row does not end with one. */
export function markerStart(row: DragRow): number {
  const c = row.cells
  let i = c.length - 1
  const digits = (): boolean => {
    const from = i
    while (i >= 0 && /^[0-9]$/.test(c[i])) i--
    return i < from
  }
  // A `]` in the last cell: the row is drawn to its very end.
  if (c[i] !== ']') return -1
  i--
  if (!digits() || c[i] !== '/') return -1
  i--
  if (!digits() || c[i] !== '[') return -1
  return i
}

interface CellData {
  getChars(): string
  getWidth(): number
}

/** The slice of xterm's IBuffer that readScreen reads. */
export interface DragScreenBuffer {
  readonly viewportY: number
  getLine(y: number): { readonly isWrapped: boolean; getCell(x: number, cell?: CellData): CellData | undefined } | undefined
  getNullCell?(): CellData
}

/** The screen's rows as xterm holds them. */
export function readScreen(buffer: DragScreenBuffer, rows: number, cols: number): DragRow[] {
  const scratch = buffer.getNullCell?.()
  const out: DragRow[] = []
  for (let r = 0; r < rows; r++) {
    const line = buffer.getLine(buffer.viewportY + r)
    const cells: string[] = []
    let end = 0
    for (let x = 0; x < cols; x++) {
      const cell = line?.getCell(x, scratch)
      const chars = cell?.getChars() ?? ''
      const width = cell?.getWidth() ?? 1
      cells.push(chars !== '' ? chars : width === 0 ? '' : ' ')
      if (chars !== '') end = Math.min(cols, x + Math.max(width, 1))
    }
    out.push({ cells, end, wrapped: line?.isWrapped ?? false, text: cells.slice(0, end).join('') })
  }
  return out
}

type Dir = 'up' | 'down'
interface Point {
  line: number
  col: number
}
interface Entry {
  row: DragRow
  /** Seen the same in two looks: a copy may take it. */
  sure: boolean
  /** Brought in by a step (or seen only after the entry) and not yet seen
   *  moved by a later checked step: if a check fails before it is, a late
   *  piece of its redraw may be what failed, so it is no longer sure. */
  fresh: boolean
}
type Range = { start: ScreenCell; end: ScreenCell }

const cmp = (a: Point, b: Point): number => a.line - b.line || a.col - b.col
const minP = (a: Point, b: Point): Point => (cmp(a, b) <= 0 ? a : b)
const maxP = (a: Point, b: Point): Point => (cmp(a, b) >= 0 ? a : b)
const moveRange = (r: Range, rows: number): Range => ({
  start: { row: r.start.row + rows, col: r.start.col },
  end: { row: r.end.row + rows, col: r.end.col },
})

export function createTmuxDragSelect(host: DragSelectHost): TmuxDragSelect {
  /** none: no press. pressed: xterm's drag. entering: the entry key is out,
   *  xterm still drags. owned: the selection is CCC's. */
  let phase: 'none' | 'pressed' | 'entering' | 'owned' = 'none'
  let held = false
  /** A check failed: no more keys, no more tracking. */
  let frozen = false
  /** Let go and every line on screen checked: the selection is final, no key
   *  is sent for it again, and the screen is only looked at when it is written
   *  to (see `ended`). */
  let settled = false
  /** This press stays xterm's (the screen moved under the entry, or the
   *  pressed line left the screen). */
  let given = false
  let mode: DragMode = 'char'
  /** The cells pressed, on the screen as it was at the press. */
  let pressedAt: Range | null = null
  /** The same cells on the screen as it was when the drag reached the edge. */
  let pressed: Range | null = null
  let pointer: { at: ScreenCell; amount: number } | null = null
  let rows = 0
  let cols = 0
  /** Lines the view has moved up since the takeover: row r shows line r - up. */
  let up = 0
  let ledger = new Map<number, Entry>()
  let lo = 0
  let hi = -1
  let anchorStart: Point = { line: 0, col: 0 }
  let anchorEnd: Point = { line: 0, col: 0 }
  let focus: Point | null = null
  let entry: { pre: DragRow[]; at: number } | null = null
  let pending: { dir: Dir; lines: number; at: number; row0: string } | null = null
  let reached = { up: false, down: false }
  let lastStepAt = -Infinity
  /** When xterm last parsed a write: a fact about the terminal, kept across presses. */
  let lastWriteAt = -Infinity
  let lastLookAt = -Infinity
  /** xterm parsed a write since the screen was last read. */
  let dirty = false
  let changingLooks = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let timerAt = Infinity

  const sleep = (): void => {
    if (timer !== null) clearTimeout(timer)
    timer = null
    timerAt = Infinity
  }

  /** Run tick() in `delay` ms, unless it is already due sooner. */
  const wake = (delay: number): void => {
    const d = Math.max(0, delay)
    const at = Date.now() + d
    if (timer !== null && timerAt <= at) return
    sleep()
    timerAt = at
    timer = setTimeout(() => {
      timer = null
      timerAt = Infinity
      tick()
    }, d)
  }

  const put = (line: number, row: DragRow, sure: boolean, fresh: boolean): void => {
    ledger.set(line, { row, sure, fresh })
    if (hi < lo) {
      lo = line
      hi = line
    } else {
      lo = Math.min(lo, line)
      hi = Math.max(hi, line)
    }
  }

  /** Row 0 carries tmux's position marker while in copy-mode. */
  const firstRow = (): number => (host.inCopyMode() ? 1 : 0)

  /** A cell on the right half of a wide character moves to the next, as xterm's selection does. */
  const wide = (p: Point): Point => {
    const row = ledger.get(p.line)?.row
    return row && p.col < cols && row.cells[p.col] === '' ? { line: p.line, col: p.col + 1 } : p
  }

  /** The focus for a pointer: pinned to the first or last recorded row on
   *  screen past an edge (column 0 or the end, as xterm pins it), else the
   *  cell under it, kept on recorded rows. */
  const focusFor = (p: { at: ScreenCell; amount: number }): Point => {
    const top = Math.max(0, lo + up)
    const bottom = Math.min(rows - 1, hi + up)
    let f: Point
    if (p.amount < 0) f = { line: top - up, col: 0 }
    else if (p.amount > 0) f = { line: bottom - up, col: cols }
    else if (p.at.row < top) f = { line: top - up, col: 0 }
    else if (p.at.row > bottom) f = { line: bottom - up, col: cols }
    else {
      f = { line: p.at.row - up, col: p.at.col }
      if (mode === 'line') f = { line: f.line, col: f.line < anchorStart.line ? 0 : cols }
    }
    return wide(f)
  }

  /** The part of a span of lines on screen, or null when none of it is. */
  const onScreen = (s: Point, e: Point): { a: Point; b: Point } | null => {
    const a = maxP(s, { line: -up, col: 0 })
    const b = minP(e, { line: rows - 1 - up, col: cols })
    return cmp(a, b) < 0 ? { a, b } : null
  }

  const light = (v: { a: Point; b: Point } | null): void => {
    if (!v) host.highlight(0, 0, 0)
    else host.highlight(v.a.col, v.a.line + up, (v.b.line - v.a.line) * cols + v.b.col - v.a.col)
  }

  /** While the button is held: highlight the part of the drag on screen. */
  const paint = (): void => {
    if (!focus) return
    light(onScreen(minP(focus, anchorStart), maxP(focus, anchorEnd)))
  }

  /** Does screen row r show what the record holds for the line there? Row 0
   *  in copy-mode carries tmux's position marker over its right end: only the
   *  part to the left of the marker is compared, and a row 0 whose marker
   *  cannot be found, or covers all of it, shows nothing that can be checked. */
  const shows = (snap: DragRow[], r: number, e: Entry): boolean => {
    if (r === 0 && host.inCopyMode()) {
      const m = markerStart(snap[0])
      return m > 0 && e.row.cells.slice(0, m).join('') === snap[0].cells.slice(0, m).join('')
    }
    return e.row.text === snap[r].text
  }

  /** What a copy takes: from the anchor outward to the first line that is
   *  not checked. null when the anchor itself is not, or nothing is left.
   *  Given the screen as it is now, a line on screen that no longer shows its
   *  recorded text is not checked either (read only: the record is not touched). */
  const checkedSpan = (snap?: DragRow[]): { s: Point; e: Point } | null => {
    if (!focus) return null
    const sure = (l: number): boolean => {
      const e = ledger.get(l)
      if (e?.sure !== true) return false
      const r = l + up
      return !snap || r < 0 || r >= rows || shows(snap, r, e)
    }
    for (let l = anchorStart.line; l <= anchorEnd.line; l++) if (!sure(l)) return null
    let s = minP(focus, anchorStart)
    let e = maxP(focus, anchorEnd)
    for (let l = anchorStart.line - 1; l >= s.line; l--) {
      if (!sure(l)) {
        s = { line: l + 1, col: 0 }
        break
      }
    }
    for (let l = anchorEnd.line + 1; l <= e.line; l++) {
      if (!sure(l)) {
        e = { line: l - 1, col: cols }
        break
      }
    }
    return cmp(s, e) < 0 ? { s, e } : null
  }

  /** Does the screen equal the record with row r showing line r - u, on at
   *  least one row that is not blank? */
  const fits = (snap: DragRow[], u: number): boolean => {
    let solid = 0
    for (let r = firstRow(); r < rows; r++) {
      const e = ledger.get(r - u)
      if (!e) continue
      if (e.row.text !== snap[r].text) return false
      if (e.row.text.trim() !== '') solid++
    }
    return solid > 0
  }

  /** Every recorded line on screen has been seen twice. */
  const allSure = (): boolean => {
    for (let r = firstRow(); r < rows; r++) {
      const e = ledger.get(r - up)
      if (e && !e.sure) return false
    }
    return true
  }

  /** The drag is over (a check failed, or it was let go with every line
   *  checked) and the selection is held: it is only looked at again. */
  const ended = (): boolean => frozen || settled

  /** Nothing highlighted and nothing held. */
  const drop = (): void => {
    host.highlight(0, 0, 0)
    clear()
  }

  /** xterm's selectionText over a span of recorded lines: the first row from
   *  the start column, a wrapped row joined to the one above it, the last row
   *  up to the end column, a no-break space as a plain one. */
  const spanText = (s: Point, e: Point): string => {
    const row = (l: number): DragRow => ledger.get(l)!.row
    const out = [sliceRow(row(s.line), s.col, s.line === e.line ? e.col : undefined)]
    for (let l = s.line + 1; l <= e.line; l++) {
      const r = row(l)
      const part = sliceRow(r, 0, l === e.line ? e.col : undefined)
      if (r.wrapped) out[out.length - 1] += part
      else out.push(part)
    }
    return out.map((x) => x.replace(/\u00a0/g, ' ')).join(host.newline)
  }

  /** The drag is over: the highlight is drawn again over exactly what a copy
   *  takes. A line on screen that no longer shows its recorded text is not
   *  taken; if no part of what is left can be shown, the selection goes. */
  const finish = (): void => {
    const snap = host.screen()
    // Read now: whatever was written before this is in `snap`.
    dirty = false
    if (snap.length !== rows || (snap[0]?.cells.length ?? 0) !== cols) {
      drop()
      return
    }
    for (let r = 0; r < rows; r++) {
      const e = ledger.get(r - up)
      if (e && !shows(snap, r, e)) e.sure = false
    }
    const span = checkedSpan()
    const shown = span ? onScreen(span.s, span.e) : null
    if (!span || !shown) drop()
    else {
      light(shown)
      // The record was just updated from this very screen, so the text of the
      // span is what a copy takes right now (text() reads the same screen).
      host.taken?.(spanText(span.s, span.e))
    }
  }

  /** What a copy may take right now, whatever the phase and whether or not a
   *  look has run: the checked lines, cut at the first one whose row on screen
   *  shows other text (read from the screen at this moment, nothing changed:
   *  the record, the highlight and the timers are left alone). It can only be
   *  shorter than the record, and null when nothing of it is on screen. */
  const takeable = (): { s: Point; e: Point } | null => {
    const snap = host.screen()
    if (snap.length !== rows || (snap[0]?.cells.length ?? 0) !== cols) return null
    const span = checkedSpan(snap)
    return span && onScreen(span.s, span.e) ? span : null
  }

  /** A check failed: no more keys, no more tracking (what is left is looked at
   *  again like any ended selection); the lines whose only evidence was a look
   *  in place go, since the redraw that failed may have been drawing them. */
  const fail = (): void => {
    frozen = true
    pending = null
    entry = null
    sleep()
    for (const e of ledger.values()) if (e.fresh) e.sure = false
    finish()
  }

  /** This press stays xterm's, and tmux goes back to where it was. */
  const give = (): void => {
    entry = null
    given = true
    phase = held ? 'pressed' : 'none'
    sleep()
    host.leave()
  }

  const takeOver = (snap: DragRow[], pre: DragRow[] | null, marker: number): void => {
    entry = null
    ledger = new Map()
    lo = 0
    hi = -1
    up = 0
    // Row 0 as it was before tmux drew its position marker over it, only when
    // the part the marker leaves uncovered still shows it: a second look at
    // that part, and the rows under it checked unmoved across the entry.
    if (pre && marker > 0 && pre[0].cells.slice(0, marker).join('') === snap[0].cells.slice(0, marker).join('')) {
      put(0, pre[0], true, false)
    }
    for (let r = 1; r < rows; r++) {
      // The same before and after the entry: two looks either side of it.
      const same = !!pre && pre[r].text === snap[r].text
      put(r, snap[r], same, !same)
    }
    const p = pressed ?? { start: { row: 0, col: 0 }, end: { row: 0, col: 0 } }
    anchorStart = wide({ line: p.start.row, col: p.start.col })
    anchorEnd = wide({ line: p.end.row, col: p.end.col })
    phase = 'owned'
    // Whatever xterm's own drag had put where the OS reads the selection (the
    // Linux primary selection) was the rows as they stood before the entry:
    // none of it is what a copy takes from here on.
    host.taken?.('')
    focus = focusFor(pointer ?? { at: p.end, amount: 0 })
    paint()
  }

  /** The first time a held drag goes past an edge. */
  const begin = (): void => {
    if (given || !pressedAt || !pointer || pointer.amount === 0) return
    // At the live bottom there is nothing below: xterm's drag, as before.
    if (pointer.amount > 0 && !host.inCopyMode()) return
    if (host.busy()) {
      wake(PACE_MS)
      return
    }
    // The look the drag starts from must be one a second look would match:
    // nothing written for SETTLE_MS, so a redraw is not read half-drawn.
    const t = Date.now()
    if (t - lastWriteAt < SETTLE_MS) {
      wake(lastWriteAt + SETTLE_MS - t)
      return
    }
    const snap = host.screen()
    if (snap.length < 2 || !(snap[0].cells.length > 0)) return
    // Output may have scrolled the pressed line since the press: the anchor
    // goes with it. Gone from the screen: the drag stays xterm's.
    const moved = host.anchorMoved ? host.anchorMoved() : 0
    const at = moved === null ? null : moveRange(pressedAt, moved)
    if (!at || at.start.row < 0 || at.end.row > snap.length - 1) {
      given = true
      return
    }
    pressed = at
    rows = snap.length
    cols = snap[0].cells.length
    if (host.inCopyMode()) {
      takeOver(snap, null, -1)
      lastLookAt = t
      wake(SETTLE_MS)
      return
    }
    if (host.step('up', 1) !== 0) return
    entry = { pre: snap, at: t }
    lastLookAt = t
    phase = 'entering'
    wake(SETTLE_MS)
  }

  const checkEntry = (snap: DragRow[], t: number): void => {
    const pre = entry!.pre
    // The rows the selection covers on its way up: anchor to the top.
    const to = Math.max(1, Math.min(rows - 1, pressed?.end.row ?? 1))
    let same = true
    for (let r = 1; r <= to; r++) {
      if (snap[r].text !== pre[r].text) {
        same = false
        break
      }
    }
    // tmux's position marker drawn over the right end of row 0.
    const marked = snap[0].text !== pre[0].text
    const timedOut = t - entry!.at >= STEP_TIMEOUT_MS
    if (same && (marked || timedOut)) takeOver(snap, pre, marked ? markerStart(snap[0]) : -1)
    // The marker drawn over rows that moved: output got in first.
    else if (marked || timedOut) give()
  }

  const accept = (snap: DragRow[], u: number, dir: Dir): void => {
    for (let r = firstRow(); r < rows; r++) {
      const line = r - u
      const e = ledger.get(line)
      if (!e) put(line, snap[r], false, true)
      else {
        // Seen again, moved by the checked distance.
        e.sure = true
        e.fresh = false
        if (snap[r].wrapped && !e.row.wrapped) e.row = { ...e.row, wrapped: true }
      }
    }
    up = u
    pending = null
    reached[dir === 'up' ? 'down' : 'up'] = false
    if (held && pointer) focus = focusFor(pointer)
    paint()
  }

  const checkStep = (snap: DragRow[], t: number): void => {
    const p = pending!
    const timedOut = t - p.at >= STEP_TIMEOUT_MS
    if (p.lines === 0) {
      // Copy-mode entered again from the live bottom: nothing should move, and
      // tmux draws its marker on row 0.
      const still = fits(snap, up)
      if (still && (snap[0].text !== p.row0 || timedOut)) pending = null
      else if (timedOut) fail()
      return
    }
    const sign = p.dir === 'up' ? 1 : -1
    const found: number[] = []
    for (let s = 0; s <= p.lines; s++) if (fits(snap, up + sign * s)) found.push(s)
    const only = found.length === 1 ? found[0] : -1
    // The whole distance asked for, and nothing else fits: accepted at once.
    if (only === p.lines) {
      accept(snap, up + sign * only, p.dir)
      return
    }
    // A shorter one may be a key whose redraw is still on its way.
    if (!timedOut) return
    pending = null
    // tmux stopped short: the top or the bottom of its history.
    if (only > 0) accept(snap, up + sign * only, p.dir)
    // Nothing moved: the top or the bottom reached.
    else if (only === 0) reached[p.dir] = true
    else fail()
  }

  /** The screen where the record says it is: lines seen twice become sure. */
  const recheck = (snap: DragRow[]): 'ok' | 'changed' | 'broken' => {
    let changed = false
    for (let r = firstRow(); r < rows; r++) {
      const line = r - up
      const e = ledger.get(line)
      if (!e) {
        // Row 0 once tmux has left copy-mode at the live bottom.
        if (line === lo - 1 || line === hi + 1) {
          put(line, snap[r], false, true)
          changed = true
        }
        continue
      }
      if (e.row.text === snap[r].text) e.sure = true
      else if (e.sure) return 'broken'
      else {
        e.row = snap[r]
        changed = true
      }
    }
    return changed ? 'changed' : 'ok'
  }

  const stepIfDue = (t: number): void => {
    if (phase !== 'owned' || !held || frozen || pending || !pointer || pointer.amount === 0) return
    const dir: Dir = pointer.amount < 0 ? 'up' : 'down'
    if (reached[dir] || !allSure()) return
    if (t - lastStepAt < STEP_GAP_MS) return
    if (host.busy()) {
      wake(PACE_MS)
      return
    }
    const row0 = ledger.get(-up)?.row.text ?? ''
    const lines = host.step(dir, keysForDrag(pointer.amount, rows))
    if (lines < 0) {
      reached[dir] = true
      return
    }
    pending = { dir, lines, at: t, row0 }
    lastStepAt = t
    lastLookAt = t
  }

  /** When to look again, if there is anything left to do. */
  const plan = (t: number): void => {
    if (frozen || settled || (phase !== 'entering' && phase !== 'owned')) return
    const waiting = pending ?? entry
    if (waiting) {
      wake(waiting.at + STEP_TIMEOUT_MS - t)
      return
    }
    if (!allSure()) {
      wake(SETTLE_MS)
      return
    }
    if (!held) {
      settled = true
      finish()
      return
    }
    if (pointer && pointer.amount !== 0 && !reached[pointer.amount < 0 ? 'up' : 'down']) {
      wake(lastStepAt + STEP_GAP_MS - t)
    }
  }

  const tick = (): void => {
    if (phase === 'pressed') {
      if (held) begin()
      return
    }
    if (phase !== 'entering' && phase !== 'owned') return
    const t = Date.now()
    // A redraw in progress: wait for it to go quiet, but not forever.
    if (t - lastWriteAt < SETTLE_MS && t - lastLookAt < MAX_WAIT_MS) {
      wake(Math.min(lastWriteAt + SETTLE_MS, lastLookAt + MAX_WAIT_MS) - t)
      return
    }
    if (ended()) {
      // Only a look: the rows that no longer show their record leave the
      // selection. No key, and nothing left to wake it until the next write.
      if (dirty) finish()
      return
    }
    const waiting = pending ?? entry
    // The screen is read only when it may have changed, a wait ran out, or a
    // line still needs its second look; a pointer held past an edge alone
    // reads nothing.
    if (dirty || (waiting && t - waiting.at >= STEP_TIMEOUT_MS) || (!waiting && !allSure())) {
      const snap = host.screen()
      lastLookAt = t
      dirty = false
      if (snap.length !== rows || (snap[0]?.cells.length ?? 0) !== cols) {
        // Resized: tmux redraws everything and the record no longer maps.
        if (phase === 'entering') give()
        else fail()
        return
      }
      if (phase === 'entering') checkEntry(snap, t)
      else if (pending) checkStep(snap, t)
      else {
        const r = recheck(snap)
        if (r === 'broken') {
          fail()
          return
        }
        changingLooks = r === 'changed' ? changingLooks + 1 : 0
        if (changingLooks > MAX_CHANGING_LOOKS) {
          fail()
          return
        }
      }
    }
    if (frozen || given) return
    stepIfDue(t)
    plan(t)
  }

  function clear(): void {
    const hadSelection = phase === 'owned'
    sleep()
    phase = 'none'
    held = false
    frozen = false
    settled = false
    given = false
    pressedAt = null
    pressed = null
    pointer = null
    focus = null
    entry = null
    pending = null
    ledger = new Map()
    lo = 0
    hi = -1
    up = 0
    reached = { up: false, down: false }
    lastStepAt = -Infinity
    lastLookAt = -Infinity
    dirty = false
    changingLooks = 0
    if (hadSelection) host.released?.()
  }

  return {
    press(at, m = 'char', range) {
      clear()
      phase = 'pressed'
      held = true
      mode = m
      pressedAt = range ?? { start: at, end: at }
      pressed = pressedAt
    },
    move(at, amount) {
      if (!held) return
      pointer = { at, amount }
      if (phase === 'pressed') {
        if (amount !== 0) begin()
        return
      }
      if (phase !== 'owned' || frozen) return
      focus = focusFor(pointer)
      paint()
      if (amount !== 0) wake(0)
    },
    release() {
      held = false
      if (phase === 'pressed') {
        clear()
        return
      }
      // An entry or a step still out is let finish, so the highlight follows
      // the view and tmux's marker never reaches a copy; nothing new is sent.
      if (phase === 'owned' && !frozen && !settled) plan(Date.now())
    },
    written() {
      lastWriteAt = Date.now()
      if (phase !== 'entering' && phase !== 'owned') return
      // An ended selection is looked at again after a quiet screen, and at the
      // latest MAX_WAIT_MS after the first write it has not looked at yet.
      if (ended() && !dirty) lastLookAt = lastWriteAt
      dirty = true
      wake(SETTLE_MS)
    },
    clear,
    owned: () => phase === 'owned',
    dragging: () => held && (phase === 'entering' || phase === 'owned'),
    text() {
      if (phase !== 'owned') return ''
      // An ended selection that a write has landed on is looked at first, as
      // the tick would: a row that no longer shows its text leaves the record
      // and the highlight, and what is left is drawn again.
      if (ended() && dirty) finish()
      // Then, in every phase, the screen as it is now: a copy never takes a
      // line whose row shows other text, written or not yet looked at.
      const span = phase === 'owned' ? takeable() : null
      if (!span) return ''
      return spanText(span.s, span.e)
    },
  }
}

/** The slice of xterm's IMarker the installer uses. */
export interface DragMarker {
  readonly line: number
  readonly isDisposed: boolean
  dispose(): void
}

/** The slice of xterm's active IBuffer the installer reads. */
export interface DragSelectBuffer extends DragScreenBuffer {
  readonly type: string
  readonly baseY: number
  readonly cursorY: number
}

/** The slice of xterm's Terminal the installer uses. */
export interface DragSelectTerminal {
  readonly element: HTMLElement | undefined
  readonly rows: number
  readonly cols: number
  readonly buffer: { readonly active: DragSelectBuffer }
  readonly modes?: { readonly mouseTrackingMode?: string }
  /** xterm's helper textarea, where it puts its mouse selection on Linux. */
  readonly textarea?: HTMLTextAreaElement
  getSelection(): string
  clearSelection(): void
  select?(column: number, row: number, length: number): void
  getSelectionPosition?(): { start: { x: number; y: number }; end: { x: number; y: number } } | undefined
  registerMarker?(cursorYOffset?: number): DragMarker | undefined
  onWriteParsed?(listener: () => void): { dispose(): void }
  onSelectionChange?(listener: () => void): { dispose(): void }
  onResize?(listener: () => void): { dispose(): void }
}

/** The slice of the wheel controller (tmuxWheelScroll.ts) the drag drives. */
export interface DragSelectScroller {
  isEnabled(): boolean
  inCopyMode(): boolean
  busy(): boolean
  stepFromDrag(direction: 'up' | 'down', keys?: number): number
  leaveFromDrag(): boolean
  setDragListener(listener: ((why: TmuxDragStopReason) => void) | null): void
}

export interface TmuxDragSelectHandle {
  /** The text a copy takes: CCC's checked selection when it holds one, else xterm's.
   *  Reading it can let a held selection go (a row that no longer shows its text,
   *  looked at first); `owned()` before the read says whether one was there. */
  selectionText(): string
  /** CCC holds a checked selection right now (read before `selectionText`). */
  owned(): boolean
  /** Clear the selection, CCC's and xterm's (after a copy). */
  clear(): void
  /** The drag is CCC's right now: the wheel must not move tmux under it. */
  dragging(): boolean
  dispose(): void
}

/**
 * Wire the drag-select to a terminal and its wheel controller. A terminal
 * without the xterm calls and events it needs gets a handle that is xterm's
 * selection and nothing else.
 *
 * `linuxPrimary`: the app runs on Linux, where a middle click pastes the
 * primary selection (see below). Off, the helper textarea is never touched.
 */
export function installTmuxDragSelect(
  term: DragSelectTerminal,
  scroller: DragSelectScroller,
  opts: { newline?: string; linuxPrimary?: boolean } = {},
): TmuxDragSelectHandle {
  const el = term.element
  const select = term.select?.bind(term)
  const position = term.getSelectionPosition?.bind(term)
  const mark = term.registerMarker?.bind(term)
  if (
    !el ||
    !select ||
    !position ||
    !mark ||
    typeof term.onWriteParsed !== 'function' ||
    typeof term.onSelectionChange !== 'function' ||
    typeof term.onResize !== 'function'
  ) {
    return {
      selectionText: () => term.getSelection(),
      owned: () => false,
      clear: () => term.clearSelection(),
      dragging: () => false,
      dispose() {},
    }
  }
  const doc = el.ownerDocument
  const win = doc.defaultView ?? window
  // Set while CCC itself changes xterm's selection: any other change is the
  // user's (a click, typing, a resize) and the checked selection goes.
  let ours = false
  const asOurs = (fn: () => void): void => {
    ours = true
    try {
      fn()
    } finally {
      ours = false
    }
  }
  // The pressed line, followed by an xterm marker through any output that
  // scrolls it (a line feed at the bottom, lines inserted or deleted above it)
  // until the drag reaches an edge. xterm's own selection anchor cannot be
  // read there: it follows line feeds only, and before xterm has seen a move
  // past the press it reports no selection at all.
  let marker: DragMarker | null = null
  let pressLine = 0
  const forget = (): void => {
    marker?.dispose()
    marker = null
  }
  // The Linux primary selection (what a middle click pastes). On Linux xterm
  // copies its OWN mouse selection into its helper textarea on every move of
  // its drag, then focuses and selects that textarea "to register it as a
  // selection on the OS" (CoreBrowserTerminal, onLinuxMouseSelection). Once
  // CCC takes the drag over, term.select() ends xterm's drag and xterm writes
  // nothing there again: the textarea would keep the rows from before the entry
  // (shown by a scratch probe: xterm 6 in jsdom with a Linux navigator.platform),
  // and a middle click would paste them, lines that need not be in the
  // selection at all. So CCC does what xterm would: the text a copy takes goes
  // in the textarea when a look has drawn the highlight again, and what CCC put
  // there goes when its selection does. Never the unchecked rows, only the
  // checked ones, or nothing. NOT run on Linux: that the OS reads a
  // programmatic select() of this textarea into the primary selection is
  // xterm's own design, and an empty textarea may leave the OS selection as it
  // was.
  const linux = opts.linuxPrimary === true
  /** The text CCC last put in the textarea, or null when it holds none of CCC's. */
  let primary: string | null = null
  const toPrimary = (text: string): void => {
    const ta = term.textarea
    if (!linux || !ta) return
    primary = text
    if (ta.value !== text) ta.value = text
    if (text === '') return
    // xterm focuses the textarea because the pointer is in the terminal. A look
    // can run later, with the focus somewhere else (the command bar, a dialog):
    // the text is brought up to date there and the focus is not taken.
    const active = doc.activeElement
    if (active && active !== doc.body && active !== doc.documentElement && !el.contains(active)) return
    if (active !== ta) ta.focus({ preventScroll: true })
    if (ta.selectionStart !== 0 || ta.selectionEnd !== text.length) ta.select()
  }
  /** Only what CCC put there goes: a selection xterm made since owns its own text. */
  const fromPrimary = (): void => {
    const ta = term.textarea
    if (linux && ta && primary !== null && ta.value === primary) ta.value = ''
    primary = null
  }
  const core = createTmuxDragSelect({
    screen: () => readScreen(term.buffer.active, term.rows, term.cols),
    inCopyMode: () => scroller.inCopyMode(),
    busy: () => scroller.busy(),
    step: (direction, keys) => scroller.stepFromDrag(direction, keys),
    leave: () => {
      scroller.leaveFromDrag()
    },
    highlight: (col, row, length) =>
      asOurs(() => {
        if (length > 0) select(col, term.buffer.active.viewportY + row, length)
        else term.clearSelection()
      }),
    anchorMoved: () => (marker && !marker.isDisposed && marker.line >= 0 ? marker.line - pressLine : null),
    taken: toPrimary,
    released: fromPrimary,
    newline: opts.newline ?? '\n',
  })
  /** What CCC holds goes, and its highlight with it. */
  const drop = (): void => {
    const had = core.owned()
    core.clear()
    if (had) asOurs(() => term.clearSelection())
  }

  const screenBox = (): { left: number; top: number; width: number; height: number } | null => {
    const box = el.querySelector('.xterm-screen')?.getBoundingClientRect()
    return box && box.width > 0 && box.height > 0 ? box : null
  }

  const onMove = (e: MouseEvent): void => {
    const box = screenBox()
    if (!box) return
    const x = e.clientX - box.left
    const y = e.clientY - box.top
    core.move(pointerCell(x, y, box.width, box.height, term.cols, term.rows), edgeScrollAmount(y, box.height))
  }
  const unlisten = (): void => {
    win.removeEventListener('mousemove', onMove, true)
    win.removeEventListener('mouseup', onUp, true)
    forget()
  }
  function onUp(): void {
    unlisten()
    core.release()
  }
  // A left press the drag takes (true), or leaves to xterm (false).
  const take = (e: MouseEvent): boolean => {
    if (e.altKey || e.shiftKey || e.detail < 1 || e.detail > 3) return false
    // Armed only where the #85 wheel is, and never while the remote app takes
    // the mouse (xterm does not select then).
    if (!scroller.isEnabled() || (term.modes?.mouseTrackingMode ?? 'none') !== 'none') return false
    // Only on tmux's alternate screen. In the normal buffer (the shell before
    // tmux attaches, a tmux told not to use the alternate screen) xterm has
    // scrollback and its own drag past an edge already works.
    const buf = term.buffer.active
    if (buf.type !== 'alternate') return false
    const box = screenBox()
    if (!box) return false
    const x = e.clientX - box.left
    const y = e.clientY - box.top
    if (x < 0 || y < 0 || x >= box.width || y >= box.height) return false
    const mode: DragMode = e.detail === 1 ? 'char' : e.detail === 2 ? 'word' : 'line'
    let range: { start: ScreenCell; end: ScreenCell } | undefined
    if (mode !== 'char') {
      const p = position()
      if (!p) return false
      const top = buf.viewportY
      range = { start: { row: p.start.y - top, col: p.start.x }, end: { row: p.end.y - top, col: p.end.x } }
    }
    const cell = pointerCell(x, y, box.width, box.height, term.cols, term.rows)
    unlisten()
    pressLine = buf.viewportY + cell.row
    marker = mark(pressLine - (buf.baseY + buf.cursorY)) ?? null
    core.press(cell, mode, range)
    win.addEventListener('mousemove', onMove, true)
    win.addEventListener('mouseup', onUp, true)
    return true
  }
  // After xterm's own mousedown (registered on the same element at open), so a
  // double or triple press has already selected its word or line.
  const onDown = (e: MouseEvent): void => {
    if (e.button !== 0) return
    // A left press the drag does not take is xterm's own selection from here
    // on (alt for a column select, shift to extend, a fourth click, ...), and
    // xterm announces no selection change until the button is up. A selection
    // CCC still held would be drawn over it by the next look (select() ends
    // xterm's drag, SelectionService _removeMouseDownListeners): CCC lets go
    // now. Its model only: xterm's selection already belongs to this press.
    if (!take(e) && core.owned()) core.clear()
  }
  const onBlur = (): void => {
    unlisten()
    core.release()
  }
  const onVisibility = (): void => {
    if (doc.visibilityState === 'hidden') onBlur()
  }
  el.addEventListener('mousedown', onDown)
  win.addEventListener('blur', onBlur)
  doc.addEventListener('visibilitychange', onVisibility)
  const subs = [
    term.onWriteParsed(() => core.written()),
    term.onSelectionChange(() => {
      if (!ours && core.owned()) core.clear()
    }),
    // tmux redraws the whole pane at a new size: what is highlighted no longer
    // shows what CCC holds.
    term.onResize(() => {
      if (core.owned()) drop()
    }),
  ]
  // Typing or a command leaving copy-mode, a reset, a wheel notch, the PTY
  // gone: tmux's view moves under the highlight (or has no tmux behind it), so
  // what CCC holds can no longer be shown where it is.
  scroller.setDragListener(() => drop())

  return {
    selectionText: () => (core.owned() ? core.text() : term.getSelection()),
    owned: () => core.owned(),
    clear: () => {
      core.clear()
      term.clearSelection()
    },
    dragging: () => core.dragging(),
    dispose() {
      unlisten()
      el.removeEventListener('mousedown', onDown)
      win.removeEventListener('blur', onBlur)
      doc.removeEventListener('visibilitychange', onVisibility)
      for (const s of subs) s.dispose()
      scroller.setDragListener(null)
      core.clear()
    },
  }
}
