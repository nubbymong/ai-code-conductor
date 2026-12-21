/**
 * 2.1.3-beta.42 (lane MACP41, stage 8, #814): what the public texts about the Machines page's Setup section say (the Feature Guide
 * paragraph Ask Conductor reads, the changelog line, the guided tour's highlight, the lane's fragment). Each says only what the page
 * does, in the page's words. PURE: reads the texts.
 */
import { describe, it, expect } from 'vitest'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'

/** The Feature Guide paragraph "What a machine needs", whole (to the end of its line). */
const knowledge = (): string => {
  for (const s of APP_KNOWLEDGE_SECTIONS) {
    const body = JSON.stringify(s)
    const at = body.indexOf('What a machine needs (part of')
    if (at >= 0) {
      const end = body.indexOf('\\n', at)
      return body.slice(at, end < 0 ? undefined : end)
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
