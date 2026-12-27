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
const named = (p: PartRef) => [p.testid ?? p.label ?? p.button ?? p.section ?? p.sketch ?? p.map, p.text].filter(Boolean).join(':')

/** Each ring of a step, as the parts it goes round. */
const rings = (s: WalkStep) => (s.shows ?? []).map((r) => [r, ...(r.with ?? [])].map(named))

describe('one ring goes round all a sentence is about', () => {
  it('code review: the two review tools are one ring', () => {
    expect(rings(step('code-review', 'Reviews are a tool'))).toEqual([['tool-codex-review', 'tool-claude-review']])
  })

  it('assistants: both Codex accounts are one ring', () => {
    expect(rings(step('assistants', 'Its accounts are signed in'))).toEqual([['accounts-row:website', 'accounts-row:reviews']])
  })

  it.each(['Under a Codex session', 'Under a Claude Code session'])('assistants, %s: the context is one ring over its figure, meter and percentage', (title) => {
    const s = step('assistants', title)
    expect(rings(s)).toEqual([['strip-account-pill'], ['strip-context-figure', 'strip-context']])
    for (const name of s.view) expect(GUIDE_WALKS.assistants.views![name].parts.map((p) => (p === 'window' ? p : named(p)))).toContain('strip-context-figure')
  })
})

describe('the GitHub panel: a ring goes round the whole section a step is about', () => {
  it.each([
    ['Your branch and its changes', 'localGit'],
    ['The pull request', 'activePR'],
    ['Its checks', 'ci'],
    ['Its reviews', 'reviews'],
  ])('%s: the section %s, from its heading to its last row', (title, section) => {
    expect(rings(step('github', title))).toEqual([[`github-section-${section}`]])
  })

  it('the pull request step names Open in GitHub, the pointer on it', () => {
    const s = step('github', 'The pull request')
    expect(s.says).toContain('Open in GitHub')
    expect(s.acts.map((a) => [a.do, a.target && named(a.target)])).toEqual([['rest', 'github-open-pr']])
  })

  // With nothing but a wait the pointer stayed on the step before's row.
  it('the reviews step rests on its own heading', () => {
    expect(step('github', 'Its reviews').acts.map((a) => [a.do, a.target && named(a.target)])).toEqual([['rest', 'github-toggle-reviews']])
  })
})

describe('AI credits: a step is only true when what it says is on the screen', () => {
  // The list's own column word is on the screen only with the list open: keys
  // that missed it left the step green on the popup that was already there. The
  // press is the mouse's, so no focus frame is in the picture.
  it('what each model used: one press on the list’s line, and the open list', () => {
    const s = step('credits', 'What each model used')
    expect(s.acts.map((a) => [a.do, a.target && named(a.target), a.at?.length])).toEqual([['press', 'ai-usage-popover', 2]])
    expect(s.acts[0].expect).toEqual({ file: 'src/renderer/components/AiUsagePopover.tsx', testid: 'ai-usage-popover', has: 'Covered' })
  })

  // The walk's strip has readings turned off (before/credits and its state), so
  // the sentence speaks of the figure where the line has room for it.
  it('the figure step promises the figure where the line has room', () => {
    expect(step('credits', 'The figure under the terminal').says).toBe('With room on the status line, it shows GitHub Copilot\'s figure: the credits used this month.')
  })
})

describe('assistants: the last step says what the line holds', () => {
  it('names the account, the context, the model and the effort', () => {
    expect(step('assistants', 'Under a Claude Code session').says).toBe('The same line under a Claude Code session: its own account, context, model and effort.')
  })
})

// The sentence names the rectangle and red. Without a ring of its own the step
// ringed the drag's target, which is the whole drawing surface.
describe('the Excalidraw walk: draw on it', () => {
  it('rings the rectangle tool and the red pick, each alone, and not the drawing surface', () => {
    expect(rings(step('excalidraw', 'Draw on it'))).toEqual([['rectangle'], ['red']])
  })
})

// Closing the page leaves the keyboard outside the terminal, where the key
// sends the picture and presses Enter: the words name the click the walk makes.
describe('the Excalidraw walk: what the last two steps tell a reader to do', () => {
  it('paste it: close both, click in the terminal, then press the key', () => {
    expect(step('excalidraw', 'Paste it into the session').says).toBe('Close Excalidraw and the page. Click in the terminal and press Alt+V (Option+V on a Mac): your sketch is in the prompt.')
  })

  it('copy it: closing Excalidraw drops the drawing, and the walk still says so', () => {
    expect(step('excalidraw', 'Copy your sketch').says).toBe('Copy to clipboard copies the picture with your drawing on it; closing Excalidraw drops the drawing.')
  })
})

// The sentence names the model and the effort: one ring goes round both.
describe('your first config: the running session', () => {
  it('rings the model and the effort as one', () => {
    expect(rings(step('first-config', 'Your session is running'))).toContainEqual(['strip-model', 'status-strip.effort.pill'])
  })
})
