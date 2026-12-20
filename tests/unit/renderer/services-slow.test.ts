// 2.1.3-beta.40 (lane STAT40, PR 1): Services says Slow, in place of the beta
// "Froze N s" toast, and on every build. ONE word, two reasons, one pure function:
//   - slow NOW: a freeze of 20 s alone, or three of 5 s or more within 10 min of each
//     other (today's list; every build). It holds for 10 min after the last freeze
//     that made it so; the part sets one timeout for that time and no other.
//   - a raised cause of the week (FRZ40, betas only), said until its row of This week has been drawn (#827).
// Slow now wins when both hold. Among the part's own states Slow ranks below
// Down, Degraded and Fallback and above Starting and Restarting.
import { describe, it, expect } from 'vitest'
import type { DiagnosticsSnapshot, FreezeEntry, ServiceHealth } from '../../../src/shared/service-health'
import { createInitialHealth } from '../../../src/shared/service-health'
import { slowOf, slowReason, SLOW_ALONE_MS, SLOW_BURST_MS, SLOW_BURST_COUNT, SLOW_WINDOW_MS } from '../../../src/renderer/lib/services-slow'
import { worstService } from '../../../src/renderer/lib/services-reading'

const T0 = Date.UTC(2026, 11, 17, 9, 0, 0)
const MIN = 60_000

/** A freeze that ENDED at `end` and held the app `ms`. */
function frz(end: number, ms: number, kind: FreezeEntry['kind'] = 'main'): FreezeEntry {
  return { at: end - ms, ms, kind, what: 'readFileSync of state.json', short: 'readFileSync', report: 'report' }
}

describe('the numbers', () => {
  it('are the ones the part is drawn with', () => {
    expect(SLOW_ALONE_MS).toBe(20_000)
    expect(SLOW_BURST_MS).toBe(5_000)
    expect(SLOW_BURST_COUNT).toBe(3)
    expect(SLOW_WINDOW_MS).toBe(600_000)
  })
})

describe('slowOf: slow now, from today\'s freezes', () => {
  it('nothing listed, nothing read, nothing slow', () => {
    expect(slowOf([], T0)).toBeNull()
    expect(slowOf(undefined, T0)).toBeNull()
    expect(slowOf(null as never, T0)).toBeNull()
    expect(slowOf('x' as never, T0)).toBeNull()
  })

  it('one freeze of 20 000 ms alone is slow', () => {
    const f = [frz(T0, 20_000)]
    expect(slowOf(f, T0 + 1)).toEqual({ until: T0 + 10 * MIN })
  })

  it('one of 19 999 ms alone is not', () => {
    expect(slowOf([frz(T0, 19_999)], T0 + 1)).toBeNull()
  })

  it('a window freeze counts as a main one', () => {
    expect(slowOf([frz(T0, 21_000, 'window')], T0 + 1)).toEqual({ until: T0 + 10 * MIN })
  })

  it('three of 5 000 ms within 600 000 ms are slow', () => {
    const f = [frz(T0, 5_000), frz(T0 + 300_000, 5_000), frz(T0 + 600_000, 5_000)]
    expect(slowOf(f, T0 + 600_001)).toEqual({ until: T0 + 600_000 + 10 * MIN })
  })

  it('three spread over 600 001 ms are not', () => {
    const f = [frz(T0, 5_000), frz(T0 + 300_000, 5_000), frz(T0 + 600_001, 5_000)]
    expect(slowOf(f, T0 + 600_002)).toBeNull()
  })

  it('two are not, however long', () => {
    expect(slowOf([frz(T0, 19_000), frz(T0 + MIN, 19_000)], T0 + 2 * MIN)).toBeNull()
  })

  it('three with one of 4 999 ms are not: that one is not counted', () => {
    const f = [frz(T0, 5_000), frz(T0 + MIN, 4_999), frz(T0 + 2 * MIN, 5_000)]
    expect(slowOf(f, T0 + 3 * MIN)).toBeNull()
  })

  it('three of exactly 5 000 ms are counted: the bound is "5 000 or more"', () => {
    const f = [frz(T0, 5_000), frz(T0 + MIN, 5_000), frz(T0 + 2 * MIN, 5_000)]
    expect(slowOf(f, T0 + 3 * MIN)).not.toBeNull()
  })

  it('until is the last freeze that made it slow, plus 10 min', () => {
    // A 20 s freeze, then a short one after it: only the 20 s one makes it slow.
    const f = [frz(T0, 20_000), frz(T0 + 5 * MIN, 2_500)]
    expect(slowOf(f, T0 + 6 * MIN)).toEqual({ until: T0 + 10 * MIN })
    // A later 25 s freeze moves it on.
    expect(slowOf([...f, frz(T0 + 7 * MIN, 25_000)], T0 + 8 * MIN)).toEqual({ until: T0 + 17 * MIN })
  })

  it('a fourth freeze that is the third of a later three moves until on', () => {
    const f = [frz(T0, 5_000), frz(T0 + 100_000, 5_000), frz(T0 + 200_000, 5_000), frz(T0 + 300_000, 5_000)]
    expect(slowOf(f, T0 + 400_000)).toEqual({ until: T0 + 300_000 + 10 * MIN })
  })

  it('a fourth that is far from the two before it does not', () => {
    const f = [frz(T0, 5_000), frz(T0 + 100_000, 5_000), frz(T0 + 200_000, 5_000), frz(T0 + 100_000 + 600_001, 5_000)]
    expect(slowOf(f, T0 + 700_002)).toEqual({ until: T0 + 200_000 + 10 * MIN })
  })

  it('it holds to the last millisecond before until, and not at it', () => {
    const f = [frz(T0, 20_000)]
    expect(slowOf(f, T0 + 10 * MIN - 1)).toEqual({ until: T0 + 10 * MIN })
    expect(slowOf(f, T0 + 10 * MIN)).toBeNull()
    expect(slowOf(f, T0 + 3 * 60 * MIN)).toBeNull()
  })

  it('reads the list in the order of the freezes, not the order sent', () => {
    const f = [frz(T0 + 600_000, 5_000), frz(T0, 5_000), frz(T0 + 300_000, 5_000)]
    expect(slowOf(f, T0 + 600_001)).toEqual({ until: T0 + 600_000 + 10 * MIN })
  })

  it('skips an entry that is not a freeze, and says nothing for a list of them', () => {
    const bad = [{ at: 'x', ms: 30_000 }, { at: T0, ms: Number.NaN }, null, { at: T0, ms: -1 }] as never as FreezeEntry[]
    expect(slowOf(bad, T0 + 1)).toBeNull()
    expect(slowOf([...bad, frz(T0, 20_000)], T0 + 1)).toEqual({ until: T0 + 10 * MIN })
  })
})

function snap(over: Partial<DiagnosticsSnapshot> = {}): DiagnosticsSnapshot {
  return { capturedAt: T0, services: [{ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state: 'listening' }], log: [], ...over }
}

describe('slowReason: one word, two reasons', () => {
  it('slow now: said with its until, on a build with no week at all', () => {
    expect(slowReason(snap({ freezes: [frz(T0, 20_000)] }), new Set(), T0 + 1)).toEqual({ why: 'now', until: T0 + 10 * MIN })
  })

  it('a raised cause not shown yet', () => {
    expect(slowReason(snap({ raise: ['a'] }), new Set(), T0)).toEqual({ why: 'raise' })
    expect(slowReason(snap({ raise: ['a'] }), new Set(['a']), T0)).toBeNull()
  })

  it('slow now wins over a raised cause, and the part keeps its until', () => {
    expect(slowReason(snap({ freezes: [frz(T0, 20_000)], raise: ['a'] }), new Set(), T0 + 1)).toEqual({ why: 'now', until: T0 + 10 * MIN })
  })

  it('past until, a raised cause not shown is still the reason; a shown one is none', () => {
    const s = snap({ freezes: [frz(T0, 20_000)], raise: ['a'] })
    expect(slowReason(s, new Set(), T0 + 10 * MIN)).toEqual({ why: 'raise' })
    expect(slowReason(s, new Set(['a']), T0 + 10 * MIN)).toBeNull()
  })

  it('no snapshot: none', () => {
    expect(slowReason(null, new Set(), T0)).toBeNull()
  })

  it('before the settings are loaded a raised cause is not said, and slow now is', () => {
    expect(slowReason(snap({ raise: ['a'] }), null, T0)).toBeNull()
    expect(slowReason(snap({ freezes: [frz(T0, 20_000)], raise: ['a'] }), null, T0 + 1)).toEqual({ why: 'now', until: T0 + 10 * MIN })
  })
})

const row = (state: ServiceHealth['state'], host?: ServiceHealth['host']): ServiceHealth => ({ ...createInitialHealth('hooks', 'Hooks gateway', 'utility-process'), state, ...(host ? { host } : {}) })

describe('worstService: where Slow ranks', () => {
  it('Slow alone: amber, the word, the hover in the same word', () => {
    expect(worstService([row('listening')], true)).toEqual({ tone: 'amber', word: 'Slow', tip: 'Services: slow' })
  })

  it('not slow: as it was', () => {
    expect(worstService([row('listening')], false)).toEqual({ tone: 'green', word: null, tip: 'Services: all running' })
    expect(worstService([row('listening')])).toEqual({ tone: 'green', word: null, tip: 'Services: all running' })
  })

  it('below Down, Degraded and Fallback: each decides it', () => {
    expect(worstService([row('crashed')], true).word).toBe('Down')
    expect(worstService([row('degraded')], true).word).toBe('Degraded')
    expect(worstService([row('degraded', 'in-process-fallback')], true).word).toBe('Fallback')
  })

  it('above Starting and Restarting: Slow is said', () => {
    expect(worstService([row('starting')], true).word).toBe('Slow')
    expect(worstService([row('restarting')], true).word).toBe('Slow')
    expect(worstService([row('starting')], false).word).toBe('Starting')
  })

  it('above off: every row stopped is Slow, not grey', () => {
    expect(worstService([row('stopped')], true).word).toBe('Slow')
    expect(worstService([row('stopped')], false)).toEqual({ tone: 'grey', word: null, tip: 'Services: off' })
  })

  it('before the services are read it says nothing, slow or not', () => {
    expect(worstService([], true)).toEqual({ tone: 'grey', word: null, tip: 'Services: unknown' })
  })
})
