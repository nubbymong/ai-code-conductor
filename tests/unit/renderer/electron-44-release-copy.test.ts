// 2.1.3-beta.40, lane ELEC40 (issue #816): a window that drew and took no click
// and no key after a few starts in a thousand, from beta.33 to beta.39, all on
// Electron 45. The app is on Electron 44 again. What a user reads about it is
// held here: the fix is the first change of the beta.40 entry, it says what
// they saw, since when and what they had to do, and nothing a user reads calls
// the app's engine 45 any more except beta.33's own entry, which is history.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'

const ROOT = resolve(__dirname, '../../..')
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8').replace(/\r\n/g, '\n')

describe('2.1.3-beta.40: the window that took no click', () => {
  const entry = changelog.find((e) => e.version === '2.1.3-beta.40')

  it('is the first change of the entry, a fix, in a user\'s words: what was seen, since when, and the engine it was', () => {
    const first = entry?.changes[0]
    expect(first?.type).toBe('fix')
    expect(first?.description).toMatch(/ignore every click and key/)
    expect(first?.description).toContain('since 2.1.3-beta.33')
    expect(first?.description).toContain('Electron 44')
    expect(first?.description).not.toMatch(/Chromium|DevTools|renderer|Playwright|#\d/)
  })

  // Measured on 44.13.3 after the move (the lane's fragment): one start in 7,159 on Windows still did it. So no text says it is gone.
  it('says the fault is rarer, not gone, and where the way out of it is', () => {
    const d = entry!.changes[0].description
    expect(d).toContain('much rarer but not gone')
    expect(d).toContain('Known issues')
    expect(d).not.toMatch(/was not seen|no longer|never|every started window/)
  })

  it('the known issues name it once, with a way out that needs no click in the window', () => {
    const body = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body
    const own = body.split('\n\n').filter((p) => p.includes('ignore every click and key'))
    expect(own).toHaveLength(1)
    expect(own[0]).toContain('Windows')
    expect(own[0]).toContain('2.1.3-beta.33 to 2.1.3-beta.39')
  })

  // What the close coordinator and the page do: with no session open the first close asks nothing and closes the app, with
  // one open it asks a question that window cannot take an answer to, and the second close goes through.
  it('the way out is right with a question and without one: one Close window, and a second only if the app is still there', () => {
    const own = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body.split('\n\n').find((p) => p.includes('ignore every click and key'))!
    expect(own).toMatch(/Workaround: right-click the app's button in the taskbar and press Close window; if the app is still there, do it once more/)
    expect(own).toMatch(/With no session open the first closes the app and leaves your saved tabs as they were; with one open it asks a question/)
  })

  // 7,159 starts mixed two commits and a loop driven by a test tool; the arm most like a person's start had 3,228. And on an
  // ordinary start the saved tabs wait for the Resume question, so no session is running in such a window.
  it('neither text counts to a number the runs do not hold, or says that sessions run in such a window', () => {
    const own = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body.split('\n\n').find((p) => p.includes('ignore every click and key'))!
    // Beta.40's entry says what was measured then. The known issue says what has been measured since, by version: 2.1.3-beta.44, before the look
    // at its start was added, gave 12 of 5,118, 37 of 5,751 and 21 of 1,643 starts in three runs (issue 816, ADR-064 as amended).
    expect(entry!.changes[0].description).toContain('once in several thousand test starts')
    expect(own).toContain('how rare differs by version: once in several thousand test starts in some, a few times in a thousand in others')
    for (const text of [own, entry!.changes[0].description]) {
      expect(text).not.toMatch(/7,000|its sessions (ran|run)|of this version/)
    }
  })

  it('CHANGELOG.md carries the same sentence', () => {
    expect(read('CHANGELOG.md')).toContain(entry!.changes[0].description)
  })

  it('no surface a user reads says the app is on Electron 45, but beta.33\'s own entry', () => {
    expect(read('README.md')).not.toContain('Electron 45')
    expect(JSON.stringify(APP_KNOWLEDGE_SECTIONS)).not.toContain('Electron 45')
    expect(JSON.stringify(TIPS_LIBRARY)).not.toContain('Electron 45')
    const says = changelog.filter((e) => [e.highlights ?? '', ...e.changes.map((c) => c.description)].join(' ').includes('Built on Electron 45'))
    expect(says.map((e) => e.version)).toEqual(['2.1.3-beta.33'])
  })
})
