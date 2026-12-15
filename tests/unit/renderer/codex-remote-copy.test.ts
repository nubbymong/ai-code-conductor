// 2.1.3-beta.25 plan phase 2, review fix round 1 (aicc_planning#481): a Codex
// config runs on a Linux machine through the session helper (a preview, off
// by default), so no text a user reads may still say Codex runs on this
// computer only, that SSH configs stay on Claude, or that the session dialog
// turns its SSH options off for Codex. Each surface is read as its source
// text: the tips library, the Feature Guide cards, the onboarding notes, the
// guided tour, Hello Codex, the 2.1.1 showcase page, app-knowledge (the
// Feature Guide reference and what Ask Conductor reads), the user guide and
// the README. The changelog is the release record and is not read.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(__dirname, '../../..')

const SURFACES = [
  'src/renderer/tips-library.ts',
  'src/renderer/training-steps.ts',
  'src/renderer/onboarding/AssistantsStep.tsx',
  'src/renderer/onboarding/CodexReconfirmPage.tsx',
  'src/renderer/components/GuidedTour.tsx',
  'src/renderer/onboarding/hello-codex.ts',
  'src/renderer/onboarding/showcase-pages.ts',
  'src/shared/app-knowledge.ts',
  'docs/USER_GUIDE.md',
  'README.md',
]

/** What each surface said before Codex ran on another machine. */
const STALE: RegExp[] = [
  /Codex (?:sessions )?runs? on this computer only in this release/i,
  /SSH configs stay on Claude/i,
  /SSH options are off for Codex/i,
  /turns? (?:its|the) SSH options off for Codex/i,
  /Codex sessions run locally, not over SSH/i,
  /Local sessions only (?:for now|in this release)/i,
  /'Codex, on this computer'/,
]

describe('no user-facing text says Codex runs on this computer only', () => {
  for (const file of SURFACES) {
    it(`${file} says nothing of the kind`, () => {
      // Lines folded, as a wrapped Markdown paragraph reads.
      const text = readFileSync(resolve(ROOT, file), 'utf8').replace(/\s+/g, ' ')
      for (const re of STALE) expect(text, String(re)).not.toMatch(re)
    })
  }

  it('the onboarding notes, the tour, the tips library and the Feature Guide say where Codex runs now', () => {
    const read = (file: string) => readFileSync(resolve(ROOT, file), 'utf8').replace(/\s+/g, ' ')
    // 2.1.3-beta.30 (plan section 7, L9): the remote preview runs in the app on every system, and on a Windows machine too.
    // 2.1.3-beta.38 (the remote cutover, ADR-046): no remote sessions setting, so no "off by default"; the words below are the cutover's.
    const NOTE = 'Codex sessions run on this computer, or on another machine through the session helper (a preview).'
    expect(read('src/renderer/onboarding/AssistantsStep.tsx')).toContain(NOTE)
    expect(read('src/renderer/onboarding/CodexReconfirmPage.tsx')).toContain(NOTE)
    expect(read('src/renderer/tips-library.ts')).toContain('On another machine, a Codex config runs through the session helper only (a preview), on a Linux or Windows machine you added')
    expect(read('src/renderer/training-steps.ts')).toContain('Codex sessions run on this computer, and, as a preview, on another machine through the session helper')
    expect(read('src/renderer/onboarding/showcase-pages.ts')).toContain('Codex sessions run here, and on another machine through the session helper as a preview.')
    expect(read('docs/USER_GUIDE.md')).toContain('A Codex session never takes the usual SSH path')
  })
})
