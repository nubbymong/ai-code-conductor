// What earlier builds filed under the wrong account, repaired (owner, 12 Dec
// 2026). A helper tab's frame that named another account's windows was filed
// under this one: its figure sits in the account's weekly curve, and the
// reset time it carried drew a false reset and a day of use that never
// happened. Repaired, each once per build:
//  - at start, the histories of app profiles no longer on the list go (a
//    registry account's are left alone), only when the list read in full and
//    names at least one account; the build is kept in usage-history.json;
//  - a removed account's history goes with it;
//  - the first whole reading of an account repairs its week: a point inside
//    the window above the whole reading goes, a false reset mark there is
//    cleared, and the days inside it are counted again.
// Host-safe: files in a temp folder of the test's own; synthetic figures.
import { describe, it, expect, afterEach } from 'vitest'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { addReading, repairWeeklyHistory, UsageHistoryStore, type AccountHistoryRecord, type WeeklyReading } from '../../../src/main/usage/usage-history'
import { localDay } from '../../../src/shared/account-types'
import { orphansOf } from '../../../src/main/usage/usage-repair'

/** A local time on a day of December 2026 (its day does not hang on the zone). */
const at = (day: number, h: number, m = 0): number => new Date(2026, 11, day, h, m, 0).getTime()
const R = (t: number, percent: number, resetsAt: number | null): WeeklyReading => ({ at: t, percent, resetsAt })
const day = (d: number): string => localDay(at(d, 12))
function feed(readings: WeeklyReading[]): AccountHistoryRecord {
  let rec: AccountHistoryRecord | undefined
  for (const r of readings) rec = addReading(rec, r, r.at)
  return rec!
}

// The account's own week resets on the 10th; the other account's on the 7th.
const OWN_RESET = at(10, 0)
const OTHER_RESET = at(7, 12)
/** The incident, as an earlier build filed it: two own readings, the other
 *  account's 96% from a helper tab, then the account's own again. */
const INCIDENT: WeeklyReading[] = [
  R(at(4, 10), 20, OWN_RESET),
  R(at(5, 10), 30, OWN_RESET),
  R(at(6, 10), 96, OTHER_RESET), // the other account's frame
  R(at(6, 14), 32, OWN_RESET), //   its reset "moved on" with a fall: a false reset
]
const TRUSTED = R(at(7, 10), 35, OWN_RESET)

describe('repairWeeklyHistory: a whole reading repairs the week', () => {
  it('the incident as filed: 96 on the curve, a false reset, and 98 points of use on one day', () => {
    const rec = feed(INCIDENT)
    expect(rec.weekly.map((p) => p.percent)).toEqual([20, 30, 96, 32])
    expect(rec.weekly.map((p) => !!p.reset)).toEqual([false, false, false, true])
    expect(rec.days).toEqual([{ day: day(5), rise: 10 }, { day: day(6), rise: 98 }])
  })

  it('repaired: the point above the whole reading goes, the false reset is cleared, the day is counted again', () => {
    const fixed = repairWeeklyHistory(feed(INCIDENT), TRUSTED, TRUSTED.at)
    expect(fixed.weekly).toEqual([{ at: at(4, 10), percent: 20 }, { at: at(5, 10), percent: 30 }, { at: at(6, 14), percent: 32 }])
    expect(fixed.days).toEqual([{ day: day(5), rise: 10 }, { day: day(6), rise: 2 }])
    expect(fixed.last).toEqual(R(at(6, 14), 32, OWN_RESET))
    // Then the whole reading is counted from the account's own figure.
    expect(addReading(fixed, TRUSTED, TRUSTED.at).days).toEqual([{ day: day(5), rise: 10 }, { day: day(6), rise: 2 }, { day: day(7), rise: 3 }])
  })

  it('a last reading that was the other account\'s gives way to the account\'s newest own point, with the window\'s reset', () => {
    const fixed = repairWeeklyHistory(feed(INCIDENT.slice(0, 3)), TRUSTED, TRUSTED.at)
    expect(fixed.last).toEqual(R(at(5, 10), 30, OWN_RESET))
    expect(addReading(fixed, TRUSTED, TRUSTED.at).days).toEqual([{ day: day(5), rise: 10 }, { day: day(7), rise: 5 }])
  })

  it('the real reset where the window began keeps its mark, and what is before the window is left as it was', () => {
    const rec = feed([R(at(2, 10), 70, at(3, 0)), R(at(3, 9), 5, OWN_RESET), R(at(4, 10), 20, OWN_RESET), R(at(6, 10), 96, OTHER_RESET), R(at(6, 14), 32, OWN_RESET)])
    const fixed = repairWeeklyHistory(rec, TRUSTED, TRUSTED.at)
    expect(fixed.weekly.map((p) => [p.percent, !!p.reset])).toEqual([[70, false], [5, true], [20, false], [32, false]])
    // The window's first day (the 3rd) is left as counted; the 4th and the 6th again.
    expect(fixed.days).toEqual([{ day: day(3), rise: 5 }, { day: day(4), rise: 15 }, { day: day(6), rise: 12 }])
  })

  it('an account\'s own history is left as it was', () => {
    const rec = feed([R(at(4, 10), 20, OWN_RESET), R(at(5, 10), 30, OWN_RESET), R(at(6, 14), 32, OWN_RESET)])
    expect(repairWeeklyHistory(rec, TRUSTED, TRUSTED.at)).toEqual(rec)
  })

  it('a whole reading with no reset time repairs nothing', () => {
    const rec = feed(INCIDENT)
    expect(repairWeeklyHistory(rec, R(at(7, 10), 35, null), at(7, 10))).toBe(rec)
  })
})

const PREFIX = 'ccc-usage-repair-'
let dir = ''
afterEach(() => {
  // TEST CLEANUP GUARD: this suite's own temp folder only.
  if (dir && dir.includes(PREFIX)) rmSync(dir, { recursive: true, force: true })
  dir = ''
})
function storeWith(accounts: Record<string, AccountHistoryRecord> | null, extra: Record<string, unknown> = {}): { store: UsageHistoryStore; file: string; logs: string[] } {
  dir = mkdtempSync(join(tmpdir(), PREFIX))
  const file = join(dir, 'usage-history.json')
  if (accounts) writeFileSync(file, JSON.stringify({ version: 1, ...extra, accounts }))
  const logs: string[] = []
  return { store: new UsageHistoryStore(() => file, () => TRUSTED.at, (m) => logs.push(m)), file, logs }
}
const onDisk = (file: string): { orphansPrunedFor?: string; accounts: Record<string, AccountHistoryRecord> } => JSON.parse(readFileSync(file, 'utf8'))
const one = (): AccountHistoryRecord => feed([R(at(5, 10), 30, OWN_RESET), R(at(6, 10), 31, OWN_RESET)])

describe('the start repair: removed accounts\' histories go, once per build', () => {
  it('an app profile not on the list goes; one on it stays; a registry account\'s is left alone', () => {
    const { store, file } = storeWith({ 'profile:acct-a': one(), 'profile:acct-gone': one(), 'registry:acct-b': one() })
    expect(store.pruneOrphans(['acct-a'], '2.1.3-beta.37')).toBe(1)
    const kept = onDisk(file)
    expect(Object.keys(kept.accounts).sort()).toEqual(['profile:acct-a', 'registry:acct-b'])
    expect(kept.orphansPrunedFor).toBe('2.1.3-beta.37')
  })

  it('the same build again does nothing; a later build runs it again', () => {
    const { store } = storeWith({ 'profile:acct-a': one() }, { orphansPrunedFor: '2.1.3-beta.37' })
    expect(store.orphansPrunedFor('2.1.3-beta.37')).toBe(true)
    expect(store.pruneOrphans(['acct-b'], '2.1.3-beta.37')).toBeNull()
    expect(store.answer().map((a) => a.id)).toEqual(['acct-a'])
    expect(store.pruneOrphans(['acct-b'], '2.1.3-beta.38')).toBe(1)
  })

  it('a file that cannot be read is not written over, and the build is not marked', () => {
    const { store, file } = storeWith(null)
    mkdirSync(file)
    expect(store.pruneOrphans(['acct-a'], '2.1.3-beta.37')).toBeNull()
    expect(store.orphansPrunedFor('2.1.3-beta.37')).toBe(false)
  })

  it('a file from an older build (no marker) loads, and its marker field is optional', () => {
    const { store } = storeWith({ 'profile:acct-a': one() })
    expect(store.orphansPrunedFor('2.1.3-beta.37')).toBe(false)
    expect(store.answer().map((a) => a.id)).toEqual(['acct-a'])
  })

  it('a list that names no account removes nothing, and the build is not marked', () => {
    const { store } = storeWith({ 'profile:acct-a': one() })
    expect(store.pruneOrphans([], '2.1.3-beta.37')).toBeNull()
    expect(store.orphansPrunedFor('2.1.3-beta.37')).toBe(false)
    expect(store.answer().map((a) => a.id)).toEqual(['acct-a'])
  })
})

describe('the one rule for removed accounts (usage-repair.ts orphansOf), Electron-free', () => {
  it('the held ids not on the list, in their order; nothing on a list that could not be read or names no account', () => {
    expect(orphansOf(['b', 'gone-1', 'a', 'gone-2'], ['a', 'b'])).toEqual(['gone-1', 'gone-2'])
    expect(orphansOf(['a'], ['a', 'b'])).toEqual([])
    expect(orphansOf(['a', 'b'], null)).toBeNull()
    expect(orphansOf(['a', 'b'], [])).toBeNull()
  })

  it('its module imports nothing, so a later keeper of session records can take it as it is', () => {
    const text = readFileSync(join(__dirname, '../../../src/main/usage/usage-repair.ts'), 'utf8')
    expect(text).not.toMatch(/^\s*import\s/m)
    expect(text).not.toMatch(/\brequire\(/)
  })
})

describe('a removed account\'s history goes with it', () => {
  it('forget drops it and writes the file; another account\'s stays', () => {
    const { store, file } = storeWith({ 'profile:acct-a': one(), 'profile:acct-b': one() })
    expect(store.forget({ source: 'profile', id: 'acct-a' })).toBe(true)
    expect(Object.keys(onDisk(file).accounts)).toEqual(['profile:acct-b'])
    expect(store.forget({ source: 'profile', id: 'acct-a' })).toBe(false)
  })
})

describe('the first whole reading this build takes repairs the account\'s history, once', () => {
  it('repaired and marked with the build; the next whole reading of the same build leaves it', () => {
    const { store, file } = storeWith({ 'profile:acct-a': feed(INCIDENT) })
    expect(store.repairWith({ source: 'profile', id: 'acct-a' }, TRUSTED, '2.1.3-beta.37')).toBe(true)
    const rec = onDisk(file).accounts['profile:acct-a']
    expect(rec.weekly.map((p) => p.percent)).toEqual([20, 30, 32])
    expect(rec.repairedFor).toBe('2.1.3-beta.37')
    expect(store.repairWith({ source: 'profile', id: 'acct-a' }, R(at(7, 11), 1, OWN_RESET), '2.1.3-beta.37')).toBe(false)
    expect(onDisk(file).accounts['profile:acct-a'].weekly.map((p) => p.percent)).toEqual([20, 30, 32])
  })

  it('the marker is kept as readings are counted, and read back', () => {
    const { store, file } = storeWith({ 'profile:acct-a': feed(INCIDENT) })
    store.repairWith({ source: 'profile', id: 'acct-a' }, TRUSTED, '2.1.3-beta.37')
    store.note([{ ref: { source: 'profile', id: 'acct-a' }, reading: TRUSTED }])
    expect(onDisk(file).accounts['profile:acct-a'].repairedFor).toBe('2.1.3-beta.37')
    const again = new UsageHistoryStore(() => file, () => TRUSTED.at)
    expect(again.repairWith({ source: 'profile', id: 'acct-a' }, TRUSTED, '2.1.3-beta.37')).toBe(false)
  })

  it('an account with no history: nothing to repair, nothing written', () => {
    const { store, file } = storeWith(null)
    expect(store.repairWith({ source: 'profile', id: 'acct-a' }, TRUSTED, '2.1.3-beta.37')).toBe(false)
    expect(existsSync(file)).toBe(false)
  })
})
