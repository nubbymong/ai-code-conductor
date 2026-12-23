// When the window says app:ready, and what (2.1.3-beta.42, WAIT42 PR 6, #825). One pure function of App's state, beside pickBootGate:
//   null   nothing is said (the setup state or the config still loads)
//   false  no restore is under way: a screen that needs the user is due, or there is nothing to restore
//   true   the restoring turn is the one that stands and its run is under way (PR 7; until then no turn restores, so it is never true)
// The first word says the window is ready; main decides the hand-over from the last one.
import { describe, it, expect } from 'vitest'
import { appReadyWord, type AppReadyState } from '../../../src/renderer/utils/bootGates'
import type { BootGateState } from '../../../src/renderer/utils/bootGates'

const loaded: BootGateState = {
  configLoaded: true,
  logsWipeBytes: 0,
  showTraining: false,
  showTrainingAll: false,
  showGitHubOnboarding: false,
  loggingConsentSeen: true,
  whatsNewDue: false,
  githubOnboardingDue: false,
}
const state = (over: Partial<AppReadyState> & { boot?: Partial<BootGateState> } = {}): AppReadyState => ({
  setupComplete: true,
  needsCliSetup: false,
  restoring: false,
  ...over,
  boot: { ...loaded, ...(over.boot ?? {}) },
})

describe('appReadyWord: nothing is said while the app still loads', () => {
  it('the setup state is not known yet', () => {
    expect(appReadyWord(state({ setupComplete: null, boot: { configLoaded: false, logsWipeBytes: null } }))).toBeNull()
  })
  it('set up, and the config is still loading', () => {
    expect(appReadyWord(state({ boot: { configLoaded: false } }))).toBeNull()
  })
  it('set up, the config is in, and the check for old transcripts has not answered', () => {
    expect(appReadyWord(state({ boot: { logsWipeBytes: null } }))).toBeNull()
  })
  it('the command-line set-up is due but the config still loads: still loading, as App draws it', () => {
    expect(appReadyWord(state({ needsCliSetup: true, boot: { configLoaded: false } }))).toBeNull()
  })
})

describe('appReadyWord: false for every screen that needs the user', () => {
  it('the first-run set-up (App returns early, before any start-up turn is read)', () => {
    expect(appReadyWord(state({ setupComplete: false, boot: { configLoaded: false, logsWipeBytes: null } }))).toBe(false)
  })
  it('the command-line set-up', () => {
    expect(appReadyWord(state({ needsCliSetup: true }))).toBe(false)
  })
  it('the delete of old transcripts', () => {
    expect(appReadyWord(state({ boot: { logsWipeBytes: 4096 } }))).toBe(false)
  })
  it('the full first-run flow', () => {
    expect(appReadyWord(state({ boot: { onboardingDue: true } }))).toBe(false)
  })
  it('the Codex question', () => {
    expect(appReadyWord(state({ boot: { codexReconfirmDue: true } }))).toBe(false)
  })
  it('its sign-in page (the Codex set-up page is the harness, alone)', () => {
    expect(appReadyWord(state({ boot: { onboardingDue: true, codexReconfirmDue: false } }))).toBe(false)
  })
  it('the indexing notice', () => {
    expect(appReadyWord(state({ boot: { loggingConsentSeen: false } }))).toBe(false)
  })
  it('the prompt for saved sessions', () => {
    expect(appReadyWord(state({ boot: { resumePending: true } }))).toBe(false)
  })
  it.each([
    ['the Multi Spawn page', { multiSpawnIntroDue: true }],
    ['the Codex replace page', { codexReplaceDue: true }],
    ['the Codex introduction', { helloCodexOpen: true }],
    ['the guided tour', { tourActive: true }],
    ['the training', { showTraining: true }],
    ['the first-config editor', { showGuidedConfig: true }],
    ['the GitHub page', { showGitHubOnboarding: true }],
  ])('%s', (_name, boot) => {
    expect(appReadyWord(state({ boot }))).toBe(false)
  })
})

describe('appReadyWord: the restoring turn (#825)', () => {
  const turn = { restoring: true } as unknown as Partial<BootGateState>
  it('the turn that stands, with its run under way: true, even while the release notes and the GitHub page are due (they come after the sessions)', () => {
    expect(appReadyWord(state({ restoring: true, boot: { ...turn, whatsNewDue: true, githubOnboardingDue: true } }))).toBe(true)
    expect(appReadyWord(state({ restoring: true, boot: { ...turn, onboardingDue: true, onboardingBehind: true, whatsNewDue: true } as unknown as Partial<BootGateState> }))).toBe(true)
  })
  it('the turn that stands, its run ended and the cover held a while longer: false at once', () => {
    expect(appReadyWord(state({ restoring: false, boot: turn }))).toBe(false)
  })
  it('a page that needs the user, ahead of the run, says false: the plain fade, not the glide to a cover that is not there', () => {
    expect(appReadyWord(state({ restoring: true, boot: { ...turn, loggingConsentSeen: false } }))).toBe(false)
    expect(appReadyWord(state({ restoring: true, boot: { ...turn, codexReconfirmDue: true } }))).toBe(false)
    expect(appReadyWord(state({ restoring: true, boot: { ...turn, onboardingDue: true } }))).toBe(false)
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
    expect(appReadyWord(state({ restoring: true, boot: { onboardingDue: true } }))).toBe(false)
    expect(appReadyWord(state({ restoring: true, needsCliSetup: true }))).toBe(false)
    expect(appReadyWord(state({ restoring: true, setupComplete: false }))).toBe(false)
  })
  it('a restore that ended is false again the moment it ends', () => {
    expect(appReadyWord(state({ restoring: true }))).toBe(true)
    expect(appReadyWord(state({ restoring: false }))).toBe(false)
  })
  it('a restore asked for while the app still loads says nothing yet', () => {
    expect(appReadyWord(state({ restoring: true, boot: { configLoaded: false } }))).toBeNull()
  })
})
