// The step that ends the splash's hold (2.1.3-beta.42, WAIT42 PR 6, #825): one more name on PR 5's closed union, no number, no other key.
import { describe, it, expect } from 'vitest'
import { APP_STEP_NAMES, appStepFrom } from '../../../src/shared/app-steps'

describe('splash-gone, a step of the union', () => {
  it('is on the list of names, once, after the steps of a close and an update', () => {
    expect(APP_STEP_NAMES.filter((n) => n === 'splash-gone')).toHaveLength(1)
    expect(APP_STEP_NAMES.at(-1)).toBe('splash-gone')
  })

  it('parses with no other key', () => {
    expect(appStepFrom({ step: 'splash-gone' })).toEqual({ step: 'splash-gone' })
  })

  it.each([
    [{ step: 'splash-gone', gone: true }],
    [{ step: 'splash-gone', done: 1 }],
    [{ step: 'Splash-gone' }],
    [{ step: 'splash_gone' }],
    [{ step: ' splash-gone' }],
    [{}],
    ['splash-gone'],
  ])('does not parse %j', (raw) => {
    expect(appStepFrom(raw)).toBeNull()
  })

  it('the steps of PR 5 parse as they did', () => {
    expect(appStepFrom({ step: 'saving' })).toEqual({ step: 'saving' })
    expect(appStepFrom({ step: 'keeping', kept: 2 })).toEqual({ step: 'keeping', kept: 2 })
  })
})
