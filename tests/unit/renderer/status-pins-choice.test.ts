// 2.1.3-beta.40 (lane STAT40): how the title bar's status pins read as one choice, and what a choice writes. The setup page
// that asked it once went in 2.1.3-beta.45; the Settings row is where it is asked now.
import { describe, it, expect } from 'vitest'
import '../../helpers/window-providers'

const { choiceOfPins, pinsOfChoice, statusGroupIdsOn } = await import('../../../src/renderer/lib/titleStatus')

describe('choiceOfPins and pinsOfChoice (the pair behind the Settings row and the upgrade\'s migration)', () => {
  it('a choice is the one default, nothing else', () => {
    expect(pinsOfChoice('hidden')).toEqual({ '*': false })
    expect(pinsOfChoice('shown')).toEqual({ '*': true })
  })

  // Three groups, as the bar has them with both assistants on (the pair names none: ids are data).
  const GROUPS = ['aicc', 'one', 'two']

  it('reads the pins as one choice only when every group the bar has reads the same, and as none for a mix', () => {
    expect(choiceOfPins(undefined, GROUPS)).toBe('hidden')
    expect(choiceOfPins({}, GROUPS)).toBe('hidden')
    expect(choiceOfPins({ '*': false }, GROUPS)).toBe('hidden')
    expect(choiceOfPins({ '*': true }, GROUPS)).toBe('shown')
    expect(choiceOfPins({ '*': false, one: false }, GROUPS)).toBe('hidden')
    expect(choiceOfPins({ '*': true, one: true, aicc: true }, GROUPS)).toBe('shown')
    expect(choiceOfPins({ '*': true, one: false }, GROUPS)).toBeNull()
    expect(choiceOfPins({ '*': false, one: true }, GROUPS)).toBeNull()
    expect(choiceOfPins({ one: true }, GROUPS)).toBeNull()
    expect(choiceOfPins({ one: false }, GROUPS)).toBe('hidden')
  })

  it('reads each group by its own pin over a default that says the other: every one un-pinned is Hidden, every one pinned is Always shown', () => {
    expect(choiceOfPins({ '*': true, aicc: false, one: false, two: false }, GROUPS)).toBe('hidden')
    expect(choiceOfPins({ '*': false, aicc: true, one: true, two: true }, GROUPS)).toBe('shown')
    expect(choiceOfPins({ '*': true, aicc: false, one: false }, GROUPS)).toBeNull()
    expect(choiceOfPins({ '*': false, aicc: true, one: true }, GROUPS)).toBeNull()
  })

  it('leaves out the default as a group of its own, and a pin kept for a group that is not on', () => {
    // Two groups on: the third's pin, kept from when it was on, says nothing about the bar.
    expect(choiceOfPins({ '*': true, two: false }, ['aicc', 'one'])).toBe('shown')
    expect(choiceOfPins({ '*': false, two: true }, ['aicc', 'one'])).toBe('hidden')
    expect(choiceOfPins({ '*': false, aicc: true, one: true }, ['aicc', 'one'])).toBe('shown')
    expect(choiceOfPins({ '*': true, aicc: false, one: false }, ['aicc', 'one'])).toBe('hidden')
  })

  it('reads the default alone when no group is given, as a bar with no group asks nothing else', () => {
    expect(choiceOfPins({ '*': true }, [])).toBe('shown')
    expect(choiceOfPins({ '*': false }, [])).toBe('hidden')
    expect(choiceOfPins(undefined, [])).toBe('hidden')
  })

  it('names the groups on: the app\'s own first, then the first assistant, which is on unless it is switched off', () => {
    expect(statusGroupIdsOn({})).toEqual(['aicc', 'claude'])
    expect(statusGroupIdsOn({ claudeEnabled: true })).toEqual(['aicc', 'claude'])
    expect(statusGroupIdsOn({ claudeEnabled: false })).toEqual(['aicc'])
  })

  it('round-trips: what a choice writes reads back as that choice', () => {
    for (const c of ['hidden', 'shown'] as const) expect(choiceOfPins(pinsOfChoice(c), GROUPS)).toBe(c)
  })

  it('ignores a saved value that is not a pin', () => {
    expect(choiceOfPins({ '*': true, one: 'yes' } as any, GROUPS)).toBe('shown')
    expect(choiceOfPins('nope' as any, GROUPS)).toBe('hidden')
  })
})
