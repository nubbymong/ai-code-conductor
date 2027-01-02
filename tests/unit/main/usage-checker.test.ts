// @vitest-environment node
//
// The background checker is the one thing that
// asks for an idle account's usage. On fake timers: one check at a time,
// never a burst, at least CHECK_SPACING_MS (10 minutes) between any two
// starts, each account at most once per IDLE_CHECK_INTERVAL_MS (3 hours)
// whatever a check came to, and not while its reading is younger; nothing
// while a rate limit pause holds its host (every caller waits); a read the
// service refused for its sign-in not tried again until that sign-in is
// written; and its timer gone on stop.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { UsageChecker, CHECK_SPACING_MS, IDLE_CHECK_INTERVAL_MS, FIRST_CHECK_DELAY_MS, type CheckOutcome } from '../../../src/main/usage/usage-checker'

const T0 = Date.parse('2026-12-02T09:00:00Z')
const MIN = 60_000
const HOUR = 60 * MIN

interface Rig {
  checker: UsageChecker
  starts: Array<{ id: string; at: number }>
  readings: Map<string, number>
  /** The pause each account's host is under (by account), or the one for all. */
  pausedUntil: { value: number | null; byId: Map<string, number | null> }
  outcome: { value: (id: string) => CheckOutcome | Promise<CheckOutcome> }
  candidates: { value: string[] }
  /** When each account's sign-in was last written (epoch ms). */
  signIns: Map<string, number>
  /** The run each check was asked for, in order (undefined: none). */
  asked: Array<number | undefined>
}

function rig(ids: string[], opts: { checkMs?: number } = {}): Rig {
  const starts: Rig['starts'] = []
  const readings = new Map<string, number>()
  const pausedUntil: Rig['pausedUntil'] = { value: null, byId: new Map() }
  const outcome: Rig['outcome'] = { value: () => 'ok' }
  const candidates = { value: [...ids] }
  const signIns = new Map<string, number>()
  const asked: Rig['asked'] = []
  const checker = new UsageChecker({
    candidates: () => candidates.value,
    lastReadingAt: (id) => readings.get(id) ?? null,
    signInChangedSince: (id, at) => (signIns.get(id) ?? -Infinity) > at,
    pausedUntil: (id) => (pausedUntil.byId.has(id) ? pausedUntil.byId.get(id) ?? null : pausedUntil.value),
    check: async (id, ranAt) => {
      asked.push(ranAt)
      starts.push({ id, at: Date.now() })
      if (opts.checkMs) await new Promise((r) => setTimeout(r, opts.checkMs))
      const o = await outcome.value(id)
      if (o === 'ok') readings.set(id, Date.now())
      return o
    },
  })
  return { checker, starts, readings, pausedUntil, outcome, candidates, signIns, asked }
}

beforeEach(() => { vi.useFakeTimers({ now: T0 }) })
afterEach(() => { vi.useRealTimers() })

describe('the fixed pace', () => {
  it('ten minutes between any two checks; three hours between two of one account', () => {
    expect(CHECK_SPACING_MS).toBe(10 * MIN)
    expect(IDLE_CHECK_INTERVAL_MS).toBe(3 * HOUR)
    expect(FIRST_CHECK_DELAY_MS).toBeGreaterThanOrEqual(CHECK_SPACING_MS)
  })
})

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
    for (let i = 1; i < r.starts.length; i++) expect(r.starts[i].at - r.starts[i - 1].at).toBeGreaterThanOrEqual(10 * MIN)
    r.checker.stop()
  })

  it('never two checks at once: a turn while one runs starts nothing, even once the spacing has passed', async () => {
    const r = rig(['a', 'b'], { checkMs: 30 * MIN })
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

  it('in a day, whatever each check comes to, starts are ten minutes apart and each account is read at most every three hours', async () => {
    const ids = Array.from({ length: 15 }, (_, i) => `p${i}`)
    const r = rig(ids)
    const kinds: CheckOutcome[] = ['ok', 'failed', 'needs-login', 'ok', 'failed']
    r.outcome.value = (id) => kinds[Number(id.slice(1)) % kinds.length]
    r.checker.start()
    await vi.advanceTimersByTimeAsync(24 * HOUR)
    expect(r.starts.length).toBeGreaterThan(15)
    for (let i = 1; i < r.starts.length; i++) expect(r.starts[i].at - r.starts[i - 1].at).toBeGreaterThanOrEqual(10 * MIN)
    for (const id of ids) {
      const mine = r.starts.filter((s) => s.id === id)
      for (let i = 1; i < mine.length; i++) expect(mine[i].at - mine[i - 1].at).toBeGreaterThanOrEqual(3 * HOUR)
    }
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

  it('an account that is no longer a candidate (a session opened on it, its token lapsed) is not checked', async () => {
    const r = rig(['a', 'b'])
    r.checker.start()
    r.candidates.value = ['b']
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS + 3 * CHECK_SPACING_MS)
    expect(r.starts.map((s) => s.id)).toEqual(['b'])
    r.checker.stop()
  })
})

describe('a read that failed', () => {
  it('is not tried again for three hours: no retry, no quick back-off', async () => {
    const r = rig(['a'])
    r.outcome.value = () => 'failed'
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(r.starts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(3 * HOUR - 1)
    expect(r.starts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS + 1)
    expect(r.starts).toHaveLength(2)
    expect(r.starts[1].at - r.starts[0].at).toBeGreaterThanOrEqual(3 * HOUR)
    r.checker.stop()
  })

  it('a throw is a failure: the same three hours', async () => {
    const r = rig(['a'])
    r.outcome.value = () => { throw new Error('boom') }
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS + 3 * HOUR - MIN)
    expect(r.starts).toHaveLength(1)
    r.checker.stop()
  })
})

describe('rate limits: the whole host waits', () => {
  it('while a pause holds, no check starts; the next comes when it ends', async () => {
    const r = rig(['a', 'b'])
    r.pausedUntil.value = T0 + 40 * MIN
    r.checker.start()
    await vi.advanceTimersByTimeAsync(40 * MIN - 1)
    expect(r.starts).toHaveLength(0)
    const q = r.checker.queueNow()
    expect(q.get('a')?.rateLimitedUntil).toBe(T0 + 40 * MIN)
    expect(q.get('b')?.rateLimitedUntil).toBe(T0 + 40 * MIN)
    r.pausedUntil.value = null // the pause ended at its time
    await vi.advanceTimersByTimeAsync(2_000)
    expect(r.starts).toHaveLength(1)
    expect(r.starts[0].at).toBeGreaterThanOrEqual(T0 + 40 * MIN)
    r.checker.stop()
  })

  it('the account whose read drew the 429 was checked: it waits its three hours; the others wait the pause', async () => {
    const r = rig(['a', 'b'])
    r.outcome.value = (id) => {
      if (id === 'a') { r.pausedUntil.value = Date.now() + 30 * MIN; return 'rate-limited' }
      return 'ok'
    }
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(r.starts.map((s) => s.id)).toEqual(['a'])
    expect(r.checker.dueAt('a')).toBe(T0 + FIRST_CHECK_DELAY_MS + 3 * HOUR)
    await vi.advanceTimersByTimeAsync(30 * MIN - 1)
    expect(r.starts).toHaveLength(1)
    r.pausedUntil.value = null
    await vi.advanceTimersByTimeAsync(2_000)
    expect(r.starts.map((s) => s.id)).toEqual(['a', 'b'])
    r.checker.stop()
  })

  it('a check the pause held back sent nothing: it is not counted, and goes once the pause ends', async () => {
    const r = rig(['a'])
    let first = true
    r.outcome.value = () => {
      if (first) { first = false; r.pausedUntil.value = Date.now() + 20 * MIN; return 'paused' }
      return 'ok'
    }
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(r.checker.dueAt('a')).toBe(-Infinity)
    await vi.advanceTimersByTimeAsync(20 * MIN - 1)
    expect(r.starts).toHaveLength(1)
    r.pausedUntil.value = null
    await vi.advanceTimersByTimeAsync(2_000)
    expect(r.starts).toHaveLength(2)
    r.checker.stop()
  })

  it('a pause holds only the accounts on its host: one on another host goes on', async () => {
    const r = rig(['claude', 'codex'])
    r.pausedUntil.byId.set('claude', T0 + 2 * HOUR)
    r.pausedUntil.byId.set('codex', null)
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS + CHECK_SPACING_MS)
    expect(r.starts.map((s) => s.id)).toEqual(['codex'])
    r.checker.stop()
  })
})

// #929: a pause can end before its time (a sign-in, a Refresh that is answered).
describe('a pause that holds every due account', () => {
  it('ended early: they are read one spacing on, not at its old end', async () => {
    const r = rig(['a', 'b'])
    r.pausedUntil.value = T0 + 4 * HOUR
    r.checker.start()
    await vi.advanceTimersByTimeAsync(65 * MIN)
    expect(r.starts).toEqual([])
    r.pausedUntil.value = null
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS)
    expect(r.starts.map((s) => s.id)).toEqual(['a'])
    expect(r.starts[0].at - (T0 + 65 * MIN)).toBeLessThanOrEqual(CHECK_SPACING_MS)
    r.checker.stop()
  })

  it('an account on another host that falls due meanwhile is read then', async () => {
    const r = rig(['codex', 'claude'])
    r.pausedUntil.byId.set('codex', T0 + 4 * HOUR)
    r.readings.set('claude', T0 - 3 * HOUR + 15 * MIN)
    r.checker.start()
    await vi.advanceTimersByTimeAsync(3 * HOUR)
    expect(r.starts.map((s) => s.id)).toEqual(['claude'])
    expect(r.starts[0].at - (T0 + 15 * MIN)).toBeLessThanOrEqual(CHECK_SPACING_MS)
    r.checker.stop()
  })
})

describe('a read refused for its sign-in', () => {
  it('is not tried again, however long, until the sign-in is written', async () => {
    const r = rig(['a'])
    r.outcome.value = () => 'refused'
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(r.starts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(24 * HOUR)
    expect(r.starts).toHaveLength(1)
    expect(r.checker.dueAt('a')).toBe(Infinity)
    // It has no place in the queue the cards show.
    expect(r.checker.queueNow().has('a')).toBe(false)
    r.signIns.set('a', Date.now())
    r.outcome.value = () => 'ok'
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS + 1_000)
    expect(r.starts).toHaveLength(2)
    r.checker.stop()
  })

  // The refused request went out, so it counts as the account's request of its
  // three hours: the sign-in clears the hold, not the interval.
  it('a sign-in written soon after clears the hold but not the interval: not again before its three hours are up', async () => {
    const r = rig(['a'])
    r.outcome.value = () => 'refused'
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(r.starts).toHaveLength(1)
    const first = r.starts[0].at
    await vi.advanceTimersByTimeAsync(11 * MIN)
    r.signIns.set('a', Date.now())
    r.outcome.value = () => 'ok'
    expect(r.checker.dueAt('a')).toBe(first + IDLE_CHECK_INTERVAL_MS)
    expect(r.checker.queueNow().get('a')?.nextCheckAt).toBe(first + IDLE_CHECK_INTERVAL_MS)
    await vi.advanceTimersByTimeAsync(IDLE_CHECK_INTERVAL_MS - 12 * MIN - 1_000)
    expect(r.starts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS + 2_000)
    expect(r.starts).toHaveLength(2)
    expect(r.starts[1].at - first).toBeGreaterThanOrEqual(IDLE_CHECK_INTERVAL_MS)
    r.checker.stop()
  })

  it('a sign-in written before the refusal does not clear it', async () => {
    const r = rig(['a'])
    r.signIns.set('a', T0)
    r.outcome.value = () => 'refused'
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS + 12 * HOUR)
    expect(r.starts).toHaveLength(1)
    r.checker.stop()
  })
})

// Nothing went out for a check that answers `skipped` (the account stopped
// being one to read: a session opened on it, its sign-in lapsed): it is not a
// request of the account, so the account is due again at the next turn once it
// is a candidate again. The spacing between starts held all the same.
describe('a check that sent nothing because the account stopped being one to read', () => {
  it('is not counted: the account is due again at the next turn', async () => {
    const r = rig(['a'])
    let skip = true
    r.outcome.value = () => (skip ? 'skipped' : 'ok')
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(r.starts).toHaveLength(1)
    expect(r.checker.dueAt('a')).toBe(-Infinity)
    skip = false
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS)
    expect(r.starts).toHaveLength(2)
    expect(r.starts[1].at - r.starts[0].at).toBeGreaterThanOrEqual(CHECK_SPACING_MS)
    r.checker.stop()
  })
})

describe('an account that must sign in again', () => {
  it('waits the interval: its sign-in is not tried again and again', async () => {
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

  it('a sign-in written after it clears the wait: checked at the next turn', async () => {
    const r = rig(['a'])
    r.outcome.value = () => 'needs-login'
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    await vi.advanceTimersByTimeAsync(30 * MIN)
    expect(r.starts).toHaveLength(1)
    r.signIns.set('a', Date.now())
    r.outcome.value = () => 'ok'
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS)
    expect(r.starts).toHaveLength(2)
    expect(r.checker.dueAt('a')).toBeGreaterThan(Date.now())
    r.checker.stop()
  })
})

describe('the queue the cards show', () => {
  it('each candidate\'s next check, one spacing apart, longest overdue first', () => {
    const r = rig(['a', 'b', 'c'])
    r.readings.set('c', T0 - 1 * HOUR) // due in 2 h
    const q = r.checker.queueNow(T0)
    expect(q.get('a')?.nextCheckAt).toBe(T0)
    expect(q.get('b')?.nextCheckAt).toBe(T0 + 10 * MIN)
    expect(q.get('c')?.nextCheckAt).toBe(T0 - HOUR + IDLE_CHECK_INTERVAL_MS)
    expect(q.get('a')?.rateLimitedUntil).toBeUndefined()
  })

  it('while a pause holds, only an account due before it ends is marked held by it', () => {
    const r = rig(['a', 'b'])
    r.readings.set('b', T0 - HOUR) // due in 2 h, long after the pause
    r.pausedUntil.value = T0 + 20 * MIN
    const q = r.checker.queueNow(T0)
    expect(q.get('a')).toEqual({ nextCheckAt: T0 + 20 * MIN, rateLimitedUntil: T0 + 20 * MIN })
    expect(q.get('b')).toEqual({ nextCheckAt: T0 - HOUR + IDLE_CHECK_INTERVAL_MS })
  })

  it('the accounts a pause holds go one spacing apart after it ends', () => {
    const r = rig(['a', 'b'])
    r.pausedUntil.value = T0 + 20 * MIN
    const q = r.checker.queueNow(T0)
    expect(q.get('a')?.nextCheckAt).toBe(T0 + 20 * MIN)
    expect(q.get('b')).toEqual({ nextCheckAt: T0 + 30 * MIN, rateLimitedUntil: T0 + 20 * MIN })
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

// Owner, 12 Dec 2026: a Refresh is told as a check (noteCheck), and each
// turn is told first (the throwaway expiry looks at the day there).
describe('a read made outside the turns, and the turn hook', () => {
  it('a Refresh told as a check: the account is not read again inside its interval; one refused waits for its sign-in', () => {
    const r = rig(['a', 'b'])
    r.checker.noteCheck('a', 'ok', T0)
    expect(r.checker.dueAt('a')).toBe(T0 + IDLE_CHECK_INTERVAL_MS)
    r.checker.noteCheck('b', 'refused', T0)
    expect(r.checker.dueAt('b')).toBe(Infinity)
    // Nothing went out: nothing counted.
    r.checker.noteCheck('a', 'skipped', T0 + HOUR)
    expect(r.checker.dueAt('a')).toBe(T0 + IDLE_CHECK_INTERVAL_MS)
  })

  it('each turn tells its hook before anything is checked; a hook that throws stops nothing', async () => {
    const told: number[] = []
    let throwIt = true
    const starts: string[] = []
    const checker = new UsageChecker({
      candidates: () => ['a'],
      lastReadingAt: () => null,
      pausedUntil: () => null,
      check: async (id) => { starts.push(id); return 'ok' },
      turned: () => { told.push(starts.length); if (throwIt) { throwIt = false; throw new Error('boom') } },
    })
    checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    expect(told).toEqual([0])
    expect(starts).toEqual(['a'])
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS)
    expect(told).toEqual([0, 1])
    checker.stop()
  })
})

// 2.1.3-beta.45 (#904): a run of the app's own (a code review, another run
// with no session) used the account, so it is due for a read at once, by the
// checker's own rules.
describe('a run of the app\'s own ended', () => {
  /** A checker past its first turn, idle, with the one account's reading `age` old. */
  async function idleWith(age: number, ids: string[] = ['a']) {
    const r = rig([])
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS + 3 * MIN)
    r.candidates.value = ids
    for (const id of ids) r.readings.set(id, Date.now() - age)
    return r
  }

  it.each([[HOUR], [72 * HOUR]])('with a reading %i ms old, it is read at once', async (age) => {
    const r = await idleWith(age)
    const ended = Date.now()
    r.checker.markRan('a')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(r.starts).toEqual([{ id: 'a', at: ended + 1_000 }])
    await vi.advanceTimersByTimeAsync(2 * HOUR)
    expect(r.starts).toHaveLength(1)
    r.checker.stop()
  })

  it('with a reading 5 minutes old, not before 10 minutes from it', async () => {
    const r = await idleWith(5 * MIN)
    const read = r.readings.get('a')!
    r.checker.markRan('a')
    await vi.advanceTimersByTimeAsync(5 * MIN - 1)
    expect(r.starts).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(r.starts).toEqual([{ id: 'a', at: read + CHECK_SPACING_MS }])
    r.checker.stop()
  })

  it('three runs within a minute: one read at once, and one after the spacing, not one each', async () => {
    const r = await idleWith(HOUR)
    r.checker.markRan('a')
    await vi.advanceTimersByTimeAsync(20_000)
    r.checker.markRan('a')
    await vi.advanceTimersByTimeAsync(20_000)
    r.checker.markRan('a')
    await vi.advanceTimersByTimeAsync(2 * HOUR)
    expect(r.starts).toHaveLength(2)
    expect(r.starts[1].at - r.starts[0].at).toBe(CHECK_SPACING_MS)
    r.checker.stop()
  })

  it('goes before accounts that are only old, and is shown so in the queue', async () => {
    const r = await idleWith(30 * HOUR, ['old', 'ran'])
    r.readings.set('ran', Date.now() - HOUR)
    r.checker.markRan('ran')
    expect(r.checker.queueNow().get('ran')!.nextCheckAt).toBeLessThan(r.checker.queueNow().get('old')!.nextCheckAt)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(r.starts.map((x) => x.id)).toEqual(['ran'])
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS)
    expect(r.starts.map((x) => x.id)).toEqual(['ran', 'old'])
    r.checker.stop()
  })

  it('never sooner than a failed read\'s interval, never a refused sign-in, and not while the host is paused', async () => {
    const r = await idleWith(HOUR, ['a'])
    const t = Date.now()
    r.checker.noteCheck('a', 'failed', t)
    r.checker.markRan('a')
    await vi.advanceTimersByTimeAsync(IDLE_CHECK_INTERVAL_MS - MIN)
    expect(r.starts).toHaveLength(0)
    r.checker.noteCheck('a', 'refused', Date.now())
    r.checker.markRan('a')
    await vi.advanceTimersByTimeAsync(2 * IDLE_CHECK_INTERVAL_MS)
    expect(r.starts).toHaveLength(0)
    r.signIns.set('a', Date.now())
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS)
    expect(r.starts).toHaveLength(1)
    r.readings.set('a', Date.now() - HOUR)
    r.pausedUntil.value = Date.now() + HOUR
    r.checker.markRan('a')
    await vi.advanceTimersByTimeAsync(HOUR - MIN)
    expect(r.starts).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(2 * MIN)
    expect(r.starts).toHaveLength(2)
    r.checker.stop()
  })

  // #929: what a read came to with the earlier sign-in holds nothing back.
  it.each([['failed'], ['refused'], ['needs-login']] as const)('signed in again after a read that came to %s: read at once, once, also when a run follows', async (was) => {
    const r = await idleWith(HOUR)
    r.checker.noteCheck('a', was, Date.now())
    r.checker.markRan('a')
    await vi.advanceTimersByTimeAsync(MIN)
    expect(r.starts).toHaveLength(0)
    const signedIn = Date.now()
    r.checker.markSignedIn('a')
    r.checker.markRan('a')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(r.starts).toEqual([{ id: 'a', at: signedIn + 1_000 }])
    await vi.advanceTimersByTimeAsync(2 * HOUR)
    expect(r.starts).toHaveLength(1)
    r.checker.stop()
  })

  it('signed in again while a read of it runs: that read\'s failure is the earlier sign-in\'s; a later one counts', async () => {
    const r = rig(['a'], { checkMs: 30_000 })
    r.outcome.value = () => 'failed'
    r.checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS + 5_000)
    expect(r.checker.isRunning).toBe(true)
    r.checker.markSignedIn('a')
    await vi.advanceTimersByTimeAsync(30_000 + CHECK_SPACING_MS)
    expect(r.starts).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(IDLE_CHECK_INTERVAL_MS - MIN)
    expect(r.starts).toHaveLength(2)
    r.checker.stop()
  })

  it('signed in again with a reading 5 minutes old: not within the spacing of it', async () => {
    const r = await idleWith(5 * MIN)
    r.checker.markSignedIn('a')
    await vi.advanceTimersByTimeAsync(5 * MIN - 1)
    expect(r.starts).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(r.starts).toHaveLength(1)
    r.checker.stop()
  })

  it('an account that is not one to read (off, signed out, in use) is not read', async () => {
    const r = await idleWith(HOUR)
    r.candidates.value = []
    r.checker.markRan('a')
    await vi.advanceTimersByTimeAsync(2 * HOUR)
    expect(r.starts).toHaveLength(0)
    r.checker.stop()
  })

  it('hands the check when the run ended, once', async () => {
    const seen: Array<number | undefined> = []
    const checker = new UsageChecker({ candidates: () => ['a'], lastReadingAt: () => Date.now() - HOUR, pausedUntil: () => null, check: async (_id, ran) => { seen.push(ran); return 'ok' } })
    checker.start()
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS)
    const ended = Date.now()
    checker.markRan('a')
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS + 1_000)
    checker.stop()
    expect(seen.filter((x) => x !== undefined)).toEqual([ended])
  })

  it('is spent once a newer reading is held: the later check is not asked for the run, and does not go ahead for it', async () => {
    const r = await idleWith(5 * MIN, ['old', 'a'])
    r.readings.set('old', Date.now() - 4 * MIN)
    r.checker.markRan('a')
    await vi.advanceTimersByTimeAsync(2 * MIN)
    // A session's reading, newer than the run.
    r.readings.set('a', Date.now())
    const later = r.checker.queueNow(Date.now() + 4 * HOUR)
    expect(later.get('old')!.nextCheckAt).toBeLessThan(later.get('a')!.nextCheckAt)
    await vi.advanceTimersByTimeAsync(4 * HOUR)
    expect(r.starts.map((x) => x.id)).toEqual(['old', 'a'])
    expect(r.asked).toEqual([undefined, undefined])
    r.checker.stop()
  })

  // A session opened on the account in the middle of the read, and closed with no turn: nothing was read, so the run's use is
  // still not shown.
  it('keeps the mark of a read that read nothing while the reading is older than the run, and tries again only at the spacing', async () => {
    const r = await idleWith(HOUR)
    let skip = true
    r.outcome.value = () => (skip ? 'skipped' : 'ok')
    const ended = Date.now()
    r.checker.markRan('a')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(r.starts).toHaveLength(1)
    // Skipped again and again: one try a spacing, never a loop.
    await vi.advanceTimersByTimeAsync(3 * CHECK_SPACING_MS)
    expect(r.starts).toHaveLength(4)
    for (let i = 1; i < r.starts.length; i++) expect(r.starts[i].at - r.starts[i - 1].at).toBe(CHECK_SPACING_MS)
    skip = false
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS)
    expect(r.asked).toEqual([ended, ended, ended, ended, ended])
    // Read at last: the mark is spent.
    await vi.advanceTimersByTimeAsync(2 * HOUR)
    expect(r.starts).toHaveLength(5)
    r.checker.stop()
  })

  it('a marked account whose read reads nothing takes its place in the queue after that, and holds no other back', async () => {
    const r = await idleWith(30 * HOUR, ['a', 'old', 'older'])
    r.readings.set('a', Date.now() - HOUR)
    r.outcome.value = (id) => (id === 'a' ? 'skipped' : 'ok')
    r.checker.markRan('a')
    await vi.advanceTimersByTimeAsync(1_000 + 3 * CHECK_SPACING_MS)
    expect(r.starts.map((x) => x.id)).toEqual(['a', 'old', 'older', 'a'])
    r.checker.stop()
  })

  // A Refresh that read nothing (a session opened in the middle of it) is told as a check that read nothing: the marked
  // account is due a spacing after that, not at once, and no read starts before then.
  it('after a Refresh that read nothing, a marked account is due a spacing later, not at once', async () => {
    const r = await idleWith(HOUR)
    r.checker.markRan('a')
    const asked = Date.now()
    r.checker.noteCheck('a', 'skipped', asked)
    expect(r.checker.dueAt('a')).toBe(asked + CHECK_SPACING_MS)
    await vi.advanceTimersByTimeAsync(CHECK_SPACING_MS - 1)
    expect(r.starts).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(2 * MIN)
    expect(r.starts).toHaveLength(1)
    r.checker.stop()
  })

  it('a run that ended before the first turn does not bring it forward', async () => {
    const r = rig(['a'])
    r.readings.set('a', Date.now() - HOUR)
    r.checker.start()
    r.checker.markRan('a')
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_DELAY_MS - 1)
    expect(r.starts).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(r.starts).toHaveLength(1)
    r.checker.stop()
  })
})
