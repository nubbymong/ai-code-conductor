import { describe, it, expect } from 'vitest'
import { meterWidth } from '../../../src/renderer/lib/meterWidth'

// A bar with a width transition takes the whole percent its figure shows, not the exact share: the share changes on
// every status line, and each change restarts the transition, so the window lays out and paints the card on every frame.
describe('meterWidth: the whole percent a meter shows', () => {
  it('rounds the share to the whole percent its figure shows', () => {
    expect(meterWidth(64.4895)).toBe('64%')
    expect(meterWidth(69.6)).toBe('70%')
    expect(meterWidth(72.5)).toBe('73%')
    expect(meterWidth(86.25)).toBe('86%')
    expect(meterWidth(0.4)).toBe('0%')
  })

  it('keeps the ends: 0 is 0% and 100 is 100%', () => {
    expect(meterWidth(0)).toBe('0%')
    expect(meterWidth(100)).toBe('100%')
  })

  it('holds a share outside 0 to 100 to the ends', () => {
    expect(meterWidth(104)).toBe('100%')
    expect(meterWidth(100.4)).toBe('100%')
    expect(meterWidth(-2)).toBe('0%')
    expect(meterWidth(-0.4)).toBe('0%')
  })

  it('reads a share that is not a number as an empty bar', () => {
    expect(meterWidth(NaN)).toBe('0%')
    expect(meterWidth(Infinity)).toBe('0%')
    expect(meterWidth(-Infinity)).toBe('0%')
  })

  it('returns the same text for every share that shows the same figure', () => {
    const widths = new Set([63.5, 63.9, 64, 64.1, 64.49].map(meterWidth))
    expect([...widths]).toEqual(['64%'])
  })
})
