/**
 * The user-facing surfaces of the Orchestration preview (2.1.3-beta.39, PREV39
 * PR 2): what a user reads about the page that was Cloud Agents. The
 * changelog is the only one of these with a CI guard of its own (it must match
 * CHANGELOG.md); the Feature Guide reference, the tip, the guide's rail card,
 * the README, the user guide and the feature request form drift without one, so
 * each is read here. PRIVACY.md needs nothing: the preview makes no request and
 * reads nothing but the saved list, and its cloud agents sentence stays true.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { changelog } from '../../../src/renderer/changelog'
import { chapters } from '../../../src/renderer/components/orchestration-preview/scenario'

const repo = (p: string) => readFileSync(resolve(__dirname, '../../..', p), 'utf8')
const flat = (s: string) => s.replace(/\s+/g, ' ')
const section = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body
const beta39 = () => changelog.find((e) => e.version === '2.1.3-beta.39')!

describe('the Feature Guide reference (what Ask Conductor knows)', () => {
  it('names the page, its eight chapters in order, that its data is a sample, and Earlier agents in its header', () => {
    const body = section('pages')
    expect(body).toContain('The Orchestration preview is first on the left rail')
    expect(body).toContain(chapters.map((c) => c.label).slice(0, 7).join(', ') + ' and ' + chapters[7].label)
    expect(body).toMatch(/drawn from sample data/)
    expect(body).toContain('Earlier agents, with its count, is in the preview\'s header beside Close')
    expect(body).not.toContain('sits under the page\'s line')
    expect(body).not.toMatch(/The Cloud Agents page says so/)
  })

  it('the Machines section names the page in the first rail group', () => {
    const body = section('machines')
    expect(body).toContain('in the first group with the Orchestration preview, Insights and Tokenomics')
    expect(body).not.toMatch(/first group with Cloud Agents/)
  })
})

describe('the tip', () => {
  const tips = TIPS_LIBRARY.filter((t) => JSON.stringify(t).includes('Orchestration preview'))

  it('is one tip, short enough for its pill, with no button that goes to the retired view id', () => {
    expect(tips.map((t) => t.id)).toEqual(['tip.orchestration-preview'])
    const primary = tips[0].variants.primary
    expect(primary.shortText.length).toBeLessThanOrEqual(60)
    expect(primary.actionTarget).toBeUndefined()
    expect(primary.body).toMatch(/eight chapters/)
    expect(primary.body).toMatch(/sample data/)
  })
})

describe('the features page, the user guide and the feature request form', () => {
  it('say what the page is, and keep the cloud agents sentence', () => {
    const readme = repo('docs/features.md')
    expect(readme).toMatch(/^- \*\*Orchestration preview\*\* — the first page on the left rail, where Cloud Agents was: a guided walkthrough of an orchestrated project in eight chapters/m)
    expect(readme).toMatch(/Cloud agents is being replaced in a later version with new features: in this version no agent starts, and the agents you saved are kept for it, listed read-only by \*\*Earlier agents\*\* in the preview's header\./)
    for (const page of [readme, repo('README.md')]) expect(page).not.toMatch(/\*\*Cloud Agents\*\* — being replaced/)
    const guide = flat(repo('docs/USER_GUIDE.md'))
    expect(guide).toContain('**Orchestration preview** is the first page on the left rail, where Cloud Agents was')
    expect(guide).toContain('**Earlier agents**, with its count, is in the preview\'s header')
    expect(guide).not.toContain('sits under the page\'s line')
    expect(repo('.github/ISSUE_TEMPLATE/feature_request.yml')).toMatch(/^ {8}- Orchestration preview\r?$/m)
  })
})

describe('the other places that named the page', () => {
  it('the Font & Size hint for Panels names the pages that read it: no Cloud Agents (the preview sets its own sizes), and Agent tools where it read Vision', () => {
    const settings = repo('src/renderer/components/SettingsPage.tsx')
    const hint = /key: 'panels', label: 'Panels', hint: '([^']*)'/.exec(settings)![1]
    expect(hint).not.toMatch(/Cloud Agents|Vision/)
    expect(hint).toContain('Agent tools')
    for (const comment of [repo('src/renderer/components/PageFrame.tsx')]) expect(comment).not.toMatch(/Cloud Agents|Vision/)
  })
})

describe('the 2.1.3-beta.39 entry of the changelog', () => {
  it('says what the page is, and where Earlier agents now is', () => {
    const said = beta39().changes.map((c) => c.description)
    expect(said.filter((d) => d.startsWith('The Cloud Agents page is now the Orchestration preview')).length).toBe(1)
    const earlier = said.filter((d) => /Earlier agents/.test(d))
    expect(earlier.length).toBe(1)
    expect(earlier[0]).toContain('in the header of the Orchestration preview')
    expect(earlier[0]).not.toContain('under the page\'s line')
  })

  it('says nothing a user cannot act on: no word of how it is drawn or when its code loads', () => {
    const page = beta39().changes.map((c) => c.description).find((d) => d.startsWith('The Cloud Agents page is now the Orchestration preview'))!
    expect(page).not.toMatch(/WebGL|falls back|flat paths|loads when/i)
    expect(repo('CHANGELOG.md')).not.toMatch(/It draws with WebGL|loads when you first open the page/)
  })

  it('is in CHANGELOG.md as well (npm run changelog)', () => {
    const md = repo('CHANGELOG.md')
    expect(md).toContain('The Cloud Agents page is now the Orchestration preview')
    expect(md).toContain('in the header of the Orchestration preview')
  })
})
