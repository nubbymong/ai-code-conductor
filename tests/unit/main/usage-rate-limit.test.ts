// @vitest-environment node
//
// nubbymong/aicc_planning#509: a 429 from the usage read or the sign-in
// renewal pauses every call to that host, until its Retry-After (seconds or an
// HTTP date) or, with none, a back-off from about two minutes doubling to a
// thirty-minute cap, with jitter. A success resets the back-off. One log line
// when a pause starts and one when it ends.
import { describe, it, expect, vi } from 'vitest'
import {
  parseRetryAfter, backoffDelay, HostPauses, BACKOFF_START_MS, BACKOFF_CAP_MS, RETRY_AFTER_MAX_MS,
} from '../../../src/main/usage/usage-rate-limit'

const NOW = Date.parse('2026-12-02T11:00:00Z')
const MIN = 60_000

describe('parseRetryAfter', () => {
  it('reads delta-seconds', () => {
    expect(parseRetryAfter('120', NOW)).toBe(120_000)
    expect(parseRetryAfter(' 0 ', NOW)).toBe(0)
    expect(parseRetryAfter(['45', '99'], NOW)).toBe(45_000)
  })

  it('reads an HTTP date as the wait until it, and a past date as no wait', () => {
    expect(parseRetryAfter('Wed, 02 Dec 2026 11:04:32 GMT', NOW)).toBe(4 * MIN + 32_000)
    expect(parseRetryAfter('Wed, 02 Dec 2026 10:00:00 GMT', NOW)).toBe(0)
  })

  it('caps a wait so one bad header cannot stop the reads for good', () => {
    expect(parseRetryAfter('99999999', NOW)).toBe(RETRY_AFTER_MAX_MS)
    expect(parseRetryAfter('Fri, 01 Jan 2100 00:00:00 GMT', NOW)).toBe(RETRY_AFTER_MAX_MS)
  })

  it('anything else is no header', () => {
    for (const bad of [undefined, null, '', '   ', '12s', '-5', '1.5', 'soon', '2026-12-02', 'NaN']) {
      expect(parseRetryAfter(bad as never, NOW)).toBeNull()
    }
  })
})

describe('backoffDelay: the ladder and its cap', () => {
  const mid = () => 0.5 // no jitter
  it('starts at about two minutes and doubles to the thirty-minute cap', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map((l) => backoffDelay(l, mid))).toEqual([
      2 * MIN, 4 * MIN, 8 * MIN, 16 * MIN, 30 * MIN, 30 * MIN, 30 * MIN,
    ])
    expect(BACKOFF_START_MS).toBe(2 * MIN)
    expect(BACKOFF_CAP_MS).toBe(30 * MIN)
  })

  it('jitters by up to a tenth either way, never past the cap\'s own jitter', () => {
    expect(backoffDelay(0, () => 0)).toBe(Math.round(2 * MIN * 0.9))
    expect(backoffDelay(0, () => 1)).toBe(Math.round(2 * MIN * 1.1))
    expect(backoffDelay(20, () => 1)).toBe(Math.round(30 * MIN * 1.1))
    expect(backoffDelay(0, () => { throw new Error('x') })).toBe(2 * MIN)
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
    expect(p.pausedUntil('platform.claude.com')).toBeNull()
    expect(p.anyPausedUntil()).toBe(NOW + 272_000)
  })

  it('a 429 with none takes the back-off ladder, doubling per 429 in a row to the cap', () => {
    const { p, advance, at } = pauses()
    const waits: number[] = []
    for (let i = 0; i < 6; i++) {
      const until = p.rateLimited('api.anthropic.com', null, 'usage read, HTTP 429')
      waits.push(until - at())
      advance(until - at()) // the pause runs out; the next try is refused again
    }
    expect(waits).toEqual([2 * MIN, 4 * MIN, 8 * MIN, 16 * MIN, 30 * MIN, 30 * MIN])
  })

  it('a success resets the back-off to its first step', () => {
    const { p, advance, at } = pauses()
    let until = p.rateLimited('h', null, 'x')
    advance(until - at())
    until = p.rateLimited('h', null, 'x')
    expect(until - at()).toBe(4 * MIN)
    advance(until - at())
    p.succeeded('h')
    expect(p.rateLimited('h', null, 'x') - at()).toBe(2 * MIN)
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
    expect(line).toContain('11:05:00Z') // when it resumes
    expect(line).not.toMatch(/profile|@/) // no account id, no email
    expect(info).not.toHaveBeenCalled()

    // The last one, with no Retry-After, took the third back-off step (8 min).
    const end = p.pausedUntil('api.anthropic.com') as number
    expect(end).toBe(NOW + 8 * MIN)
    expect(warn).toHaveBeenCalledTimes(1)
    advance(end - NOW)
    expect(p.pausedUntil('api.anthropic.com')).toBeNull()
    p.pausedUntil('api.anthropic.com')
    expect(info).toHaveBeenCalledTimes(1)
    expect(info.mock.calls[0][0]).toContain('api.anthropic.com')
  })

  it('a 429 already on its way moves the end later, never earlier', () => {
    const { p } = pauses()
    p.rateLimited('h', 300_000, 'x')
    p.rateLimited('h', 60_000, 'x')
    expect(p.pausedUntil('h')).toBe(NOW + 300_000)
    p.rateLimited('h', 600_000, 'x')
    expect(p.pausedUntil('h')).toBe(NOW + 600_000)
  })
})
