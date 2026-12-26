// The one way of finding (2.1.3-beta.45, GUIDE45; src/shared/guide/search.ts):
// the words the Feature Guide's field and Ask Conductor's guide text compare,
// and the step a typed question opens. The questions are the approved page's.
import { describe, it, expect } from 'vitest'
import { guideFind, askTokens, holds, wordsOf } from '../../../src/shared/guide/search'
import { GUIDE_NAMES, GUIDE_WALKS } from '../../../src/shared/guide'

/** The feature and the title of the step a question opens. */
function opens(question: string): [string, string | null] | null {
  const first = guideFind(question)?.[0]
  if (!first) return null
  return [first.name, first.step === null ? null : GUIDE_WALKS[first.name].steps[first.step].title]
}

describe('a typed question opens the step that answers it', () => {
  it.each([
    ['How do I change the colour', 'first-config', 'Pick a colour'],
    ['when does my limit reset', 'status-line', 'Your account\'s limits'],
    ['what does the bell mean', 'session-marks', 'Needs you'],
    ['search old conversations', 'transcripts', 'Search them'],
    ['make my own button', 'command-buttons', 'Add a command button'],
    ['reject a mockup', 'canvas', 'Reject this version'],
    ['which assistant', 'first-config', 'Choose the assistant'],
    ['how full is the context', 'status-line', 'How full the context is'],
    ['resume a conversation', 'transcripts', 'Go back to it'],
    ['where does it run', 'first-config', 'Choose where it runs'],
  ])('%s', (question, feature, title) => {
    expect(opens(question)).toEqual([feature, title])
  })

  it('finds a step for a question about the model', () => {
    expect(opens('change the model')![1]).toMatch(/model/i)
  })

  it.each(['zebra', 'how do I export a pdf', 'change the font size'])('%s: nothing fits', (question) => {
    expect(guideFind(question)).toEqual([])
  })

  it('leaves every feature where nothing is typed', () => {
    expect(guideFind('')).toBeNull()
    expect(guideFind('   ')).toBeNull()
  })

  it('finds a feature that has no steps yet by its name, its line or its words', () => {
    const bare = GUIDE_NAMES.filter((n) => GUIDE_WALKS[n].steps.length === 0)
    for (const name of bare) {
      expect(guideFind(GUIDE_WALKS[name].name)!.map((h) => h.name), name).toContain(name)
    }
    if (bare.includes('saved-configs')) expect(opens('saved configs')).toEqual(['saved-configs', null])
  })

  it('gives each feature once as often as it has a step that fits, best first', () => {
    const hits = guideFind('conversations')!
    expect(hits.length).toBeGreaterThan(1)
    expect(hits[0].name).toBe('transcripts')
    expect([...hits].sort((a, b) => b.score - a.score)).toEqual(hits)
  })
})

describe('words', () => {
  it('leaves out the words that say nothing, and takes a plural as its singular', () => {
    expect(askTokens('How do I see the runs of my limits?')).toEqual(['run', 'limit'])
    expect(askTokens('colors and Color')).toEqual(['colour'])
    expect(wordsOf('Needs you: 2 sessions')).toEqual(['need', 'you', '2', 'session'])
  })

  it('takes a word that starts another when both are longer than three letters', () => {
    expect(holds(new Set(['running']), 'run')).toBe(false)
    expect(holds(new Set(['sessions']), 'sess')).toBe(true)
    expect(holds(new Set(['load']), 'loading')).toBe(true)
  })
})
