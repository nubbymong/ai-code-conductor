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
    expect(own[0]).toMatch(/Workaround: right-click .* taskbar .* Close window, then do it once more/)
    expect(own[0]).toContain('2.1.3-beta.33 to 2.1.3-beta.39')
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
