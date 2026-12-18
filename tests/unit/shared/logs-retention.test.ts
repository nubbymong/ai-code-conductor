import { describe, it, expect } from 'vitest'
import { KEEP_DAYS, DAY_MS, isKeepDays, keepCutoff, savedKeepDays } from '../../../src/shared/logs-retention'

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
})
