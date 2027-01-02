// When a machine is asked to renew its own copy of the limits (PARI42 PR 9, scope 5.9; remote-helper/machine-limits.ts): the copy
// is older than 15 minutes and a session there has worked since it was taken, or one of its windows is past its reset (then once,
// also when idle). One run at a time for a machine and account; two machines at once; not within 15 minutes of the last; 15, 30
// and then 60 minutes after a run that did not renew it; none while this computer's usage reads are paused, in a session's first 30
// seconds, before its status says a version that answers, or when the machine is signed out. What a run did is read from the copy,
// never from the exit code.
//
// PURE: a fake clock and stand-in tabs; no real machine, sign-in or service.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  LIMITS_READING_CLOCKS, LIMITS_READING_MACHINES, limitsTabOf, limitsTabUp, _resetMachineLimitsForTest, type LimitsSessionFacts, type LimitsTab,
} from '../../../src/main/remote-helper/machine-limits'
import type { HelperLimitsReport } from '../../../src/shared/helper-limits'

const MIN = 60_000
const DAY = 24 * 60 * MIN
const START = Date.UTC(2026, 11, 24, 12, 0, 0)
/** Unless a test says otherwise, the machine's clock is five hours behind this computer's. */
const SKEW = -5 * 60 * MIN
const MINIMUM = '2.1.278'

interface Machine {
  /** When the copy was taken, by this computer's clock (the machine writes its own, `skew` off); null: the machine has none. */
  takenAt: number | null
  /** A window's reset, the usage service's own time (the clock this computer reads it against); null: none. */
  resetAt: number | null
  /** How far the machine's clock is from this computer's. */
  skew: number
  accountUuid: string
  signedOut: boolean
  /** Runs made here. */
  runs: number
  /** What a run does: renews the copy, leaves it, or is refused with a code. */
  onRun: 'renews' | 'leaves' | 'busy' | 'not-found' | 'hold'
  /** Releases held runs. */
  held: Array<() => void>
}

const machine = (o: Partial<Machine> = {}): Machine => ({
  takenAt: START - 20 * MIN, resetAt: null, skew: SKEW, accountUuid: 'u1', signedOut: false, runs: 0, onRun: 'renews', held: [], ...o,
})

const report = (m: Machine): HelperLimitsReport => {
  const there = (t: number) => t + m.skew
  return {
    now: there(Date.now()),
    copy: m.takenAt === null ? null : {
      at: there(m.takenAt), accountUuid: m.accountUuid, extra: null,
      limits: [{ group: 'session', kind: 'session', percent: 40, resetsAt: m.resetAt === null ? null : new Date(m.resetAt).toISOString(), severity: null, model: null }],
    },
    account: m.signedOut ? null : { uuid: 'u1', email: 'a@example.com' },
  }
}

interface Session { facts: LimitsSessionFacts; paused: boolean }
const session = (o: Partial<LimitsSessionFacts> = {}): Session => ({ facts: { since: START - 10 * MIN, version: '2.1.332', workedAt: START - MIN, ...o }, paused: false })

function tab(m: Machine, s: Session = session(), key = 'd1|.claude.json', did = 'd1') {
  const t: LimitsTab = {
    key,
    ask: async () => report(m),
    take: () => {},
    reading: {
      machine: did,
      minimumVersion: MINIMUM,
      paused: async () => s.paused,
      facts: () => s.facts,
      open: () => true,
      run: async () => {
        m.runs++
        if (m.onRun === 'busy' || m.onRun === 'not-found') throw Object.assign(new Error(m.onRun), { code: m.onRun })
        if (m.onRun === 'hold') await new Promise<void>((resolve) => m.held.push(resolve))
        if (m.onRun === 'renews' || m.onRun === 'hold') { m.takenAt = Date.now(); m.resetAt = null }
        return { code: 0 }
      },
    },
  }
  return t
}

/** Lets what is in flight finish, then moves the clock on. */
async function after(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(0)
  await vi.advanceTimersByTimeAsync(ms)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(START)
  _resetMachineLimitsForTest({ random: () => 0.5 })
})
afterEach(() => {
  _resetMachineLimitsForTest()
  vi.useRealTimers()
})

describe('the clocks, one table', () => {
  it('its rows', () => {
    expect(LIMITS_READING_CLOCKS).toEqual({
      staleAfterMs: 15 * MIN, betweenRunsMs: 15 * MIN, afterFailureMs: [15 * MIN, 30 * MIN, 60 * MIN], sessionSettleMs: 30_000, resetSpreadMs: 60_000,
    })
    expect(LIMITS_READING_MACHINES).toBe(2)
  })

  it('stale: a copy 15 minutes old, and a session has worked since it was taken', async () => {
    const m = machine({ takenAt: START - 10 * MIN })
    limitsTabUp(tab(m, session({ workedAt: START - 5 * MIN })))
    await after(5 * MIN - 1)
    expect(m.runs).toBe(0)
    await after(1)
    expect(m.runs).toBe(1)
    await after(2 * 60 * MIN)
    expect(m.runs).toBe(1)
  })

  it('stale: a fresh copy, or no work since it was taken, is never read', async () => {
    const fresh = machine({ takenAt: START - MIN })
    limitsTabUp(tab(fresh, session({ workedAt: START - 2 * MIN }), 'd1|a', 'd1'))
    const idle = machine({ takenAt: START - 60 * MIN })
    limitsTabUp(tab(idle, session({ workedAt: null }), 'd2|b', 'd2'))
    const older = machine({ takenAt: START - 60 * MIN })
    limitsTabUp(tab(older, session({ workedAt: START - 90 * MIN }), 'd3|c', 'd3'))
    await after(3 * 60 * MIN)
    expect([fresh.runs, idle.runs, older.runs]).toEqual([0, 0, 0])
  })

  it('reset: a window past its reset is read once, also when idle, after up to a minute', async () => {
    const m = machine({ takenAt: START - MIN, resetAt: START + 2 * MIN })
    limitsTabUp(tab(m, session({ workedAt: null })))
    await after(2 * MIN + 29_999)
    expect(m.runs).toBe(0)
    await after(1)
    expect(m.runs).toBe(1)
    await after(3 * 60 * MIN)
    expect(m.runs).toBe(1)
  })

  it.each([
    ['level with this computer', 0], ['five hours ahead', 5 * 60 * MIN], ['one hour ahead', 60 * MIN], ['five hours behind', -5 * 60 * MIN],
  ])('reset: the window\'s time is the service\'s, read against this computer\'s clock; a machine %s', async (_name, skew) => {
    const m = machine({ takenAt: START - MIN, resetAt: START + 2 * 60 * MIN, skew })
    limitsTabUp(tab(m, session({ workedAt: null })))
    await after(2 * 60 * MIN + 29_999)
    expect(m.runs).toBe(0)
    await after(1)
    expect(m.runs).toBe(1)
  })

  it('reset: a run that leaves the old copy is not repeated for that reset', async () => {
    const m = machine({ takenAt: START - 60 * MIN, resetAt: START - 30 * MIN, onRun: 'leaves' })
    limitsTabUp(tab(m, session({ workedAt: null })))
    await after(3 * 60 * MIN)
    expect(m.runs).toBe(1)
  })

  it('reset: a run answered from a young copy taken before the reset is tried once more', async () => {
    const m = machine({ takenAt: START - 2 * MIN, resetAt: START - MIN, onRun: 'leaves' })
    limitsTabUp(tab(m, session({ workedAt: null })))
    await after(MIN)
    expect(m.runs).toBe(1)
    await after(15 * MIN)
    expect(m.runs).toBe(2)
    await after(3 * 60 * MIN)
    expect(m.runs).toBe(2)
  })

  it('reset: and it is tried once more on a machine whose clock is five hours ahead', async () => {
    const m = machine({ takenAt: START - 2 * MIN, resetAt: START - MIN, onRun: 'leaves', skew: 5 * 60 * MIN })
    limitsTabUp(tab(m, session({ workedAt: null })))
    await after(MIN)
    expect(m.runs).toBe(1)
    await after(15 * MIN)
    expect(m.runs).toBe(2)
  })

  it('the copy of another account counts as none: with work, one run at once', async () => {
    const m = machine({ takenAt: START - MIN, accountUuid: 'u2' })
    limitsTabUp(tab(m, session({ workedAt: START - 5 * MIN })))
    await after(0)
    expect(m.runs).toBe(1)
  })

  it('a copy whose time is ahead of the answer counts as taken at the answer: asked for again 15 minutes after it', async () => {
    const m = machine({ takenAt: START + 60 * MIN })
    const s = session({ workedAt: null })
    const t = tab(m, s)
    const ask = t.ask
    const asked: number[] = []
    t.ask = async () => { asked.push((Date.now() - START) / MIN); return ask() }
    const asker = limitsTabUp(t)
    await after(MIN)
    s.facts = { ...s.facts, workedAt: Date.now() }
    asker.look()
    await after(14 * MIN - 1)
    expect(asked).toEqual([0])
    await after(1)
    expect(asked).toEqual([0, 15])
  })

  it('between runs: not within 15 minutes of the last one, even for a reset', async () => {
    const m = machine({ takenAt: START - 20 * MIN })
    limitsTabUp(tab(m))
    await after(0)
    expect(m.runs).toBe(1)
    m.resetAt = Date.now() + 2 * MIN
    const asker = limitsTabUp(tab(m, session({ workedAt: null })))
    await after(MIN)
    // New windows ask for the copy again (signals.ts), which then holds the reset.
    asker.due()
    await after(14 * MIN - 1)
    expect(m.runs).toBe(1)
    await after(1)
    expect(m.runs).toBe(2)
  })

  it('failures: 15, 30, then 60 minutes after a run that did not renew the copy; a renewal starts again', async () => {
    const m = machine({ onRun: 'leaves' })
    const s = session()
    const asker = limitsTabUp(tab(m, s))
    await after(0)
    expect(m.runs).toBe(1)
    await after(15 * MIN - 1)
    expect(m.runs).toBe(1)
    await after(1)
    expect(m.runs).toBe(2)
    await after(30 * MIN - 1)
    expect(m.runs).toBe(2)
    await after(1)
    expect(m.runs).toBe(3)
    await after(60 * MIN - 1)
    expect(m.runs).toBe(3)
    await after(1)
    expect(m.runs).toBe(4)
    m.onRun = 'renews'
    await after(60 * MIN)
    expect(m.runs).toBe(5)
    s.facts = { ...s.facts, workedAt: Date.now() + MIN }
    m.onRun = 'leaves'
    asker.look()
    await after(15 * MIN)
    expect(m.runs).toBe(6)
    await after(15 * MIN)
    expect(m.runs).toBe(7)
  })

  it('a session\'s first 30 seconds: none', async () => {
    const m = machine()
    limitsTabUp(tab(m, session({ since: START, workedAt: START })))
    await after(29_999)
    expect(m.runs).toBe(0)
    await after(1)
    expect(m.runs).toBe(1)
  })
})

describe('a session that has just started beside one that has run a while', () => {
  it('holds the run of its machine and sign-in for its first 30 seconds', async () => {
    const m = machine({ takenAt: START - 14 * MIN })
    limitsTabUp(tab(m, session({ since: START + 50_000, workedAt: START })))
    limitsTabUp(tab(m, session({ workedAt: START })))
    await after(MIN)
    expect(m.runs).toBe(0)
    await after(20_000)
    expect(m.runs).toBe(1)
  })
})

// Node turns a wait over 2^31 ms into 1 ms, so a long wait would look again without end; and a single long wait that is armed across
// a sleep of this computer comes late.
describe('the one timer never waits long at a time', () => {
  it.each([
    ['a reset 30 days off', { resetAt: START + 30 * DAY }, 30 * DAY],
    ['a reset years off', { resetAt: START + 4 * 365 * DAY }, null],
    ['a reset in two hours on a machine whose clock is 40 days behind', { resetAt: START + 2 * 60 * MIN, skew: -40 * DAY }, 2 * 60 * MIN],
  ] as const)('%s: no wait over a minute, one look a minute, and the run when its time comes', async (_name, far, runAfter) => {
    const m = machine({ takenAt: START - MIN, ...far })
    const t = tab(m, session({ workedAt: null }))
    const facts = t.reading!.facts
    let reads = 0
    t.reading!.facts = () => { reads++; return facts() }
    const armed = vi.spyOn(globalThis, 'setTimeout')
    limitsTabUp(t)
    await after(2_000)
    expect(Math.max(...armed.mock.calls.map((c) => Number(c[1])))).toBeLessThanOrEqual(MIN)
    expect(reads).toBeLessThan(20)
    reads = 0
    await after(60 * MIN)
    // One look a minute, each of which reads the session's facts a few times.
    expect(reads).toBeLessThan(5 * 60)
    armed.mockRestore()
    if (runAfter === null) { expect(m.runs).toBe(0); return }
    await after(runAfter)
    expect(m.runs).toBe(1)
  })
})

describe('when none is run', () => {
  it('no status of the session yet, a version too old, a machine signed out, a session not started', async () => {
    const noStatus = machine()
    limitsTabUp(tab(noStatus, session({ version: undefined }), 'd1|a', 'd1'))
    const old = machine()
    limitsTabUp(tab(old, session({ version: '2.1.200' }), 'd2|b', 'd2'))
    const gone = machine({ signedOut: true })
    limitsTabUp(tab(gone, session(), 'd4|d', 'd4'))
    const notStarted = machine()
    limitsTabUp(tab(notStarted, session({ since: null }), 'd5|e', 'd5'))
    await after(3 * 60 * MIN)
    expect([noStatus.runs, old.runs, gone.runs, notStarted.runs]).toEqual([0, 0, 0, 0])
  })

  it('the status arriving later starts it (the tab tells the asker to look)', async () => {
    const m = machine()
    const s = session({ version: undefined })
    const asker = limitsTabUp(tab(m, s))
    await after(MIN)
    expect(m.runs).toBe(0)
    s.facts = { ...s.facts, version: '2.1.278' }
    asker.look()
    await after(0)
    expect(m.runs).toBe(1)
  })

  it('this computer\'s usage reads paused by a rate limit: none, until the pause ends', async () => {
    const m = machine()
    const s = session()
    s.paused = true
    limitsTabUp(tab(m, s))
    await after(10 * MIN)
    expect(m.runs).toBe(0)
    s.paused = false
    await after(MIN)
    expect(m.runs).toBe(1)
  })

  it('the copy renewed meanwhile by the session itself: asked again first, and none is run', async () => {
    const m = machine({ takenAt: START - 14 * MIN })
    limitsTabUp(tab(m, session({ workedAt: START })))
    await after(0)
    m.takenAt = START + 30_000
    await after(2 * MIN)
    expect(m.runs).toBe(0)
  })

  it('a session that goes on working after it renewed the copy itself: none is run before that copy is 15 minutes old', async () => {
    const m = machine({ takenAt: START - 14 * MIN })
    const s = session({ workedAt: START })
    limitsTabUp(tab(m, s))
    await after(0)
    m.takenAt = START + 30_000
    s.facts = { ...s.facts, workedAt: START + 45_000 }
    await after(10 * MIN)
    expect(m.runs).toBe(0)
    await after(6 * MIN)
    expect(m.runs).toBe(1)
  })

  it('a tab with no reading, or whose asker is gone, runs none, and none is left armed', async () => {
    const m = machine({ takenAt: START - 10 * MIN })
    const plain: LimitsTab = { key: 'd1|.claude.json', ask: async () => report(m), take: () => {} }
    limitsTabUp(plain)
    const asker = limitsTabUp(tab(m))
    await after(0)
    expect(vi.getTimerCount()).toBe(1)
    asker.gone()
    expect(vi.getTimerCount()).toBe(0)
    await after(2 * 60 * MIN)
    expect(m.runs).toBe(0)
  })
})

describe('one at a time', () => {
  it('two tabs of one machine and account: one run', async () => {
    const m = machine()
    limitsTabUp(tab(m))
    limitsTabUp(tab(m))
    await after(0)
    expect(m.runs).toBe(1)
  })

  it('three machines: two at once, the third when one ends', async () => {
    const three = [0, 1, 2].map(() => machine({ onRun: 'hold' }))
    three.forEach((m, i) => limitsTabUp(tab(m, session(), `d${i}|.claude.json`, `d${i}`)))
    await after(0)
    expect(three.map((m) => m.runs)).toEqual([1, 1, 0])
    three[0].held.shift()!()
    await after(0)
    expect(three.map((m) => m.runs)).toEqual([1, 1, 1])
  })

  it('busy is not a failure: looked at again 15 minutes later', async () => {
    const m = machine({ onRun: 'busy' })
    limitsTabUp(tab(m))
    await after(0)
    await after(15 * MIN)
    expect(m.runs).toBe(2)
    await after(15 * MIN)
    expect(m.runs).toBe(3)
  })

  it('a holder that declared none (not-found) is not asked again; another tab of the key still is', async () => {
    const m = machine({ onRun: 'not-found' })
    limitsTabUp(tab(m))
    await after(0)
    await after(3 * 60 * MIN)
    expect(m.runs).toBe(1)
    const other = machine()
    const t = tab(other)
    limitsTabUp(t)
    await after(MIN)
    expect(other.runs).toBe(1)
  })

  it('a not-found leaves no wait behind: another tab of the key runs at once', async () => {
    const none = machine({ onRun: 'not-found' })
    limitsTabUp(tab(none))
    await after(0)
    const other = machine()
    limitsTabUp(tab(other))
    await after(0)
    expect(other.runs).toBe(1)
  })
})

/** A tab whose link dropped and has not come back: still registered, its connection closed, so its asks and runs are refused. */
function drop(t: LimitsTab): void {
  const refused = async (): Promise<never> => { throw Object.assign(new Error('the connection is closed'), { code: 'io' }) }
  t.ask = refused
  t.reading!.run = refused
  t.reading!.open = () => false
}

describe('a tab whose connection is closed', () => {
  it('runs none: another tab of its machine and sign-in takes its turn', async () => {
    const m = machine({ takenAt: START - MIN })
    const first = tab(m, session({ workedAt: START }))
    limitsTabUp(first)
    await after(0)
    drop(first)
    limitsTabUp(tab(m, session({ workedAt: START + 5 * MIN })))
    await after(60 * MIN)
    expect(m.runs).toBe(1)
  })

  it('its connection back: nothing runs twice', async () => {
    const m = machine({ takenAt: START - MIN, onRun: 'hold' })
    const first = tab(m, session({ workedAt: START }))
    const was = limitsTabUp(first)
    await after(0)
    drop(first)
    limitsTabUp(tab(m, session({ workedAt: START + 5 * MIN })))
    await after(14 * MIN)
    expect(m.runs).toBe(1)
    // As signals.ts hands a new connection over: the old asker gone, a tab of the new connection up. The run is still under way.
    was.gone()
    limitsTabUp(tab(m, session({ workedAt: START })))
    await after(2 * MIN)
    expect(m.runs).toBe(1)
    m.held.shift()!()
    await after(3 * 60 * MIN)
    expect(m.runs).toBe(1)
  })
})

describe('the asker of a connection', () => {
  const reading = { minimumVersion: MINIMUM, facts: () => session().facts }
  const limits = { limits: true, readLimits: async () => ({ reply: {}, size: 2 }) }

  it('carries the reading only for a holder that offers `reading`, on its own connection', async () => {
    let ran = 0
    const offering = { ...limits, reading: true, readingRun: async () => { ran++; return { code: 0 } } }
    const t = limitsTabOf({ conn: offering, did: 'd1', file: '.claude.json', take: () => {}, reading })!
    expect(t.reading?.machine).toBe('d1')
    await t.reading!.run()
    expect(ran).toBe(1)
    expect(limitsTabOf({ conn: { ...limits, reading: false, readingRun: offering.readingRun }, did: 'd1', file: '.claude.json', take: () => {}, reading })!.reading).toBeUndefined()
    expect(limitsTabOf({ conn: offering, did: 'd1', file: '.claude.json', take: () => {} })!.reading).toBeUndefined()
  })

  it('the reading says whether its connection is open, as the connection says it', () => {
    let closed = false
    const conn = { ...limits, reading: true, readingRun: async () => ({ code: 0 }), get isClosed() { return closed } }
    const t = limitsTabOf({ conn, did: 'd1', file: '.claude.json', take: () => {}, reading })!
    expect(t.reading!.open()).toBe(true)
    closed = true
    expect(t.reading!.open()).toBe(false)
  })
})
