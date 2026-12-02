// @vitest-environment node
//
// nubbymong/aicc_planning#509: the background checker is the one thing that
// asks Anthropic for an idle account's usage. On fake timers: one check at a
// time, never a burst, at least CHECK_SPACING_MS between starts, each account
// at most once per IDLE_CHECK_INTERVAL_MS and not while its reading is
// younger, nothing while a rate limit pause holds (every caller waits), a
// refusal that is not a rate limit backed off and never looped, and its timer
// gone on stop.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { UsageChecker, CHECK_SPACING_MS, IDLE_CHECK_INTERVAL_MS, FIRST_CHECK_DELAY_MS, type CheckOutcome } from '../../../src/main/usage/usage-checker'

const T0 = Date.parse('2026-12-02T09:00:00Z')
const MIN = 60_000
const HOUR = 60 * MIN

interface Rig {
  checker: UsageChecker
  starts: Array<{ id: string; at: number }>
  readings: Map<string, number>
  pausedUntil: { value: number | null }
  outcome: { value: (id: string) => CheckOutcome | Promise<CheckOutcome> }
  candidates: { value: string[] }
  /** When each account's sign-in was last written (epoch ms). */
  signIns: Map<string, number>
}

function rig(ids: string[], opts: { checkMs?: number } = {}): Rig {
  const starts: Rig['starts'] = []
  const readings = new Map<string, number>()
  const pausedUntil = { value: null as number | null }
  const outcome: Rig['outcome'] = { value: () => 'ok' }
  const candidates = { value: [...ids] }
  const signIns = new Map<string, number>()
  const checker = new UsageChecker({
    candidates: () => candidates.value,
    lastReadingAt: (id) => readings.get(id) ?? null,
    signInChangedSince: (id, at) => (signIns.get(id) ?? -Infinity) > at,
    pausedUntil: () => pausedUntil.value,
    random: () => 0.5,
    check: async (id) => {
      starts.push({ id, at: Date.now() })
      if (opts.checkMs) await new Promise((r) => setTimeout(r, opts.checkMs))
      const o = await outcome.value(id)
      if (o === 'ok') readings.set(id, Date.now())
      return o
    },
  })
  return { checker, starts, readings, pausedUntil, outcome, candidates, signIns }
}

beforeEach(() => { vi.useFakeTimers({ now: T0 }) })
afterEach(() => { vi.useRealTimers() })

describe('pace: one at a time, spaced, never a burst', () => {
  it('checks nothing before the first delay, then one account per spacing, never two together', async () => {
    const r = rig(['a', 'b', 'c', 'd'])
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS - 1)
    expect(r.starts).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(r.starts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS - 1)
    expect(r.starts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(r.starts).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(2 * CHECK_SPACING_MS)
    expect(r.starts.map((s) => s.id)).toEqual(['a', 'b', 'c', 'd'])
    for (let i = 1; i < r.starts.length; i++) expect(r.starts[i].at - r.starts[i - 1].at).toBeGreaterThanOrEqual(CHECK_SPACING_MS)
    r.checker.stop()
  })

  it('never two checks at once: a turn while one runs starts nothing, even once the spacing has passed', async () => {
    const r = rig(['a', 'b'], { checkMs: 10 * MIN })
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(r.checker.isRunning).toBe(true)
    // The check runs on past the spacing: only the running check holds the turn back.
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS + MIN)
    expect(r.checker.isRunning).toBe(true)
    void r.checker.turn()
    void r.checker.turn()
    await vi.advanceTimersByTimeAsync(0)
    expect(r.starts).toHaveLength(1)
    r.checker.stop()
  })

  it('a turn asked for early (inside the spacing) waits for it', async () => {
    const r = rig(['a', 'b'])
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(r.starts).toHaveLength(1)
    await r.checker.turn()
    expect(r.starts).toHaveLength(1)
    r.checker.stop()
  })

  it('in a day, starts are at least the spacing apart and each account is read at most every interval', async () => {
    const ids = Array.from({ length: 15 }, (_, i) => `p${i}`)
    const r = rig(ids)
    r.checker.start()
    await vi.advanceTimersByTimeAsync(24 * HOUR)
    for (let i = 1; i < r.starts.length; i++) expect(r.starts[i].at - r.starts[i - 1].at).toBeGreaterThanOrEqual(CHECK_SPACING_MS)
    for (const id of ids) {
      const mine = r.starts.filter((s) => s.id === id)
      for (let i = 1; i < mine.length; i++) expect(mine[i].at - mine[i - 1].at).toBeGreaterThanOrEqual(IDLE_CHECK_INTERVAL_MS)
    }
    expect(r.starts.length).toBeLessThanOrEqual(15 * Math.ceil(24 * HOUR / IDLE_CHECK_INTERVAL_MS) + 15)
    r.checker.stop()
  })
})

describe('which account, and when', () => {
  it('an account whose reading is younger than the interval is not checked; one past it is', async () => {
    const r = rig(['fresh', 'old'])
    r.readings.set('fresh', T0 - 10 * MIN)
    r.readings.set('old', T0 - IDLE_CHECK_INTERVAL_MS - MIN)
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS + 3 * CHECK_SPACING_MS)
    expect(r.starts.map((s) => s.id)).toEqual(['old'])
    r.checker.stop()
  })

  it('the longest overdue account goes first; one never read before all', async () => {
    const r = rig(['a', 'b', 'never'])
    r.readings.set('a', T0 - 4 * HOUR)
    r.readings.set('b', T0 - 9 * HOUR)
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS + 2 * CHECK_SPACING_MS)
    expect(r.starts.map((s) => s.id)).toEqual(['never', 'b', 'a'])
    r.checker.stop()
  })

  it('an account that is no longer a candidate (a session opened on it) is not checked', async () => {
    const r = rig(['a', 'b'])
    r.checker.start()
    r.candidates.value = ['b']
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS + 3 * CHECK_SPACING_MS)
    expect(r.starts.map((s) => s.id)).toEqual(['b'])
    r.checker.stop()
  })
})

describe('refusals and rate limits', () => {
  it('a refusal that is not a rate limit backs off and is never retried in a loop', async () => {
    const r = rig(['a'])
    r.outcome.value = () => 'failed'
    r.checker.start()
    await vi.advanceTimersByTimeAsync(2 * HOUR)
    // Without the back-off it would be tried every turn: 2 h / 3 min = 40.
    expect(r.starts.length).toBeLessThanOrEqual(8)
    const gaps = r.starts.slice(1).map((s, i) => s.at - r.starts[i].at)
    // The gaps grow (2, 4, 8, 16, 30 min back-off, each rounded up to a turn).
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]).toBeGreaterThanOrEqual(gaps[i - 1])
    expect(gaps[gaps.length - 1]).toBeGreaterThanOrEqual(30 * MIN)
    r.checker.stop()
  })

  it('a throw is a refusal: backed off the same way', async () => {
    const r = rig(['a'])
    r.outcome.value = () => { throw new Error('boom') }
    r.checker.start()
    await vi.advanceTimersByTimeAsync(2 * HOUR)
    expect(r.starts.length).toBeLessThanOrEqual(8)
    r.checker.stop()
  })

  it('while a pause holds, no check starts; the next comes when it ends', async () => {
    const r = rig(['a', 'b'])
    r.pausedUntil.value = T0 + 20 * MIN
    r.checker.start()
    await vi.advanceTimersByTimeAsync(20 * MIN - 1)
    expect(r.starts).toHaveLength(0)
    const q = r.checker.queueNow()
    expect(q.get('a')?.rateLimitedUntil).toBe(T0 + 20 * MIN)
    expect(q.get('b')?.rateLimitedUntil).toBe(T0 + 20 * MIN)
    r.pausedUntil.value = null // the pause ended at its time
    await vi.advanceTimersByTimeAsync(2_000)
    expect(r.starts).toHaveLength(1)
    expect(r.starts[0].at).toBeGreaterThanOrEqual(T0 + 20 * MIN)
    r.checker.stop()
  })

  it('a check that ran into a rate limit is the host\'s, not the account\'s: it goes again once the pause ends', async () => {
    const r = rig(['a'])
    let first = true
    r.outcome.value = () => {
      if (first) { first = false; r.pausedUntil.value = Date.now() + 10 * MIN; return 'rate-limited' }
      return 'ok'
    }
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(r.starts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(10 * MIN - 1)
    expect(r.starts).toHaveLength(1)
    r.pausedUntil.value = null
    await vi.advanceTimersByTimeAsync(2_000)
    expect(r.starts).toHaveLength(2)
    r.checker.stop()
  })
})

// nubbymong/aicc_planning#509 (review MINOR): an account whose sign-in the
// service refused as expired was checked again at each back-off step, and
// each check posted its spent sign-in to the token address again.
describe('an account that must sign in again', () => {
  it('waits the interval, not the back-off: its sign-in is not tried again and again', async () => {
    const r = rig(['a'])
    r.outcome.value = () => 'needs-login'
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(r.starts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(IDLE_CHECK_INTERVAL_MS - 1)
    expect(r.starts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS + 1)
    expect(r.starts).toHaveLength(2)
    r.checker.stop()
  })

  // Review MINOR mutant V4: the wait ignored a sign-in again.
  it('a sign-in written after the failure clears the wait: checked at the next turn', async () => {
    const r = rig(['a'])
    r.outcome.value = () => 'needs-login'
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    await vi.advanceTimersByTimeAsync(10 * MIN)
    expect(r.starts).toHaveLength(1)
    r.signIns.set('a', Date.now())
    r.outcome.value = () => 'ok'
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS)
    expect(r.starts).toHaveLength(2)
    expect(r.checker.dueAt('a')).toBeGreaterThan(Date.now())
    r.checker.stop()
  })

  it('a sign-in written before the failure does not clear it', async () => {
    const r = rig(['a'])
    r.signIns.set('a', T0)
    r.outcome.value = () => 'needs-login'
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS + HOUR)
    expect(r.starts).toHaveLength(1)
    r.checker.stop()
  })
})

describe('the queue the cards show', () => {
  it('each candidate\'s next check, one spacing apart, longest overdue first', () => {
    const r = rig(['a', 'b', 'c'])
    r.readings.set('c', T0 - 1 * HOUR) // due in 2 h
    const q = r.checker.queueNow(T0)
    expect(q.get('a')?.nextCheckAt).toBe(T0)
    expect(q.get('b')?.nextCheckAt).toBe(T0 + CHECK_SPACING_MS)
    expect(q.get('c')?.nextCheckAt).toBe(T0 - HOUR + IDLE_CHECK_INTERVAL_MS)
    expect(q.get('a')?.rateLimitedUntil).toBeUndefined()
  })

  // Review MINOR mutant V6: every candidate was marked held by the pause.
  it('while a pause holds, only an account due before it ends is marked held by it', () => {
    const r = rig(['a', 'b'])
    r.readings.set('b', T0 - HOUR) // due in 2 h, long after the pause
    r.pausedUntil.value = T0 + 20 * MIN
    const q = r.checker.queueNow(T0)
    expect(q.get('a')).toEqual({ nextCheckAt: T0 + 20 * MIN, rateLimitedUntil: T0 + 20 * MIN })
    expect(q.get('b')).toEqual({ nextCheckAt: T0 - HOUR + IDLE_CHECK_INTERVAL_MS })
  })
})

describe('stop', () => {
  it('no timer is left: nothing runs after stop, and start after stop runs again', async () => {
    const r = rig(['a'])
    r.checker.start()
    r.checker.stop()
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(HOUR)
    expect(r.starts).toHaveLength(0)
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(r.starts).toHaveLength(1)
    r.checker.stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  // Review MINOR mutant V5: a stop while a check ran left the timer its end set.
  it('stop while a check is under way: it finishes, nothing follows it, and no timer is left', async () => {
    const r = rig(['a', 'b'], { checkMs: 10 * MIN })
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(r.checker.isRunning).toBe(true)
    r.checker.stop()
    await vi.advanceTimersByTimeAsync(10 * MIN)
    expect(r.checker.isRunning).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(HOUR)
    expect(r.starts).toHaveLength(1)
  })
})
