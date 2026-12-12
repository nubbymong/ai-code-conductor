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
 * Touches no file but the spec it reads: every reading here is made in memory.
 */
import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import {
  SLOWING_CEILING, SLOWING_RAISE, SLOWING_REACH, medianMs, nextSlowing, slowingCeiling, slowingFactor, slowingNeeded, unreachedLine,
  type SlowingDecision, type SlowingTry,
} from '../e2e/helpers/cpu-slowing'

/** Run 48932433404's D12 line: the loop's time at rate 1 and at each rate asked. */
const RUN_48932433404 = { atOneMs: 89, atRateMs: { 4: 409, 20: 810 } }
/** The 2026-11 readings (run 45349991502): the slowing read at rates 4 and 20. */
const RUN_45349991502 = { 4: 4.4, 20: 25 }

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
    expect(d12).toContain('await readSlowing(target, cpu.set)')
    expect(d12).toMatch(/slowing\.filter\(\(s\) => !s\.reached\)\.map\(unreachedLine\)/)
  })
  it('presses at the rate the search found, labelled by the target', () => {
    expect(d12).toContain('rate = slowed.rate')
    expect(d12).toContain("`x${target}`")
    expect(d12).toContain('answerWith, rate, copy, cpu.set')
  })
})
