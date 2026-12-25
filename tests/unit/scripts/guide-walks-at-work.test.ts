/**
 * [host] What the walks of assistants at work and of things outside the window
 * ring, say and do, step by step (src/shared/guide/walks). The rules every walk
 * keeps are walk-files.test.ts; these are the ones a single step holds because
 * of what its own sentence says.
 */
import { describe, it, expect } from 'vitest'
import { GUIDE_WALKS, type GuideName, type PartRef, type WalkStep } from '../../../src/shared/guide'

function step(walk: GuideName, title: string): WalkStep {
  const found = GUIDE_WALKS[walk].steps.find((s) => s.title === title)
  if (!found) throw new Error(`${walk} has no step "${title}"`)
  return found
}

/** What finds a part, short. */
const named = (p: PartRef) => [p.testid ?? p.label ?? p.button ?? p.section ?? p.map, p.text].filter(Boolean).join(':')

/** Each ring of a step, as the parts it goes round. */
const rings = (s: WalkStep) => (s.shows ?? []).map((r) => [r, ...(r.with ?? [])].map(named))

describe('one ring goes round all a sentence is about', () => {
  it('code review: the two review tools are one ring', () => {
    expect(rings(step('code-review', 'Reviews are a tool'))).toEqual([['tool-codex-review', 'tool-claude-review']])
  })

  it('assistants: both Codex accounts are one ring', () => {
    expect(rings(step('assistants', 'Its accounts are signed in'))).toEqual([['accounts-row:website', 'accounts-row:reviews']])
  })
})
