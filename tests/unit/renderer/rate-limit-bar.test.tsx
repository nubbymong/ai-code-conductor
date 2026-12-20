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
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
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
