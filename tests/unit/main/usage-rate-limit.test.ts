// @vitest-environment node
//
// nubbymong/aicc_planning#509: a 429 from the usage read pauses every call to
// that host, until its Retry-After (seconds or an HTTP date), however far off
// that is; with none, or one that is junk or names no wait (0, a past date),
// a back-off from about fifteen minutes doubling to a four-hour cap, with a
// little jitter. A success resets the back-off. One log line when a pause
// starts (host, why, resume time) and one when it ends (host, why, time).
import { describe, it, expect, vi } from 'vitest'
import {
  parseRetryAfter, backoffDelay, HostPauses, BACKOFF_START_MS, BACKOFF_CAP_MS, BACKOFF_JITTER,
} from '../../../src/main/usage/usage-rate-limit'

const NOW = Date.parse('2026-12-02T11:00:00Z')
const MIN = 60_000
const HOUR = 60 * MIN

describe('parseRetryAfter', () => {
  it('reads delta-seconds', () => {
    expect(parseRetryAfter('120', NOW)).toBe(120_000)
    expect(parseRetryAfter(['45', '99'], NOW)).toBe(45_000)
  })

  it('reads an HTTP date as the wait until it', () => {
    expect(parseRetryAfter('Wed, 02 Dec 2026 11:04:32 GMT', NOW)).toBe(4 * MIN + 32_000)
  })

  it('has no cap: a far-off time is kept as the service gave it', () => {
    expect(parseRetryAfter('99999999', NOW)).toBe(99_999_999_000)
    expect(parseRetryAfter('86400', NOW)).toBe(24 * HOUR)
    expect(parseRetryAfter('Fri, 01 Jan 2100 00:00:00 GMT', NOW)).toBe(Date.parse('2100-01-01T00:00:00Z') - NOW)
  })

  it('names no wait (0 seconds, a date not after now): none, so the back-off is taken', () => {
    expect(parseRetryAfter('0', NOW)).toBeNull()
    expect(parseRetryAfter(' 0 ', NOW)).toBeNull()
    expect(parseRetryAfter('Wed, 02 Dec 2026 10:00:00 GMT', NOW)).toBeNull()
    expect(parseRetryAfter('Wed, 02 Dec 2026 11:00:00 GMT', NOW)).toBeNull()
  })

  it('anything else is no header', () => {
    for (const bad of [undefined, null, '', '   ', '12s', '-5', '1.5', 'soon', '2026-12-02', 'NaN']) {
      expect(parseRetryAfter(bad as never, NOW)).toBeNull()
    }
  })
})

describe('backoffDelay: the ladder and its cap', () => {
  const mid = () => 0.5 // no jitter
  it('starts at about fifteen minutes and doubles to the four-hour cap', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map((l) => backoffDelay(l, mid))).toEqual([
      15 * MIN, 30 * MIN, HOUR, 2 * HOUR, 4 * HOUR, 4 * HOUR, 4 * HOUR,
    ])
    expect(BACKOFF_START_MS).toBe(15 * MIN)
    expect(BACKOFF_CAP_MS).toBe(4 * HOUR)
  })

  it('jitters by a little (a tenth) either way, never past the cap\'s own jitter', () => {
    expect(BACKOFF_JITTER).toBe(0.1)
    expect(backoffDelay(0, () => 0)).toBe(Math.round(15 * MIN * 0.9))
    expect(backoffDelay(0, () => 1)).toBe(Math.round(15 * MIN * 1.1))
    expect(backoffDelay(20, () => 1)).toBe(Math.round(4 * HOUR * 1.1))
    expect(backoffDelay(0, () => { throw new Error('x') })).toBe(15 * MIN)
  })
})

function pauses(start = NOW) {
  let now = start
  const warn = vi.fn()
  const info = vi.fn()
  const p = new HostPauses({ now: () => now, random: () => 0.5, warn, info })
  return { p, warn, info, advance: (ms: number) => { now += ms }, at: () => now }
}

describe('HostPauses', () => {
  it('a 429 with a Retry-After pauses the host until then, and only that host', () => {
    const { p } = pauses()
    p.rateLimited('api.anthropic.com', 272_000, 'usage read, HTTP 429')
    expect(p.pausedUntil('api.anthropic.com')).toBe(NOW + 272_000)
    expect(p.pausedUntil('other.host')).toBeNull()
    expect(p.anyPausedUntil()).toBe(NOW + 272_000)
  })

  it('a Retry-After a day off pauses a day: no cap', () => {
    const { p } = pauses()
    expect(p.rateLimited('h', 24 * HOUR, 'x')).toBe(NOW + 24 * HOUR)
  })

  it('a 429 with none, or one naming no wait, takes the back-off ladder, doubling per 429 in a row to the cap', () => {
    const { p, advance, at } = pauses()
    const waits: number[] = []
    for (const retryAfter of [null, 0, null, null, null, null]) {
      const until = p.rateLimited('api.anthropic.com', retryAfter, 'usage read, HTTP 429')
      waits.push(until - at())
      advance(until - at()) // the pause runs out; the next try is refused again
    }
    expect(waits).toEqual([15 * MIN, 30 * MIN, HOUR, 2 * HOUR, 4 * HOUR, 4 * HOUR])
  })

  it('a success resets the back-off to its first step', () => {
    const { p, advance, at } = pauses()
    let until = p.rateLimited('h', null, 'x')
    advance(until - at())
    until = p.rateLimited('h', null, 'x')
    expect(until - at()).toBe(30 * MIN)
    advance(until - at())
    p.succeeded('h')
    expect(p.rateLimited('h', null, 'x') - at()).toBe(15 * MIN)
  })

  it('logs one line when a pause starts and one when it ends, however many calls are refused meanwhile', () => {
    const { p, warn, info, advance } = pauses()
    p.rateLimited('api.anthropic.com', 300_000, 'usage read, HTTP 429')
    // Two more 429s from calls already on their way, and many callers asking.
    p.rateLimited('api.anthropic.com', 60_000, 'usage read, HTTP 429')
    p.rateLimited('api.anthropic.com', null, 'usage read, HTTP 429')
    for (let i = 0; i < 10; i++) p.pausedUntil('api.anthropic.com')
    expect(warn).toHaveBeenCalledTimes(1)
    const line = warn.mock.calls[0][0] as string
    expect(line).toContain('api.anthropic.com')
    expect(line).toContain('usage read, HTTP 429')
    expect(line).toContain('2026-12-02T11:05:00Z') // when it resumes
    expect(line).not.toMatch(/profile|@/) // no account id, no email
    expect(info).not.toHaveBeenCalled()

    // The last one, with no Retry-After, took the third back-off step (1 h).
    const end = p.pausedUntil('api.anthropic.com') as number
    expect(end).toBe(NOW + HOUR)
    expect(warn).toHaveBeenCalledTimes(1)
    advance(end - NOW)
    expect(p.pausedUntil('api.anthropic.com')).toBeNull()
    p.pausedUntil('api.anthropic.com')
    expect(info).toHaveBeenCalledTimes(1)
    const resumed = info.mock.calls[0][0] as string
    expect(resumed).toContain('api.anthropic.com')
    expect(resumed).toContain('usage read, HTTP 429') // why it began
    expect(resumed).toContain('2026-12-02T12:00:00Z') // when it ended
    expect(resumed).not.toMatch(/profile|@/)
  })

  // #509: another provider's read (Codex) names no rate limit: a failure
  // pauses its own host on the same ladder, with lines that say so.
  it('a failed read pauses its host on the same ladder, with its own one line each way', () => {
    const { p, warn, info, advance } = pauses()
    const until = p.failed('Codex (chatgpt.com)', 'a Codex usage read failed')
    expect(until).toBe(NOW + 15 * MIN)
    expect(p.pausedUntil('api.anthropic.com')).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toContain('a background read from Codex (chatgpt.com) failed (a Codex usage read failed)')
    expect(warn.mock.calls[0][0]).not.toContain('rate limited')
    advance(15 * MIN)
    expect(p.pausedUntil('Codex (chatgpt.com)')).toBeNull()
    expect(info.mock.calls[0][0]).toContain('failure pause on Codex (chatgpt.com) ended')
    expect(p.failed('Codex (chatgpt.com)', 'x') - (NOW + 15 * MIN)).toBe(30 * MIN)
  })

  it('a 429 already on its way moves the end later, never earlier', () => {
    const { p } = pauses()
    p.rateLimited('h', 300_000, 'x')
    p.rateLimited('h', 60_000, 'x')
    expect(p.pausedUntil('h')).toBe(NOW + 300_000)
    p.rateLimited('h', 600_000, 'x')
    expect(p.pausedUntil('h')).toBe(NOW + 600_000)
  })

  // #509 recheck (X1): a pause carried over an app restart is the earlier
  // run's pause, not a new 429. Its line says so, and the back-off stays at
  // its first step, so the next 429 with no Retry-After waits 15 minutes.
  it('a pause carried over a restart holds to its end, says so in its one line, and leaves the back-off at its first step', () => {
    const { p, warn, info, advance, at } = pauses()
    const changes: Array<[string, number | null]> = []
    p.onChange((host, until) => { changes.push([host, until]) })
    expect(p.adopt('api.anthropic.com', NOW + 2 * HOUR, 'a rate limit the earlier run was under')).toBe(NOW + 2 * HOUR)
    expect(p.pausedUntil('api.anthropic.com')).toBe(NOW + 2 * HOUR)
    expect(changes).toEqual([['api.anthropic.com', NOW + 2 * HOUR]])
    expect(warn).toHaveBeenCalledTimes(1)
    const line = warn.mock.calls[0][0] as string
    expect(line).toContain('api.anthropic.com')
    expect(line).toContain('carried over a restart (a rate limit the earlier run was under)')
    expect(line).toContain('2026-12-02T13:00:00Z')
    expect(line).not.toMatch(/Retry-After|back-off|rate limited by/)
    advance(2 * HOUR)
    expect(p.pausedUntil('api.anthropic.com')).toBeNull()
    expect(info).toHaveBeenCalledTimes(1)
    expect(info.mock.calls[0][0]).toContain('rate limit pause on api.anthropic.com ended at 2026-12-02T13:00:00Z')
    expect(p.rateLimited('api.anthropic.com', null, 'usage read, HTTP 429') - at()).toBe(15 * MIN)
  })

  it('a carried-over end not after now changes nothing, and one before a pause under way leaves its end', () => {
    const { p, warn } = pauses()
    expect(p.adopt('h', NOW, 'x')).toBeNull()
    expect(p.adopt('h', NOW - MIN, 'x')).toBeNull()
    expect(p.pausedUntil('h')).toBeNull()
    expect(warn).not.toHaveBeenCalled()
    p.rateLimited('h', HOUR, 'y')
    expect(p.adopt('h', NOW + MIN, 'x')).toBe(NOW + HOUR)
    expect(p.adopt('h', NOW + 2 * HOUR, 'x')).toBe(NOW + 2 * HOUR)
    expect(p.pausedUntil('h')).toBe(NOW + 2 * HOUR)
    expect(warn).toHaveBeenCalledTimes(1)
  })
})
