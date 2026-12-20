// Transcripts, not Logs (2.1.3-beta.42, #824): what is stored, and what finds the page by its old name, still works.
//
// The words changed; nothing stored did. A person who updates from 2.1.2 or from any beta keeps the tool bar they
// arranged, every setting of the old group, and a Feature Guide that finds the page whether they type the old word or
// the new one. Most cases here call what the app really calls (the store's own coercion, the readers a launch and a
// running session share, the guide's data) on a file as the earlier version wrote it. Two do not: the subagents case runs a
// small function written here, and the guide's filter is a copy of the page's two lines. Each is backed by a check of
// the source text (the launch binding's line, the page's filter lines), so a change to either fails here, but what runs
// in those two is the copy.
//
// Not covered, and why: a SAVED pinned page. Pages are in memory only since 2.1.3-beta.40 (page-tabs-not-saved.test.ts),
// so there is no stored page to come back; the view id `logs` and PAGE_ORDER are pinned by transcripts-word.test.ts.
// A saved ORDER of the session's tool buttons does not exist either (the five core tools stand in the order the bar
// draws them): what a saved bar holds is the list hidden everywhere and the lists hidden in one session.
import { describe, it, expect } from 'vitest'
import { coerceCommandBarUi, CORE_TOOL_IDS } from '../../../src/renderer/stores/commandBarStore'
import { providerIndexingOff, savedKeepDays } from '../../../src/shared/logs-retention'
import { shouldRegisterRun } from '../../../src/main/logging/should-register-run'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { trainingSteps } from '../../../src/renderer/training-steps'
import { PROVIDER_IDS } from '../../../src/shared/providers'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

describe('a saved tool bar keeps its id for the page button', () => {
  it('logs hidden everywhere and logs hidden in one session come back as they were saved', () => {
    const saved = { hiddenCoreTools: { everywhere: ['logs', 'snap'], bySession: { 's-1': ['logs'], 's-2': ['canvas', 'logs'] } }, barCollapsed: true }
    const state = coerceCommandBarUi(JSON.parse(JSON.stringify(saved)))
    expect(state.hiddenCoreTools.everywhere).toEqual(['logs', 'snap'])
    expect(state.hiddenCoreTools.bySession).toEqual({ 's-1': ['logs'], 's-2': ['canvas', 'logs'] })
    expect(state.barCollapsed).toBe(true)
    expect(CORE_TOOL_IDS).toContain('logs')
  })
})

// What 2.1.2 wrote: the switch and the notice. What 2.1.3-beta.41 wrote beside them: the assistants left out, the subagents
// switch and the age (loggingOffProviders, loggingSubagents, loggingKeepDays).
const FILE_212 = { loggingEnabled: true, loggingConsentSeen: true, loggingConsentVersion: 2 }
// The assistants, by the registry (the first and the second): the file leaves the second out.
const [FIRST, SECOND] = PROVIDER_IDS
const FILE_B41 = { loggingEnabled: false, loggingConsentSeen: true, loggingConsentVersion: 2, loggingOffProviders: [SECOND, 'a-later-assistant'], loggingSubagents: false, loggingKeepDays: 90 }

describe('a settings file of 2.1.2 and one of 2.1.3-beta.41 read the same under the new words', () => {
  it('on and off: a 2.1.2 file indexes, and the beta file with the switch off does not', () => {
    const run = { provider: FIRST as Parameters<typeof shouldRegisterRun>[0]['provider'] }
    expect(shouldRegisterRun(run, FILE_212)).toBe(true)
    expect(shouldRegisterRun(run, FILE_B41)).toBe(false)
    expect(shouldRegisterRun(run, { ...FILE_B41, loggingEnabled: true })).toBe(true)
  })

  it('the assistants: none left out in 2.1.2; the beta file leaves the second out and keeps an id it does not know', () => {
    expect(providerIndexingOff(FILE_212, SECOND)).toBe(false)
    expect(providerIndexingOff(FILE_B41, SECOND)).toBe(true)
    expect(providerIndexingOff(FILE_B41, FIRST)).toBe(false)
    expect(providerIndexingOff(FILE_B41, 'a-later-assistant')).toBe(true)
  })

  it('the age: Forever in 2.1.2, ninety days in the beta file, and an age this build does not know deletes nothing', () => {
    expect(savedKeepDays(FILE_212)).toBeNull()
    expect(savedKeepDays(FILE_B41)).toBe(90)
    expect(savedKeepDays({ loggingKeepDays: 45 })).toBeNull()
  })

  it('the subagents: on while nothing is saved, off when the file says false (the readers ask !== false)', () => {
    const read = (s: { loggingSubagents?: boolean }): boolean => s.loggingSubagents !== false
    expect(read(FILE_212 as { loggingSubagents?: boolean })).toBe(true)
    expect(read(FILE_B41)).toBe(false)
    const launch = readFileSync(resolve(__dirname, '../../../src/main/sessions/launch-bindings.ts'), 'utf8')
    expect(launch).toContain('settings.loggingSubagents === false')
  })
})

describe('the Feature Guide finds the page by the old word and the new one', () => {
  // FeatureGuidePage.tsx filters its reference sections by title and body, and its cards by title, summary, highlights and bullets.
  const q = (s: string): string => s.trim().toLowerCase()
  const knowledge = (query: string): string[] => APP_KNOWLEDGE_SECTIONS.filter((s) => s.title.toLowerCase().includes(q(query)) || s.body.toLowerCase().includes(q(query))).map((s) => s.id)
  const cards = (query: string): string[] => trainingSteps.filter((s) => [s.title, s.summary ?? '', ...(s.highlights ?? []), ...(s.bullets ?? [])].join(' ').toLowerCase().includes(q(query))).map((s) => s.id)

  it('the guide still filters that way (this test copies the two lines)', () => {
    const page = readFileSync(resolve(__dirname, '../../../src/renderer/components/FeatureGuidePage.tsx'), 'utf8')
    expect(page).toContain('APP_KNOWLEDGE_SECTIONS.filter((s) => s.title.toLowerCase().includes(q) || s.body.toLowerCase().includes(q))')
    expect(page).toContain("[s.title, s.summary ?? '', ...(s.highlights ?? []), ...(s.bullets ?? [])].join(' ').toLowerCase()")
  })

  for (const word of ['logs', 'logging', 'transcripts']) {
    it(`"${word}" finds the reference section that describes the page and the card that teaches it`, () => {
      expect(knowledge(word), 'reference section').toContain('pages')
      expect(cards(word), 'card').toContain('logs')
    })
  }

  it('the card is called Transcripts and says it was called Logs before 2.1.3', () => {
    const card = trainingSteps.find((s) => s.id === 'logs')!
    expect(card.title).toBe('Transcripts')
    expect(card.summary).toMatch(/called Logs before 2\.1\.3/)
    const pages = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'pages')!
    expect(pages.body).toMatch(/Transcripts \(called Logs before 2\.1\.3\)/)
  })
})
