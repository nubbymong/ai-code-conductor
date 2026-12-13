/**
 * 2.1.3-beta.36 (lane SNAPD12): D12 of the Snap e2e (tests/e2e/snap-windows.spec.ts)
 * slows the app's page with CDP and checks, before it presses anything, that
 * the page really slowed. Run 48932433404 (windows-2025) failed there on that
 * check alone: asked for rate 20, a fixed loop took 810 ms against 89 ms at
 * rate 1, 9.1 times slower, and the old check wanted at least half the rate
 * (10 times). The runs before and after passed, and the spec had not changed.
 * The e2e runs only in CI, so this runs the decision the spec now makes with
 * the readings of the two runs that are on record, as the spec does
 * (tests/e2e/helpers/cpu-slowing.ts imports no Playwright):
 *
 *  - this run's readings (89 ms at rate 1; 409 at rate 4, 810 at rate 20): the
 *    old check refused them; the rate 4 is accepted at once and the rate 20 is
 *    raised, never accepted, and the search goes on to a rate that reaches it;
 *  - the 2026-11 readings (4.4 times at rate 4, 25 at rate 20): both accepted
 *    at the first rate, so a run that was fine stays fine;
 *  - the edges: exactly 0.8 of the target; the ceiling (3 times the target) is
 *    tried, never passed, and a part it cannot reach is named with every rate
 *    tried and factor read; a reading that is not a number never reaches;
 *  - the spec's source: it asks the helper, no longer holds its own half-rate
 *    check, and runs a part's presses at the rate the search found.
 *
 * Lane SNAPD12B (the same beta): run 48962568028 (windows-2025, 08bc61b3e) read
 * 4.46 times at rate 4 and 27.02 at rate 20, and the fifth press at the 20 got
 * no overlay page within the fixed 10 s (the four before it took 0.69 to 1.15 s),
 * the parents passing. So:
 *
 *  - a wait a slowed page must meet is the base wait times the slowing that part
 *    reached over 10 (never under 1, at most 6): scaledWaitMs, with the factors
 *    on record (4.41, 4.46, 26.73, 27.02) and the cap;
 *  - the search does not keep an overshoot: an accepted rate whose factor is above
 *    2 times the target is stepped back once (divided by 1.5) and the lower rate
 *    is kept only if it still reaches 0.8 of the target.
 *
 * Its review round: that run's red said only "Expected 1, Received 0", and three
 * causes give it (an overlay late, a press main gave to the previous Snap, a press
 * main never saw). So a red overlay wait now says which, from main's own lines
 * since the press and a look after the wait (overlayWaitOutcome, overlayWaitLine),
 * with main's lines in the shapes src/main/snap/engine.ts, overlay.ts and
 * screenshot-capture.ts write them; and the spec's source: pressNew's two waits
 * are wrapped, their bounds unchanged, the evidence goes to the readings under
 * the press's label and into D12's log line.
 *
 * Lane SNAPD12C (the independent check of that merge, two test-only NITs):
 *
 *  - the look after a red overlay wait is cut to the time the test has left
 *    (redWaitLookOnMs): after a red in the pictures stage of a 30 s press test the
 *    look (5 s), the read of a check still running (2 s) and the two evidence reads
 *    (2 s each) could pass the test's own timeout, and Playwright would report only
 *    "Test timeout of 30000ms exceeded", the evidence and the wait's own error lost;
 *  - a step back lands only where no rate was read in [the step back, the rate that
 *    overshot): the ceiling cut makes 60 over 1.5 (40) fall under the 45 that read
 *    short (target 4: 8 under the 9).
 *
 * Touches no file but the spec it reads: every reading here is made in memory.
 */
import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import {
  RED_WAIT_LOOK_ON_MS, RED_WAIT_MARGIN_MS, RED_WAIT_READS, RED_WAIT_READ_MS, RED_WAIT_RESERVE_MS, SLOWING_CEILING, SLOWING_OVERSHOOT, SLOWING_RAISE,
  SLOWING_REACH, SLOWING_STEP_BACK, WAIT_SCALE_CAP, WAIT_SCALE_FROM,
  isFallbackLine, medianMs, nextSlowing, overlayWaitLine, overlayWaitOutcome, redWaitLookOnMs, scaledWaitMs, slowingCeiling, slowingFactor, slowingNeeded,
  slowingOvershoot, slowingStepBack, unreachedLine,
  type RedOverlayWait, type SlowingDecision, type SlowingTry,
} from '../e2e/helpers/cpu-slowing'

/** Run 48932433404's D12 line: the loop's time at rate 1 and at each rate asked. */
const RUN_48932433404 = { atOneMs: 89, atRateMs: { 4: 409, 20: 810 } }
/** The 2026-11 readings (run 45349991502): the slowing read at rates 4 and 20. */
const RUN_45349991502 = { 4: 4.4, 20: 25 }
/** Run 48962568028's D12 line (the run whose fifth press at the 20 got no overlay page in 10 s): the slowing read at rates 4 and 20. */
const RUN_48962568028 = { 4: 4.46, 20: 27.02 }
/** The slowing read in the runs of the parent tips, which passed: at rates 4 and 20. */
const PARENT_RUNS = { 4: 4.41, 20: 26.73 }
/** The wait the spec's overlay waits start from (OVERLAY_MS). */
const BASE_MS = 10_000

/** The check D12 held before this lane (at least half the rate), as the spec had it. */
const oldCheckRefuses = (s: { rate: number; atOneMs: number; atRateMs: number }) => s.atRateMs * 2 < s.atOneMs * s.rate

/**
 * Runs the search as the spec does: `read` stands in for the page (the slowing
 * its loop shows at a rate). Returns the rates it asked for, in order, and how
 * it ended.
 */
function search(target: number, read: (rate: number) => number): { rates: number[]; end: SlowingDecision } {
  const tried: SlowingTry[] = []
  const rates: number[] = []
  let step = nextSlowing(target, tried)
  while (step.kind === 'try') {
    rates.push(step.rate)
    tried.push({ rate: step.rate, factor: read(step.rate) })
    step = nextSlowing(target, tried)
    if (rates.length > 50) throw new Error('the search does not end')
  }
  return { rates, end: step }
}

describe('the numbers', () => {
  it('reach 0.8 of the target, raise 1.5 times a step, and stop at 3 times the target', () => {
    expect(SLOWING_REACH).toBe(0.8)
    expect(SLOWING_RAISE).toBe(1.5)
    expect(SLOWING_CEILING).toBe(3)
    expect(slowingNeeded(4)).toBeCloseTo(3.2)
    expect(slowingNeeded(20)).toBeCloseTo(16)
    expect(slowingCeiling(4)).toBe(12)
    expect(slowingCeiling(20)).toBe(60)
  })
  it('call a factor above 2 times the target an overshoot, step it back by 1.5, and scale a wait from 10 times, to at most 6 times', () => {
    expect(SLOWING_OVERSHOOT).toBe(2)
    expect(SLOWING_STEP_BACK).toBe(1.5)
    expect(slowingOvershoot(4)).toBe(8)
    expect(slowingOvershoot(20)).toBe(40)
    expect(slowingStepBack(20)).toBe(13)
    expect(slowingStepBack(30)).toBe(20)
    expect(slowingStepBack(4)).toBe(3)
    expect(slowingStepBack(1)).toBe(1)
    expect(WAIT_SCALE_FROM).toBe(10)
    expect(WAIT_SCALE_CAP).toBe(6)
  })
})

describe('scaledWaitMs: a wait the slowed page must meet', () => {
  it('keeps the base wait for a page that is not slowed, or slowed no more than 10 times', () => {
    expect(scaledWaitMs(BASE_MS, 1)).toBe(BASE_MS)
    expect(scaledWaitMs(BASE_MS, 0.5)).toBe(BASE_MS)
    expect(scaledWaitMs(BASE_MS, 4.41)).toBe(BASE_MS)
    expect(scaledWaitMs(BASE_MS, RUN_48962568028[4])).toBe(BASE_MS)
    expect(scaledWaitMs(BASE_MS, 10)).toBe(BASE_MS)
  })

  it('grows with the factor that part reached: 26.73 and 27.02 times give 26.73 s and 27.02 s', () => {
    expect(scaledWaitMs(BASE_MS, PARENT_RUNS[20])).toBe(26_730)
    expect(scaledWaitMs(BASE_MS, RUN_48962568028[20])).toBe(27_020)
    expect(scaledWaitMs(BASE_MS, 25)).toBe(25_000)
  })

  it('is over the 10 s that run 48962568028\'s fifth press at the 20 ran out, by the factor it read', () => {
    expect(scaledWaitMs(BASE_MS, RUN_48962568028[20])).toBeGreaterThan(2.7 * BASE_MS)
  })

  it('stops at 6 times the base wait, from 60 times on', () => {
    expect(scaledWaitMs(BASE_MS, 59.99)).toBe(59_990)
    expect(scaledWaitMs(BASE_MS, 60)).toBe(60_000)
    expect(scaledWaitMs(BASE_MS, 61)).toBe(60_000)
    expect(scaledWaitMs(BASE_MS, 1000)).toBe(60_000)
    expect(scaledWaitMs(BASE_MS, slowingCeiling(20))).toBe(WAIT_SCALE_CAP * BASE_MS)
  })

  it('scales whatever base it is given', () => {
    expect(scaledWaitMs(5_000, RUN_48962568028[20])).toBe(13_510)
    expect(scaledWaitMs(5_000, 1000)).toBe(30_000)
    expect(scaledWaitMs(5_000, 4.41)).toBe(5_000)
  })

  it('keeps the base wait when the factor is not a number (that part fails the run by name)', () => {
    expect(scaledWaitMs(BASE_MS, Number.NaN)).toBe(BASE_MS)
    expect(scaledWaitMs(BASE_MS, Number.POSITIVE_INFINITY)).toBe(BASE_MS)
  })

  it('is never under the base wait nor over 6 times it, and never falls as the factor rises', () => {
    let last = 0
    for (let factor = 0; factor <= 200; factor += 0.25) {
      const ms = scaledWaitMs(BASE_MS, factor)
      expect(ms).toBeGreaterThanOrEqual(BASE_MS)
      expect(ms).toBeLessThanOrEqual(WAIT_SCALE_CAP * BASE_MS)
      expect(ms).toBeGreaterThanOrEqual(last)
      last = ms
    }
  })

  it('is a whole number of ms', () => {
    for (const factor of [4.41, 4.46, 11.111, 26.73, 27.02, 33.333]) {
      expect(Number.isInteger(scaledWaitMs(BASE_MS, factor))).toBe(true)
    }
  })
})

describe('medianMs', () => {
  it('is the middle of three, whatever their order', () => {
    expect(medianMs([89, 90, 88])).toBe(89)
    expect(medianMs([400, 89, 91])).toBe(91)
    expect(medianMs([5, 5, 7000])).toBe(5)
  })
  it('is not moved by one slow outlier, as a mean is', () => {
    expect(medianMs([89, 90, 4000])).toBe(90)
  })
  it('is the mean of the middle two for an even count, and the one for a single reading', () => {
    expect(medianMs([100, 300])).toBe(200)
    expect(medianMs([1, 2, 3, 10])).toBe(2.5)
    expect(medianMs([42])).toBe(42)
  })
  it('does not reorder the readings it is given', () => {
    const values = [3, 1, 2]
    medianMs(values)
    expect(values).toEqual([3, 1, 2])
  })
  it('refuses no readings', () => {
    expect(() => medianMs([])).toThrow(/no readings/)
  })
})

describe('slowingFactor', () => {
  it('is the loop\'s time at the rate over its time at rate 1', () => {
    expect(slowingFactor(89, 810)).toBeCloseTo(9.101, 3)
    expect(slowingFactor(89, 409)).toBeCloseTo(4.596, 3)
    expect(slowingFactor(100, 100)).toBe(1)
  })
  it('is not a number when the time at rate 1 is not a positive number', () => {
    expect(slowingFactor(0, 810)).toBeNaN()
    expect(slowingFactor(-5, 810)).toBeNaN()
    expect(slowingFactor(Number.NaN, 810)).toBeNaN()
    expect(slowingFactor(Number.POSITIVE_INFINITY, 810)).toBeNaN()
    expect(slowingFactor(89, Number.NaN)).toBeNaN()
  })
})

describe('run 48932433404 (89 ms at rate 1; 409 ms at 4, 810 ms at 20), the readings that failed D12', () => {
  const atOne = RUN_48932433404.atOneMs

  it('the old check refused the rate 20 (810 ms is under the 890 it wanted) and passed the rate 4', () => {
    expect(oldCheckRefuses({ rate: 20, atOneMs: atOne, atRateMs: RUN_48932433404.atRateMs[20] })).toBe(true)
    expect(oldCheckRefuses({ rate: 4, atOneMs: atOne, atRateMs: RUN_48932433404.atRateMs[4] })).toBe(false)
  })

  it('the rate 4 is accepted as asked: 4.6 times is over the 3.2 it needs', () => {
    const f = slowingFactor(atOne, RUN_48932433404.atRateMs[4])
    expect(nextSlowing(4, [])).toEqual({ kind: 'try', rate: 4 })
    expect(nextSlowing(4, [{ rate: 4, factor: f }])).toEqual({ kind: 'reached', rate: 4, factor: f })
  })

  it('the rate 20 is not accepted (9.1 times is under the 16 it needs): the next rate is 30', () => {
    const f = slowingFactor(atOne, RUN_48932433404.atRateMs[20])
    expect(f).toBeLessThan(slowingNeeded(20))
    expect(nextSlowing(20, [])).toEqual({ kind: 'try', rate: 20 })
    expect(nextSlowing(20, [{ rate: 20, factor: f }])).toEqual({ kind: 'try', rate: 30 })
  })

  it('a page that slowed in step with the rate (0.455 of it, as at 20) is brought to 16 times at rate 45', () => {
    const { rates, end } = search(20, (rate) => rate * (810 / 89 / 20))
    expect(rates).toEqual([20, 30, 45])
    expect(end.kind).toBe('reached')
    expect(end).toMatchObject({ kind: 'reached', rate: 45 })
    expect((end as { factor: number }).factor).toBeGreaterThanOrEqual(slowingNeeded(20))
  })
})

describe('the 2026-11 readings (4.4 times at rate 4, 25 at rate 20): accepted at the first rate', () => {
  it.each([[4, RUN_45349991502[4]], [20, RUN_45349991502[20]]])('target %i read %f times', (target, factor) => {
    expect(search(target, () => factor)).toEqual({ rates: [target], end: { kind: 'reached', rate: target, factor } })
  })
})

describe('run 48962568028 (4.46 times at rate 4, 27.02 at rate 20) and the parents\' runs (4.41 and 26.73): accepted at the first rate, not stepped back', () => {
  it.each([
    [4, RUN_48962568028[4]], [20, RUN_48962568028[20]], [4, PARENT_RUNS[4]], [20, PARENT_RUNS[20]],
  ])('target %i read %f times', (target, factor) => {
    expect(factor).toBeLessThanOrEqual(slowingOvershoot(target))
    expect(search(target, () => factor)).toEqual({ rates: [target], end: { kind: 'reached', rate: target, factor } })
  })
})

describe('the overshoot: an accepted rate above 2 times the target is stepped back once', () => {
  it('leaves exactly 2 times the target as it is, and steps back from just over it', () => {
    expect(nextSlowing(20, [{ rate: 20, factor: 40 }])).toEqual({ kind: 'reached', rate: 20, factor: 40 })
    expect(nextSlowing(20, [{ rate: 20, factor: 40.01 }])).toEqual({ kind: 'try', rate: 13 })
    expect(nextSlowing(4, [{ rate: 4, factor: 8 }])).toEqual({ kind: 'reached', rate: 4, factor: 8 })
    expect(nextSlowing(4, [{ rate: 4, factor: 8.01 }])).toEqual({ kind: 'try', rate: 3 })
  })

  it('keeps the lower rate when it still reaches 0.8 of the target', () => {
    // A page that slows 2.25 times the rate: 45 times at 20, 29.25 at 13.
    const { rates, end } = search(20, (rate) => rate * 2.25)
    expect(rates).toEqual([20, 13])
    expect(end).toEqual({ kind: 'reached', rate: 13, factor: 29.25 })
  })

  it('keeps the lower rate at exactly 0.8 of the target', () => {
    const { end } = search(20, (rate) => (rate >= 20 ? 45 : 16))
    expect(end).toEqual({ kind: 'reached', rate: 13, factor: 16 })
  })

  it('keeps the rate that overshot when the lower rate no longer reaches 0.8 of the target', () => {
    const { rates, end } = search(20, (rate) => (rate >= 20 ? 45 : 15.99))
    expect(rates).toEqual([20, 13])
    expect(end).toEqual({ kind: 'reached', rate: 20, factor: 45 })
  })

  it('keeps the rate that overshot when the lower reading is not a number', () => {
    const { end } = search(20, (rate) => (rate >= 20 ? 45 : Number.NaN))
    expect(end).toEqual({ kind: 'reached', rate: 20, factor: 45 })
  })

  it('steps back once, not again, though the lower rate still overshoots', () => {
    const { rates, end } = search(20, () => 100)
    expect(rates).toEqual([20, 13])
    expect(end).toEqual({ kind: 'reached', rate: 13, factor: 100 })
  })

  it('applies to the 4 as to the 20 (9 times at rate 4 steps back to 3)', () => {
    expect(search(4, (rate) => rate * 2.25).rates).toEqual([4, 3])
    expect(search(4, (rate) => rate * 2.25).end).toEqual({ kind: 'reached', rate: 3, factor: 6.75 })
  })

  it('does not read again a rate it has already read short (30 stepped back is 20, read at 9)', () => {
    const { rates, end } = search(20, (rate) => (rate >= 30 ? 45 : 9))
    expect(rates).toEqual([20, 30])
    expect(end).toEqual({ kind: 'reached', rate: 30, factor: 45 })
  })

  // Lane SNAPD12C: a step back lands only where nothing was read between it and the rate that
  // overshot. The ceiling cuts the last raise short (20 -> 30 -> 45 -> 67.5 is cut to 60), so the
  // rate over 1.5 can fall between earlier readings: 60 over 1.5 is 40, below the 45 that read
  // short. A reading at 40 would add a slowed reading and, with noise, could keep a rate under
  // one that read short.
  it('does not step back below a rate that read short: the ceiling cut 20 -> 30 -> 45 -> 60 overshoots, and 60 is kept with no reading at 40', () => {
    const { rates, end } = search(20, (rate) => (rate >= 60 ? 50 : 5))
    expect(rates).toEqual([20, 30, 45, 60])
    expect(end).toEqual({ kind: 'reached', rate: 60, factor: 50 })
  })

  it('does the same for the 4: 4 -> 6 -> 9 -> 12 (the ceiling) overshoots, and 12 is kept with no reading at 8, below the 9 that read short', () => {
    const { rates, end } = search(4, (rate) => (rate >= 12 ? 9 : 1))
    expect(rates).toEqual([4, 6, 9, 12])
    expect(end).toEqual({ kind: 'reached', rate: 12, factor: 9 })
  })

  it('asks the same of the readings alone: the overshoot above the ceiling-cut rate is kept, not stepped back', () => {
    expect(nextSlowing(20, [{ rate: 20, factor: 5 }, { rate: 30, factor: 5 }, { rate: 45, factor: 5 }, { rate: 60, factor: 50 }])).toEqual({ kind: 'reached', rate: 60, factor: 50 })
    expect(nextSlowing(4, [{ rate: 4, factor: 1 }, { rate: 6, factor: 1 }, { rate: 9, factor: 1 }, { rate: 12, factor: 9 }])).toEqual({ kind: 'reached', rate: 12, factor: 9 })
  })

  it('still steps back when no rate read lies in [the step back, the rate that overshot): a rate under it does not block it, one at it or above does', () => {
    // 20 over 1.5 is 13: 10 (read) is under it, so 13 is read.
    expect(nextSlowing(20, [{ rate: 10, factor: 3 }, { rate: 20, factor: 45 }])).toEqual({ kind: 'try', rate: 13 })
    // 13 itself was read: not again.
    expect(nextSlowing(20, [{ rate: 13, factor: 3 }, { rate: 20, factor: 45 }])).toEqual({ kind: 'reached', rate: 20, factor: 45 })
    // 14 was read, above the 13: the step back would land under it.
    expect(nextSlowing(20, [{ rate: 14, factor: 3 }, { rate: 20, factor: 45 }])).toEqual({ kind: 'reached', rate: 20, factor: 45 })
    // 45 over 1.5 is 30, read: kept. 61 over 1.5 is 41, under the 45 that read short: kept; 70 over 1.5 is 47, above it: read.
    expect(nextSlowing(20, [{ rate: 20, factor: 5 }, { rate: 30, factor: 5 }, { rate: 45, factor: 50 }])).toEqual({ kind: 'reached', rate: 45, factor: 50 })
    expect(nextSlowing(20, [{ rate: 45, factor: 5 }, { rate: 61, factor: 50 }])).toEqual({ kind: 'reached', rate: 61, factor: 50 })
    expect(nextSlowing(20, [{ rate: 45, factor: 5 }, { rate: 70, factor: 50 }])).toEqual({ kind: 'try', rate: 47 })
  })

  it('never reads a rate under one that read short: whatever the page, a step back lies above every rate read before the rate that overshot', () => {
    // A number from 0 up to 1 that is fixed by the seed and the rate (a hash of both): noise, as a busy runner gives.
    const noise = (seed: number, rate: number): number => {
      let t = (Math.imul(seed + 1, 7919) + Math.imul(rate, 104729)) >>> 0
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    let stepBacks = 0
    for (const target of [4, 20]) {
      for (let seed = 0; seed < 4000; seed++) {
        // A page whose slowing at each rate is a fixed pseudo-random number from 0 to 3 times the target.
        const { rates } = search(target, (rate) => noise(seed, rate) * 3 * target)
        const back = rates[rates.length - 1]
        const hit = rates[rates.length - 2]
        if (rates.length < 2 || back >= hit) continue
        stepBacks++
        expect(rates.slice(0, -2).every((r) => r < back), `target ${target}, seed ${seed}: ${rates.join(', ')}`).toBe(true)
      }
    }
    expect(stepBacks, 'the readings made a step back often enough to say something').toBeGreaterThan(20)
  })

  it('does not step back from a rate that has no lower rate (rate 1)', () => {
    expect(nextSlowing(0.5, [{ rate: 1, factor: 1.5 }])).toEqual({ kind: 'reached', rate: 1, factor: 1.5 })
  })

  it('never asks for a rate above 3 times the target, ends within 6 readings, and never keeps a rate above the first that reached', () => {
    for (const target of [4, 20]) {
      for (let k = 0.2; k <= 4; k += 0.2) {
        const { rates, end } = search(target, (rate) => rate * k)
        expect(Math.max(...rates)).toBeLessThanOrEqual(slowingCeiling(target))
        expect(rates.length).toBeLessThanOrEqual(6)
        if (end.kind === 'reached') {
          expect(end.factor).toBeGreaterThanOrEqual(slowingNeeded(target))
          const first = rates.find((rate) => rate * k >= slowingNeeded(target))!
          expect(end.rate).toBeLessThanOrEqual(first)
        }
      }
    }
  })

  it('does not change the readings it is given', () => {
    const tried: SlowingTry[] = [{ rate: 20, factor: 45 }]
    const before = JSON.stringify(tried)
    nextSlowing(20, tried)
    expect(JSON.stringify(tried)).toBe(before)
  })
})

describe('the search', () => {
  it('accepts a factor of exactly 0.8 of the target and refuses one just under it', () => {
    expect(nextSlowing(20, [{ rate: 20, factor: 16 }]).kind).toBe('reached')
    expect(nextSlowing(20, [{ rate: 20, factor: 15.99 }]).kind).toBe('try')
    expect(nextSlowing(4, [{ rate: 4, factor: 3.2 }]).kind).toBe('reached')
    expect(nextSlowing(4, [{ rate: 4, factor: 3.19 }]).kind).toBe('try')
  })

  it('accepts a page that slowed more than asked, at the first rate', () => {
    expect(nextSlowing(20, [{ rate: 20, factor: 40 }])).toEqual({ kind: 'reached', rate: 20, factor: 40 })
  })

  it('keeps the rate that reached it, not a later one', () => {
    const tried: SlowingTry[] = [{ rate: 20, factor: 9 }, { rate: 30, factor: 17 }]
    expect(nextSlowing(20, tried)).toEqual({ kind: 'reached', rate: 30, factor: 17 })
  })

  it('raises 1.5 times a step, rounded, and tries the ceiling itself before it gives up', () => {
    // 20 -> 30 -> 45 -> 67.5, cut to the ceiling 60.
    const { rates, end } = search(20, () => 5)
    expect(rates).toEqual([20, 30, 45, 60])
    expect(end.kind).toBe('unreached')
    // 4 -> 6 -> 9 -> 13.5, cut to the ceiling 12.
    expect(search(4, () => 1).rates).toEqual([4, 6, 9, 12])
  })

  it('never asks for a rate above 3 times the target, whatever the target', () => {
    for (const target of [1, 2, 3, 4, 5, 7, 20, 33, 100]) {
      const { rates } = search(target, () => 0.5)
      expect(Math.max(...rates)).toBeLessThanOrEqual(slowingCeiling(target))
      expect(Math.max(...rates)).toBe(slowingCeiling(target))
    }
  })

  it('raises every step by at least one, so it ends even where 1.5 times rounds to the same rate', () => {
    for (const target of [0.5, 1, 1.2, 2]) {
      const { rates } = search(target, () => 0)
      for (let i = 1; i < rates.length; i++) expect(rates[i]).toBeGreaterThan(rates[i - 1])
      expect(rates.length).toBeLessThan(10)
    }
  })

  it('stops at the first rate that reaches it, however high the later ones would go', () => {
    const { rates, end } = search(20, (rate) => (rate >= 30 ? 20 : 9))
    expect(rates).toEqual([20, 30])
    expect(end).toEqual({ kind: 'reached', rate: 30, factor: 20 })
  })

  it('reaches it at the ceiling itself when only that is enough', () => {
    const { rates, end } = search(20, (rate) => (rate >= 60 ? 17 : 5))
    expect(rates).toEqual([20, 30, 45, 60])
    expect(end).toEqual({ kind: 'reached', rate: 60, factor: 17 })
  })

  it('does not take a reading that is not a number as reached, and goes on', () => {
    expect(nextSlowing(20, [{ rate: 20, factor: Number.NaN }])).toEqual({ kind: 'try', rate: 30 })
    expect(nextSlowing(20, [{ rate: 20, factor: Number.POSITIVE_INFINITY }])).toEqual({ kind: 'try', rate: 30 })
  })

  it('gives up with every rate tried and factor read, in order, when even the ceiling falls short', () => {
    const tried: SlowingTry[] = [{ rate: 20, factor: 9.1 }, { rate: 30, factor: 12 }, { rate: 45, factor: 14 }, { rate: 60, factor: 15.9 }]
    expect(nextSlowing(20, tried)).toEqual({ kind: 'unreached', tried })
  })

  it('does not change the readings it is given', () => {
    const tried: SlowingTry[] = [{ rate: 20, factor: 9.1 }]
    const before = JSON.stringify(tried)
    nextSlowing(20, tried)
    expect(JSON.stringify(tried)).toBe(before)
  })
})

describe('unreachedLine', () => {
  it('names the target, what it needed, and every rate tried with the factor read', () => {
    const line = unreachedLine({ target: 20, tried: [{ rate: 20, factor: 9.1 }, { rate: 30, factor: 12.04 }, { rate: 45, factor: 14 }, { rate: 60, factor: 15.9 }] })
    expect(line).toBe('20x: needed 16x, rate 20 gave 9.1x, rate 30 gave 12x, rate 45 gave 14x, rate 60 gave 15.9x')
  })
  it('says so when a reading was not a number, or no rate was tried', () => {
    expect(unreachedLine({ target: 4, tried: [{ rate: 4, factor: Number.NaN }] })).toBe('4x: needed 3.2x, rate 4 gave n/a')
    expect(unreachedLine({ target: 4, tried: [] })).toBe('4x: needed 3.2x, no rate tried')
  })
})

describe('the spec uses it', () => {
  const spec = fs.readFileSync(path.resolve(__dirname, '../e2e/snap-windows.spec.ts'), 'utf8').replace(/\r\n/g, '\n')
  const d12 = spec.slice(spec.indexOf("test('D12 MENU OUT OF THE PICTURE"))

  it('imports the helper', () => {
    expect(spec).toMatch(/from '\.\/helpers\/cpu-slowing'/)
  })
  it('no longer holds the half-rate check', () => {
    expect(spec).not.toMatch(/atRateMs \* 2 </)
    expect(spec).not.toContain('at least half of each rate')
  })
  it('reads each slowed part through the search and fails the unreached ones by name', () => {
    expect(d12).toContain('await readSlowing(target, cpu.set, OVERLAY_MS)')
    expect(d12).toMatch(/slowing\.filter\(\(s\) => !s\.reached\)\.map\(unreachedLine\)/)
  })
  it('presses at the rate the search found, labelled by the target', () => {
    expect(d12).toContain('rate = slowed.rate')
    expect(d12).toContain("`x${target}`")
    expect(d12).toContain('answerWith, rate, copy, cpu.set')
  })
})

describe('the spec scales the waits of a slowed page, and only those', () => {
  const spec = fs.readFileSync(path.resolve(__dirname, '../e2e/snap-windows.spec.ts'), 'utf8').replace(/\r\n/g, '\n')
  const between = (from: string, to: string): string => {
    const a = spec.indexOf(from)
    const b = spec.indexOf(to, a + 1)
    expect(a, from).toBeGreaterThanOrEqual(0)
    expect(b, to).toBeGreaterThan(a)
    return spec.slice(a, b)
  }
  const d12 = spec.slice(spec.indexOf("test('D12 MENU OUT OF THE PICTURE"))
  const pressNew = between('async function pressNew(', '/** An action that answers the overlay.')
  const readSlowing = between('async function readSlowing(', '/** A saved picture\'s box')
  const pressReading = between('async function pressReadingMenu(', '/** E2E_HEADLESS')

  it('imports the rule from the helper', () => {
    expect(spec).toMatch(/import \{[^}]*\bscaledWaitMs\b[^}]*\} from '\.\/helpers\/cpu-slowing'/)
  })

  it('gives the overlay waits of pressNew a wait of the press\'s own, OVERLAY_MS when none is given', () => {
    expect(pressNew).toContain('waitMs?: number')
    expect(pressNew).toContain('const waitMs = opts.waitMs ?? OVERLAY_MS')
    expect(pressNew.match(/timeout: waitMs/g)).toHaveLength(2)
    expect(pressNew).not.toContain('timeout: OVERLAY_MS')
  })

  it('keeps pressNew\'s other waits as they were', () => {
    expect(pressNew).toContain('toBeEnabled({ timeout: CANCEL_MS })')
  })

  it('has the search record the scaled wait of its part, from the factor it reached', () => {
    expect(readSlowing).toContain('baseWaitMs: number')
    expect(readSlowing).toMatch(/waitMs: scaledWaitMs\(baseWaitMs, factor\)/)
  })

  it('keeps the rate and factor the search reached (the step back, when it held), not the last one tried', () => {
    expect(readSlowing).toMatch(/const kept = step\.kind === 'reached' \? step : last/)
    expect(readSlowing).toMatch(/rate: kept\.rate/)
    expect(readSlowing).toMatch(/atRateMs: Math\.round\(atRate\.get\(kept\.rate\) \?\? atOneMs\)/)
  })

  it('hands a part\'s scaled wait to its presses, and the control (not slowed) the base wait', () => {
    expect(d12).toContain('let waitMs = OVERLAY_MS')
    expect(d12).toContain('waitMs = slowed.waitMs')
    expect(d12).toContain('answerWith, rate, copy, cpu.set, waitMs')
    expect(pressReading).toContain('copy: boolean, cpu: (rate: number) => Promise<void>, waitMs: number')
    expect(pressReading).toMatch(/pressNew\(\{\s*prefix: 'menu',\s*waitMs,/)
  })

  it('passes a wait to pressNew from D12\'s press only', () => {
    expect(spec.match(/pressNew\(\{[^}]*\bwaitMs\b/g)).toHaveLength(1)
  })

  it('leaves every other wait in the spec as it was (OVERLAY_MS, CANCEL_MS, TAB_MS, LAUNCH_MS and PRESS_TEST_MS are still the same numbers)', () => {
    for (const [name, ms] of [['LAUNCH_MS', '30_000'], ['TAB_MS', '30_000'], ['OVERLAY_MS', '10_000'], ['CANCEL_MS', '5_000'], ['PRESS_TEST_MS', '30_000']] as const) {
      expect(spec).toContain(`const ${name} = ${ms}`)
    }
  })
})

/** Main's lines about a press, in the shapes src/main/snap/engine.ts, overlay.ts and screenshot-capture.ts write them. */
const MAIN = {
  ready: '[snap] overlay pages ready on 1 display(s) in 145 ms',
  readyLate: '[snap] overlay pages ready on 1 display(s) in 13050 ms',
  helperLate: '[snap] new engine: no answer from the helper in time; it was ended; the helper took 2004 ms; the previous Snap takes this press',
  helperNoStart: '[snap] new engine: the helper could not start (spawn EPERM); the helper took 3 ms; the previous Snap takes this press',
  overlayFailed: '[snap] new engine: the overlay failed (no-ready); the helper took 61 ms; display 1 1024x768 at 100% (primary); the previous Snap takes this press',
  thrown: '[snap] new engine: an error (TypeError); the previous Snap takes this press',
  previousLoaded: '[snap] previous engine: loaded; it takes this press',
  previousNotLoaded: '[snap] previous engine: its package could not be loaded (Error MODULE_NOT_FOUND); nothing captured',
  noDesktop: '[snap] new engine: no desktop to capture (exit 3); the helper took 50 ms; nothing captured',
  captureFailed: '[screenshot] capture failed (TypeError); nothing captured',
  answered: '[snap] new engine: a rectangle of display 1, 161x66; the helper took 61 ms; display 1 1024x768 at 100% (primary)',
}
/** Lines from main that say nothing about a press of Snap. */
const NOT_SNAP = ['[pty] Spawning PTY for session s1', '[paste] s1: Snap: typed the key', '[snap-e2e] not main\'s', '[snapshot] something else']

describe('overlayWaitOutcome: what a red overlay wait came to, from main\'s lines since the press and the look after the wait', () => {
  it('looks on 5 s after the wait', () => {
    expect(RED_WAIT_LOOK_ON_MS).toBe(5_000)
  })

  it.each([
    ['the helper ran out its 2 s bound', MAIN.helperLate],
    ['the helper could not start', MAIN.helperNoStart],
    ['the overlay failed (its pages not ready in their own bound)', MAIN.overlayFailed],
    ['the new engine threw', MAIN.thrown],
    ['the previous engine took it', MAIN.previousLoaded],
    ['the previous engine could not load', MAIN.previousNotLoaded],
  ])('fallback: %s', (_why, line) => {
    expect(isFallbackLine(line)).toBe(true)
    expect(overlayWaitOutcome([line], null)).toBe('fallback')
  })

  it('fallback over everything else: no longer wait can help a press main gave the previous Snap', () => {
    expect(overlayWaitOutcome([MAIN.ready, MAIN.helperLate], null)).toBe('fallback')
    expect(overlayWaitOutcome([MAIN.helperLate], 1200)).toBe('fallback')
    expect(overlayWaitOutcome([MAIN.captureFailed, MAIN.thrown], null)).toBe('fallback')
  })

  it('no other line is a fallback line', () => {
    for (const line of [MAIN.ready, MAIN.readyLate, MAIN.noDesktop, MAIN.captureFailed, MAIN.answered, ...NOT_SNAP]) expect(isFallbackLine(line), line).toBe(false)
  })

  it('late: the overlay was up in the look after the wait, with or without main\'s ready line read', () => {
    expect(overlayWaitOutcome([MAIN.readyLate], 3120)).toBe('late')
    expect(overlayWaitOutcome([], 0)).toBe('late')
    expect(overlayWaitOutcome(NOT_SNAP, 40)).toBe('late')
  })

  it('unseen: main says its pages were ready, and the test did not see them up', () => {
    expect(overlayWaitOutcome([MAIN.ready], null)).toBe('unseen')
    expect(overlayWaitOutcome([...NOT_SNAP, MAIN.ready], null)).toBe('unseen')
  })

  it('other: main said something else about the press', () => {
    expect(overlayWaitOutcome([MAIN.noDesktop], null)).toBe('other')
    expect(overlayWaitOutcome([MAIN.captureFailed], null)).toBe('other')
    expect(overlayWaitOutcome([MAIN.answered], null)).toBe('other')
  })

  it('lost: main wrote no [snap] or [screenshot] line since the press (run 48962568028\'s red cannot be told from this, nor from late or fallback, by its message alone)', () => {
    expect(overlayWaitOutcome([], null)).toBe('lost')
    expect(overlayWaitOutcome(NOT_SNAP, null)).toBe('lost')
  })
})

describe('redWaitLookOnMs: the look after a red overlay wait is cut to the time the test has left', () => {
  /** The press tests' bound (the spec's PRESS_TEST_MS) and the wait each of their two overlay waits has (OVERLAY_MS). */
  const PRESS_TEST_MS = 30_000
  const WAIT_MS = 10_000

  it('keeps back three reads of 2 s and 1 s, the look being the most that is spent beyond them', () => {
    expect(RED_WAIT_READ_MS).toBe(2_000)
    expect(RED_WAIT_READS).toBe(3)
    expect(RED_WAIT_MARGIN_MS).toBe(1_000)
    expect(RED_WAIT_RESERVE_MS).toBe(7_000)
  })

  it('gives the whole 5 s look when the test has it, the reads and the margin left (12 s)', () => {
    expect(redWaitLookOnMs(PRESS_TEST_MS, 0)).toBe(RED_WAIT_LOOK_ON_MS)
    expect(redWaitLookOnMs(PRESS_TEST_MS, 18_000)).toBe(RED_WAIT_LOOK_ON_MS)
    expect(redWaitLookOnMs(PRESS_TEST_MS, 17_999)).toBe(RED_WAIT_LOOK_ON_MS)
  })

  it('cuts the look to what is left after the reads and the margin, a ms at a time', () => {
    expect(redWaitLookOnMs(PRESS_TEST_MS, 18_001)).toBe(4_999)
    expect(redWaitLookOnMs(PRESS_TEST_MS, 20_100)).toBe(2_900)
    expect(redWaitLookOnMs(PRESS_TEST_MS, 22_999)).toBe(1)
  })

  it('skips the look, and only reads, when 7 s or less is left, or the time is used up', () => {
    expect(redWaitLookOnMs(PRESS_TEST_MS, 23_000)).toBe(0)
    expect(redWaitLookOnMs(PRESS_TEST_MS, 23_001)).toBe(0)
    expect(redWaitLookOnMs(PRESS_TEST_MS, 29_999)).toBe(0)
    expect(redWaitLookOnMs(PRESS_TEST_MS, 30_000)).toBe(0)
    expect(redWaitLookOnMs(PRESS_TEST_MS, 45_000)).toBe(0)
  })

  it('a press test: a red in the pages stage (after one wait) keeps the whole look, one in the pictures stage (after two) a look of what is left', () => {
    expect(redWaitLookOnMs(PRESS_TEST_MS, WAIT_MS + 100)).toBe(RED_WAIT_LOOK_ON_MS)
    // The pages came, and a page's picture ran out its own 10 s: 9.9 s of the test is left, and the whole look (5 s) and the reads (3 x 2 s) are 11 s.
    const left = PRESS_TEST_MS - (2 * WAIT_MS + 100)
    expect(left).toBe(9_900)
    expect(RED_WAIT_LOOK_ON_MS + RED_WAIT_READS * RED_WAIT_READ_MS).toBeGreaterThan(left)
    expect(redWaitLookOnMs(PRESS_TEST_MS, 2 * WAIT_MS + 100)).toBe(2_900)
  })

  it('never lets the look, the three reads and the margin pass the time left, and never gives more than 5 s or less than 0, in whole ms', () => {
    for (const timeout of [PRESS_TEST_MS, 90_000, 600_000]) {
      for (let elapsed = 0; elapsed <= timeout + 5_000; elapsed += 137) {
        const look = redWaitLookOnMs(timeout, elapsed)
        const left = timeout - elapsed
        expect(Number.isInteger(look), `${timeout} - ${elapsed}`).toBe(true)
        expect(look).toBeGreaterThanOrEqual(0)
        expect(look).toBeLessThanOrEqual(RED_WAIT_LOOK_ON_MS)
        if (left >= RED_WAIT_RESERVE_MS) expect(look + RED_WAIT_RESERVE_MS, `${timeout} - ${elapsed}`).toBeLessThanOrEqual(left)
        else expect(look, `${timeout} - ${elapsed}`).toBe(0)
      }
    }
  })

  it('keeps the whole look for a test that has no timeout (0, as Playwright sets it), and when the time is not known', () => {
    expect(redWaitLookOnMs(0, 600_000)).toBe(RED_WAIT_LOOK_ON_MS)
    expect(redWaitLookOnMs(Number.NaN, 0)).toBe(RED_WAIT_LOOK_ON_MS)
    expect(redWaitLookOnMs(PRESS_TEST_MS, Number.NaN)).toBe(RED_WAIT_LOOK_ON_MS)
    expect(redWaitLookOnMs(Number.POSITIVE_INFINITY, 10_000)).toBe(RED_WAIT_LOOK_ON_MS)
  })

  it('a long test (D12\'s: 3 parts, 3 runs and 2 answers of 30 s each, and a minute) keeps the whole look', () => {
    expect(redWaitLookOnMs(3 * 3 * 2 * PRESS_TEST_MS + 60_000, 400_000)).toBe(RED_WAIT_LOOK_ON_MS)
  })
})

describe('overlayWaitLine: the first line of a red overlay wait\'s error', () => {
  const red = (over: Partial<RedOverlayWait>): RedOverlayWait => ({
    label: 'x20-rectangle-3', stage: 'pages', waitMs: 27_020, waitedMs: 27_034, lookOnMs: RED_WAIT_LOOK_ON_MS, seenAfterMs: null, lines: [], ...over,
  })

  it('lost: names the press, the wait it had and the time it waited, and that main said nothing in the look either', () => {
    expect(overlayWaitLine(red({}))).toBe(
      'x20-rectangle-3: no overlay page for each display within 27020 ms (waited 27034 ms): lost, main wrote no [snap] or [screenshot] line since the press, nor in the 5000 ms after the wait',
    )
    expect(overlayWaitLine(red({ lines: NOT_SNAP }))).toMatch(/: lost, /)
  })

  it('fallback: quotes main\'s line, which says why and how long the helper took', () => {
    expect(overlayWaitLine(red({ lines: [MAIN.helperLate] }))).toBe(
      `x20-rectangle-3: no overlay page for each display within 27020 ms (waited 27034 ms): fallback, main gave the press to the previous Snap (no longer wait helps): ${MAIN.helperLate}`,
    )
  })

  it('late: says how long after the wait the overlay was up, and main\'s own time when it was read', () => {
    expect(overlayWaitLine(red({ waitMs: 10_000, waitedMs: 10_012, seenAfterMs: 3120, lines: [MAIN.readyLate] }))).toBe(
      `x20-rectangle-3: no overlay page for each display within 10000 ms (waited 10012 ms): late, the overlay was up 3120 ms after the wait; main: ${MAIN.readyLate}`,
    )
    expect(overlayWaitLine(red({ seenAfterMs: 0 }))).toMatch(/: late, the overlay was up 0 ms after the wait$/)
  })

  it('unseen: quotes main\'s ready line', () => {
    expect(overlayWaitLine(red({ lines: [MAIN.ready] }))).toBe(
      `x20-rectangle-3: no overlay page for each display within 27020 ms (waited 27034 ms): unseen, main says its pages were ready and the test did not see them up in the 5000 ms after the wait: ${MAIN.ready}`,
    )
  })

  it('other: quotes what main said about the press, and only that', () => {
    expect(overlayWaitLine(red({ lines: [NOT_SNAP[0], MAIN.noDesktop, MAIN.captureFailed] }))).toBe(
      `x20-rectangle-3: no overlay page for each display within 27020 ms (waited 27034 ms): other, main: ${MAIN.noDesktop} | ${MAIN.captureFailed}`,
    )
  })

  it('says so when the look was skipped (the test had no time left for it), and not that it saw nothing in 0 ms', () => {
    expect(overlayWaitLine(red({ lookOnMs: 0 }))).toBe(
      'x20-rectangle-3: no overlay page for each display within 27020 ms (waited 27034 ms): lost, main wrote no [snap] or [screenshot] line since the press (no look after the wait: the test had no time left for it)',
    )
    expect(overlayWaitLine(red({ lookOnMs: 0, lines: [MAIN.ready] }))).toBe(
      `x20-rectangle-3: no overlay page for each display within 27020 ms (waited 27034 ms): unseen, main says its pages were ready and the test did not see them up (no look after the wait: the test had no time left for it): ${MAIN.ready}`,
    )
    expect(overlayWaitLine(red({ lookOnMs: 2_900, lines: [MAIN.ready] }))).toMatch(/did not see them up in the 2900 ms after the wait: /)
    // The outcomes that need no look read the same.
    expect(overlayWaitLine(red({ lookOnMs: 0, lines: [MAIN.helperLate] }))).toMatch(/: fallback, main gave the press to the previous Snap/)
    expect(overlayWaitLine(red({ lookOnMs: 0, lines: [MAIN.noDesktop] }))).toMatch(/: other, main: /)
  })

  it('names the picture wait when the pages came and a picture did not', () => {
    expect(overlayWaitLine(red({ stage: 'pictures' }))).toMatch(/^x20-rectangle-3: an overlay page without its picture within 27020 ms \(waited 27034 ms\): lost, /)
  })
})

describe('the spec says what a red overlay wait came to, and its waits keep their bounds', () => {
  const spec = fs.readFileSync(path.resolve(__dirname, '../e2e/snap-windows.spec.ts'), 'utf8').replace(/\r\n/g, '\n')
  // Read inside each case, so a part the spec lacks fails that case, not the file.
  const between = (from: string, to: string): string => {
    const a = spec.indexOf(from)
    const b = spec.indexOf(to, a + 1)
    expect(a, from).toBeGreaterThanOrEqual(0)
    expect(b, to).toBeGreaterThan(a)
    return spec.slice(a, b)
  }
  const d12 = spec.slice(spec.indexOf("test('D12 MENU OUT OF THE PICTURE"))
  const pressNewOf = () => between('async function pressNew(', '/** An action that answers the overlay.')
  const failedOf = () => between('async function overlayWaitFailed(', 'async function pressNew(')
  const pressReadingOf = () => between('async function pressReadingMenu(', '/** E2E_HEADLESS')

  it('imports the rule from the helper', () => {
    expect(spec).toMatch(/import \{[^}]*\boverlayWaitLine\b[^}]*\} from '\.\/helpers\/cpu-slowing'/)
    expect(spec).toMatch(/import \{[^}]*\bredWaitLookOnMs\b[^}]*\} from '\.\/helpers\/cpu-slowing'/)
    expect(spec).toMatch(/import \{[^}]*\bRED_WAIT_READ_MS\b[^}]*\} from '\.\/helpers\/cpu-slowing'/)
  })

  it('wraps pressNew\'s two overlay waits, and throws what overlayWaitFailed found', () => {
    const pressNew = pressNewOf()
    const at = pressNew.indexOf('try {')
    const poll = pressNew.indexOf('await expect.poll(() => overlayPages(app).length, { timeout: waitMs, intervals: [50] }).toBe(displays.length)')
    const pictured = pressNew.indexOf("await expect(p.locator('body.pictured')).toBeAttached({ timeout: waitMs })")
    const caught = pressNew.indexOf('} catch (err) {')
    expect(at).toBeGreaterThan(0)
    expect(poll).toBeGreaterThan(at)
    expect(pictured).toBeGreaterThan(poll)
    expect(caught).toBeGreaterThan(pictured)
    expect(pressNew.slice(caught)).toMatch(/throw await overlayWaitFailed\(err, \{/)
  })

  it('keeps the two waits\' bounds as they were: the press\'s own wait, OVERLAY_MS when none is given', () => {
    const pressNew = pressNewOf()
    expect(pressNew).toContain('const waitMs = opts.waitMs ?? OVERLAY_MS')
    expect(pressNew.match(/timeout: waitMs/g)).toHaveLength(2)
    expect(pressNew).not.toContain('timeout: OVERLAY_MS')
    expect(failedOf()).not.toMatch(/timeout: /)
  })

  it('reads main\'s [snap] and [screenshot] lines since the press, after a look cut to the time the test has left', () => {
    const failed = failedOf()
    expect(failed).toContain("linesSince(a.from, '[snap]')")
    expect(failed).toContain("linesSince(a.from, '[screenshot]')")
    expect(failed).toContain('const lookOnMs = redWaitLookOnMs(test.info().timeout, Date.now() - testStartMs)')
    expect(failed.indexOf('const lookOnMs = ')).toBeLessThan(failed.indexOf('while (performance.now() - ended < lookOnMs)'))
    expect(failed.indexOf('while (performance.now() - ended < lookOnMs)')).toBeLessThan(failed.indexOf("linesSince(a.from, '[snap]')"))
  })

  it('looks no longer than redWaitLookOnMs says, not the whole RED_WAIT_LOOK_ON_MS, and records and names the look it made', () => {
    const failed = failedOf()
    expect(failed).not.toContain('RED_WAIT_LOOK_ON_MS')
    expect(failed.match(/waitedMs, lookOnMs, seenAfterMs/g)).toHaveLength(2)
    expect(spec).not.toMatch(/import \{[^}]*\bRED_WAIT_LOOK_ON_MS\b[^}]*\} from '\.\/helpers\/cpu-slowing'/)
  })

  it('knows when the test began (its beforeEach hook), for the time the test has left', () => {
    expect(spec).toMatch(/^let testStartMs = Date\.now\(\)$/m)
    expect(spec).toMatch(/^test\.beforeEach\(\(\) => \{ testStartMs = Date\.now\(\) \}\)$/m)
    expect(spec.indexOf('test.beforeEach(() => { testStartMs')).toBeLessThan(spec.indexOf("test.describe('Snap on Windows'"))
  })

  it('bounds each of its three reads by the helper\'s RED_WAIT_READ_MS, as many as the helper keeps time for, and holds no bound of its own', () => {
    const failed = failedOf()
    expect(failed.match(/\bwithin\(/g)).toHaveLength(RED_WAIT_READS)
    expect(failed.match(/RED_WAIT_READ_MS/g)).toHaveLength(RED_WAIT_READS)
    expect(spec).not.toContain('const RED_WAIT_READ_MS')
  })

  it('reads the windows Playwright knows (a previous Snap\'s window would show) and every page main holds', () => {
    const failed = failedOf()
    expect(failed).toContain('app.windows()')
    expect(failed).toContain('webContents.getAllWebContents()')
  })

  it('records the evidence in the readings under the press\'s label, and throws overlayWaitLine with it and the wait\'s own error', () => {
    const failed = failedOf()
    expect(failed).toMatch(/readings\[named\(a\.prefix, 'overlayWaitFailure'\)\]/)
    expect(failed).toContain('[a.label] = record')
    expect(failed).toMatch(/new Error\(`\$\{overlayWaitLine\(/)
  })

  it('never hides the wait\'s own error: a look that fails still throws it', () => {
    expect(failedOf()).toMatch(/catch \(look\) \{/)
  })

  it('has D12\'s press name itself, and D12\'s log line carry a red wait\'s evidence', () => {
    expect(pressReadingOf()).toMatch(/pressNew\(\{\s*prefix: 'menu',\s*waitMs,\s*label,/)
    expect(d12).toContain('overlayWaitFailure: readings.menuOverlayWaitFailure')
  })
})
