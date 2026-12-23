/**
 * 2.1.3-beta.43 (#874): over a program that tracks the mouse, the wheel moves an assistant's screen as far as the
 * terminal's own scroll would. xterm 6.0.0 sends ONE report for a wheel event, whatever its size, and Codex moves one
 * row for each. An assistant whose package says how many rows a report moves is sent as many as match.
 */
import type { Terminal } from '@xterm/xterm'
import type { ProviderWheelScroll } from '../../providers/core'
import { compareVersions, finalRelease } from '../../../shared/version-order'

/** xterm's own scroll of its history is 50 px a notch (scrollableElement.ts SCROLL_WHEEL_SENSITIVITY), a notch being
 *  120 of Chromium's wheelDeltaY. */
const PX_PER_NOTCH = 50
const DELTA_PER_NOTCH = 120
/** Main sends a longer write in chunks 12 ms apart (pty-chunked-write.ts), which can cut a report in two and leave its
 *  tail to be read as typing. */
const WHOLE_WRITE = 256

type ChromiumWheel = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey'> & { readonly wheelDeltaY?: number }

/** What an event is measured against: the mouseTrackingMode (`x10` reports no wheel), the CLI's version in this tab
 *  (unread on another machine and in a tab kept over an update), the cell's height, the scrollSensitivity option, and
 *  the most reports for one event: the view's rows, as more than a screenful cannot be followed by eye and a
 *  freewheeling mouse must not flood the session (what is over is dropped, not owed). */
interface At { mode: string; version?: string; cellHeight: number; sensitivity?: number; most: number }

/** The reports each event is worth in turn, or null where the event is left to xterm. A part of a report is kept for
 *  the next event and dropped when the wheel turns, so a trackpad's small events add up. */
export function createWheelSum(): (event: ChromiumWheel, declared: ProviderWheelScroll, at: At) => number | null {
  let owed = 0
  let way = 0
  return (event, declared, at) => {
    if (at.mode === 'none' || at.mode === 'x10' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return null
    if (!event.deltaY || event.wheelDeltaY === undefined || !(at.cellHeight > 0)) return null
    if (at.version && finalRelease(at.version) && compareVersions(at.version, declared.from) < 0) return null
    const sign = Math.sign(event.deltaY)
    if (sign !== way) { way = sign; owed = 0 }
    // The terminal's own scroll takes the stronger axis: a sideways swipe moves no row.
    if (Math.abs(event.deltaY) >= Math.abs(event.deltaX)) {
      const rows = (Math.abs(event.wheelDeltaY) / DELTA_PER_NOTCH) * PX_PER_NOTCH * (at.sensitivity ?? 1) / at.cellHeight
      owed += rows / declared.rowsPerReport
    }
    const due = Math.round(owed)
    owed -= due
    return Math.min(due, at.most)
  }
}

/** For attachCustomWheelEventHandler: true leaves the event to xterm. */
export function createWheelReports(
  term: Pick<Terminal, 'element' | 'rows' | 'options' | 'modes' | 'onData' | 'input'>,
  declared: ProviderWheelScroll | undefined,
  version: () => string | undefined,
): (event: WheelEvent) => boolean {
  if (!declared) return () => true
  const sum = createWheelSum()
  /** Events of our own: xterm makes its one report of each, and they are not counted again. */
  const ours = new WeakSet<WheelEvent>()

  return (event) => {
    if (ours.has(event)) return true
    const screen = term.element?.querySelector('.xterm-screen')
    const reports = sum(event, declared, {
      mode: term.modes.mouseTrackingMode,
      version: version(),
      cellHeight: (screen?.getBoundingClientRect().height ?? 0) / term.rows,
      sensitivity: term.options.scrollSensitivity,
      most: term.rows,
    })
    if (reports === null) return true
    if (reports === 0) return false
    // One line's worth (deltaMode 1), which xterm reports at once, at the cell the pointer is over.
    const one = new WheelEvent('wheel', { deltaY: Math.sign(event.deltaY), deltaMode: 1, clientX: event.clientX, clientY: event.clientY, cancelable: true })
    ours.add(one)
    let report = ''
    const heard = term.onData((data) => { report = data })
    term.element?.dispatchEvent(one)
    heard.dispose()
    // The rest in as few writes as main sends whole: a tab on another machine pays for each.
    const each = Math.max(1, Math.floor(WHOLE_WRITE / report.length))
    for (let left = reports - 1; report && left > 0; left -= each) term.input(report.repeat(Math.min(left, each)))
    return false
  }
}
