/**
 * 2.1.3-beta.36 (lane SVS): Sentinel's Auto account (shared/sentinel-account-pick.ts),
 * against a table of accounts and in parity with Switch account's own order
 * (switch-account/model.ts switchOrder) and the pages' judged window (#564).
 */
import { describe, it, expect } from 'vitest'
import { sentinelAutoPick, sentinelAutoOrder, sentinelAccountUsable, sentinelPickOrder, judgedShare, type SentinelPickCandidate } from '../../../src/shared/sentinel-account-pick'
import { switchOrder } from '../../../src/renderer/components/switch-account/model'
import { judgedWindow, hoursToReset } from '../../../src/renderer/components/accounts/UsageCell'
import { usedNow } from '../../../src/renderer/utils/accountUsageGrid'
import type { UsageBucket } from '../../../src/shared/usage-types'
import { ACCT_A, ACCT_B, INCIDENT_NOW, accountABuckets, accountBBuckets } from '../fixtures/past-reset-reading'

const c = (id: string, used: number | null, extra: Partial<SentinelPickCandidate> = {}, order = 0): SentinelPickCandidate =>
  ({ id, active: true, used, hours: used === null ? null : 50, order, ...extra })

describe('Auto: the usable account with the most weekly room', () => {
  it('picks against a table', () => {
    const table: Array<[SentinelPickCandidate[], string | null]> = [
      [[c('a', 40), c('b', 12, {}, 1), c('c', 67, {}, 2)], 'b'],
      // a full week, or a 5h window used up (judged 100), is not usable
      [[c('full', 100), c('b', 93, {}, 1)], 'b'],
      // signed out and inactive accounts are left out
      [[c('out', 1, { signedIn: false }), c('off', 2, { active: false }, 1), c('ok', 80, {}, 2)], 'ok'],
      // an account with no reading comes after every reading, and is still usable
      [[c('none', null), c('some', 99, {}, 1)], 'some'],
      [[c('none', null)], 'none'],
      // a tie goes to the sooner reset, then the list's order
      [[c('late', 30, { hours: 90 }), c('soon', 30, { hours: 10 }, 1)], 'soon'],
      [[c('first', 30), c('second', 30, {}, 1)], 'first'],
      // no usable account picks none
      [[c('full', 100), c('out', 2, { signedIn: false }, 1)], null],
      [[], null],
    ]
    for (const [cands, want] of table) expect(sentinelAutoPick(cands), JSON.stringify(cands)).toBe(want)
  })

  it('on a Mac, Claude Code\'s Auto is the primary sign-in only', () => {
    const list = [c('roomy', 5), c('primary', 60, { primary: true }, 1)]
    expect(sentinelAutoPick(list, { primaryOnly: true })).toBe('primary')
    expect(sentinelAutoPick([c('roomy', 5)], { primaryOnly: true })).toBeNull()
    expect(sentinelAutoPick(list)).toBe('roomy')
  })

  it('leaves out the account a check could not run on (the next one, once)', () => {
    const list = [c('a', 10), c('b', 20, {}, 1), c('d', 30, {}, 2)]
    expect(sentinelAutoOrder(list)).toEqual(['a', 'b', 'd'])
    expect(sentinelAutoOrder(list, { not: 'a' })).toEqual(['b', 'd'])
  })

  it('usable is signed in (or not known), active and below 100', () => {
    expect(sentinelAccountUsable(c('x', 99))).toBe(true)
    expect(sentinelAccountUsable(c('x', 100))).toBe(false)
    expect(sentinelAccountUsable(c('x', null))).toBe(true)
    expect(sentinelAccountUsable(c('x', 5, { signedIn: undefined }))).toBe(true)
    expect(sentinelAccountUsable(c('x', 5, { signedIn: false }))).toBe(false)
    expect(sentinelAccountUsable(c('x', 5, { active: false }))).toBe(false)
  })
})

describe('parity with Switch account', () => {
  it('orders every pair as switchOrder does', () => {
    const values: Array<number | null> = [null, 0, 12, 50, 99, 100]
    const hours: Array<number | null> = [null, 3, 90]
    const rows: Array<{ used: number | null; hours: number | null; order: number }> = []
    let order = 0
    for (const u of values) for (const h of hours) rows.push({ used: u, hours: h, order: order++ })
    for (const a of rows) for (const b of rows) {
      expect(Math.sign(sentinelPickOrder(a, b)), JSON.stringify([a, b])).toBe(Math.sign(switchOrder(a, b)))
    }
  })

  it('judges an account by the window the pages judge it by (#564)', () => {
    const now = Date.parse('2026-12-11T12:00:00Z')
    const at = (h: number) => new Date(now + h * 3_600_000).toISOString()
    const b = (key: string, group: string, percent: number, resetsAt: string): UsageBucket => ({ key, label: key, group, percent, resetsAt, severity: 'normal' as UsageBucket['severity'] })
    const readings: UsageBucket[][] = [
      [b('five_hour', 'session', 30, at(2)), b('seven_day', 'weekly', 40, at(100))],
      [b('five_hour', 'session', 100, at(2)), b('seven_day', 'weekly', 40, at(100))],
      [b('five_hour', 'session', 100, at(2)), b('seven_day', 'weekly', 100, at(100))],
      [b('seven_day', 'weekly', 77.4, at(30.5))],
      [b('seven_day', 'weekly', 50, at(-1))],
    ]
    for (const r of readings) {
      const w = judgedWindow(r, now)!
      expect(judgedShare(r, now), JSON.stringify(r)).toEqual({ used: usedNow(w, now), hours: hoursToReset(w, now) })
    }
    expect(judgedShare(null, now)).toEqual({ used: null, hours: null })
    expect(judgedShare([], now)).toEqual({ used: null, hours: null })
  })

  it('a week past its reset with a 5h window still ahead is judged by the week (not known), never by the 5h window', () => {
    const now = Date.parse('2026-12-11T12:00:00Z')
    const at = (h: number) => new Date(now + h * 3_600_000).toISOString()
    const r: UsageBucket[] = [
      { key: 'session:', label: '5h', group: 'session', percent: 7, resetsAt: at(3), severity: 'normal' },
      { key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 100, resetsAt: at(-1), severity: 'normal' },
    ]
    expect(judgedWindow(r, now)?.label).toBe('Weekly')
    expect(judgedShare(r, now)).toEqual({ used: null, hours: null })
  })
})

// F2 (owner, 12 Dec 2026): the incident. Account B's held weekly was past its
// reset (another account's window), so it read about 0% and Auto would have
// picked it as the one with the most weekly room. Its real weekly was 96%.
describe('a window past its reset is not known: it ranks after every known figure', () => {
  it('Auto prefers the known 96% account over the one with no reading since its reset', () => {
    const a = { id: ACCT_A, active: true, order: 1, ...judgedShare(accountABuckets(), INCIDENT_NOW) }
    const b = { id: ACCT_B, active: true, order: 0, ...judgedShare(accountBBuckets(), INCIDENT_NOW) }
    expect(b.used).toBeNull()
    expect(a.used).toBe(96)
    expect(sentinelAutoPick([b, a])).toBe(ACCT_A)
    expect(sentinelAutoOrder([b, a])).toEqual([ACCT_A, ACCT_B])
    // Unknown stays usable: with no account known, it is still picked.
    expect(sentinelAccountUsable(b)).toBe(true)
    expect(sentinelAutoPick([b])).toBe(ACCT_B)
  })

  it('the same for a registry account (the same rule, judged from the reading the accounts service holds)', () => {
    const roomy = { id: 'acct-roomy', active: true, order: 0, ...judgedShare(accountBBuckets().slice(0, 2), INCIDENT_NOW) }
    const known = { id: 'acct-known', active: true, order: 1, ...judgedShare(accountABuckets(), INCIDENT_NOW) }
    expect(sentinelAutoPick([roomy, known])).toBe('acct-known')
  })
})
