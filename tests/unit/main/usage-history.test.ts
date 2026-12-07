// 2.1.3-beta.31, lane L1 (nubbymong/aicc_planning#534; plan section 3.1):
// each account's usage history, for the Accounts dashboard's spark (per day,
// how far the weekly window rose; 14 days) and the bar's curve (the weekly
// window's readings over 8 days, one per 15 minutes at most). A rise counts on
// either side of a reset; the drop at a reset is not use.
import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  addReading, weeklyReadingOf, resetBetween, parseHistory, historyAnswer, trimRecord, UsageHistoryStore, noteProfileReadings,
  noteRegistryReading, _setUsageHistoryForTest, HISTORY_ACCOUNTS_MAX, HISTORY_DAYS, WEEKLY_POINT_DAYS, type AccountHistoryRecord, type WeeklyReading,
} from '../../../src/main/usage/usage-history'
import { saveSnapshots } from '../../../src/main/usage/usage-snapshots'
import { localDay } from '../../../src/shared/account-types'
import type { UsageBucket } from '../../../src/shared/usage-types'

/** A local time on a day of December 2026 (so its day does not hang on the zone). */
const at = (day: number, h: number, m = 0): number => new Date(2026, 11, day, h, m, 0).getTime()
const R = (t: number, percent: number, resetsAt: number | null): WeeklyReading => ({ at: t, percent, resetsAt })
/** Feed readings in order, each as it is read (`now` is its own time). */
function feed(readings: WeeklyReading[]): AccountHistoryRecord {
  let rec: AccountHistoryRecord | undefined
  for (const r of readings) rec = addReading(rec, r, r.at)
  return rec!
}
const day = (d: number): string => localDay(at(d, 12))

describe('the daily rise', () => {
  const firstReset = at(3, 0)
  const nextReset = at(10, 0)

  it('counts the rise on either side of a reset; the drop at the reset is not use', () => {
    const rec = feed([
      R(at(1, 10), 20, firstReset),
      R(at(1, 14), 35, firstReset), // +15 on the 1st
      R(at(2, 9), 60, firstReset), //  +25 on the 2nd
      R(at(3, 9), 10, nextReset), //   reset in between: +10 on the 3rd, never -50
      R(at(3, 12), 18, nextReset), //  +8 on the 3rd
    ])
    expect(rec.days).toEqual([{ day: day(1), rise: 15 }, { day: day(2), rise: 25 }, { day: day(3), rise: 18 }])
    // The first reading after the reset is marked on the curve.
    expect(rec.weekly.map((p) => !!p.reset)).toEqual([false, false, false, true, false])
  })

  it('a reset is seen by its time having come, or by the reset time moving on', () => {
    expect(resetBetween(R(at(1, 10), 50, at(1, 12)), R(at(1, 13), 5, at(8, 12)))).toBe(true)
    // The reset time moved on a week though the earlier one had not come yet by the clock.
    expect(resetBetween(R(at(1, 10), 50, at(1, 12)), R(at(1, 11), 5, at(8, 12)))).toBe(true)
    // The same window read twice, its time a few seconds apart.
    expect(resetBetween(R(at(1, 10), 50, at(8, 12)), R(at(1, 11), 52, at(8, 12) + 30_000))).toBe(false)
  })

  it('a reset time that moves on with no fall in the figure is no reset: the rise is the plain difference', () => {
    // The provider moved its schedule a day while the figure rose 60 to 62.
    const before = R(at(1, 10), 60, at(8, 12))
    const after = R(at(1, 11), 62, at(9, 12))
    expect(resetBetween(before, after)).toBe(false)
    // The same figure is no fall either.
    expect(resetBetween(before, R(at(1, 11), 60, at(9, 12)))).toBe(false)
    const rec = feed([before, after])
    expect(rec.days).toEqual([{ day: day(1), rise: 2 }])
    expect(rec.weekly.map((p) => !!p.reset)).toEqual([false, false])
  })

  it('a drop with no reset time to tell is not use either', () => {
    const rec = feed([R(at(1, 10), 40, null), R(at(1, 11), 30, null), R(at(1, 12), 33, null)])
    expect(rec.days).toEqual([{ day: day(1), rise: 3 }])
  })

  it('a day with no reading has no entry; a day with readings and no use is 0', () => {
    const rec = feed([R(at(1, 10), 20, nextReset), R(at(3, 10), 26, nextReset), R(at(4, 10), 26, nextReset)])
    expect(rec.days).toEqual([{ day: day(3), rise: 6 }, { day: day(4), rise: 0 }])
    expect(rec.days.some((d) => d.day === day(2))).toBe(false)
  })

  it('the first reading of an account starts the series and counts no day', () => {
    const rec = feed([R(at(1, 10), 70, nextReset)])
    expect(rec.days).toEqual([])
    expect(rec.weekly).toEqual([{ at: at(1, 10), percent: 70 }])
  })

  it('a reading no newer than the last one counted changes nothing (the same snapshot saved again)', () => {
    const rec = feed([R(at(1, 10), 20, nextReset), R(at(1, 11), 25, nextReset)])
    expect(addReading(rec, R(at(1, 11), 25, nextReset), at(1, 12))).toBe(rec)
    expect(addReading(rec, R(at(1, 10, 30), 40, nextReset), at(1, 12))).toBe(rec)
    // Nor does one dated in the future.
    expect(addReading(rec, R(at(9, 10), 90, nextReset), at(1, 12))).toBe(rec)
  })
})

describe('what is kept', () => {
  it('keeps 14 days of rises and 8 days of readings', () => {
    const readings: WeeklyReading[] = []
    for (let d = 1; d <= 22; d++) readings.push(R(at(d, 10), d * 2, at(31, 0)))
    const rec = feed(readings)
    expect(rec.days).toHaveLength(HISTORY_DAYS)
    expect(rec.days[0].day).toBe(day(22 - HISTORY_DAYS + 1))
    expect(rec.days[rec.days.length - 1]).toEqual({ day: day(22), rise: 2 })
    expect(rec.weekly.every((p) => p.at >= at(22, 10) - WEEKLY_POINT_DAYS * 86_400_000)).toBe(true)
    expect(rec.weekly).toHaveLength(WEEKLY_POINT_DAYS + 1)
  })

  it('at most one reading per 15 minutes: the newest in each slot, still marked after a reset', () => {
    const rec = feed([R(at(5, 10, 0), 10, at(5, 10, 3)), R(at(5, 10, 4), 2, at(12, 10)), R(at(5, 10, 14), 4, at(12, 10)), R(at(5, 10, 16), 6, at(12, 10))])
    expect(rec.weekly).toEqual([{ at: at(5, 10, 14), percent: 4, reset: true }, { at: at(5, 10, 16), percent: 6 }])
  })

  it('trims as of now, so an old account answers nothing', () => {
    const rec = feed([R(at(1, 10), 10, at(30, 0)), R(at(1, 11), 12, at(30, 0))])
    const later = trimRecord(rec, at(28, 10))
    expect(later).toEqual({ days: [], weekly: [] })
    expect(historyAnswer(new Map([['profile:p1', rec]]), at(28, 10))).toEqual([])
  })
})

describe('the weekly window of a reading', () => {
  const b = (over: Partial<UsageBucket>): UsageBucket => ({ key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 40, resetsAt: '2026-12-10T00:00:00Z', severity: 'normal', ...over })

  it('is the account-wide weekly window, never a per-model one or the 5h', () => {
    const buckets = [b({ key: 'session:', group: 'session', percent: 90 }), b({ key: 'weekly:Fable', label: 'Fable', percent: 80 }), b({ percent: 41.6 })]
    expect(weeklyReadingOf(buckets, 1000)).toEqual({ at: 1000, percent: 42, resetsAt: Date.parse('2026-12-10T00:00:00Z') })
    expect(weeklyReadingOf([b({ key: 'weekly:Fable', label: 'Fable' })], 1000)).toBeNull()
  })

  it("takes a window's own time when it was carried over from an older reading", () => {
    expect(weeklyReadingOf([b({ readingAt: 500 })], 1000)?.at).toBe(500)
    expect(weeklyReadingOf([b({ resetsAt: '' })], 1000)?.resetsAt).toBeNull()
  })
})

describe('usage-history.json', () => {
  let dir = ''
  afterEach(() => {
    _setUsageHistoryForTest(null)
    if (dir) rmSync(dir, { recursive: true, force: true })
    dir = ''
  })
  const make = (now: () => number) => {
    dir = mkdtempSync(join(tmpdir(), 'usage-history-'))
    const file = join(dir, 'CONFIG', 'usage-history.json')
    return { file, store: new UsageHistoryStore(() => file, now) }
  }

  it('is written when a reading counts, and read back by the next start', () => {
    let now = at(1, 10)
    const { file, store } = make(() => now)
    expect(store.note([{ ref: { source: 'profile', id: 'profile-a' }, reading: R(at(1, 10), 20, at(9, 0)) }])).toBe(true)
    now = at(1, 11)
    expect(store.note([{ ref: { source: 'profile', id: 'profile-a' }, reading: R(at(1, 11), 26, at(9, 0)) }])).toBe(true)
    // The same reading again: nothing counted, nothing written.
    expect(store.note([{ ref: { source: 'profile', id: 'profile-a' }, reading: R(at(1, 11), 26, at(9, 0)) }])).toBe(false)
    const again = new UsageHistoryStore(() => file, () => now)
    expect(again.answer()).toEqual([{ source: 'profile', id: 'profile-a', days: [{ day: day(1), rise: 6 }], weekly: [{ at: at(1, 10), percent: 20 }, { at: at(1, 11), percent: 26 }] }])
    // Figures only: no email, no token, no path in the file.
    expect(readFileSync(file, 'utf8')).not.toMatch(/@|token|[\\/]/i)
  })

  it('keeps at most HISTORY_ACCOUNTS_MAX accounts: the one read longest ago goes first', () => {
    const now = at(1, 10)
    const { file, store } = make(() => now)
    const ref = (n: number) => ({ source: 'profile' as const, id: `p${n}` })
    store.note(Array.from({ length: HISTORY_ACCOUNTS_MAX }, (_, n) => ({ ref: ref(n), reading: R(now - 60_000, 10, null) })))
    expect(store.answer()).toHaveLength(HISTORY_ACCOUNTS_MAX)
    // The first account is read again, so the second is the one read longest ago.
    store.note([{ ref: ref(0), reading: R(now - 30_000, 12, null) }])
    // One account more than the bound: the second goes, the first (read again) stays.
    store.note([{ ref: ref(HISTORY_ACCOUNTS_MAX), reading: R(now - 60_000, 10, null) }])
    for (const s of [store.answer(), new UsageHistoryStore(() => file, () => now).answer()]) {
      const ids = s.map((a) => a.id)
      expect(ids).toHaveLength(HISTORY_ACCOUNTS_MAX)
      expect(ids).not.toContain('p1')
      expect(ids).toContain('p0')
      expect(ids).toContain(`p${HISTORY_ACCOUNTS_MAX}`)
    }
  })

  it('a file that is there and cannot be read is never written over', () => {
    const now = at(1, 10)
    dir = mkdtempSync(join(tmpdir(), 'usage-history-'))
    const file = join(dir, 'CONFIG', 'usage-history.json')
    const logs: string[] = []
    const store = new UsageHistoryStore(() => file, () => now, (m) => logs.push(m))
    // A folder where the file should be: reading it fails (EISDIR), not ENOENT.
    mkdirSync(file, { recursive: true })
    expect(store.note([{ ref: { source: 'profile', id: 'profile-a' }, reading: R(now, 20, null) }])).toBe(true)
    // No write was tried: the store says why it is not writing, never that a write failed.
    expect(logs.some((m) => m.includes('could not be read'))).toBe(true)
    expect(logs.filter((m) => m.includes('was not written'))).toEqual([])
    expect(() => readFileSync(file, 'utf8')).toThrow()
  })

  it('a file that does not parse starts the history again; a bad entry drops only itself', () => {
    const now = at(4, 10)
    const { file, store } = make(() => now)
    mkdirSync(join(dir, 'CONFIG'), { recursive: true })
    writeFileSync(file, '{ not json')
    expect(store.answer()).toEqual([])
    const parsed = parseHistory({ accounts: {
      'profile:good': { days: [{ day: day(3), rise: 4 }, { day: '2026-02-31', rise: 1 }], weekly: [{ at: at(3, 9), percent: 101 }, { at: at(3, 10), percent: 9 }] },
      'nobody:x': { days: [{ day: day(3), rise: 1 }] },
      'profile:../x': { days: [{ day: day(3), rise: 1 }] },
    } }, now)
    expect([...parsed.keys()]).toEqual(['profile:good'])
    expect(parsed.get('profile:good')).toEqual({ days: [{ day: day(3), rise: 4 }], weekly: [{ at: at(3, 10), percent: 9 }] })
  })

  it("a saved snapshot counts each profile's reading; a registry account's reading counts under its own key", () => {
    const { store } = make(() => Date.now())
    _setUsageHistoryForTest(store)
    const t0 = Date.now() - 3_600_000
    const bucket = (percent: number): UsageBucket => ({ key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent, resetsAt: new Date(Date.now() + 86_400_000).toISOString(), severity: 'normal' })
    noteProfileReadings(new Map([['profile-a', { buckets: [bucket(10)], fetchedAt: t0 }]]))
    saveSnapshots(new Map([['profile-a', { buckets: [bucket(14)], fetchedAt: t0 + 60_000 }]]))
    noteRegistryReading('acct-0123456789abcdef', [bucket(30)], t0)
    const answer = store.answer()
    expect(answer.map((a) => `${a.source}:${a.id}`)).toEqual(['profile:profile-a', 'registry:acct-0123456789abcdef'])
    expect(answer[0].days).toEqual([{ day: localDay(t0 + 60_000), rise: 4 }])
  })
})
