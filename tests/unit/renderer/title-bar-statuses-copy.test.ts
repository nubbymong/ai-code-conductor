// 2.1.3-beta.40 (lane STAT40, PR 2): the user-facing surfaces say what the fold does. The changelog guard checks only that
// CHANGELOG.md is in sync with changelog.ts; the others have no guard, so this pins what each must say about the Statuses
// button, its fly-out, the pins and the news that slides out, and what each must NOT promise (the setup step and the
// Settings row are PR 3, not here).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { trainingSteps } from '../../../src/renderer/training-steps'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
const read = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const section = (id: string): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)
const tip = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)
const tipText = (id: string): string => flat(JSON.stringify(tip(id)?.variants ?? {}))
const card = (id: string): string => flat(JSON.stringify(trainingSteps.find((s) => s.id === id)))

const entry = changelog.find((e) => e.version === '2.1.3-beta.40')!
const descriptions = (): string => entry.changes.map((c) => flat(c.description)).join('\n')

describe('the changelog entry', () => {
  it('names the Statuses button, its pins and the news that slides out, and what a new install and an update get', () => {
    const text = descriptions()
    expect(text).toContain('The title bar has a Statuses button, just left of the theme toggle')
    expect(text).toContain('a pin on each')
    expect(text).toContain('slides out beside the button only when it has news')
    expect(text).toContain('never as a toast')
    expect(text).toContain('A new install starts folded; an install that is updated keeps every group on the bar until you unpin one')
  })

  it('says Sentinel remembers what it has shown, and promises no setup step or Settings row yet', () => {
    const text = descriptions()
    expect(text).toContain('Sentinel remembers which findings you have opened it on')
    expect(text).toContain('the newest 200')
    expect(text).not.toMatch(/setup (page|step)|Settings row|in Settings, General, under Status/i)
  })
})

describe('the Feature Guide and Ask Conductor', () => {
  it('Services says the Statuses button holds the groups, and when its part slides out', () => {
    const services = section('services')
    expect(services).toContain('a Statuses button, just left of the theme toggle, holds them')
    expect(services).toContain('only for Down, Degraded, Fallback or Slow, never for Starting or Restarting')
    expect(services).toContain('An update keeps every group pinned; a new install starts with none pinned')
  })

  it('Sentinel says its part slides out for a new breaking finding or a check that could not run, and goes back when opened', () => {
    const sentinel = section('sentinel')
    expect(sentinel).toContain('slides out only for a new breaking finding or a check that could not run')
    expect(sentinel).toContain('goes back once you have opened Sentinel')
    expect(sentinel).toContain('the Statuses button\'s dot stays as red as the finding is')
  })
})

describe('the tips', () => {
  it('has a tip for the Statuses button, which a user would not find alone', () => {
    const t = tip('tip.title-bar-statuses')
    expect(t).toBeDefined()
    expect(t!.variants.primary.title).toBe('The Statuses Button')
    const text = tipText('tip.title-bar-statuses')
    expect(text).toContain('Statuses')
    expect(text).toContain('pin')
    expect(text).toContain('slides out')
    expect(t!.variants.primary.focusHint).toContain('Title bar')
  })

  it('has one tip with that id, and the Services and Sentinel tips say where the parts are when folded', () => {
    expect(TIPS_LIBRARY.filter((x) => x.id === 'tip.title-bar-statuses')).toHaveLength(1)
    expect(tipText('tip.services-panel')).toContain('When the bar is folded, Services slides out only for Down, Degraded, Fallback or Slow')
    expect(tipText('tip.sentinel')).toContain('When the bar is folded, Sentinel slides out only for a new breaking finding or a check that could not run')
  })
})

describe('the review round of the fold', () => {
  it('the tips that send a user to Services, Sentinel or its count say where they are while the bar is folded: the Statuses list', () => {
    for (const id of ['tip.services-panel', 'tip.sentinel', 'tip.sentinel-mark', 'tip.tokenomics-service']) {
      const text = tipText(id)
      expect(text, id).toContain('**Statuses** list')
    }
    expect(tipText('tip.tokenomics-service')).not.toContain('the pill in the title bar')
    expect(tipText('tip.sentinel')).not.toContain('Press **Sentinel** in the title bar to open it')
  })

  it('the changelog says the seen list is remembered across restarts (it is in the app\'s own record, not the settings file), and where an assistant\'s count is', () => {
    const text = descriptions()
    expect(text).toContain('The list is remembered across restarts, the newest 200')
    expect(text).not.toContain('kept in the app\'s settings file')
    expect(text).toContain('Sentinel\'s count on its logo is in its row of the list')
    // CHANGELOG.md is generated from it, and is in sync (the changelog guard); the sentence is there too.
    expect(read('CHANGELOG.md')).toContain('The list is remembered across restarts, the newest 200')
  })
})

describe('the training cards', () => {
  it('the Settings card and the Sentinel card say where the statuses are', () => {
    expect(card('settings')).toContain('the **Statuses** button')
    expect(card('settings')).toContain('Title bar → Statuses')
    expect(card('sentinel')).toContain('slides out of a folded bar')
  })

  it('no card carries a version above the 2.1.1 the others are pinned at (a higher one would raise the training version)', () => {
    const versions = trainingSteps.map((s) => s.sinceVersion)
    expect(versions.some((v) => v.includes('beta.40'))).toBe(false)
  })
})

describe('the README', () => {
  it('has a Statuses line, and says the Sentinel part slides out of a folded bar', () => {
    const readme = read('README.md')
    expect(readme).toContain('**Title bar statuses** — one Statuses button, just left of the theme toggle')
    expect(readme).toContain('a pin on each')
    expect(readme).toContain('slides out of a folded bar')
  })
})
