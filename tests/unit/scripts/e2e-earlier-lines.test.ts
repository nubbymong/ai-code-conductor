/**
 * How the end-to-end specs join the screens of earlier lines they read (tests/e2e/helpers/earlier-lines.ts, #848): a line that
 * comes twice, or out of its place, is a fault and not a line to pass over.
 */
import { describe, it, expect } from 'vitest'
import { joinScreens } from '../../e2e/helpers/earlier-lines'

const run = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const join = (...screens: number[][]) => {
  const j = joinScreens()
  for (const s of screens) j.add(s)
  return j
}

describe('the screens of earlier lines, joined', () => {
  it('screens that share a row, or follow each other, give every number once; the last screen may share more', () => {
    const j = join(run(1, 10), run(10, 19), run(20, 29), [])
    j.add(run(25, 34), true)
    expect([j.problem, j.seen]).toEqual([null, run(1, 34)])
  })

  it('a block written twice is a fault, on one screen or across two', () => {
    expect(join(run(1, 10), [...run(8, 12), ...run(8, 14)]).problem).toBe('on one screen 8 came after 12')
    expect(join(run(1, 10), run(10, 19), run(12, 21)).problem).toBe('12 came again after 19')
    expect(join(run(1, 10), run(1, 10)).problem).toBe('1 came again after 10')
  })

  it('a number out of its place is a fault', () => {
    expect(join([1, 2, 3, 5, 4]).problem).toBe('on one screen 4 came after 5')
    expect(join(run(1, 10), [4, 11, 12]).problem).toBe('4 came again after 10')
  })
})
