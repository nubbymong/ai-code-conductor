// When the window says app:ready, and what (2.1.3-beta.42, WAIT42 PR 6, #825). One pure function of App's state, beside pickBootGate:
//   null   nothing is said (the config still loads)
//   false  no restore is under way: a screen that needs the user is due, or there is nothing to restore
//   true   the restoring turn is the one that stands and its run is under way (PR 7; until then no turn restores, so it is never true)
// The first word says the window is ready; main decides the hand-over from the last one.
import { describe, it, expect } from 'vitest'
import { appReadyWord, type AppReadyState } from '../../../src/renderer/utils/bootGates'
import type { BootGateState } from '../../../src/renderer/utils/bootGates'

const loaded: BootGateState = {
  configLoaded: true,
  logsWipeBytes: 0,
  loggingConsentSeen: true,
}
const state = (over: Partial<AppReadyState> & { boot?: Partial<BootGateState> } = {}): AppReadyState => ({
  restoring: false,
  ...over,
  boot: { ...loaded, ...(over.boot ?? {}) },
})

describe('appReadyWord: nothing is said while the app still loads', () => {
  it('the config is still loading', () => {
    expect(appReadyWord(state({ boot: { configLoaded: false } }))).toBeNull()
  })
  it('the config is in, and the check for old transcripts has not answered', () => {
    expect(appReadyWord(state({ boot: { logsWipeBytes: null } }))).toBeNull()
  })
})

describe('appReadyWord: false for every screen that needs the user', () => {
  it('the one short setup', () => {
    expect(appReadyWord(state({ boot: { setupDue: true } }))).toBe(false)
  })
  it('the delete of old transcripts', () => {
    expect(appReadyWord(state({ boot: { logsWipeBytes: 4096 } }))).toBe(false)
  })
  it('the pages after an update', () => {
    expect(appReadyWord(state({ boot: { updateDue: true } }))).toBe(false)
  })
  it('while it is not yet decided whether those pages are due', () => {
    expect(appReadyWord(state({ restoring: true, boot: { updateUndecided: true } }))).toBe(false)
  })
  it('the indexing notice', () => {
    expect(appReadyWord(state({ boot: { loggingConsentSeen: false } }))).toBe(false)
  })
  it('the prompt for saved sessions', () => {
    expect(appReadyWord(state({ boot: { resumePending: true } }))).toBe(false)
  })
  it('the first-config editor', () => {
    expect(appReadyWord(state({ boot: { showGuidedConfig: true } }))).toBe(false)
  })
})

describe('appReadyWord: the restoring turn (#825)', () => {
  const turn = { restoring: true } as unknown as Partial<BootGateState>
  it('the turn that stands, with its run under way: true', () => {
    expect(appReadyWord(state({ restoring: true, boot: turn }))).toBe(true)
  })
  it('the turn that stands, its run ended and the cover held a while longer: false at once', () => {
    expect(appReadyWord(state({ restoring: false, boot: turn }))).toBe(false)
  })
  it('a page that needs the user, ahead of the run, says false: the plain fade, not the glide to a cover that is not there', () => {
    expect(appReadyWord(state({ restoring: true, boot: { ...turn, loggingConsentSeen: false } }))).toBe(false)
    expect(appReadyWord(state({ restoring: true, boot: { ...turn, updateDue: true } }))).toBe(false)
  })
  it('the prompt for the rest is the turn after a run: false', () => {
    expect(appReadyWord(state({ restoring: false, boot: { resumePending: true } }))).toBe(false)
  })
})

describe('appReadyWord: nothing to restore, and a restore under way', () => {
  it('nothing to restore is false', () => {
    expect(appReadyWord(state())).toBe(false)
  })
  it('a restore under way, with nothing in its way, is true', () => {
    expect(appReadyWord(state({ restoring: true }))).toBe(true)
  })
  it('a restore under way never outranks a screen that needs the user', () => {
    expect(appReadyWord(state({ restoring: true, boot: { logsWipeBytes: 1 } }))).toBe(false)
    expect(appReadyWord(state({ restoring: true, boot: { updateDue: true } }))).toBe(false)
    expect(appReadyWord(state({ restoring: true, boot: { setupDue: true } }))).toBe(false)
  })
  it('a restore that ended is false again the moment it ends', () => {
    expect(appReadyWord(state({ restoring: true }))).toBe(true)
    expect(appReadyWord(state({ restoring: false }))).toBe(false)
  })
  it('a restore asked for while the app still loads says nothing yet', () => {
    expect(appReadyWord(state({ restoring: true, boot: { configLoaded: false } }))).toBeNull()
  })
})
