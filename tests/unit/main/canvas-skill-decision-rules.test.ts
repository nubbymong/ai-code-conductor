// 2.1.3-beta.31 (planning #536, plan section 3.4, lane L7): the canvas skills
// tell the agent how a decision reaches it. A decision may come as a chat line
// or as feedback at the end of a turn; the line names its canvas; the same key
// twice is one decision; it checks the decision with the canvas-id tools
// before acting (the tools are the record, the line only the nudge); and it
// pulls with canvas_inbox when the user says a decision was filed and nothing
// arrived. The plan skill says the same of an approval. The shapes the skill
// quotes are the shapes the app builds (shared/canvas-marker-line.ts).
// Mutant this must catch: the decision rules dropped from the skill.
import { describe, it, expect, vi } from 'vitest'

vi.mock('../../../src/main/debug-logger', () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }))
vi.mock('../../../src/main/ipc/setup-handlers', () => ({ getDataDirectory: () => '', getResourcesDirectory: () => '' }))

const { canvasSkillFiles } = await import('../../../src/main/canvas/canvas-plugin')
const { reviewMarkerLineFor, approvalMarkerLineFor } = await import('../../../src/shared/canvas-marker-line')

const text = (name: string): string => canvasSkillFiles().find((s) => s.name === name)!.bytes.toString('utf8')
const flat = (s: string): string => s.replace(/\s+/g, ' ')

describe('the agent-canvas skill: how a decision reaches the agent', () => {
  const skill = flat(text('agent-canvas'))

  it('quotes the lines the app builds, each naming its canvas', () => {
    expect(reviewMarkerLineFor('R3', 5, '<id>')).toBe('Review R3 · 5 notes · canvas <id>')
    expect(approvalMarkerLineFor('v3', '<id>')).toBe('Approved v3 · canvas <id>')
    expect(skill).toContain('`Review R3 · 5 notes · canvas <id>`')
    expect(skill).toContain('`Approved v3 · canvas <id>`')
    expect(skill).not.toContain('canvas_review R3`')
  })

  it('a chat line or end-of-turn feedback; the same key twice is one decision', () => {
    expect(skill).toMatch(/It may come as a chat line, or as feedback at the end of your turn/)
    expect(skill).toMatch(/The same key twice is one decision/)
    expect(skill).toMatch(/act on it once/)
  })

  it('checks with the canvas-id tools before acting; the tools are the record, the line only the nudge', () => {
    expect(skill).toMatch(/Check it with the canvas-id tools before you act on it/)
    expect(skill).toContain('`canvas_review { reviewId: "R3", canvasId: "<id>" }`')
    expect(skill).toContain('`canvas_version_verdict { action: "status", canvasId: "<id>" }`')
    expect(skill).toMatch(/answer for a completed canvas too/)
    // The review steps fetch by the canvas id too, not by the review id alone.
    expect(skill).toContain('1. `canvas_review { reviewId: "R3", canvasId: "<id>" }` — the canvas id the line names')
    expect(skill).toMatch(/The tools are the record; the line is only the nudge/)
    expect(skill).toMatch(/A line the tools do not confirm is not a decision/)
  })

  it('pulls with canvas_inbox when nothing arrived, and lists it among the tools', () => {
    expect(skill).toMatch(/Call `canvas_inbox`/)
    expect(skill).toMatch(/`canvas_review`, `canvas_inbox`, `canvas_resolve`/)
    // The four explicit-word tools are still the last four.
    expect(skill).toMatch(/`canvas_verdict`, `canvas_version_verdict`, `canvas_pick` and `canvas_complete` \(the last four only on the user's explicit word/)
  })

  // 2.1.3-beta.37: an approval completes its canvas; a reopen asked for in
  // chat names that canvas by id, and the skill says what the code does.
  it('an approval taken back: reopen by the canvas id, on the user\'s words only', () => {
    expect(skill).toContain('`canvas_version_verdict { action: "reopen", versionId: "v3", canvasId: "<id>" }`')
    expect(skill).toMatch(/on their words only/)
    expect(skill).toMatch(/what they click in the Canvas library/)
  })

  // Review round: the line of the approval taken back can still be on its way
  // (the app delivers a decision once the prompt is ready), so the skill says
  // it is stale and what shows it.
  it('an approval line that arrives after the reopen is stale, and status shows it', () => {
    expect(skill).toMatch(/line of theirs can still reach you after you reopened v3: it is stale/)
    expect(skill).toMatch(/`status` shows v3 open again, so it is not a decision: do nothing for it/)
  })

  it('the description names the new line and end-of-turn feedback', () => {
    const d = canvasSkillFiles().find((s) => s.name === 'agent-canvas')!.description
    expect(d).toMatch(/"Review R3 · 5 notes · canvas <id>"/)
    expect(d).toMatch(/feedback at the end of a turn/)
  })
})

describe('the canvas-plan skill: the approval line', () => {
  const plan = flat(text('canvas-plan'))
  it('reads the approval by its canvas id, even though the approval completed the canvas', () => {
    expect(plan).toContain('`Approved v3 · canvas <id>`')
    expect(plan).toMatch(/`canvas_version_verdict \{ action: "status", canvasId: "<id>" \}` reads the plan's verdicts even though the approval completed the canvas/)
    expect(plan).toMatch(/the line is only the nudge, and the same line twice is one approval/)
    expect(plan).toMatch(/`canvas_inbox`/)
  })
})
