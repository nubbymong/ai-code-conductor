/** 2.1.3-beta.45: which run of the full-screen pages an update opens. A computer the app was never used on has the one
 *  short setup instead. */
import { describe, it, expect } from 'vitest'
import { harnessRun } from '../../../src/renderer/onboarding/harness-run'

describe('which run an update opens', () => {
  const run = (whatsNewOnly: boolean, codexSetupHandOff: boolean, machinesPageDue?: boolean) => harnessRun({ whatsNewOnly, codexSetupHandOff, machinesPageDue })

  it('the Codex sign-in page alone ahead of the sessions, even with the notes due: two runs', () => {
    expect(run(true, true)).toEqual({ due: true, kind: 'handoff', ahead: true, codexSetupOnly: true })
    expect(run(false, true)).toEqual({ due: true, kind: 'handoff', ahead: true, codexSetupOnly: true })
  })

  it('the notes alone come after the sessions, and after the Codex page', () => {
    expect(run(true, false)).toEqual({ due: true, kind: 'notes', ahead: false, codexSetupOnly: false })
  })

  it('an update with machines still to set up keeps its run ahead, notes and all', () => {
    expect(run(true, false, true)).toEqual({ due: true, kind: 'notes', ahead: true, codexSetupOnly: false })
  })

  it('nothing due', () => {
    expect(run(false, false)).toEqual({ due: false, kind: null, ahead: false, codexSetupOnly: false })
  })
})
