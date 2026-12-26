// The one way of finding (2.1.3-beta.45, GUIDE45; src/shared/guide/search.ts):
// the words the Feature Guide's field and Ask Conductor's guide text compare,
// and the step a typed question opens. The questions are the approved page's.
import { describe, it, expect } from 'vitest'
import { guideFind, askTokens, holds, holdsAny, wordsOf, formsOf } from '../../../src/shared/guide/search'
import { GUIDE_NAMES, GUIDE_WALKS } from '../../../src/shared/guide'
import type { GuideName } from '../../../src/shared/guide/types'

/** The feature and the title of the step a question opens. */
function opens(question: string): [string, string | null] | null {
  const first = guideFind(question)?.[0]
  if (!first) return null
  return [first.name, first.step === null ? null : GUIDE_WALKS[first.name].steps[first.step].title]
}

describe('a typed question opens the step that answers it', () => {
  it.each([
    ['How do I change the colour', 'first-config', 'Pick a colour'],
    // The walk has a step of its own for this now; the approved page's list had none.
    ['when does my limit reset', 'status-line', 'When a limit resets'],
    ['what does the bell mean', 'session-marks', 'Needs you'],
    ['search old conversations', 'transcripts', 'Search them'],
    ['make my own button', 'command-buttons', 'Add a command button'],
    ['reject a mockup', 'canvas', 'Reject this version'],
    ['which assistant', 'first-config', 'Choose the assistant'],
    ['how full is the context', 'status-line', 'How full the context is'],
    // Restart, resume and new conversation has a step of its own for it; Transcripts' "Go back to it" is listed after.
    ['resume a conversation', 'restart', 'Resume it'],
    ['where does it run', 'remote-sessions', 'Choose where it runs'],
    ['change the font size', 'settings', 'The size of the text'],
  ])('%s', (question, feature, title) => {
    expect(opens(question)).toEqual([feature, title])
  })

  it('finds a step for a question about the model', () => {
    expect(opens('change the model')).toEqual(['status-line', 'Pick another model'])
  })

  it.each(['zebra', 'how do I export a pdf', 'translate my code into french'])('%s: nothing fits', (question) => {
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

  it('finds a feature by its words where none of its steps holds them, after the steps that answer', () => {
    let tried = 0
    for (const name of GUIDE_NAMES) {
      const walk = GUIDE_WALKS[name]
      if (walk.steps.length === 0) continue
      const stepWords = new Set(walk.steps.flatMap((x) => wordsOf([x.title, x.says, x.words ?? ''].join(' '))))
      const only = askTokens(walk.words ?? '').find((w) => !holds(stepWords, w) && !holds(new Set(wordsOf(walk.name)), w))
      if (!only) continue
      tried++
      const hits = guideFind(only)!
      expect(hits.find((h) => h.name === name), name + ': ' + only).toMatchObject({ step: null })
      expect(hits.findIndex((h) => h.name === name), only).toBeGreaterThanOrEqual(hits.filter((h) => h.step !== null).length)
    }
    expect(tried).toBeGreaterThan(0)
  })

  it('gives the steps that fit, best first', () => {
    const hits = guideFind('conversations')!
    expect(hits.length).toBeGreaterThan(1)
    expect(hits[0].name).toBe('transcripts')
    expect([...hits].sort((a, b) => b.score - a.score)).toEqual(hits)
  })
})

describe('a question as a person types it', () => {
  /** Whether the feature holds, in its name, its line or its steps, every word of the question that says something. */
  function holdsAll(name: GuideName, question: string): boolean {
    const walk = GUIDE_WALKS[name]
    const words = new Set(wordsOf([walk.name, walk.line, walk.words, ...walk.steps.flatMap((x) => [x.title, x.says, x.words ?? ''])].join(' ')))
    return askTokens(question).every((token) => holdsAny(words, formsOf(token)))
  }

  it.each([
    ['How do I start another session?', 'first-config'],
    ['How do I use another computer?', 'machines'],
    ['What does Needs you mean?', 'session-marks'],
    ['When does my limit reset?', 'status-line'],
    ['How can I change the colour?', 'first-config'],
    ['Where are my old conversations?', 'transcripts'],
  ] as const)('%s', (question, feature) => {
    const hits = guideFind(question)!
    expect(hits[0]?.name).toBe(feature)
    if (GUIDE_WALKS[feature].steps.length) expect(hits[0].step, 'a feature with steps opens one').not.toBeNull()
    for (const hit of hits) expect(holdsAll(hit.name, question), `${hit.name} is left without all of the question`).toBe(true)
  })

  // A word written whole counts for more than one that only starts another: without that, a later step is opened.
  it('How do I start another session? opens the step where a session starts', () => {
    expect(opens('How do I start another session?')).toEqual(['first-config', 'Press New, then Config'])
  })
})

describe('a question no feature holds every word of', () => {
  /** How many of the question's words the feature holds, in its name, its line or its steps. */
  function held(name: GuideName, question: string): number {
    const walk = GUIDE_WALKS[name]
    const words = new Set(wordsOf([walk.name, walk.line, walk.words, ...walk.steps.flatMap((x) => [x.title, x.says, x.words ?? ''])].join(' ')))
    return askTokens(question).filter((token) => holdsAny(words, formsOf(token))).length
  }

  // Each with the feature the guide opens and the feature that answers it: where
  // the two differ, the one that answers is listed below the one opened.
  it.each([
    ['How do I open a web page inside a session?', 'web-page', 'web-page'],
    ['How do I get my sessions back after closing the app?', 'coming-back', 'coming-back'],
    ['Can I start several sessions from one config?', 'first-config', 'first-config'],
    ['Please show me how to add a machine', 'machines', 'machines'],
  ] as const)('%s: keeps the features that hold the most of its words', (question, opened, answers) => {
    const hits = guideFind(question)!
    expect(hits[0]?.name).toBe(opened)
    expect(hits.map((h) => h.name)).toContain(answers)
    const most = Math.max(...GUIDE_NAMES.map((n) => held(n, question)))
    expect(most, 'no feature holds them all').toBeLessThan(askTokens(question).length)
    expect(most * 2, 'at least half of the words').toBeGreaterThanOrEqual(askTokens(question).length)
    for (const hit of hits) expect(held(hit.name, question), hit.name).toBe(most)
  })

  it('finds nothing where no feature holds half of the words', () => {
    expect(guideFind('zebra quagga colour')).toEqual([])
  })
})

/** Ordinary questions, each with the feature and the step Enter must open (null: a feature with no steps yet). */
const ASKED: readonly (readonly [string, GuideName, string | null])[] = [
  ['How do I add another account?', 'accounts', 'Add an account'],
  ['Which account is used for new sessions by default?', 'accounts', 'The default accounts'],
  ['How do I switch a tool off?', 'agent-tools', 'Switch one off'],
  ['Can I ask a question about the app?', 'ask', null],
  ['How do I turn on Codex?', 'assistants', 'Switch Codex on'],
  ['reject a mockup', 'canvas', 'Reject this version'],
  ['Can another assistant give a second opinion on my changes?', 'code-review', 'Ask for a review'],
  ['How do I get my sessions back after closing the app?', 'coming-back', null],
  ['What happens to my sessions after a crash?', 'coming-back', null],
  ['make my own button', 'command-buttons', 'Add a command button'],
  ['How many copilot credits have I used?', 'credits', 'The figure under the terminal'],
  ['How do I run many agents at once?', 'dynamic-workflows', 'Ask for one in a prompt'],
  ['Can I draw on a web page?', 'excalidraw', 'Freeze a web page'],
  ['How do I change the colour', 'first-config', 'Pick a colour'],
  ['which assistant', 'first-config', 'Choose the assistant'],
  ['How do I start another session?', 'first-config', 'Press New, then Config'],
  ['Can I start several sessions from one config?', 'first-config', 'Press New, then Config'],
  ['Do the checks of my pull request pass?', 'github', 'Its checks'],
  ['Run a new insights report', 'insights', 'Run it anew'],
  ['Where are my transcripts stored?', 'kept-and-sent', 'Conversations kept here'],
  ['Please show me how to add a machine', 'machines', 'Add a machine'],
  ['Where are my memory files?', 'memory', 'One memory'],
  ['Can sessions work as a team?', 'orchestration', 'The plan'],
  ['where does it run', 'remote-sessions', 'Choose where it runs'],
  ['How do I restart a session?', 'restart', 'Restart under the terminal'],
  ['resume a conversation', 'restart', 'Resume it'],
  ['How do I keep a note with a config?', 'saved-configs', 'Keep a note with it'],
  ['Move a config into a group', 'saved-configs', 'Move it to a group'],
  ['Will a new release break anything?', 'sentinel', 'One release'],
  ['Which processes are using my cpu?', 'services', 'What runs on this one'],
  ['what does the bell mean', 'session-marks', 'Needs you'],
  ['change the font size', 'settings', 'The size of the text'],
  ['How do I switch to dark mode?', 'settings', 'Dark or light'],
  ['How do I take a screenshot?', 'snap', null],
  ['how full is the context', 'status-line', 'How full the context is'],
  ['change the model', 'status-line', 'Pick another model'],
  ['when does my limit reset', 'status-line', 'When a limit resets'],
  ['switch to a different account', 'switch-account', 'Open it from the session'],
  ['What are the keyboard shortcuts?', 'tips', 'Keyboard shortcuts'],
  ['How much money have I spent?', 'tokenomics', 'What it has cost'],
  ['search old conversations', 'transcripts', 'Search them'],
  ['Where are my old conversations?', 'transcripts', 'Open Transcripts'],
  ['How do I open a web page inside a session?', 'web-page', 'Press Browser'],
  ['How do I send an email?', 'status-line', 'Which account it uses'],
]

describe('the questions people ask open the feature and the step that answer them', () => {
  it.each(ASKED)('%s', (question, feature, title) => {
    expect(opens(question)).toEqual([feature, title])
  })

  it('has a question for every feature of the guide', () => {
    expect(GUIDE_NAMES.filter((name) => !ASKED.some(([, feature]) => feature === name))).toEqual([])
  })

  // No feature answers this one. The list it gives may not be empty (a feature holds one of its two words), so what
  // heads it says nothing about sending: the step that says which account, by its email address, a session uses.
  it('a question no feature answers opens no step that would send anything', () => {
    expect(opens('How do I send an email?')).toEqual(['status-line', 'Which account it uses'])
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

  it('takes a word every object carries as a word like any other', () => {
    expect(formsOf('constructor')).toEqual(['constructor'])
    expect(() => guideFind('constructor of a session')).not.toThrow()
  })
})
