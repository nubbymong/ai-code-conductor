// @vitest-environment jsdom
/**
 * RateLimitBar per-window reset display.
 *
 * Bug: the status strip showed a single standalone "resets <5h time>" after BOTH
 * the 5h and 7d bars, so the reset appeared to belong to whichever bar it sat
 * next to (usually 7d) -- misleading. The reset now renders inline in each bar
 * so 5h shows the 5h reset and 7d shows the 7d reset (gated by showResetTime).
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const { RateLimitBar } = await import('../../../src/renderer/components/terminal/RateLimitBar')

describe('RateLimitBar per-window reset', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('renders an inline reset time when showReset and resets are provided', () => {
    act(() => root.render(<RateLimitBar label="7d" pct={40} resets="2026-07-05T00:00:00Z" showReset />))
    expect(container.textContent).toContain('resets')
  })

  it('renders no visible reset text when showReset is false', () => {
    act(() => root.render(<RateLimitBar label="7d" pct={40} resets="2026-07-05T00:00:00Z" showReset={false} />))
    expect(container.textContent).not.toContain('resets')
  })

  it('renders no reset text when resets is absent even if showReset', () => {
    act(() => root.render(<RateLimitBar label="5h" pct={40} showReset />))
    expect(container.textContent).not.toContain('resets')
  })

  // #922: in the status strip a reset time is drawn in two pieces, "resets
  // <day>" and then the time, each whole or not at all; a reset today is one
  // piece. Every other place draws one text. jsdom lays nothing out, so this
  // pins the elements and classes; tests/e2e/session-strip-1280.spec.ts
  // measures them.
  it('draws its reset time in pieces in the status strip, and in one text everywhere else', async () => {
    const L = await import('../../../src/renderer/components/session-strip-layout')
    const { formatResetTime, formatResetTimeParts } = await import('../../../src/renderer/utils/terminalFormatting')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 10, 17, 12, 0, 0))
    try {
      const later = new Date(2026, 10, 19, 14, 38, 0).toISOString()
      const today = new Date(2026, 10, 17, 14, 37, 0).toISOString()
      const meter = () => container.querySelector('[data-testid="limit-meter-5h"]') as HTMLElement
      const pieces = () => {
        const wrap = meter().lastElementChild as HTMLElement
        expect(wrap.className).toBe(L.STRIP_METER_RESET_WRAP_CLASS)
        const box = wrap.firstElementChild as HTMLElement
        expect(wrap.children).toHaveLength(1)
        expect(box.className).toBe(L.STRIP_PIECES_CLASS)
        const [hold, ...rest] = [...box.children] as HTMLElement[]
        expect(hold.className).toBe(L.STRIP_FIGURES_HOLD_CLASS)
        expect(hold.textContent).toBe('')
        expect(hold.getAttribute('aria-hidden')).toBe('true')
        return rest
      }
      act(() => root.render(<RateLimitBar label="5h" pct={40} resets={later} showReset strip />))
      const { day, time } = formatResetTimeParts(later)
      const [first, second] = pieces()
      expect(pieces()).toHaveLength(2)
      expect(first.className).toBe(L.STRIP_METER_RESET_CLASS)
      expect(first.textContent).toBe(`resets ${day}`)
      expect(second.className).toBe(L.STRIP_METER_RESET_TIME_CLASS)
      expect(second.textContent).toBe(` ${time}`)
      for (const el of [first, second]) {
        expect(el.classList.contains('shrink-0'), el.className).toBe(true)
        expect(el.classList.contains('truncate'), el.className).toBe(false)
      }
      expect(meter().textContent).toContain(`resets ${formatResetTime(later)}`)
      // The meter's hover keeps the whole, and the pieces sit inside it.
      expect(meter().getAttribute('title')).toContain(`resets ${formatResetTime(later)}`)

      act(() => root.render(<RateLimitBar label="5h" pct={40} resets={today} showReset strip />))
      expect(pieces().map((el) => el.textContent)).toEqual([`resets ${formatResetTime(today)}`])

      act(() => root.render(<RateLimitBar label="5h" pct={40} resets={later} showReset />))
      const wrap = meter().lastElementChild as HTMLElement
      expect(wrap.className).toBe(L.RATE_LIMIT_RESET_WRAP_CLASS)
      expect(wrap.children).toHaveLength(1)
      expect(wrap.firstElementChild!.className).toBe(L.RATE_LIMIT_RESET_CLASS)
      expect(wrap.textContent).toBe(`resets ${formatResetTime(later)}`)
    } finally {
      vi.useRealTimers()
    }
  })

  // #922: only the status strip's form lets its bar give way; the footer's
  // compact bar and every other place keep their width.
  it('keeps its bar at its width unless it is the status strip\'s', () => {
    const bar = () => container.querySelector('[role="progressbar"]') as HTMLElement
    act(() => root.render(<RateLimitBar label="5h" pct={40} />))
    expect(bar().style.width).toBe('64px')
    expect(bar().classList.contains('shrink-0')).toBe(true)
    expect(bar().parentElement!.hasAttribute('title')).toBe(true)
    // Nor does the meter around it grow or shrink: that is the strip's form's alone.
    expect(bar().parentElement!.className).toBe('flex items-center gap-1.5')
    act(() => root.render(<RateLimitBar label="5h" pct={40} compact />))
    expect(bar().style.width).toBe('46px')
    expect(bar().parentElement!.className).toBe('flex items-center gap-1.5')
    act(() => root.render(<RateLimitBar label="5h" pct={40} strip />))
    expect(bar().style.width).toBe('')
    // Its column's longest is 64 px unless the strip's telemetry sets it (beside the Copilot meter it does).
    expect(bar().parentElement!.classList.contains('grid-cols-[minmax(24px,var(--strip-limit-bar,64px))]')).toBe(true)
  })

  // #922: in the status strip a reading's age gives way too, after the bar, in
  // a column of its own; its time stays in the meter's title. Every other place
  // draws the age as a plain item that keeps its width.
  it('lets its age give way only in the status strip\'s form', async () => {
    const { STRIP_METER_AGE_WRAP_CLASS, STRIP_METER_AGE_CLASS, STRIP_METER_RESET_WRAP_CLASS, STRIP_METER_BAR_WRAP_CLASS, STRIP_PIECES_CLASS, STRIP_FIGURES_HOLD_CLASS } = await import('../../../src/renderer/components/session-strip-layout')
    const age = () => container.querySelector('[data-testid="rate-limit-age"]') as HTMLElement
    const meter = () => container.querySelector('[data-testid="limit-meter-5h"]') as HTMLElement
    act(() => root.render(<RateLimitBar label="5h" pct={40} age="3h old" readMinute={29_000_000} />))
    expect(age().parentElement).toBe(meter())
    expect(age().className).toBe('tabular-nums shrink-0')
    act(() => root.render(<RateLimitBar label="5h" pct={40} age="3h old" readMinute={29_000_000} strip />))
    expect(age().textContent).toBe('3h old')
    expect(age().className).toBe(STRIP_METER_AGE_CLASS)
    // Whole or not at all: in a box of pieces, after its empty first item.
    const box = age().parentElement as HTMLElement
    expect(box.className).toBe(STRIP_PIECES_CLASS)
    expect((box.firstElementChild as HTMLElement).className).toBe(STRIP_FIGURES_HOLD_CLASS)
    expect(age().classList.contains('truncate')).toBe(false)
    expect(box.parentElement!.className).toBe(STRIP_METER_AGE_WRAP_CLASS)
    expect(box.parentElement!.parentElement).toBe(meter())
    expect(meter().getAttribute('title')).toContain('read ')
    // The room goes to the age first, then the bar, then the reset time.
    // Renewed for #922: the bar's column takes its least, its basis and its
    // longest from what it holds, its padding with it, so that no text size
    // makes a sum in px disagree with a padding in rem.
    for (const c of ['min-w-min', 'basis-[min-content]', 'grow-[1000000]', 'max-w-max']) expect(STRIP_METER_BAR_WRAP_CLASS.split(' '), c).toContain(c)
    for (const c of ['basis-0', 'grow', 'max-w-max']) expect(STRIP_METER_RESET_WRAP_CLASS.split(' '), c).toContain(c)
  })

  // #922: in the status strip a meter draws no box of its own, so the parts of
  // all the meters share one line and a strip's bars are of one length,
  // whichever readings are old. Each part carries the meter's title, from the
  // meter as the context meter's parts do, and the room between two parts is a
  // part's own, so the hover has no hole. jsdom lays nothing out:
  // tests/e2e/session-strip-1280.spec.ts measures it.
  it('draws no box in the status strip, and each part carries the meter\'s title and the room beside it', async () => {
    const L = await import('../../../src/renderer/components/session-strip-layout')
    act(() => root.render(<RateLimitBar label="5h" pct={40} resets="2099-01-01T00:00:00Z" showReset age="3h old" readMinute={29_000_000} strip />))
    const meter = container.querySelector('[data-testid="limit-meter-5h"]') as HTMLElement
    expect(meter.className).toBe(L.STRIP_METER_CLASS)
    expect(meter.className).toBe('contents')
    expect(meter.getAttribute('title')).toContain('5h window')
    const parts = [...meter.children] as HTMLElement[]
    expect(parts).toHaveLength(5)
    for (const part of parts) expect(part.closest('[title]'), part.className).toBe(meter)
    const [label, barWrap, , ageWrap, resetWrap] = parts
    // The 6 px between two parts: the label's and the bar column's padding, and
    // the pieces' margin inside their wraps.
    for (const part of [label, barWrap]) expect(part.classList.contains('pr-1.5'), part.className).toBe(true)
    for (const part of [ageWrap, resetWrap]) expect(part.className).not.toMatch(/-ml-/)
    // The bar's column is as high as the line, so there is no hole above or below the bar.
    for (const c of ['self-stretch', 'items-center']) expect(barWrap.classList.contains(c), c).toBe(true)
    // And the row that holds the meters leaves no gap between two parts.
    expect(L.STRIP_METERS_CLASS.split(' ').filter((c) => /^gap-/.test(c))).toEqual([])
  })

  // The fill has a 300 ms width transition: it takes the whole percent the figure shows, so a reading of 40.4 and one of 40.1
  // leave the width alone and the status line's every report does not restart the transition.
  it('fills by the whole percent its figure shows, not the exact share', () => {
    const fill = () => container.querySelector('[role="progressbar"] > span') as HTMLElement
    act(() => root.render(<RateLimitBar label="5h" pct={40.4} />))
    expect(fill().style.width).toBe('40%')
    expect(container.textContent).toContain('40%')
    act(() => root.render(<RateLimitBar label="5h" pct={40.1} />))
    expect(fill().style.width).toBe('40%')
    act(() => root.render(<RateLimitBar label="5h" pct={40.6} />))
    expect(fill().style.width).toBe('41%')
    expect(container.textContent).toContain('41%')
  })

  it('holds the fill to 0 to 100 and keeps the aria values as they were', () => {
    const bar = () => container.querySelector('[role="progressbar"]') as HTMLElement
    act(() => root.render(<RateLimitBar label="7d" pct={104} />))
    expect((bar().firstElementChild as HTMLElement).style.width).toBe('100%')
    expect(bar().getAttribute('aria-valuenow')).toBe('100')
    act(() => root.render(<RateLimitBar label="7d" pct={-3} />))
    expect((bar().firstElementChild as HTMLElement).style.width).toBe('0%')
    expect(bar().getAttribute('aria-valuenow')).toBe('0')
    act(() => root.render(<RateLimitBar label="7d" pct={40.4} />))
    expect(bar().getAttribute('aria-valuenow')).toBe('40.4')
    expect(bar().getAttribute('aria-valuetext')).toBe('40% used')
  })
})

// L5.5: the pending meter's words claim no wait for the
// status line. While Claude Code asks which account a conversation belongs
// to, nothing is sent and no reading can come until the user answers; the
// tooltip and the spoken value say only that there is no reading yet.
describe('RateLimitBarPending words', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('says there is no reading yet, and nothing of the status line', async () => {
    const { RateLimitBarPending } = await import('../../../src/renderer/components/terminal/RateLimitBar')
    act(() => root.render(<><RateLimitBarPending label="5h" /><RateLimitBarPending label="Weekly" compact /></>))
    const pending = [...container.querySelectorAll('[data-testid="rate-limit-pending"]')]
    expect(pending).toHaveLength(2)
    expect(pending.map((p) => p.getAttribute('title'))).toEqual([
      `5h window ${String.fromCharCode(0x2014)} no reading yet; it shows once the session reports one`,
      `Weekly window ${String.fromCharCode(0x2014)} no reading yet; it shows once the session reports one`,
    ])
    for (const p of pending) {
      expect(p.getAttribute('title')).not.toMatch(/status line/i)
      expect(p.querySelector('[role="progressbar"]')?.getAttribute('aria-valuetext')).toBe('no reading yet')
    }
  })
})

// PARI42 PR 2, scope section 4: one component draws what windowShown says, on the
// strip and the footer. A window says its figure, its figure with its age, or
// Not read; never a bare "--%".
describe('WindowMeter: what a limit window shows', () => {
  let container: HTMLDivElement
  let root: Root
  const NOW = Date.parse('2026-12-20T12:00:00.000Z')
  const HOUR = 3_600_000
  const AHEAD = '2026-12-21T00:00:00.000Z'
  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })
  const draw = async (bucket: Parameters<typeof import('../../../src/renderer/components/terminal/RateLimitBar').WindowMeter>[0]['bucket'], extra: { compact?: boolean } = {}) => {
    const { WindowMeter } = await import('../../../src/renderer/components/terminal/RateLimitBar')
    act(() => root.render(<WindowMeter label="Weekly" bucket={bucket} now={NOW} showReset={false} {...extra} />))
  }

  it('read a moment ago: the figure alone, no age', async () => {
    await draw({ percent: 7, resetsAt: AHEAD, readingAt: NOW - 5_000 })
    expect(container.textContent).toContain('7%')
    expect(container.textContent).not.toMatch(/old/)
    expect(container.querySelector('[data-testid="rate-limit-age"]')).toBeNull()
  })

  it('read three hours ago, its reset ahead: the figure and "3h old"', async () => {
    await draw({ percent: 7, resetsAt: AHEAD, readingAt: NOW - 3 * HOUR })
    expect(container.textContent).toContain('7%')
    expect(container.querySelector('[data-testid="rate-limit-age"]')?.textContent).toBe('3h old')
    expect(container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('7')
  })

  it('its time not known: the figure muted, with no age', async () => {
    await draw({ percent: 7, resetsAt: AHEAD, timeUnknown: true })
    expect(container.textContent).toContain('7%')
    expect(container.querySelector('[data-testid="rate-limit-age"]')).toBeNull()
    expect(container.querySelector('[data-muted="true"]')).not.toBeNull()
  })

  it('past its reset: Not read, no bar and no percent; the hover says when it was last read and when it reset', async () => {
    await draw({ percent: 7, resetsAt: '2026-12-20T06:00:00.000Z', readingAt: NOW - 8 * HOUR })
    const meter = container.querySelector('[data-testid="rate-limit-no-reading"]') as HTMLElement
    expect(meter.textContent).toBe('Weekly:Not read')
    expect(container.querySelector('[role="progressbar"]')).toBeNull()
    expect(container.textContent).not.toMatch(/%/)
    expect(meter.getAttribute('title')).toMatch(/^Weekly window .* Not read, reset .*, last read 8 h ago$/)
  })

  it('past its reset with no time to say: Not read, and the hover names no last read', async () => {
    await draw({ percent: 7, resetsAt: '2026-12-20T06:00:00.000Z' })
    const meter = container.querySelector('[data-testid="rate-limit-no-reading"]') as HTMLElement
    expect(meter.textContent).toBe('Weekly:Not read')
    expect(meter.getAttribute('title')).not.toMatch(/last read/)
  })

  it('compact: the short label and Not read', async () => {
    await draw({ percent: 7, resetsAt: '2026-12-20T06:00:00.000Z', readingAt: NOW - 8 * HOUR }, { compact: true })
    expect(container.querySelector('[data-testid="rate-limit-no-reading"]')?.textContent).toBe('WNot read')
  })

  it('no reading yet: the waiting look and no text of a figure', async () => {
    await draw(null)
    const meter = container.querySelector('[data-testid="rate-limit-pending"]') as HTMLElement
    expect(meter.textContent).toBe('Weekly:')
    expect(container.textContent).not.toMatch(/-%|%/)
  })
})

describe('the pending meter has no figure text', () => {
  it('draws the bar and the label, never --%', async () => {
    const { RateLimitBarPending } = await import('../../../src/renderer/components/terminal/RateLimitBar')
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => root.render(<RateLimitBarPending label="5h" />))
    expect(container.textContent).toBe('5h:')
    act(() => root.unmount())
    container.remove()
  })
})
