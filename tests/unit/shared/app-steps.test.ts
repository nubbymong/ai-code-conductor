// The steps of a close or an update (2.1.3-beta.42, WAIT42 PR 5, #823): ONE closed union, whole numbers inside a bound, and
// a value that does not parse is dropped by whoever reads it.
import { describe, it, expect } from 'vitest'
import {
  APP_STEP_MAX_BYTES,
  APP_STEP_MAX_SESSIONS,
  APP_STEP_NAMES,
  appStepFrom,
  type AppStep,
} from '../../../src/shared/app-steps'

describe('the closed union of steps', () => {
  it('has exactly the eight names, in the order a close or an update walks them, and splash-gone last', () => {
    expect([...APP_STEP_NAMES]).toEqual(['saving', 'sessions', 'checking-release', 'downloading', 'checking-download', 'keeping', 'opening-setup', 'splash-gone'])
  })

  it('reads each step that is well formed, and gives back a copy with only its own keys', () => {
    const good: AppStep[] = [
      { step: 'saving' },
      { step: 'sessions', closed: 1, kept: 2, total: 3 },
      { step: 'sessions', closed: 0, kept: 0, total: 0 },
      { step: 'checking-release' },
      { step: 'downloading', done: 0, total: null },
      { step: 'downloading', done: 76_000_000, total: 152_000_000 },
      { step: 'checking-download' },
      { step: 'keeping', kept: 5 },
      { step: 'keeping', kept: 0 },
      { step: 'opening-setup' },
    ]
    for (const step of good) expect(appStepFrom(step), JSON.stringify(step)).toEqual(step)
    const parsed = appStepFrom({ step: 'saving' })
    expect(parsed).not.toBeNull()
  })

  it('drops a name that is not in the union, and a step that is not an object', () => {
    for (const raw of [undefined, null, 'saving', 7, true, [], [{ step: 'saving' }], { step: 'no-such-step' }, { step: 'Saving' }, { step: 5 }, {}, { name: 'saving' }]) {
      expect(appStepFrom(raw), JSON.stringify(raw)).toBeNull()
    }
  })

  it('drops a step with a key too many or too few', () => {
    const bad: unknown[] = [
      { step: 'saving', extra: 1 },
      { step: 'checking-release', done: 1 },
      { step: 'sessions', closed: 1, kept: 0 },
      { step: 'sessions', closed: 1, kept: 0, total: 2, why: 'x' },
      { step: 'downloading', done: 1 },
      { step: 'keeping' },
      { step: 'keeping', kept: 1, total: 2 },
    ]
    for (const raw of bad) expect(appStepFrom(raw), JSON.stringify(raw)).toBeNull()
  })

  it('drops a number that is not whole, is negative, is not a number or is past its bound', () => {
    const number = (n: unknown): unknown => ({ step: 'sessions', closed: 0, kept: n, total: 1 })
    for (const n of [1.5, -1, NaN, Infinity, '2', null, undefined, {}, APP_STEP_MAX_SESSIONS + 1, 2 ** 53]) {
      expect(appStepFrom(number(n)), String(n)).toBeNull()
    }
    expect(appStepFrom(number(APP_STEP_MAX_SESSIONS))).not.toBeNull()
    for (const n of [0.5, -3, NaN, '1', APP_STEP_MAX_BYTES + 1]) {
      expect(appStepFrom({ step: 'downloading', done: n, total: null }), String(n)).toBeNull()
    }
    expect(appStepFrom({ step: 'downloading', done: APP_STEP_MAX_BYTES, total: APP_STEP_MAX_BYTES })).not.toBeNull()
  })

  it('drops a count that runs ahead of its total: more closed than there are, a download past its length, a length of zero', () => {
    expect(appStepFrom({ step: 'sessions', closed: 4, kept: 0, total: 3 })).toBeNull()
    expect(appStepFrom({ step: 'downloading', done: 11, total: 10 })).toBeNull()
    expect(appStepFrom({ step: 'downloading', done: 0, total: 0 })).toBeNull()
  })

  it('reads a step that came through JSON the same as one made in place', () => {
    const wire = JSON.parse(JSON.stringify({ step: 'sessions', closed: 2, kept: 1, total: 4 })) as unknown
    expect(appStepFrom(wire)).toEqual({ step: 'sessions', closed: 2, kept: 1, total: 4 })
  })

  it('does not read a step off a class instance or an inherited key', () => {
    class Step { step = 'saving' }
    expect(appStepFrom(new Step())).toBeNull()
    const inherited = Object.create({ step: 'saving' }) as unknown
    expect(appStepFrom(inherited)).toBeNull()
  })
})
