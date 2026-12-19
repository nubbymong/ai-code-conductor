import { describe, it, expect } from 'vitest'
import { KEEP_DAYS, DAY_MS, isKeepDays, keepCutoff, keepMayDelete, nextIndexClock, readIndexClock, savedKeepDays } from '../../../src/shared/logs-retention'

// LOGS40 PR 4: the three ages Keep for offers, the time a conversation must be older than, and how a saved
// value is read. One module, read by the worker, the main process and the Settings group, so the dialog's
// count, Export first and the delete name the same set.
describe('Keep for: the rules every part shares', () => {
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

  it('a clock agrees up to 7 days after the index was last open, the time its worker ran counted as open, and never before it', () => {
    const at = Date.UTC(2026, 11, 18, 12, 0, 0)
    const was = { seen: at, heldAt: null, jumped: false }
    for (const now of [at, at + 1, at + 7 * DAY_MS]) expect(nextIndexClock(was, now), String(now - at)).toEqual({ seen: now, heldAt: null, jumped: false })
    for (const now of [at - 1, at - 400 * DAY_MS, at + 7 * DAY_MS + 1]) expect(nextIndexClock(was, now), String(now - at)).toEqual({ seen: now, heldAt: now, jumped: true })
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

  it('a stored clock that does not read is none', () => {
    const good = { seen: 5, heldAt: 4, jumped: true }
    expect(readIndexClock(JSON.stringify(good))).toEqual(good)
    expect(readIndexClock('{"seen":5}')).toEqual({ seen: 5, heldAt: null, jumped: false })
    for (const v of [undefined, '', 'x', 'null', '5', '[]', '{}', '{"seen":"5"}', '{"seen":null}']) expect(readIndexClock(v), String(v)).toBeNull()
  })
})
