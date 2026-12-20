// PARI42 PR 2, D10 and D24: what a tab DRAWS of its account's limits, one rule
// for both sides (usage/reset-agreement.ts windowsDrawn). A tab's own two
// windows (the 5-hour and the week, with the time their status came) and the
// readings that are known of the account (this computer's, later the
// machine's own copy) make one list:
//  1. a reading the own two contradict is another account's: nothing of it is
//     drawn, its windows by model included, and the own two stand alone;
//  2. the same window in two places (their resets within RESET_AGREE_MS): the
//     higher percent, because use only grows inside a window; on an equal
//     percent the one whose time is known, then the newest;
//  3. not the same window, or one side past its reset: the one that resets
//     later; a window with no readable reset gives way to one that has it.
// No step compares the clocks of two computers: resets are the provider's
// times, and a percent is decided before any time. Pure: a table.
import { describe, it, expect } from 'vitest'
import { windowsDrawn } from '../../../src/main/usage/reset-agreement'
import type { UsageBucket } from '../../../src/shared/usage-types'

const NOW = Date.parse('2026-12-20T12:00:00.000Z')
const HOUR = 3_600_000
const iso = (ms: number) => new Date(ms).toISOString()
const FIVE_H = iso(NOW + 3 * HOUR)
const WEEK = iso(NOW + 4 * 24 * HOUR)
const win = (key: string, percent: number, resetsAt: string, over: Partial<UsageBucket> = {}): UsageBucket => ({
  key, label: key === 'session:' ? '5h' : key === 'weekly_all:' ? 'Weekly' : 'Fable', group: key === 'session:' ? 'session' : 'weekly', percent, resetsAt, severity: 'normal', ...over,
})
const five = (percent: number, resetsAt = FIVE_H, over: Partial<UsageBucket> = {}) => win('session:', percent, resetsAt, over)
const week = (percent: number, resetsAt = WEEK, over: Partial<UsageBucket> = {}) => win('weekly_all:', percent, resetsAt, over)
const fable = (percent: number, resetsAt = WEEK, over: Partial<UsageBucket> = {}) => win('weekly:Fable', percent, resetsAt, over)
const show = (bs: UsageBucket[]) => bs.map((b) => `${b.key}=${b.percent}`)

describe('windowsDrawn: a reading the own windows contradict is another account\'s', () => {
  it('nothing of it is drawn, the limit by model included, and the own two stand alone', () => {
    const own = [five(40), week(50)]
    const other = [five(10, iso(NOW + 4 * HOUR)), week(20), fable(30)]
    expect(show(windowsDrawn(own, [other], NOW))).toEqual(['session:=40', 'weekly_all:=50'])
  })

  it('one window disagreeing is enough: the week alone', () => {
    const own = [five(40), week(50)]
    const other = [five(40), week(20, iso(NOW + 5 * 24 * HOUR)), fable(30)]
    expect(show(windowsDrawn(own, [other], NOW))).toEqual(['session:=40', 'weekly_all:=50'])
  })

  it('a reading that agrees is kept, with its limit by model', () => {
    const own = [five(40), week(50)]
    const agreeing = [five(40, iso(NOW + 3 * HOUR + 60_000)), week(50), fable(30)]
    expect(show(windowsDrawn(own, [agreeing], NOW))).toEqual(['session:=40', 'weekly_all:=50', 'weekly:Fable=30'])
  })

  it('only the contradicting reading goes when there are two', () => {
    const own = [five(40), week(50)]
    const other = [five(10, iso(NOW + 4 * HOUR)), week(20), fable(99)]
    const mine = [five(40), week(50), fable(30)]
    expect(show(windowsDrawn(own, [other, mine], NOW))).toEqual(['session:=40', 'weekly_all:=50', 'weekly:Fable=30'])
  })

  it('a window past its reset says nothing: not a contradiction', () => {
    const own = [five(40), week(50)]
    const idle = [five(90, iso(NOW - HOUR)), week(50), fable(30)]
    expect(show(windowsDrawn(own, [idle], NOW))).toEqual(['session:=40', 'weekly_all:=50', 'weekly:Fable=30'])
  })
})

describe('windowsDrawn: the same window in two places', () => {
  it('the higher percent wins from either side', () => {
    expect(show(windowsDrawn([five(40), week(50)], [[five(70), week(20)]], NOW))).toEqual(['session:=70', 'weekly_all:=50'])
    expect(show(windowsDrawn([five(70), week(60)], [[five(40), week(80)]], NOW))).toEqual(['session:=70', 'weekly_all:=80'])
  })

  it('an own figure that stood still at 40% gives way to a reading of the same window at 70%', () => {
    const own = [five(40, FIVE_H, { readingAt: NOW - 5_000 })]
    const reading = [five(70, iso(NOW + 3 * HOUR + 30_000), { readingAt: NOW - 20 * 60_000 })]
    expect(windowsDrawn(own, [reading], NOW)[0]).toMatchObject({ percent: 70, readingAt: NOW - 20 * 60_000 })
  })

  it('an equal percent: the one whose time is known; then the newest', () => {
    const known = five(40, FIVE_H, { readingAt: NOW - 3 * HOUR })
    const unknown = five(40, FIVE_H, { timeUnknown: true })
    expect(windowsDrawn([unknown], [[known]], NOW)[0]).toBe(known)
    expect(windowsDrawn([known], [[unknown]], NOW)[0]).toBe(known)
    const older = five(40, FIVE_H, { readingAt: NOW - 3 * HOUR })
    const newer = five(40, FIVE_H, { readingAt: NOW - 60_000 })
    expect(windowsDrawn([older], [[newer]], NOW)[0]).toBe(newer)
    expect(windowsDrawn([newer], [[older]], NOW)[0]).toBe(newer)
  })

  it('a clock five hours off changes nothing: a percent is decided before any time', () => {
    const own = [five(40, FIVE_H, { readingAt: NOW - 5_000 })]
    const ahead = [five(30, FIVE_H, { readingAt: NOW + 5 * HOUR })]
    const behind = [five(30, FIVE_H, { readingAt: NOW - 5 * HOUR })]
    expect(windowsDrawn(own, [ahead], NOW)[0]).toBe(own[0])
    expect(windowsDrawn(own, [behind], NOW)[0]).toBe(own[0])
    const higherBehind = [five(55, FIVE_H, { readingAt: NOW - 5 * HOUR })]
    expect(windowsDrawn(own, [higherBehind], NOW)[0]).toBe(higherBehind[0])
  })
})

describe('windowsDrawn: not the same window, or one past its reset', () => {
  it('the one that resets later', () => {
    const past = week(95, iso(NOW - HOUR), { readingAt: NOW - 10 * HOUR })
    const current = week(4, WEEK, { readingAt: NOW - 2 * HOUR })
    expect(windowsDrawn([past], [[current]], NOW)[0]).toBe(current)
    expect(windowsDrawn([current], [[past]], NOW)[0]).toBe(current)
  })

  it('two readings of a limit by model with other resets: the later', () => {
    const early = fable(80, iso(NOW + 24 * HOUR))
    const late = fable(5, iso(NOW + 5 * 24 * HOUR))
    expect(windowsDrawn([], [[early], [late]], NOW)[0]).toBe(late)
    expect(windowsDrawn([], [[late], [early]], NOW)[0]).toBe(late)
  })

  it('a window with no readable reset gives way to one that has it, whatever its percent', () => {
    const none = five(90, '')
    const has = five(10)
    expect(windowsDrawn([none], [[has]], NOW)[0]).toBe(has)
    expect(windowsDrawn([has], [[none]], NOW)[0]).toBe(has)
    expect(windowsDrawn([five(10, 'not a time')], [[has]], NOW)[0]).toBe(has)
  })
})

describe('windowsDrawn: the list', () => {
  it('the own windows first, then the others in the readings\' order; each key once', () => {
    const own = [five(40), week(50)]
    const out = windowsDrawn(own, [[week(10), fable(30), five(5)], [fable(60, WEEK), win('weekly:Opus', 7, WEEK)]], NOW)
    expect(show(out)).toEqual(['session:=40', 'weekly_all:=50', 'weekly:Fable=60', 'weekly:Opus=7'])
  })

  it('with no own windows the reading is drawn as it is', () => {
    const reading = [five(10), week(20), fable(30)]
    expect(windowsDrawn([], [reading], NOW)).toEqual(reading)
  })

  it('with nothing known, nothing', () => {
    expect(windowsDrawn([], [], NOW)).toEqual([])
    expect(windowsDrawn([], [[]], NOW)).toEqual([])
  })

  it('a window of the reading that has a time of its own keeps it', () => {
    const kept = fable(30, WEEK, { readingAt: NOW - 3 * HOUR })
    expect(windowsDrawn([five(40)], [[five(40), kept]], NOW)[1]).toBe(kept)
  })
})
