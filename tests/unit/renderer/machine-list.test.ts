/**
 * When a machine last answered, and the address its card shows (2.1.3-beta.23,
 * aicc_planning#464; kept by 2.1.3-beta.32 lane L6). The list's filters, sort
 * and accounts line went with the approved mockup v3: its contexts and its
 * accounts count are machines/model.ts, tested in remote-machines-list and
 * remote-machines-accounts.
 *
 * PURE: machineList.ts. Times and dates are compared with the locale's own
 * words for them, so nothing here depends on this computer's settings.
 */
import { describe, it, expect } from 'vitest'
import { seenText, shortAddress } from '../../../src/renderer/utils/machineList'

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
// A fixed noon, so "today" and "yesterday" are the calendar's whatever the zone.
const NOW = new Date(2026, 10, 30, 12, 0, 0).getTime()
const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const date = (t: number, year = false) => new Date(t).toLocaleDateString([], year ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' })

describe('when a machine was last seen', () => {
  it('just now within two minutes, the time today, yesterday, days ago within a week, then the date', () => {
    expect(seenText(NOW, NOW)).toBe('just now')
    expect(seenText(NOW - 90_000, NOW)).toBe('just now')
    expect(seenText(NOW - 2 * MIN, NOW)).toBe(time(NOW - 2 * MIN))
    expect(seenText(NOW - 3 * HOUR, NOW)).toBe(time(NOW - 3 * HOUR))
    expect(seenText(NOW - DAY, NOW)).toBe('yesterday')
    expect(seenText(NOW - 3 * DAY, NOW)).toBe('3 days ago')
    expect(seenText(NOW - 6 * DAY, NOW)).toBe('6 days ago')
    expect(seenText(NOW - 16 * DAY, NOW)).toBe(date(NOW - 16 * DAY))
  })

  it('a day before midnight is yesterday, not hours ago', () => {
    const justAfterMidnight = new Date(2026, 10, 30, 0, 30).getTime()
    expect(seenText(justAfterMidnight - 2 * HOUR, justAfterMidnight)).toBe('yesterday')
  })

  it('another year names its year; a time that is not one reads as unknown', () => {
    const lastYear = new Date(2025, 10, 14, 9, 0).getTime()
    expect(seenText(lastYear, NOW)).toBe(date(lastYear, true))
    expect(seenText(Number.NaN, NOW)).toBe('at an unknown time')
    expect(seenText(0, NOW)).toBe('at an unknown time')
  })
})


describe('a card\'s address', () => {
  it('user@host, with its port only when it is not 22', () => {
    expect(shortAddress('dev@192.0.2.10:22')).toBe('dev@192.0.2.10')
    expect(shortAddress('dev@192.0.2.10:2222')).toBe('dev@192.0.2.10:2222')
  })
})
