// tests/unit/tmux-wheel-scroll.test.ts
//
// #85 — the renderer half of wheel scrollback for SSH/tmux sessions. In a
// tmux-wrapped SSH session xterm sits on the alternate screen with no
// scrollback, and @xterm/xterm 6.0.0's wheel listener answers that case by
// emitting a cursor Up/Down to the PTY: every notch typed an arrow key at the
// remote app. This controller claims the wheel before that fallback and drives
// tmux's own copy-mode instead.
//
// The tmux-side behaviour (key parsing, scroll distance, copy-mode entry) was
// verified end-to-end against tmux 3.4 on 2026-09-20; these tests pin the
// renderer's state machine, which is where the traps are: the first notch has
// to enter copy-mode AND scroll, a scroll-down at the live bottom must send
// nothing, and a keystroke must leave copy-mode or it is eaten by the
// scrollback viewer instead of reaching claude.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createTmuxWheelScroll, WHEEL_NOTCH_PX, PACE_MS, type TmuxWheelScroll } from '../../src/renderer/components/terminal/tmuxWheelScroll'
import { TMUX_WHEEL_UP_KEY, TMUX_WHEEL_DOWN_KEY, TMUX_WHEEL_EXIT_KEY } from '../../src/shared/tmux-wheel'

let written: string[]
let wheel: TmuxWheelScroll

/** Minimal WheelEvent stand-in — the controller reads three fields. */
function ev(deltaY: number, opts: { deltaMode?: number; ctrlKey?: boolean } = {}): WheelEvent {
  return { deltaY, deltaMode: opts.deltaMode ?? 0, ctrlKey: opts.ctrlKey ?? false } as WheelEvent
}

/**
 * Everything the controller has written SO FAR. Keys are paced one per
 * `PACE_MS` -- tmux resolves at most two escape sequences out of a single read
 * (measured against 3.4, `escape-time` 500) -- so a test that wants the whole
 * gesture drains the pacer first with `drain()`.
 */
const sent = (): string => written.join('')

/** Run the pacer to completion. */
function drain(): void {
  vi.advanceTimersByTime(PACE_MS * 64)
}

beforeEach(() => {
  vi.useFakeTimers()
  written = []
  wheel = createTmuxWheelScroll((data) => written.push(data))
  wheel.setEnabled(true)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('createTmuxWheelScroll (#85)', () => {
  it('is inert until enabled, so local and untmuxed sessions keep xterm\'s own scrolling', () => {
    const local = createTmuxWheelScroll((data) => written.push(data))
    expect(local.handleWheel(ev(-WHEEL_NOTCH_PX))).toBe(false)
    drain()
    expect(written).toEqual([])
    expect(local.exitPrefixForInput()).toBe('')
  })

  it('sends the up-key TWICE on the first notch: once to enter copy-mode, once to scroll', () => {
    // The root-table binding is a single `copy-mode -e` (a multi-command tmux
    // binding cannot survive the launch line's quoting), so entry does not
    // scroll on its own.
    expect(wheel.handleWheel(ev(-WHEEL_NOTCH_PX))).toBe(true)
    drain()
    expect(sent()).toBe(TMUX_WHEEL_UP_KEY + TMUX_WHEEL_UP_KEY)
  })

  it('sends one up-key per notch once copy-mode is open', () => {
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX))
    drain()
    written = []
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX * 3))
    drain()
    expect(sent()).toBe(TMUX_WHEEL_UP_KEY.repeat(3))
  })

  it('sends nothing when scrolling down at the live bottom, but still claims the event', () => {
    // Claiming it is the point: letting xterm see the event is what emitted an
    // arrow key. There is simply nothing to scroll towards.
    expect(wheel.handleWheel(ev(WHEEL_NOTCH_PX * 2))).toBe(true)
    drain()
    expect(written).toEqual([])
  })

  it('scrolls back down only while copy-mode is open', () => {
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX * 2))
    drain()
    written = []
    wheel.handleWheel(ev(WHEEL_NOTCH_PX * 2))
    drain()
    expect(sent()).toBe(TMUX_WHEEL_DOWN_KEY.repeat(2))
  })

  it('leaves copy-mode in front of a keystroke, exactly once', () => {
    // tmux copy-mode EATS keystrokes: without this the user scrolls up, types,
    // and the text drives the scrollback viewer instead of reaching claude.
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX))
    drain()
    expect(wheel.exitPrefixForInput()).toBe(TMUX_WHEEL_EXIT_KEY)
    expect(wheel.exitPrefixForInput()).toBe('')
  })

  it('needs a fresh entry key after a keystroke closed copy-mode', () => {
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX))
    drain()
    wheel.exitPrefixForInput()
    written = []
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX))
    drain()
    expect(sent()).toBe(TMUX_WHEEL_UP_KEY + TMUX_WHEEL_UP_KEY)
  })

  it('accumulates sub-notch trackpad deltas instead of rounding them away', () => {
    for (let i = 0; i < 4; i++) expect(wheel.handleWheel(ev(-WHEEL_NOTCH_PX / 4))).toBe(true)
    drain()
    expect(sent()).toBe(TMUX_WHEEL_UP_KEY + TMUX_WHEEL_UP_KEY)
  })

  it('drops the banked remainder when the scroll direction reverses', () => {
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX * 1.5)) // 1 notch up, 0.5 banked
    drain()
    written = []
    // Without the reset the banked half-notch would swallow the first notch back.
    wheel.handleWheel(ev(WHEEL_NOTCH_PX))
    drain()
    expect(sent()).toBe(TMUX_WHEEL_DOWN_KEY)
  })

  it('converts line- and page-mode deltas (Firefox, some Linux configs)', () => {
    wheel.handleWheel(ev(-3, { deltaMode: 1 })) // 3 lines = 1 notch
    drain()
    expect(sent()).toBe(TMUX_WHEEL_UP_KEY + TMUX_WHEEL_UP_KEY)
    written = []
    wheel.handleWheel(ev(-1, { deltaMode: 2 })) // 1 page = 8 notches
    drain()
    expect(sent()).toBe(TMUX_WHEEL_UP_KEY.repeat(8))
  })

  it('writes ONE key per write, PACE_MS apart -- tmux drops the rest of a burst', () => {
    // Measured against tmux 3.4 (escape-time 500): six up-keys in one write
    // scrolled 6 lines instead of 18; the same six spaced 20ms apart scrolled
    // all 18. Mutation to prove this can fail: write the whole gesture at once.
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX * 3)) // enter + 3 scrolls = 4 keys
    expect(written).toEqual([TMUX_WHEEL_UP_KEY])
    vi.advanceTimersByTime(PACE_MS)
    expect(written).toHaveLength(2)
    vi.advanceTimersByTime(PACE_MS * 2)
    expect(written).toHaveLength(4)
    expect(written.every((k) => k === TMUX_WHEEL_UP_KEY)).toBe(true)
  })

  it('a second gesture mid-flight extends the running pacer instead of starting a rival one', () => {
    // Two pacers would put two keys in the same read, which is the burst that
    // loses keys in the first place.
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX))
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX * 2))
    expect(written).toHaveLength(1)
    drain()
    expect(sent()).toBe(TMUX_WHEEL_UP_KEY.repeat(4)) // 1 enter + 3 scrolls
  })

  it('drops queued scroll keys when the user types, so at most one shares the leave key read', () => {
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX * 6))
    expect(written).toHaveLength(1)
    expect(wheel.exitPrefixForInput()).toBe(TMUX_WHEEL_EXIT_KEY)
    drain()
    expect(written).toHaveLength(1) // nothing further escaped the queue
  })

  it('CONSUMES ctrl+wheel without scrolling -- handing it back types arrow keys', () => {
    // A trackpad pinch reports as ctrl+wheel on every platform. There is no
    // zoom on the terminal to hand it to, and returning false drops straight
    // into xterm's arrow-key fallback -- the #85 bug, restored by a pinch
    // (adversarial review, 2026-09-20). Mutation to prove this can fail:
    // `if (event.ctrlKey) return false`.
    expect(wheel.handleWheel(ev(-WHEEL_NOTCH_PX, { ctrlKey: true }))).toBe(true)
    drain()
    expect(written).toEqual([])
  })

  it('declines the wheel while the remote app is mouse-tracking -- the wheel is its input', () => {
    // With CC's clickable questions on, remote claude turns SGR mouse reporting
    // on and wants the wheel itself. xterm's arrow-key fallback cannot fire
    // then either: it only runs when the wheel was NOT consumed as a mouse
    // event, so handing the event back is safe here and stealing it is not.
    expect(wheel.handleWheel(ev(-WHEEL_NOTCH_PX), true)).toBe(false)
    drain()
    expect(written).toEqual([])
  })

  it('stops believing it is in copy-mode once it has scrolled back to the bottom', () => {
    // tmux's `copy-mode -e` leaves the mode BY ITSELF at the bottom and the
    // renderer cannot see it. Left stale, the next up-notch spends its one key
    // re-entering copy-mode and scrolls nothing -- and up-down-up is the
    // commonest scrollback gesture there is.
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX * 2))
    drain()
    wheel.handleWheel(ev(WHEEL_NOTCH_PX * 2))
    drain()
    expect(wheel.exitPrefixForInput()).toBe('')
    written = []
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX))
    drain()
    expect(sent()).toBe(TMUX_WHEEL_UP_KEY + TMUX_WHEEL_UP_KEY) // enter + scroll
  })

  it('still believes it is in copy-mode when only PART of the way back down', () => {
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX * 3))
    drain()
    wheel.handleWheel(ev(WHEEL_NOTCH_PX))
    drain()
    expect(wheel.exitPrefixForInput()).toBe(TMUX_WHEEL_EXIT_KEY)
  })

  it('drops the queue on a keystroke so it cannot replay into the NEXT gesture', () => {
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX * 6))
    wheel.exitPrefixForInput()
    written = []
    drain()
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX))
    drain()
    expect(sent()).toBe(TMUX_WHEEL_UP_KEY + TMUX_WHEEL_UP_KEY)
  })

  it('drops the banked sub-notch remainder on a keystroke', () => {
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX / 2)) // half a notch banked, nothing sent
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX)) // 1 notch + the banked half -> 1 notch
    drain()
    wheel.exitPrefixForInput()
    written = []
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX / 2))
    drain()
    expect(written).toEqual([]) // the stale half-notch must not complete this one
  })

  it('reads deltaY in raw pixels, not in units of the notch constant', () => {
    // Pins WHEEL_NOTCH_PX itself: every other test expresses its deltas in
    // terms of the constant, so a change to it is invisible to them.
    wheel.handleWheel(ev(-99))
    drain()
    expect(written).toEqual([])
    wheel.handleWheel(ev(-1))
    drain()
    expect(sent()).toBe(TMUX_WHEEL_UP_KEY + TMUX_WHEEL_UP_KEY)
  })

  it('drops the copy-mode belief on reset and on a disable, so no stale key is sent', () => {
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX))
    drain()
    wheel.reset()
    expect(wheel.exitPrefixForInput()).toBe('')
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX))
    drain()
    wheel.setEnabled(false)
    wheel.setEnabled(true)
    expect(wheel.exitPrefixForInput()).toBe('')
  })
})

// planning #512: a drag-select past an edge steps tmux through THIS controller
// (tmuxDragSelect.ts), so the wheel and the drag share one queue, one pacer and
// one copy-mode belief and can never disagree about where tmux is.
describe('stepFromDrag: the drag-select steps through the wheel controller (planning #512)', () => {
  it('sends the entry key ALONE the first time and says nothing will move (0)', () => {
    // The drag checks the entry on its own before it scrolls: a scroll key
    // riding along would move the screen it is checking.
    expect(wheel.stepFromDrag('up')).toBe(0)
    drain()
    expect(sent()).toBe(TMUX_WHEEL_UP_KEY)
    expect(wheel.inCopyMode()).toBe(true)
    expect(wheel.linesUp()).toBe(0)
  })

  it('then sends one up-key per key asked for and says how many lines that asks tmux for', () => {
    wheel.stepFromDrag('up')
    drain()
    written = []
    expect(wheel.stepFromDrag('up', 2)).toBe(6)
    drain()
    expect(sent()).toBe(TMUX_WHEEL_UP_KEY.repeat(2))
    expect(wheel.linesUp()).toBe(6)
  })

  it('paces the keys of one step like the wheel\'s (one per PACE_MS) and reports itself busy until they are out', () => {
    wheel.stepFromDrag('up')
    drain()
    written = []
    wheel.stepFromDrag('up', 3)
    expect(written).toEqual([TMUX_WHEEL_UP_KEY])
    expect(wheel.busy()).toBe(true)
    vi.advanceTimersByTime(PACE_MS)
    expect(written).toEqual([TMUX_WHEEL_UP_KEY, TMUX_WHEEL_UP_KEY])
    drain()
    expect(wheel.busy()).toBe(false)
  })

  it('sends nothing down at the live bottom (-1), and down-keys once in copy-mode', () => {
    expect(wheel.stepFromDrag('down')).toBe(-1)
    drain()
    expect(written).toEqual([])
    wheel.stepFromDrag('up')
    wheel.stepFromDrag('up', 2)
    drain()
    written = []
    expect(wheel.stepFromDrag('down', 1)).toBe(3)
    drain()
    expect(sent()).toBe(TMUX_WHEEL_DOWN_KEY)
    expect(wheel.linesUp()).toBe(3)
  })

  it('leaves the copy-mode belief when its down-steps reach the live bottom, as the wheel does', () => {
    wheel.stepFromDrag('up')
    wheel.stepFromDrag('up', 1)
    wheel.stepFromDrag('down', 1)
    drain()
    expect(wheel.inCopyMode()).toBe(false)
    expect(wheel.exitPrefixForInput()).toBe('')
  })

  it('is inert while disarmed (-1, nothing sent)', () => {
    wheel.setEnabled(false)
    expect(wheel.isEnabled()).toBe(false)
    expect(wheel.stepFromDrag('up')).toBe(-1)
    drain()
    expect(written).toEqual([])
  })

  it('shares the belief with the wheel: after a drag entered copy-mode a notch does not send the entry key again, and typing leaves it', () => {
    wheel.stepFromDrag('up')
    wheel.stepFromDrag('up', 1)
    drain()
    written = []
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX))
    drain()
    expect(sent()).toBe(TMUX_WHEEL_UP_KEY) // a scroll, no second entry
    expect(wheel.exitPrefixForInput()).toBe(TMUX_WHEEL_EXIT_KEY)
  })

  it('tells the drag listener when the belief is dropped from outside: typing, a reset, a disarm', () => {
    const heard: string[] = []
    wheel.setDragListener((why) => heard.push(why))
    // Not in copy-mode: typing leaves nothing and tells nobody.
    expect(wheel.exitPrefixForInput()).toBe('')
    expect(heard).toEqual([])
    wheel.stepFromDrag('up')
    wheel.exitPrefixForInput()
    wheel.reset()
    wheel.setEnabled(false)
    wheel.setEnabled(false) // no change: no second word
    expect(heard).toEqual(['input', 'reset', 'disarm'])
    wheel.setDragListener(null)
    wheel.setEnabled(true)
    wheel.reset()
    expect(heard).toEqual(['input', 'reset', 'disarm'])
  })

  it('tells the drag listener when a wheel notch sends tmux a scroll, and only then', () => {
    const heard: string[] = []
    wheel.setDragListener((why) => heard.push(why))
    // Down at the live bottom, a quarter notch, a pinch: nothing sent, no word.
    wheel.handleWheel(ev(WHEEL_NOTCH_PX))
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX / 4))
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX, { ctrlKey: true }))
    drain()
    expect(written).toEqual([])
    expect(heard).toEqual([])
    // The quarter notch is banked: three more quarters make a notch up.
    wheel.handleWheel(ev((-WHEEL_NOTCH_PX * 3) / 4))
    expect(heard).toEqual(['wheel'])
    // Down, now in copy-mode.
    wheel.handleWheel(ev(WHEEL_NOTCH_PX))
    expect(heard).toEqual(['wheel', 'wheel'])
    drain()
    expect(written.length).toBeGreaterThan(0)
    // The remote app takes the mouse: xterm forwards the wheel; tmux is not moved.
    wheel.handleWheel(ev(-WHEEL_NOTCH_PX), true)
    expect(heard).toEqual(['wheel', 'wheel'])
  })

  it('leaveFromDrag sends the leave key once in copy-mode, paced after the key before it, and tells no listener', () => {
    const heard: string[] = []
    wheel.setDragListener((why) => heard.push(why))
    expect(wheel.leaveFromDrag()).toBe(false)
    drain()
    expect(written).toEqual([])
    wheel.stepFromDrag('up')
    expect(written).toEqual([TMUX_WHEEL_UP_KEY])
    // The entry key went out this instant: the leave key waits its turn.
    expect(wheel.leaveFromDrag()).toBe(true)
    expect(written).toEqual([TMUX_WHEEL_UP_KEY])
    vi.advanceTimersByTime(PACE_MS)
    expect(written).toEqual([TMUX_WHEEL_UP_KEY, TMUX_WHEEL_EXIT_KEY])
    expect(wheel.inCopyMode()).toBe(false)
    expect(wheel.exitPrefixForInput()).toBe('')
    expect(heard).toEqual([])
    drain()
    wheel.setEnabled(false)
    written = []
    expect(wheel.leaveFromDrag()).toBe(false)
  })

  it('drops a drag step\'s queued keys on a keystroke, like the wheel\'s', () => {
    wheel.stepFromDrag('up')
    drain()
    wheel.stepFromDrag('up', 3)
    wheel.exitPrefixForInput()
    written = []
    drain()
    expect(written).toEqual([])
  })
})
