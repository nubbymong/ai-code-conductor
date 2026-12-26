/**
 * 2.1.3-beta.42 (lane MACP41, stage 8, #814): what the public texts about the Machines page's Setup section say (the Feature Guide
 * paragraph Ask Conductor reads, the changelog line, the Feature Guide card's highlight, the lane's fragment). Each says only what the page
 * does, in the page's words. PURE: reads the texts.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect } from 'vitest'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'

const ROOT = path.resolve(__dirname, '../../..')
const read = (file: string): string => fs.readFileSync(path.join(ROOT, file), 'utf8')
/** The line of a file that holds a sentence (one line of the changelog, of the Feature Guide's cards). */
const lineWith = (file: string, sentence: string): string => {
  const hits = read(file).split(/\r?\n/).filter((l) => l.includes(sentence))
  if (hits.length !== 1) throw new Error(`${file}: ${hits.length} lines hold "${sentence}"`)
  return hits[0]
}

/** The Feature Guide paragraph "What a machine needs", whole (to the end of its line). */
const knowledge = (): string => {
  for (const s of APP_KNOWLEDGE_SECTIONS) {
    const body = JSON.stringify(s)
    // The paragraph's own start: other paragraphs point to it by name.
    const at = body.indexOf('\\nWhat a machine needs. ')
    if (at >= 0) {
      const end = body.indexOf('\\n', at + 2)
      return body.slice(at + 2, end < 0 ? undefined : end)
    }
  }
  throw new Error('the paragraph is not in the guide')
}

describe('the Feature Guide paragraph about what a machine needs', () => {
  // Review of stage 8, MINOR 3: Ask Conductor reads this paragraph, so a Mac laptop's route is in it, not only in a hover on the page.
  it('names the Mac laptop\'s place as well as the desktop Mac\'s', () => {
    const text = knowledge()
    expect(text).toMatch(/System Settings, Energy, Prevent automatic sleeping when the display is off/)
    expect(text).toMatch(/laptop[^.]*System Settings, Battery, Options[^.]*Prevent automatic sleeping on power adapter when the display is off/)
  })
})

// Review of stage 8, NIT 5: Check again runs the machine's Check (RemoteMachines.check, then checkBody, then provision), which can put
// this build's helper on the machine and sweep earlier copies. "Changes nothing on it" overclaimed, in public text and in what Ask
// Conductor says. What is true is that it changes no setting there.
describe('what is said of Check again', () => {
  const SAYS = {
    'the Feature Guide paragraph': knowledge(),
    'the changelog line': lineWith('src/renderer/changelog.ts', 'A machine you added now says what it is missing'),
    'CHANGELOG.md': lineWith('CHANGELOG.md', 'A machine you added now says what it is missing'),
    'the guided tour highlight': lineWith('src/renderer/training-steps.ts', '**Setup**, first in the bar'),
    'the fragment': read('CONTEXT.d/2026-12-21-macp41-stage8-setup-rows.md'),
    'the section\'s own comment': read('src/renderer/components/machines/SetupParts.tsx'),
  }

  it.each(Object.entries(SAYS))('%s says Check again runs the Check and changes no setting, never that it changes nothing', (_where, text) => {
    expect(text).toMatch(/Check again/)
    expect(text).toMatch(/changes no setting/)
    expect(text).not.toMatch(/changes nothing (on|there)/)
  })
})
