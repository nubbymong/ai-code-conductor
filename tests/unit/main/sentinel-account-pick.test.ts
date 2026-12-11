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
})
