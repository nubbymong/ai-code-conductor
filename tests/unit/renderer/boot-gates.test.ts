/**
 * Boot-gate sequencing unit tests.
 *
 * First-launch gates (the old-logs question, the setup, "after an update", logging consent, the restore) each have an
 * independent trigger, so without a shared priority they mount simultaneously and stack (VM finding #1, 2026-06-13).
 * pickBootGate is the single priority chain: it returns the one gate allowed to render right now, or null when none
 * should.
 */
import { describe, it, expect } from 'vitest'
import { pickBootGate, appReadyWord, pageDueNotDrawn, launchDialogsSuppressed, type BootGateState } from '../../../src/renderer/utils/bootGates'

function makeState(overrides: Partial<BootGateState> = {}): BootGateState {
  return {
    configLoaded: true,
    logsWipeBytes: 0,
    showGuidedConfig: false,
    loggingConsentSeen: true,
    resumePending: false,
    ...overrides,
  }
}

// #609: a gate this returns MUST render. The first-config dialog is an input of the chain too.
describe('pickBootGate — the first-config dialog owns a turn (#609)', () => {
  it('the first-config dialog outranks resume, rather than suppressing it', () => {
    expect(pickBootGate(makeState({ showGuidedConfig: true, resumePending: true }))).toBe('guidedConfig')
  })

  it('P3.12 round 2 (W9): a due conversation indexing notice comes before the first-config dialog, which launches a session', () => {
    expect(pickBootGate(makeState({ showGuidedConfig: true, loggingConsentSeen: false }))).toBe('loggingConsent')
    expect(pickBootGate(makeState({ showGuidedConfig: true, loggingConsentSeen: true }))).toBe('guidedConfig')
  })

  it('it is absent === false, like the other optional gates', () => {
    const { showGuidedConfig, ...without } = makeState({ showGuidedConfig: true })
    expect(showGuidedConfig).toBe(true)
    expect(pickBootGate(without as BootGateState)).toBeNull()
  })

  it('NO input combination selects a gate that has no turn — exhaustive sweep', () => {
    const known = new Set(['logsWipe', 'setup', 'update', 'guidedConfig', 'loggingConsent', 'restoring', 'resume'])
    const flags = ['setupDue', 'updateDue', 'updateUndecided', 'showGuidedConfig', 'loggingConsentSeen', 'resumePending', 'restoring'] as const
    for (let mask = 0; mask < (1 << flags.length); mask++) {
      const over: Record<string, boolean> = {}
      flags.forEach((f, i) => { over[f] = Boolean(mask & (1 << i)) })
      const gate = pickBootGate(makeState(over as Partial<BootGateState>))
      expect(gate === null || known.has(gate), `mask ${mask} -> ${gate}`).toBe(true)
    }
  })
})

describe('pickBootGate', () => {
  it('shows nothing before config loads, while the wipe check runs, or before "after an update" is decided', () => {
    expect(pickBootGate(makeState({ configLoaded: false, loggingConsentSeen: false }))).toBeNull()
    expect(pickBootGate(makeState({ logsWipeBytes: null, loggingConsentSeen: false }))).toBeNull()
    expect(pickBootGate(makeState({ updateUndecided: true, resumePending: true, loggingConsentSeen: false }))).toBeNull()
  })

  it('old terminal logs take no turn of the start: no window asks about them', () => {
    expect(pickBootGate({ ...makeState(), logsWipeBytes: 12345 } as BootGateState)).toBeNull()
  })

  it('logs wipe outranks every other pending gate', () => {
    expect(pickBootGate(makeState({ logsWipeBytes: 12345, loggingConsentSeen: false, resumePending: true }))).toBe('logsWipe')
  })

  it('resume shows once every gate above it is resolved, after the one-time consent notice', () => {
    expect(pickBootGate(makeState({ resumePending: true }))).toBe('resume')
    expect(pickBootGate(makeState({ resumePending: true, loggingConsentSeen: false }))).toBe('loggingConsent')
  })

  it('a run due or under way is the restoring turn, and it stands before the prompt for the rest', () => {
    expect(pickBootGate(makeState({ restoring: true }))).toBe('restoring')
    expect(pickBootGate(makeState({ restoring: true, resumePending: true }))).toBe('restoring')
    expect(pickBootGate(makeState({ restoring: true, loggingConsentSeen: false }))).toBe('loggingConsent')
    expect(pickBootGate(makeState({ restoring: true, showGuidedConfig: true }))).toBe('guidedConfig')
  })

  it('returns null when every gate is seen or resolved', () => {
    expect(pickBootGate(makeState())).toBeNull()
  })
})

describe('pickBootGate: after an update (2.1.3-beta.45)', () => {
  it('has the screen over the notice, the restore and the prompt: the sessions come back behind it, or after it', () => {
    const state = makeState({ updateDue: true, loggingConsentSeen: false, restoring: true, resumePending: true })
    expect(pickBootGate(state)).toBe('update')
    expect(pickBootGate({ ...state, updateDue: false })).toBe('loggingConsent')
  })

  it('asks of the old logs on its own page, so the wipe question does not stand before it', () => {
    expect(pickBootGate(makeState({ updateDue: true, logsWipeBytes: 10 }))).toBe('update')
  })

  it('holds the launch dialogs back, and tells the splash that a screen needs the user', () => {
    expect(launchDialogsSuppressed('update')).toBe(true)
    expect(appReadyWord({ boot: makeState({ updateDue: true }), restoring: false })).toBe(false)
  })
})

describe('launchDialogsSuppressed: every gate holds the launch dialogs (#825)', () => {
  it('held while a gate stands, shown after', () => {
    for (const gate of ['logsWipe', 'setup', 'update', 'guidedConfig', 'loggingConsent', 'restoring', 'resume'] as const) {
      expect(launchDialogsSuppressed(gate), gate).toBe(true)
    }
    expect(launchDialogsSuppressed(null)).toBe(false)
  })
})

// 2.1.3-beta.42 (#825): the tab in front is not told it is shown while a page may be about to cover it.
describe('a page that may be due and is not yet drawn', () => {
  const due = (s: BootGateState): boolean => pageDueNotDrawn(pickBootGate(s), s)

  it('holds only until "after an update" is decided', () => {
    expect(due(makeState({ updateUndecided: true }))).toBe(true)
    expect(due(makeState())).toBe(false)
    expect(due(makeState({ resumePending: true }))).toBe(false)
  })
})

describe('pickBootGate — the one short setup (2.1.3-beta.45)', () => {
  it('has the screen on a computer the app was never used on, over every other turn but the wipe', () => {
    const state = makeState({ setupDue: true, loggingConsentSeen: false, showGuidedConfig: true, resumePending: true, restoring: true })
    expect(pickBootGate(state)).toBe('setup')
    expect(pickBootGate({ ...state, logsWipeBytes: 10 })).toBe('logsWipe')
    expect(pickBootGate({ ...state, logsWipeBytes: null })).toBeNull()
    expect(pickBootGate({ ...state, configLoaded: false })).toBeNull()
  })

  it('says to the splash that a screen needs the user', () => {
    expect(appReadyWord({ boot: makeState({ setupDue: true }), restoring: false })).toBe(false)
  })
})
