// The one way of finding (2.1.3-beta.45, GUIDE45; src/shared/guide/search.ts):
// the words the Feature Guide's field and Ask Conductor's guide text compare,
// and the step a typed question opens. The questions are the approved page's.
import { describe, it, expect } from 'vitest'
import { guideFind, guideListed, askTokens, holds, holdsAny, wordsOf, formsOf } from '../../../src/shared/guide/search'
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

  it('finds a feature by its words where none of its steps holds them, after the steps that answer', () => {
    let tried = 0
    for (const name of GUIDE_NAMES) {
      const walk = GUIDE_WALKS[name]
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
    ['How do I get my sessions back after closing the app?', 'coming-back'],
  ] as const)('%s', (question, feature) => {
    const hits = guideFind(question)!
    expect(hits[0]?.name).toBe(feature)
    expect(hits[0].step, 'a step of it opens').not.toBeNull()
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

/** Ordinary questions, each with the feature and the step Enter must open. */
const ASKED: readonly (readonly [string, GuideName, string])[] = [
  ['How do I add another account?', 'accounts', 'Add an account'],
  ['Which account is used for new sessions by default?', 'accounts', 'The default accounts'],
  ['How do I switch a tool off?', 'agent-tools', 'Switch one off'],
  ['Can I ask a question about the app?', 'ask', 'Press Ask Conductor'],
  ['How do I turn on Codex?', 'assistants', 'Switch Codex on'],
  ['reject a mockup', 'canvas', 'Reject this version'],
  ['Can another assistant give a second opinion on my changes?', 'code-review', 'Ask for a review'],
  ['How do I get my sessions back after closing the app?', 'coming-back', 'Your sessions come back'],
  ['What happens to my sessions after a crash?', 'coming-back', 'Your sessions come back'],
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
  ['How do I take a screenshot?', 'snap', 'Press Snap'],
  ['how full is the context', 'status-line', 'How full the context is'],
  ['change the model', 'status-line', 'Pick another model'],
  ['when does my limit reset', 'status-line', 'When a limit resets'],
  ['switch to a different account', 'switch-account', 'Open it from the session'],
  ['What are the keyboard shortcuts?', 'tips', 'Keyboard shortcuts'],
  ['How much money have I spent?', 'tokenomics', 'What it has cost'],
  ['search old conversations', 'transcripts', 'Search them'],
  ['Where are my old conversations?', 'transcripts', 'Open Transcripts'],
  ['How do I open a web page inside a session?', 'web-page', 'Press Browser'],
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

// The list at the left has a second way in: while no word typed has four letters a name still being written is found
// by its start, and with a longer word the list keeps to the rows that show a word typed.
describe('the list while the field is typed in', () => {
  /** The guides listed, in the order the list shows them, or null where the topics stay. */
  const listed = (query: string): GuideName[] | null => {
    const names = guideListed(query)
    return names && GUIDE_NAMES.filter((n) => names.has(n))
  }
  /** The guides of guideFind, which Enter goes by, best first; equal scores stand in the topics' order. Ask Conductor does
   *  not call it (it shares only the word rules), so nothing here holds its material. */
  const found = (query: string): string => [...new Set((guideFind(query) ?? []).map((h) => h.name))].join(' ')

  it.each<[string, GuideName[] | null, string]>([
    ['a', ['ask', 'canvas', 'accounts', 'switch-account', 'credits', 'coming-back', 'agent-tools'], ''],
    ['acc', ['accounts', 'switch-account'], ''],
    ['mac', ['remote-sessions'], 'switch-account excalidraw accounts'],
    ['ssh', ['machines'], 'machines'],
    ['ss', null, ''],
    ['how do i', null, ''],
    ['account', ['status-line', 'accounts', 'switch-account', 'tokenomics'], 'accounts switch-account assistants insights status-line tokenomics code-review machines first-config credits saved-configs memory settings orchestration ask restart transcripts'],
    ['kubernetes', [], ''],
    // A longer word that starts with what is typed shows it: the list does not jump while "account" is being typed.
    ['acco', ['status-line', 'accounts', 'switch-account', 'tokenomics'], 'accounts switch-account assistants insights status-line tokenomics code-review machines first-config credits saved-configs memory settings orchestration ask restart transcripts'],
    // A word the app takes for the typed one ("machine" for "computer") shows it too.
    ['computer', ['machines', 'remote-sessions', 'orchestration', 'services', 'kept-and-sent'], 'machines remote-sessions orchestration services transcripts coming-back first-config memory web-page kept-and-sent'],
    // Where no row's name or line shows a typed word, the list is guideFind's own.
    ['effort', ['first-config', 'status-line', 'assistants'], 'status-line first-config assistants'],
  ])('%s', (query, names, asFound) => {
    expect(listed(query)).toEqual(names)
    expect(found(query)).toBe(asFound)
  })

  it('leaves the topics where nothing is typed, and where only signs are', () => {
    for (const query of ['', '   ', '?!']) expect(guideListed(query), JSON.stringify(query)).toBeNull()
  })

  it('takes a small word in a name only where the name starts with it', () => {
    // "and" and "another" stand inside names; "What is kept and sent" starts with "what".
    expect(listed('an')).toBeNull()
    expect(listed('wha')).toEqual(['kept-and-sent'])
    expect(listed('what is')).toEqual(['kept-and-sent'])
    expect(listed('ses ma')).toEqual(['session-marks', 'remote-sessions'])
  })

  it('holds the answer Enter opens, for every question people ask', () => {
    expect(ASKED.filter(([question]) => !guideListed(question)?.has(guideFind(question)![0].name)).map(([question]) => question)).toEqual([])
  })
})
