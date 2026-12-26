import { describe, it, expect } from 'vitest'
import { windowLabel, shortBucketLabel, bucketPastReset, relAgo, usedNow, noReadingSinceReset, windowShown, WINDOW_FRESH_MS, OLD_READING_MS, newestReadingAt, oldReading } from '../../../src/shared/usage-labels'
import { IDLE_CHECK_INTERVAL_MS } from '../../../src/main/usage/usage-checker'
import { accountBBuckets, accountABuckets, INCIDENT_NOW } from '../fixtures/past-reset-reading'
import { shortBucketLabel as shortFromBar } from '../../../src/renderer/components/terminal/RateLimitBar'
import { planLabelFor } from '../../../src/shared/usage-types'
import type { UsageBucket } from '../../../src/shared/usage-types'

// Labels a provider-reported window length reads as (Q1.3 of the approved usage
// UX): 300 minutes is "5h", 10080 is "Weekly", anything else reads in hours or
// days. Shared by main (buckets) and the renderer (page, footer, strip).
describe('windowLabel', () => {
  it('reads the two standard windows as 5h and Weekly', () => {
    expect(windowLabel(300)).toBe('5h')
    expect(windowLabel(10080)).toBe('Weekly')
  })

  it('reads whole days in days and other whole hours in hours', () => {
    expect(windowLabel(60)).toBe('1h')
    expect(windowLabel(720)).toBe('12h')
    expect(windowLabel(1440)).toBe('1d')
    expect(windowLabel(4320)).toBe('3d')
    expect(windowLabel(43200)).toBe('30d')
  })

  it('reads a length that is not a whole hour in minutes rather than rounding it', () => {
    expect(windowLabel(90)).toBe('90m')
    expect(windowLabel(45)).toBe('45m')
  })

  it('has no label for a missing or nonsensical length', () => {
    for (const bad of [null, undefined, 0, -300, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(windowLabel(bad as number | null | undefined)).toBeNull()
    }
  })
})

describe('shortBucketLabel (shared)', () => {
  it('gives 5h and W for the two standard windows', () => {
    expect(shortBucketLabel(windowLabel(300)!)).toBe('5h')
    expect(shortBucketLabel(windowLabel(10080)!)).toBe('W')
  })

  it('keeps day windows and model or limit names as they are', () => {
    expect(shortBucketLabel('3d')).toBe('3d')
    expect(shortBucketLabel('Fable')).toBe('Fable')
  })

  it('is the same function the status bar has always used', () => {
    expect(shortFromBar).toBe(shortBucketLabel)
  })
})

const bucket = (resetsAt: string): UsageBucket => ({ key: 'k:', label: '5h', group: 'session', percent: 40, resetsAt, severity: 'normal' })

// D2 (approved as drawn): a window whose reset time has passed shows no figure.
describe('bucketPastReset', () => {
  const now = Date.parse('2026-09-27T12:00:00.000Z')

  it('is true once the reset time has passed, and at the reset instant', () => {
    expect(bucketPastReset(bucket('2026-09-27T11:59:59.000Z'), now)).toBe(true)
    expect(bucketPastReset(bucket('2026-09-27T12:00:00.000Z'), now)).toBe(true)
  })

  it('is false before the reset', () => {
    expect(bucketPastReset(bucket('2026-09-27T12:00:01.000Z'), now)).toBe(false)
  })

  it('is false when the reset time is missing or unreadable (nothing to compare)', () => {
    expect(bucketPastReset(bucket(''), now)).toBe(false)
    expect(bucketPastReset(bucket('not a date'), now)).toBe(false)
  })
})

describe('relAgo', () => {
  const now = Date.parse('2026-09-27T12:00:00.000Z')
  const ago = (ms: number) => relAgo(now - ms, now)

  it('reads under a minute as just now, and a time in the future too', () => {
    expect(ago(0)).toBe('just now')
    expect(ago(59_000)).toBe('just now')
    expect(relAgo(now + 60_000, now)).toBe('just now')
  })

  it('counts minutes under an hour', () => {
    expect(ago(60_000)).toBe('1 min ago')
    expect(ago(119_000)).toBe('1 min ago')
    expect(ago(59 * 60_000)).toBe('59 min ago')
  })

  it('counts hours under a day, never "1440 min ago"', () => {
    expect(ago(60 * 60_000)).toBe('1 h ago')
    expect(ago(5 * 3_600_000)).toBe('5 h ago')
    expect(ago(23 * 3_600_000 + 59 * 60_000)).toBe('23 h ago')
  })

  it('counts days from a day', () => {
    expect(ago(24 * 3_600_000)).toBe('1 day ago')
    expect(ago(3 * 24 * 3_600_000)).toBe('3 days ago')
  })

  it('reads an unreadable time as nothing rather than a wrong age', () => {
    expect(relAgo(Number.NaN, now)).toBe('')
  })
})

// The plan pill on the usage card and the Accounts plan cell (row 29).
describe('planLabelFor', () => {
  it('names the common ChatGPT plans', () => {
    expect(planLabelFor('plus')).toBe('Plus')
    expect(planLabelFor('pro')).toBe('Pro')
    expect(planLabelFor('prolite')).toBe('Pro Lite')
    expect(planLabelFor('team')).toBe('Team')
    expect(planLabelFor('business')).toBe('Business')
    expect(planLabelFor('enterprise')).toBe('Enterprise')
    expect(planLabelFor('edu_plus')).toBe('Edu Plus')
    expect(planLabelFor('free')).toBe('Free')
    expect(planLabelFor('go')).toBe('Go')
  })

  it('has no label for unknown, missing or non-string plans (unknown stays unknown)', () => {
    for (const bad of ['unknown', 'platinum', '', 'PLUS', null, undefined, 3, {}, 'toString', '__proto__']) {
      expect(planLabelFor(bad as unknown)).toBeNull()
    }
  })
})

// F2 (owner, 12 Dec 2026): a window past its reset has no known figure. The
// one shared rule every reader takes (the Accounts cards and bar, the Switch
// list, Sentinel Auto, the strip of a tab on another machine): never 0.
describe('usedNow: the share used now, unknown past a reset', () => {
  it('is null for a window past its reset (the incident reading): never 0', () => {
    const [five, week, fable] = accountBBuckets()
    expect(usedNow(week, INCIDENT_NOW)).toBeNull()
    expect(usedNow(five, INCIDENT_NOW)).toBeNull()
    // A window whose reset is still ahead reads its figure, whole and clamped.
    expect(usedNow(fable, INCIDENT_NOW)).toBe(66)
    expect(usedNow(accountABuckets()[0], INCIDENT_NOW)).toBe(96)
    expect(usedNow({ percent: 140, resetsAt: '' }, INCIDENT_NOW)).toBe(100)
    expect(usedNow({ percent: 12.4, resetsAt: 'not a time' }, INCIDENT_NOW)).toBe(12)
  })

  it('is null from the reset instant on', () => {
    const at = Date.parse('2026-12-12T06:00:00.000Z')
    expect(usedNow({ percent: 40, resetsAt: '2026-12-12T06:00:00.000Z' }, at - 1)).toBe(40)
    expect(usedNow({ percent: 40, resetsAt: '2026-12-12T06:00:00.000Z' }, at)).toBeNull()
  })

  it('noReadingSinceReset: the window is past its reset; no window is not the state', () => {
    const [, week, fable] = accountBBuckets()
    expect(noReadingSinceReset(week, INCIDENT_NOW)).toBe(true)
    expect(noReadingSinceReset(fable, INCIDENT_NOW)).toBe(false)
    expect(noReadingSinceReset(null, INCIDENT_NOW)).toBe(false)
    expect(noReadingSinceReset(undefined, INCIDENT_NOW)).toBe(false)
  })
})

// PARI42 PR 2, scope section 4: what a limit shows, decided in one place. One
// table of every case: the strip, the footer and the Accounts page draw what
// this says and nothing else.
describe('windowShown: the one rule for what a limit shows', () => {
  const NOW = Date.parse('2026-12-20T12:00:00.000Z')
  const MIN = 60_000
  const HOUR = 60 * MIN
  const AHEAD = '2026-12-21T00:00:00.000Z'
  const win = (over: Partial<UsageBucket> = {}) => ({ percent: 7, resetsAt: AHEAD, ...over })

  it('the freshness bound is ten minutes, twice the local reader\'s own five', () => {
    expect(WINDOW_FRESH_MS).toBe(10 * MIN)
  })

  const cases: Array<[string, Parameters<typeof windowShown>[0], unknown]> = [
    ['read a moment ago: the figure alone', win({ readingAt: NOW - 5_000 }), { kind: 'current', percent: 7 }],
    ['read nine minutes and fifty-nine seconds ago: still the figure alone', win({ readingAt: NOW - (10 * MIN - 1_000) }), { kind: 'current', percent: 7 }],
    ['read exactly ten minutes ago: the figure and its age', win({ readingAt: NOW - 10 * MIN }), { kind: 'aged', percent: 7, age: '10m old', readAt: NOW - 10 * MIN }],
    ['read fifty minutes ago: minutes', win({ readingAt: NOW - 50 * MIN }), { kind: 'aged', percent: 7, age: '50m old', readAt: NOW - 50 * MIN }],
    ['read three hours ago, its reset still ahead: the figure and "3h old"', win({ readingAt: NOW - 3 * HOUR }), { kind: 'aged', percent: 7, age: '3h old', readAt: NOW - 3 * HOUR }],
    ['read three hours and fifty-nine minutes ago: whole hours, rounded down', win({ readingAt: NOW - (3 * HOUR + 59 * MIN) }), { kind: 'aged', percent: 7, age: '3h old', readAt: NOW - (3 * HOUR + 59 * MIN) }],
    ['read thirty hours ago: days', win({ readingAt: NOW - 30 * HOUR }), { kind: 'aged', percent: 7, age: '1d old', readAt: NOW - 30 * HOUR }],
    ['read three days ago', win({ readingAt: NOW - 72 * HOUR }), { kind: 'aged', percent: 7, age: '3d old', readAt: NOW - 72 * HOUR }],
    ['no reset time known and read hours ago: the age, nothing says it is past', win({ resetsAt: '', readingAt: NOW - 3 * HOUR }), { kind: 'aged', percent: 7, age: '3h old', readAt: NOW - 3 * HOUR }],
    ['a time in the future (another clock) counts as now', win({ readingAt: NOW + 5 * HOUR }), { kind: 'current', percent: 7 }],
    ['its time is not known (the status a machine kept): the figure, muted, no age', win({ timeUnknown: true }), { kind: 'time-unknown', percent: 7 }],
    ['the flag wins over a time that is there', win({ timeUnknown: true, readingAt: NOW - 3 * HOUR }), { kind: 'time-unknown', percent: 7 }],
    ['no time and no flag: not known either, never fresh', win(), { kind: 'time-unknown', percent: 7 }],
    ['past its reset, last read before it: Not read, with when it was read and when it reset', win({ resetsAt: '2026-12-20T06:00:00.000Z', readingAt: NOW - 8 * HOUR }), { kind: 'not-read', readAt: NOW - 8 * HOUR, resetsAt: '2026-12-20T06:00:00.000Z' }],
    ['past its reset with no time at all: Not read, no time to say', win({ resetsAt: '2026-12-20T06:00:00.000Z' }), { kind: 'not-read', readAt: null, resetsAt: '2026-12-20T06:00:00.000Z' }],
    ['past its reset and fresh: still Not read (a new window began)', win({ resetsAt: '2026-12-20T11:59:00.000Z', readingAt: NOW - 1_000 }), { kind: 'not-read', readAt: NOW - 1_000, resetsAt: '2026-12-20T11:59:00.000Z' }],
    ['at its reset instant: Not read', win({ resetsAt: '2026-12-20T12:00:00.000Z', readingAt: NOW - HOUR }), { kind: 'not-read', readAt: NOW - HOUR, resetsAt: '2026-12-20T12:00:00.000Z' }],
    ['past its reset and flagged unknown: Not read', win({ resetsAt: '2026-12-20T06:00:00.000Z', timeUnknown: true }), { kind: 'not-read', readAt: null, resetsAt: '2026-12-20T06:00:00.000Z' }],
    ['no reading yet at a start: the waiting look, no text', null, { kind: 'waiting' }],
    ['no window object at all', undefined, { kind: 'waiting' }],
    ['a share that is not a number: nothing to draw, waiting', win({ percent: Number.NaN, readingAt: NOW }), { kind: 'waiting' }],
    ['a share over 100 is held to 100 and a fraction is rounded', win({ percent: 140.4, readingAt: NOW }), { kind: 'current', percent: 100 }],
    ['a share under 0 is held to 0', win({ percent: -3, readingAt: NOW }), { kind: 'current', percent: 0 }],
  ]
  for (const [name, w, want] of cases) {
    it(name, () => { expect(windowShown(w, NOW)).toEqual(want) })
  }
})

// 2.1.3-beta.45 (#904): the one rule of an old reading, read by the Accounts
// page and by main before it reads.
describe('an old reading', () => {
  const H = 3_600_000
  const NOW = 100 * 24 * H

  it('is more than twice the background check\'s own interval old', () => {
    expect(OLD_READING_MS).toBe(2 * IDLE_CHECK_INTERVAL_MS)
    expect(oldReading(NOW - OLD_READING_MS - 1, NOW)).toBe(true)
    expect(oldReading(NOW - OLD_READING_MS, NOW)).toBe(false)
    expect(oldReading(NOW + H, NOW)).toBe(false)
  })

  it('is not said of a reading with no time', () => {
    expect(oldReading(null, NOW)).toBe(false)
    expect(oldReading(Number.NaN, NOW)).toBe(false)
    expect(newestReadingAt([{ readingAt: NOW }], null)).toBeNull()
  })

  it('is judged by the newest figure: a window\'s own time, else the reading\'s', () => {
    expect(newestReadingAt([{ readingAt: NOW - 9 * H }, {}], NOW - 8 * H)).toBe(NOW - 8 * H)
    expect(newestReadingAt([{ readingAt: NOW - H }, {}], NOW - 8 * H)).toBe(NOW - H)
    expect(newestReadingAt([], NOW - 8 * H)).toBe(NOW - 8 * H)
  })
})
