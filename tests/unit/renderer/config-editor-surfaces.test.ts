/**
 * The words a user reads about the config editor (2.1.3-beta.39, lane CFG39):
 * the tips, the introductions, the Feature Guide and training text, the Ask
 * Conductor knowledge and the user guide name the editor's own parts, never the
 * parts of the session dialog it replaced. The review that found five such
 * leftovers after the build found them by reading; this reads them again, in the
 * files a user-facing sentence of the editor can live in. A phrase here is a
 * name of a screen or a row that no longer exists.
 */
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { REMOTE_ROUTE_STATES } from '../../../src/shared/remote-machines'

const ROOT = resolve(__dirname, '../../..')
/** Every introduction and showcase file under onboarding/, and the text files a user reads. */
const ONBOARDING = readdirSync(resolve(ROOT, 'src/renderer/onboarding'))
  .filter((n) => /\.tsx?$/.test(n))
  .map((n) => `src/renderer/onboarding/${n}`)
const SURFACES = [
  'src/renderer/tips-library.ts',
  'src/renderer/training-steps.ts',
  ...ONBOARDING,
  'src/shared/app-knowledge.ts',
  'docs/USER_GUIDE.md',
  'README.md',
]

/** A name of something the old dialog drew, with what the editor calls it now. */
const GONE: ReadonlyArray<readonly [RegExp, string]> = [
  [/New saved config/, 'New config'],
  [/connection cards?/i, 'the Machine row and the Persistent switch'],
  [/\bthe Runtime\b|\*Runtime\*|\bRuntime, and Advanced\b|under Runtime\b/, 'Runs on'],
  [/Advanced, After connecting/, 'More, Startup, After connecting'],
  [/Choose a preset in the session dialog/, 'Mode, under More, Permissions'],
  [/choose the \w+ card and an account/, 'choose the harness at the top, then a folder and an account'],
  [/\*\*Extra CLI arguments\*\*/, 'Arguments'],
  [/Extra CLI arguments/, 'Arguments'],
  [/After connecting, run/, 'After connecting'],
  [/(?:turn on|Mark it|Turn on) Allow Multi Spawn/, 'Multi spawn'],
  [/\bStarting model\b|\bStarting effort\b/, 'Model, Effort'],
]

describe('the surfaces name the config editor\'s own parts', () => {
  for (const file of SURFACES) {
    it(`${file} names none of the old dialog's screens or rows`, () => {
      const text = readFileSync(resolve(ROOT, file), 'utf8')
      const hits = GONE.flatMap(([re, now]) => {
        const m = re.exec(text)
        return m ? [`"${m[0]}" (now ${now}) near ${JSON.stringify(text.slice(Math.max(0, m.index - 30), m.index + 50))}`] : []
      })
      expect(hits).toEqual([])
    })
  }

  it('the Session configuration training step shows no picture of the old dialog', () => {
    const text = readFileSync(resolve(ROOT, 'src/renderer/training-steps.ts'), 'utf8')
    expect(text).not.toContain("screenshotFilename: 'step-session-options.jpg'")
    expect(text).not.toContain("screenshotFilename: 'step-terminal-configs.jpg'")
  })
})

// 2.1.3-beta.39 (lane CFG39B): a container has one place in this beta, the container rows under the Machine (Runs on,
// Engine, Name, Mode, Directory, Shell, Needs sudo). The Machine tray draws machines and This computer only, so no
// surface may say a container is a row of it. CFG39 PR 2 (held for beta.40) brings the rows back and lifts this.
describe('the surfaces say a container is set in the container rows (Runs on), not picked in the Machine tray', () => {
  const TRAY_CONTAINER: ReadonlyArray<RegExp> = [
    /machine\s*(?:›|&rsaquo;|\\u203a)\s*container/i,
    /(?:pick|choose|select)\w*\s+(?:a|the|its|your)\s+container\s+(?:in|from|under|on)\s+the\s+(?:Machine|tray)/i,
    /containers?\s+(?:is|are)\s+(?:an?\s+)?(?:indented\s+)?rows?\s+(?:in|under|of)\s+(?:the\s+)?(?:Machine|tray)/i,
  ]
  for (const file of [...SURFACES, 'src/renderer/changelog.ts', 'CHANGELOG.md']) {
    it(`${file} says no container is a row of the Machine tray`, () => {
      const text = readFileSync(resolve(ROOT, file), 'utf8')
      const hits = TRAY_CONTAINER.flatMap((re) => {
        const m = re.exec(text)
        return m ? [`"${m[0]}" near ${JSON.stringify(text.slice(Math.max(0, m.index - 30), m.index + 60))}`] : []
      })
      expect(hits).toEqual([])
    })
  }

  it('the Feature Guide and the container tip put Runs on under the Machine, where the container rows are', () => {
    const knowledge = readFileSync(resolve(ROOT, 'src/shared/app-knowledge.ts'), 'utf8')
    const tips = readFileSync(resolve(ROOT, 'src/renderer/tips-library.ts'), 'utf8')
    expect(knowledge).toContain('Runs on, under the Machine')
    expect(tips).toContain('**Runs on** row, under the Machine')
  })
})

// A config that names a machine the user has not added shows it as its own row in the Machine tray. The row's state
// word is the route's own (REMOTE_ROUTE_STATES.notAdded.state, "Needs helper"), the one the Machines page, the tab's toast and
// What's New say; the Feature Guide (and so Ask Conductor) must say the same word.
describe('the Feature Guide names the own machine row\'s state in the route\'s words', () => {
  it('says Needs helper (REMOTE_ROUTE_STATES.notAdded.state) for a config\'s own row, and not Not added', () => {
    const knowledge = readFileSync(resolve(ROOT, 'src/shared/app-knowledge.ts'), 'utf8')
    const word = REMOTE_ROUTE_STATES.notAdded.state
    expect(word).toBe('Needs helper')
    expect(knowledge).toContain(`shows it as its own row, ${word})`)
    expect(knowledge).not.toMatch(/its own row,\s*Not added/)
  })
})
