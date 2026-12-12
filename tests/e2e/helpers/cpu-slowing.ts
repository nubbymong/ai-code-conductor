/**
 * How slow D12's page really is, and the rate that makes it so
 * (tests/e2e/snap-windows.spec.ts D12). Imports no Playwright and touches no
 * file, so tests/unit/e2e-cpu-slowing.test.ts runs it as the spec does (the
 * spec runs only in CI).
 *
 * D12 proves the Snap menu is out of every picture when the page is slow. The
 * run is only worth anything when the page is slow about as often as asked:
 * before the fix it guards, the menu showed in 0 of 6 pictures at 4 times
 * slower and in 6 of 6 at 20 times. CDP's rate (Emulation.setCPUThrottlingRate)
 * is what the run asks for, not what the page takes. A fixed loop's time on the
 * page read the rates 4 and 20 as 4.4 and 25 times slower in run 45349991502,
 * and as 4.6 and 9.1 times slower (89 ms at rate 1, 409 ms at 4, 810 ms at 20)
 * in run 48932433404, where the old check (at least half the rate: 10 times at
 * 20) failed D12 before a single press.
 *
 * So the rate is searched for, not assumed: the first rate tried is the target
 * itself; while the page's loop is slower than REACH of the target, the rate is
 * raised (times RAISE, rounded) until it is, or until CEILING times the target
 * has been tried. The rate that reached it is the one the part's presses use. A
 * part the ceiling cannot reach fails the run, naming the part, the rates tried
 * and the factors read.
 */

/** A part reaches its target when the page runs at least this share of the target slower. */
export const SLOWING_REACH = 0.8
/** Each rate tried after the first is the last one times this, rounded. */
export const SLOWING_RAISE = 1.5
/** No rate above this many times the target is tried. */
export const SLOWING_CEILING = 3

/** One rate tried: the slowing the page took at it (its loop's time at the rate over its time at rate 1). */
export type SlowingTry = { rate: number; factor: number }

/** The next step of one part's search. */
export type SlowingDecision =
  | { kind: 'try'; rate: number }
  | { kind: 'reached'; rate: number; factor: number }
  | { kind: 'unreached'; tried: SlowingTry[] }

/** One part's reading as the spec records it (readings.menuSlowing and D12's log line). */
export type SlowingReading = {
  target: number
  /** The rate that reached the target, or the last rate tried when none did. */
  rate: number
  atOneMs: number
  atRateMs: number
  factor: number
  reached: boolean
  tried: SlowingTry[]
}

/** The slowing a target needs to count as reached. */
export const slowingNeeded = (target: number): number => target * SLOWING_REACH

/** The highest rate tried for a target. */
export const slowingCeiling = (target: number): number => target * SLOWING_CEILING

/** The middle of the readings (the mean of the middle two, for an even count). */
export function medianMs(values: readonly number[]): number {
  if (values.length === 0) throw new Error('no readings to take the median of')
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/** The slowing a loop's two times show: NaN when the time at rate 1 is not a positive number. */
export const slowingFactor = (atOneMs: number, atRateMs: number): number =>
  atOneMs > 0 && Number.isFinite(atOneMs) && Number.isFinite(atRateMs) ? atRateMs / atOneMs : Number.NaN

/**
 * What to do next for one target, given the rates already tried in order and
 * the slowing read at each: try the target first; accept the first rate whose
 * factor reached the target; otherwise raise the last rate (each step at least
 * one higher, so the search ends), cut to the ceiling, until the ceiling itself
 * has been tried and read short.
 */
export function nextSlowing(target: number, tried: readonly SlowingTry[]): SlowingDecision {
  if (tried.length === 0) return { kind: 'try', rate: target }
  const needed = slowingNeeded(target)
  const hit = tried.find((t) => Number.isFinite(t.factor) && t.factor >= needed)
  if (hit) return { kind: 'reached', rate: hit.rate, factor: hit.factor }
  const ceiling = slowingCeiling(target)
  const top = Math.max(...tried.map((t) => t.rate))
  if (top >= ceiling) return { kind: 'unreached', tried: [...tried] }
  return { kind: 'try', rate: Math.min(ceiling, Math.max(top + 1, Math.round(top * SLOWING_RAISE))) }
}

const times = (n: number): string => (Number.isFinite(n) ? `${Math.round(n * 10) / 10}x` : 'n/a')

/** The failure line for a part whose target was not reached: its target, what it needed, every rate tried and the factor read at each. */
export function unreachedLine(r: Pick<SlowingReading, 'target' | 'tried'>): string {
  const tried = r.tried.map((t) => `rate ${t.rate} gave ${times(t.factor)}`).join(', ')
  return `${r.target}x: needed ${times(slowingNeeded(r.target))}, ${tried || 'no rate tried'}`
}
