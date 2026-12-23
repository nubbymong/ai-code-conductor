// @vitest-environment node
//
// Review MAJOR: what a tab through the session
// helper shows of its account's usage, usage/remote-tab-usage.ts, pure:
//
// - the reading main holds of an idle account is marked stale, and a source
//   whose stale reading is the account's own (Claude Code's) has it shown,
//   each window past its reset kept with its reset time, so the strip shows
//   no figure for it (F2, owner 12 Dec 2026: not known, never 0%); from any
//   other source a stale reading is no reading;
// - the 5-hour and weekly windows a helper frame reports become the buckets
//   the page reads (parseUsage's keys and labels), each bounded;
// - a reading marked due (the tab reported new windows) is read again at
//   once, also when a read was in flight as it was marked.
import { describe, it, expect } from 'vitest'
import { RemoteTabUsageReader, helperFrameBuckets, usageViewOf, EXTRA_USAGE_OFF } from '../../../src/main/usage/remote-tab-usage'
import { bucketPastReset, usedNow } from '../../../src/shared/usage-labels'
import { INCIDENT_NOW, accountBUsage } from '../fixtures/past-reset-reading'
import type { AccountUsage, UsageBucket } from '../../../src/shared/usage-types'

const NOW = Date.parse('2026-12-02T12:00:00Z')
const PAST = '2026-12-02T11:00:00.000Z'
const LATER = '2026-12-02T15:00:00.000Z'
const b = (over: Partial<UsageBucket>): UsageBucket => ({ key: 'session:', label: '5h', group: 'session', percent: 40, resetsAt: LATER, severity: 'normal', ...over })
const reading = (over: Partial<AccountUsage> = {}): AccountUsage => ({
  profileId: 'profile-x-1', email: 'x@example.com', name: 'X', isPrimary: false, active: true, status: 'ok', fetchedAt: NOW - 3_600_000,
  buckets: [b({ resetsAt: PAST }), b({ key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 60 })], ...over,
})

describe('usageViewOf: extra usage says when it was read (PARI42 PR 2)', () => {
  const CREDITS = { currency: 'USD', used: 5, limit: 20, remaining: 15, enabled: true }
  it('carries the time of the figure it was read with, and none when it is off', () => {
    const view = usageViewOf(reading({ credits: CREDITS })) as { shown: boolean; extra?: unknown; extraAt?: number }
    expect(view.shown).toBe(true)
    expect(view.extra).toEqual({ enabled: true, utilization: 25, usedUsd: 5, limitUsd: 20 })
    expect(view.extraAt).toBe(NOW - 3_600_000)
    expect((usageViewOf(reading()) as { extraAt?: number }).extraAt).toBeUndefined()
    // A figure whose own time is not a time adds none.
    expect((usageViewOf(reading({ credits: CREDITS, fetchedAt: Number.NaN })) as { extraAt?: number }).extraAt).toBeUndefined()
  })
})

// PARI42 PR 8: credits read at another time than the figure (creditsFetchedAt) are drawn, or said to be off, with their own.
describe('usageViewOf: credits of their own time', () => {
  const CREDITS = { currency: 'USD', used: 5, limit: 20, remaining: 15, enabled: true }
  const OWN = NOW - 60_000
  it('on: the block carries their time, not the figure\'s', () => {
    const view = usageViewOf(reading({ credits: CREDITS, creditsFetchedAt: OWN })) as { extra?: unknown; extraAt?: number; extraOffAt?: number }
    expect(view.extra).toEqual({ enabled: true, utilization: 25, usedUsd: 5, limitUsd: 20 })
    expect(view.extraAt).toBe(OWN)
    expect(view.extraOffAt).toBeUndefined()
  })
  it('off: said at their time', () => {
    const view = usageViewOf(reading({ credits: { ...CREDITS, enabled: false }, creditsFetchedAt: OWN })) as { extra?: unknown; extraAt?: number; extraOffAt?: number }
    expect(view.extra).toEqual(EXTRA_USAGE_OFF)
    expect(view.extraAt).toBeUndefined()
    expect(view.extraOffAt).toBe(OWN)
  })
})

describe('usageViewOf: a stale reading', () => {
  it('from a source whose stale reading is the account\'s own: shown, each window past its reset kept with its reset time (no figure), never 0%', () => {
    // Each window carries the figure's own time (the figure was read an hour before NOW).
    const at = NOW - 3_600_000
    expect(usageViewOf(reading({ stale: true }), true)).toEqual({
      shown: true,
      buckets: [b({ resetsAt: PAST, readingAt: at }), b({ key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 60, readingAt: at })],
      extra: EXTRA_USAGE_OFF,
    })
  })

  it('from any other source: no reading', () => {
    expect(usageViewOf(reading({ stale: true }))).toEqual({ shown: false, why: 'no-reading' })
    expect(usageViewOf(reading({ stale: true }), false)).toEqual({ shown: false, why: 'no-reading' })
  })

  it('a current reading too: its window past its reset keeps its reset time, and the strip reads it as no reading since', () => {
    const view = usageViewOf(reading())
    expect(view.shown && view.buckets.map((x) => [x.percent, x.resetsAt])).toEqual([[40, PAST], [60, LATER]])
    expect(view.shown && view.buckets.map((x) => usedNow(x, NOW))).toEqual([null, 60])
  })

  it('the incident reading: every window past its reset reaches the strip past its reset, so no 0% is drawn for it', () => {
    const view = usageViewOf(accountBUsage(), true)
    expect(view.shown).toBe(true)
    if (!view.shown) return
    const byKey = new Map(view.buckets.map((x) => [x.key, x]))
    expect(bucketPastReset(byKey.get('weekly_all:')!, INCIDENT_NOW)).toBe(true)
    expect(bucketPastReset(byKey.get('session:')!, INCIDENT_NOW)).toBe(true)
    expect(view.buckets.some((x) => x.percent === 0 && x.resetsAt === '')).toBe(false)
    expect(usedNow(byKey.get('weekly_scoped:Fable')!, INCIDENT_NOW)).toBe(66)
  })

  it('a reading that is not ok, or has nothing to draw, is no reading, shown or not', () => {
    for (const shown of [true, false]) {
      expect(usageViewOf(reading({ status: 'needs-login', stale: true }), shown)).toEqual({ shown: false, why: 'no-reading' })
      expect(usageViewOf(reading({ stale: true, buckets: [b({ percent: Number.NaN })] }), shown)).toEqual({ shown: false, why: 'no-reading' })
      expect(usageViewOf(null, shown)).toEqual({ shown: false, why: 'no-reading' })
    }
  })
})

// PARI42 PR 2, D2/D3: a figure read three hours ago reaches a tab on a machine
// with that time on every window that has none of its own (usageViewOf used to
// drop the figure's time, so the strip drew an old figure as current).
describe('usageViewOf: the time of the figure reaches every window', () => {
  const THREE_HOURS_AGO = NOW - 3 * 3_600_000

  it('a figure read three hours ago gives every window that time', () => {
    const view = usageViewOf(reading({ fetchedAt: THREE_HOURS_AGO, buckets: [b({}), b({ key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 60 })] }))
    expect(view.shown && view.buckets.map((x) => x.readingAt)).toEqual([THREE_HOURS_AGO, THREE_HOURS_AGO])
  })

  it('a window with a time of its own keeps it; one without takes the figure\'s', () => {
    const own = NOW - 5 * 3_600_000
    const view = usageViewOf(reading({ fetchedAt: THREE_HOURS_AGO, stale: true, buckets: [b({}), b({ key: 'weekly:Fable', label: 'Fable', group: 'weekly', percent: 7, readingAt: own })] }), true)
    expect(view.shown && view.buckets.map((x) => x.readingAt)).toEqual([THREE_HOURS_AGO, own])
  })

  it('a figure whose time is not a time leaves the windows as they were', () => {
    const view = usageViewOf(reading({ fetchedAt: Number.NaN }))
    expect(view.shown && view.buckets.map((x) => x.readingAt)).toEqual([undefined, undefined])
  })
})

describe('helperFrameBuckets: a helper frame\'s 5-hour and weekly windows', () => {
  it('as the page\'s session and weekly buckets, the 5-hour first, each reset time kept when it is one', () => {
    expect(helperFrameBuckets({ rateLimitCurrent: 33.4, rateLimitCurrentResets: LATER, rateLimitWeekly: 50, rateLimitWeeklyResets: PAST })).toEqual([
      { key: 'session:', label: '5h', group: 'session', percent: 33, resetsAt: LATER, severity: 'normal' },
      { key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 50, resetsAt: PAST, severity: 'normal' },
    ])
  })

  it('a window the frame does not report is left out; one that is not a finite number too; a share is held to 0-100', () => {
    expect(helperFrameBuckets({ rateLimitWeekly: 70 }).map((x) => x.key)).toEqual(['weekly_all:'])
    expect(helperFrameBuckets({ rateLimitCurrent: Number.NaN, rateLimitWeekly: '50' })).toEqual([])
    expect(helperFrameBuckets({ rateLimitCurrent: 140, rateLimitWeekly: -3 }).map((x) => x.percent)).toEqual([100, 0])
    // A window at 0% used is a reading, not a missing one.
    expect(helperFrameBuckets({ rateLimitCurrent: 0, rateLimitWeekly: 0 }).map((x) => [x.key, x.percent])).toEqual([['session:', 0], ['weekly_all:', 0]])
    expect(helperFrameBuckets({})).toEqual([])
    expect(helperFrameBuckets(null)).toEqual([])
  })

  it('a reset time that is not a time, or is overlong, is none', () => {
    for (const bad of ['soon', 42, 'x'.repeat(65), null]) {
      expect(helperFrameBuckets({ rateLimitCurrent: 10, rateLimitCurrentResets: bad })[0].resetsAt, String(bad)).toBe('')
    }
  })
})

describe('RemoteTabUsageReader.markDue: new windows from the tab', () => {
  const rig = () => {
    let now = NOW
    const reads: string[] = []
    let release: (() => void) | null = null
    let hold = false
    const reader = new RemoteTabUsageReader({
      usage: async (id) => {
        reads.push(id)
        if (hold) await new Promise<void>((r) => { release = r })
        return reading({ stale: true })
      },
      staleShown: true,
      now: () => now,
    })
    return { reader, reads, tick: (ms: number) => { now += ms }, holdNext: () => { hold = true }, release: () => { hold = false; release?.() } }
  }

  it('a reading marked due is read again at once, inside the max age; unmarked, it is not', async () => {
    const r = rig()
    await r.reader.read('p')
    r.tick(1_000)
    expect(r.reader.due('p')).toBe(false)
    await r.reader.read('p')
    expect(r.reads).toEqual(['p'])
    r.reader.markDue('p')
    expect(r.reader.due('p')).toBe(true)
    await r.reader.read('p')
    expect(r.reads).toEqual(['p', 'p'])
    expect(r.reader.due('p')).toBe(false)
  })

  it('marked while a read is in flight: that read may predate the change, so the next ask reads again', async () => {
    const r = rig()
    r.holdNext()
    const first = r.reader.read('p')
    r.reader.markDue('p')
    r.release()
    await first
    expect(r.reader.due('p')).toBe(true)
    await r.reader.read('p')
    expect(r.reads).toEqual(['p', 'p'])
  })

  it('the source\'s stale reading is shown when the reader is told so', async () => {
    const r = rig()
    expect((await r.reader.read('p')).shown).toBe(true)
    const plain = new RemoteTabUsageReader({ usage: async () => reading({ stale: true }), now: () => NOW })
    expect(await plain.read('p')).toEqual({ shown: false, why: 'no-reading' })
  })
})
