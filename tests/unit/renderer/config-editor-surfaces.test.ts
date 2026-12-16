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
  // CFG39 PR 2: a container is a row of the Machine tray (machine > container); its engine, mode, sudo and shell are its entry's.
  [/\bRuns on\b/, 'the machine > container row of the Machine tray'],
  [/Exec into running|Start stopped/, 'the container\'s entry (its mode)'],
  [/one-click Convert to the structured container rows/, 'Convert, which names the container under its machine'],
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
