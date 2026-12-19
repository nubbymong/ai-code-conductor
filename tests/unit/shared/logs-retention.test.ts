import { describe, it, expect } from 'vitest'
import { KEEP_DAYS, DAY_MS, isKeepDays, keepCutoff, keepMayDelete, nextIndexClock, readIndexClock, savedKeepDays } from '../../../src/shared/logs-retention'

// LOGS40 PR 4: the three ages Keep for offers, the time a conversation must be older than, and how a saved
// value is read. One module, read by the worker, the main process and the Settings group, so the dialog's
// count, Export first and the delete name the same set.
describe('Keep for: the rules every part shares', () => {
  const MIN = 60_000
  it('offers 1 year, 90 days and 30 days; anything else is no choice', () => {
    expect([...KEEP_DAYS]).toEqual([365, 90, 30])
    for (const d of [365, 90, 30]) expect(isKeepDays(d)).toBe(true)
    for (const d of [0, -30, 1, 45, 366, 30.5, NaN, Infinity, '30', null, undefined, {}, [30]]) expect(isKeepDays(d)).toBe(false)
  })

  it('a conversation is older than N days when its last time is before now minus N whole days', () => {
    const now = Date.UTC(2026, 11, 18, 12, 0, 0)
    expect(DAY_MS).toBe(86_400_000)
    expect(keepCutoff(30, now)).toBe(now - 30 * 86_400_000)
    expect(keepCutoff(365, now)).toBe(now - 365 * 86_400_000)
  })

  it('a saved value is read as Forever (null) unless it is one of the three, so an unknown value never deletes', () => {
    expect(savedKeepDays({})).toBeNull()
    expect(savedKeepDays({ loggingKeepDays: null })).toBeNull()
    expect(savedKeepDays({ loggingKeepDays: 90 })).toBe(90)
    expect(savedKeepDays({ loggingKeepDays: 30 })).toBe(30)
    for (const v of [0, 7, 45, -90, '90', NaN, 1e9, true, [], {}]) expect(savedKeepDays({ loggingKeepDays: v })).toBeNull()
  })

  it('a clock agrees up to 7 days after the index was last open, the time its worker ran counted as open, and up to 10 minutes before it', () => {
    const at = Date.UTC(2026, 11, 18, 12, 0, 0)
    const was = { seen: at, heldAt: null, jumped: false }
    for (const now of [at - 10 * MIN, at - 1000, at, at + 1, at + 7 * DAY_MS]) expect(nextIndexClock(was, now), String(now - at)).toEqual({ seen: now, heldAt: null, jumped: false })
    for (const now of [at - 10 * MIN - 1, at - 400 * DAY_MS, at + 7 * DAY_MS + 1]) expect(nextIndexClock(was, now), String(now - at)).toEqual({ seen: now, heldAt: now, jumped: true })
    expect(nextIndexClock(was, at + 20 * DAY_MS, 14 * DAY_MS)).toEqual({ seen: at + 20 * DAY_MS, heldAt: null, jumped: false })
    expect(nextIndexClock(was, at + 20 * DAY_MS, 12 * DAY_MS).jumped).toBe(true)
  })

  it('a wait ends a day after it began, and a choice is held by a jump only', () => {
    const at = Date.UTC(2026, 11, 18, 12, 0, 0)
    for (const jumped of [true, false]) {
      const held = { seen: at, heldAt: at, jumped }
      expect(nextIndexClock(held, at + DAY_MS - 1)).toEqual({ seen: at + DAY_MS - 1, heldAt: at, jumped })
      expect(nextIndexClock(held, at + DAY_MS)).toEqual({ seen: at + DAY_MS, heldAt: null, jumped: false })
      expect([keepMayDelete(held, false), keepMayDelete(held, true)]).toEqual([false, !jumped])
    }
    expect(keepMayDelete({ seen: at, heldAt: null, jumped: false }, false)).toBe(true)
    expect(nextIndexClock(null, at)).toEqual({ seen: at, heldAt: at, jumped: false })
  })

  it('a wait ends at a later start up to 60 days on, and begins again past that or at a step back of more than 10 minutes', () => {
    const at = Date.UTC(2026, 11, 18, 12, 0, 0)
    const held = { seen: at, heldAt: at, jumped: true }
    for (const now of [at + 8 * DAY_MS, at + 60 * DAY_MS]) expect(nextIndexClock(held, now), String(now - at)).toEqual({ seen: now, heldAt: null, jumped: false })
    for (const now of [at + 60 * DAY_MS + 1, at + 400 * DAY_MS, at - 10 * MIN - 1]) expect(nextIndexClock(held, now), String(now - at)).toEqual({ seen: now, heldAt: now, jumped: true })
    // the gap is from the last start, not from when the wait began
    expect(nextIndexClock({ seen: at + DAY_MS / 2, heldAt: at, jumped: true }, at + 60 * DAY_MS + DAY_MS / 2).heldAt).toBeNull()
    // a step back of a few minutes neither ends the wait nor begins it again
    expect(nextIndexClock(held, at - 10 * MIN)).toEqual({ seen: at - 10 * MIN, heldAt: at, jumped: true })
  })

  /** What each start over a year may delete, the clock read through `off`; the index keeps the clock between two starts as text. */
  const starts = (everyDays: number, off: (day: number) => number = () => 0): boolean[] => {
    let stored: string | undefined
    const may: boolean[] = []
    for (let day = 0; day <= 365; day += everyDays) {
      const clock = nextIndexClock(readIndexClock(stored), Date.UTC(2026, 0, 3, 10) + day * DAY_MS + off(day))
      stored = JSON.stringify(clock)
      may.push(keepMayDelete(clock, false))
    }
    return may
  }

  it('a year of starts every day, 8, 14, 30 or 60 days: after the first, one of every two deletes', () => {
    for (const everyDays of [1, 8, 14, 30, 60]) {
      const may = starts(everyDays)
      expect(may[0]).toBe(false)
      for (let i = 2; i < may.length; i++) expect(may[i - 1] || may[i], `every ${everyDays} days, start ${i}`).toBe(true)
    }
    expect(starts(1).slice(1).every(Boolean), 'every day: each start').toBe(true)
  })

  it('the same with the app left open for days at each start: its hourly notes do not end the wait, the next start does', () => {
    for (const [everyDays, openHours] of [[8, 30], [14, 48], [30, 100], [60, 26]]) {
      let stored: string | undefined
      const may: boolean[] = []
      for (let day = 0; day <= 365; day += everyDays) {
        const at = Date.UTC(2026, 0, 3, 10) + day * DAY_MS
        let clock = nextIndexClock(readIndexClock(stored), at)
        may.push(keepMayDelete(clock, false))
        for (let h = 1; h <= openHours; h++) clock = nextIndexClock(clock, at + h * 3_600_000, 3_600_000)
        stored = JSON.stringify(clock)
      }
      for (let i = 2; i < may.length; i++) expect(may[i - 1] || may[i], `every ${everyDays} days, open ${openHours} h, start ${i}`).toBe(true)
    }
  })

  it('a choice made while the app stays open waits a day from the jump, and does not end the wait', () => {
    const at = Date.UTC(2026, 11, 18, 12, 0, 0)
    const held = { seen: at, heldAt: at, jumped: true }
    const soon = nextIndexClock(held, at + DAY_MS - 1, DAY_MS - 1)
    expect(keepMayDelete(soon, true)).toBe(false)
    const later = nextIndexClock(soon, at + DAY_MS, 1)
    expect(later).toEqual({ seen: at + DAY_MS, heldAt: at, jumped: true })
    expect(keepMayDelete(later, true)).toBe(true)
    expect(keepMayDelete(later, false)).toBe(false)
  })

  it('a clock 400 days ahead for one start, then right again: neither start deletes, and the right clock does from the day after', () => {
    const may = starts(1, (day) => (day === 20 ? 400 * DAY_MS : 0))
    expect(may.map((m, day) => (m ? null : day)).filter((day) => day !== null)).toEqual([0, 20, 21])
  })

  it('a stored clock that does not read is none', () => {
    const good = { seen: 5, heldAt: 4, jumped: true }
    expect(readIndexClock(JSON.stringify(good))).toEqual(good)
    expect(readIndexClock('{"seen":5}')).toEqual({ seen: 5, heldAt: null, jumped: false })
    for (const v of [undefined, '', 'x', 'null', '5', '[]', '{}', '{"seen":"5"}', '{"seen":null}']) expect(readIndexClock(v), String(v)).toBeNull()
  })
})
