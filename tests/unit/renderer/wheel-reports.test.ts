/**
 * 2.1.3-beta.43 (#874): how many wheel reports an event is worth over a program
 * that tracks the mouse (components/terminal/wheelReports.ts). The distance is
 * the terminal's own for its history: 50 px a notch over the cell's height.
 * wheel-reports-xterm.test.ts runs the same rule through the real xterm.
 */
import { describe, it, expect } from 'vitest'
import { createWheelSum, createWheelReports } from '../../../src/renderer/components/terminal/wheelReports'
import { codexDescriptor } from '../../../src/renderer/providers/codex'

/** The Codex package's own fact. */
const CODEX = codexDescriptor.wheelScroll!

/** One event as Chromium gives it. A notch is 100 of deltaY and -120 of wheelDeltaY. */
const wheel = (deltaY: number, over: Record<string, unknown> = {}) => ({
  deltaX: 0, deltaY, wheelDeltaY: -deltaY * 1.2, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...over,
})
const notch = (sign: 1 | -1 = 1, over: Record<string, unknown> = {}) => wheel(100 * sign, over)

/** Cell heights of a 12, a 14 and a 20 px font, near enough. */
const at = (over: Partial<{ mode: string; version: string | undefined; cellHeight: number; sensitivity: number; most: number }> = {}) => ({
  mode: 'any', version: '0.179.0' as string | undefined, cellHeight: 17, sensitivity: 1, most: 40, ...over,
})

describe('the reports one wheel event is worth', () => {
  it.each([[14, 4], [17, 3], [24, 2]])('a notch at a cell %i px high is %i reports, the terminal\'s own rows to the nearest', (cellHeight, reports) => {
    expect(createWheelSum()(notch(), CODEX, at({ cellHeight }))).toBe(reports)
    expect(Math.abs(reports - 50 / cellHeight)).toBeLessThanOrEqual(0.5)
  })

  it('many notches add up to the terminal\'s own distance, a part kept from one to the next', () => {
    const sum = createWheelSum()
    let total = 0
    for (let i = 0; i < 20; i++) total += sum(notch(), CODEX, at())!
    expect(Math.abs(total - (20 * 50) / 17)).toBeLessThanOrEqual(1)
  })

  it('a trackpad\'s small events add up and never run away: at most one report each here', () => {
    const sum = createWheelSum()
    const each = Array.from({ length: 30 }, () => sum(wheel(4), CODEX, at())!)
    expect(Math.max(...each)).toBeLessThanOrEqual(1)
    // 30 events of 4.8 wheelDelta are 1.2 notches, 60 px, 3.5 rows.
    expect(Math.abs(each.reduce((a, b) => a + b, 0) - 60 / 17)).toBeLessThanOrEqual(1)
  })

  it('a part of a row is dropped when the wheel turns', () => {
    const sum = createWheelSum()
    // 0.29 of a row each way: banked, never sent. Without the drop the turn would send one.
    expect(sum(wheel(10), CODEX, at())).toBe(0)
    expect(sum(wheel(-10), CODEX, at())).toBe(0)
    expect(sum(wheel(-10), CODEX, at())).toBe(1)
  })

  it('a freewheeling event sends at most what the view holds, and owes nothing after', () => {
    const sum = createWheelSum()
    expect(sum(wheel(10_000), CODEX, at({ most: 40 }))).toBe(40)
    expect(sum(wheel(4), CODEX, at({ most: 40 }))).toBe(0)
  })

  it('a sideways swipe moves no row, as the terminal\'s own scroll takes the stronger axis', () => {
    expect(createWheelSum()(wheel(10, { deltaX: 200 }), CODEX, at())).toBe(0)
  })

  it('sends nothing for a sliver of movement that Chromium counts as no wheel at all', () => {
    expect(createWheelSum()(wheel(0.4, { wheelDeltaY: 0 }), CODEX, at())).toBe(0)
  })

  it('counts an assistant\'s rows a report, and the terminal\'s own scroll sensitivity', () => {
    expect(createWheelSum()(notch(), { rowsPerReport: 3, from: '0.1.0' }, at())).toBe(1)
    expect(createWheelSum()(notch(), CODEX, at({ sensitivity: 2 }))).toBe(6)
  })

  it('from 0.162.0, and where no version was read, a notch is counted', () => {
    for (const version of [undefined, '', 'unknown', '0.162.0', '0.163.0-alpha.1']) {
      expect(createWheelSum()(notch(), CODEX, at({ version }))).toBe(3)
    }
  })

  it('an older release is left to xterm: up to 0.161.0 Codex moves three rows for the one report itself', () => {
    for (const version of ['0.161.0', '0.160.1', '0.157.1', '0.155.1']) {
      expect(createWheelSum()(notch(), CODEX, at({ version }))).toBeNull()
    }
  })

  it('leaves the event to xterm with a key held, with no tracking that reports a wheel, and with nothing to measure', () => {
    for (const key of ['shiftKey', 'ctrlKey', 'altKey', 'metaKey']) expect(createWheelSum()(notch(1, { [key]: true }), CODEX, at())).toBeNull()
    for (const mode of ['none', 'x10']) expect(createWheelSum()(notch(), CODEX, at({ mode }))).toBeNull()
    expect(createWheelSum()(wheel(0), CODEX, at())).toBeNull()
    expect(createWheelSum()(notch(1, { wheelDeltaY: undefined }), CODEX, at())).toBeNull()
    for (const cellHeight of [0, Number.NaN]) expect(createWheelSum()(notch(), CODEX, at({ cellHeight }))).toBeNull()
  })

  it('an assistant that states no fact has every event left to xterm, whatever the terminal says', () => {
    const term = { get modes(): never { throw new Error('read') } }
    const handle = createWheelReports(term as never, undefined, () => '9.9.9')
    expect(handle(notch() as unknown as WheelEvent)).toBe(true)
  })
})
