import { describe, it, expect } from 'vitest'
import { shouldRegisterRun, providerIndexingOff } from '../../../src/main/logging/should-register-run'

// ---------------------------------------------------------------------------
// shouldRegisterRun — the single pure predicate that decides whether a spawn
// produces a logged RUN (supervisor runStart + transcript-binder registerRun,
// and the matching runEnd/endRun on exit).
//
// Register a run iff ALL hold:
//   - provider claude or codex           (P3.12: a local Codex session too; NOT other)
//   - NOT shellOnly                      (plain shells + add-account /login)
//   - the same answer for a tab on another machine (2.1.3-beta.44: its copy is read here)
//   - per-config loggingEnabled !== false  (DEFAULT-TRUE)
//   - global  loggingEnabled !== false     (DEFAULT-TRUE)
// ---------------------------------------------------------------------------

describe('shouldRegisterRun', () => {
  it('registers a normal local Claude session on defaults (both flags undefined)', () => {
    expect(shouldRegisterRun({ provider: 'claude' }, {})).toBe(true)
  })

  it('registers when both per-config and global logging are explicitly enabled', () => {
    expect(
      shouldRegisterRun({ provider: 'claude', loggingEnabled: true }, { loggingEnabled: true }),
    ).toBe(true)
  })

  it('does NOT register shell-only sessions', () => {
    expect(shouldRegisterRun({ provider: 'claude', shellOnly: true }, {})).toBe(false)
  })

  it('2.1.3-beta.44: every switch answers the same for a tab on another machine as for one here', () => {
    const seen = { loggingConsentSeen: true, loggingConsentVersion: 2 }
    const ssh = { host: 'h', port: 22, username: 'u', remotePath: '/' }
    const cases: Array<[Parameters<typeof shouldRegisterRun>[0], Parameters<typeof shouldRegisterRun>[1]]> = [
      [{ provider: 'claude' }, {}],
      [{ provider: 'claude' }, { loggingEnabled: false }],
      [{ provider: 'claude' }, { loggingOffProviders: ['claude'] }],
      [{ provider: 'claude', loggingEnabled: false }, {}],
      [{ provider: 'claude', shellOnly: true }, {}],
      [{ provider: 'claude', isAsk: true }, {}],
      [{ provider: 'codex' }, {}],
      [{ provider: 'codex' }, seen],
      [{ provider: 'codex' }, { ...seen, loggingOffProviders: ['codex'] }],
    ]
    for (const [opts, settings] of cases) expect(shouldRegisterRun({ ...opts, ssh }, settings), JSON.stringify([opts, settings])).toBe(shouldRegisterRun(opts, settings))
    expect(shouldRegisterRun({ provider: 'claude', ssh }, {})).toBe(true)
  })

  it('P3.12: registers a local Codex session on defaults, under the same gates as Claude', () => {
    const seen = { loggingConsentSeen: true, loggingConsentVersion: 2 }
    expect(shouldRegisterRun({ provider: 'codex' }, seen)).toBe(true)
    expect(shouldRegisterRun({ provider: 'codex', loggingEnabled: false }, seen)).toBe(false)
    expect(shouldRegisterRun({ provider: 'codex' }, { ...seen, loggingEnabled: false })).toBe(false)
    expect(shouldRegisterRun({ provider: 'codex', shellOnly: true }, seen)).toBe(false)
    expect(shouldRegisterRun({ provider: 'codex', isAsk: true }, seen)).toBe(false)
  })

  it('P3.12 round 2 (W9): a Codex session only once the notice naming Codex\'s indexing was seen; a Claude session keeps its rule', () => {
    expect(shouldRegisterRun({ provider: 'codex' }, {})).toBe(false)
    expect(shouldRegisterRun({ provider: 'codex' }, { loggingConsentSeen: true })).toBe(false)
    expect(shouldRegisterRun({ provider: 'codex' }, { loggingConsentSeen: true, loggingConsentVersion: 1 })).toBe(false)
    expect(shouldRegisterRun({ provider: 'codex' }, { loggingConsentSeen: false, loggingConsentVersion: 2 })).toBe(false)
    expect(shouldRegisterRun({ provider: 'codex' }, { loggingConsentSeen: true, loggingConsentVersion: 3 })).toBe(true)
    expect(shouldRegisterRun({ provider: 'claude' }, {})).toBe(true)
  })

  it('does NOT register a non-claude / unknown provider', () => {
    // @ts-expect-error — deliberately exercising an out-of-contract provider value
    expect(shouldRegisterRun({ provider: 'other' }, {})).toBe(false)
  })

  it('treats a missing provider as non-claude (does NOT register)', () => {
    expect(shouldRegisterRun({}, {})).toBe(false)
  })

  it('does NOT register when per-config loggingEnabled is explicitly false', () => {
    expect(shouldRegisterRun({ provider: 'claude', loggingEnabled: false }, {})).toBe(false)
  })

  it('does NOT register when global settings.loggingEnabled is explicitly false', () => {
    expect(shouldRegisterRun({ provider: 'claude' }, { loggingEnabled: false })).toBe(false)
  })

  it('registers when per-config loggingEnabled is undefined but global is enabled (default-true)', () => {
    expect(shouldRegisterRun({ provider: 'claude' }, { loggingEnabled: true })).toBe(true)
  })

  it('does NOT register the Ask Conductor help session (#465)', () => {
    expect(shouldRegisterRun({ provider: 'claude', isAsk: true }, {})).toBe(false)
  })

  it('still registers when isAsk is explicitly false or absent', () => {
    expect(shouldRegisterRun({ provider: 'claude', isAsk: false }, {})).toBe(true)
    expect(shouldRegisterRun({ provider: 'claude' }, {})).toBe(true)
  })

  it('does NOT register an SSH codex shell-only mix (any single exclusion is enough)', () => {
    expect(
      shouldRegisterRun(
        { provider: 'codex', shellOnly: true, ssh: { host: 'h', port: 22, username: 'u', remotePath: '/' } },
        {},
      ),
    ).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// LOGS40 PR 4: the per-harness switch. `loggingOffProviders` (provider ids, none
// by default) leaves a harness out of the index; the other harness, and a
// harness named by nothing, are untouched. The list is state read from a saved
// file, so anything that is not a list of text is no list.
// ---------------------------------------------------------------------------
describe('shouldRegisterRun: a harness turned off in Settings (loggingOffProviders)', () => {
  const seen = { loggingConsentSeen: true, loggingConsentVersion: 2 }

  it('does NOT register a run whose harness is listed off', () => {
    expect(shouldRegisterRun({ provider: 'claude' }, { loggingOffProviders: ['claude'] })).toBe(false)
    expect(shouldRegisterRun({ provider: 'codex' }, { ...seen, loggingOffProviders: ['codex'] })).toBe(false)
  })

  it('control: the other harness is registered while this one is off', () => {
    expect(shouldRegisterRun({ provider: 'codex' }, { ...seen, loggingOffProviders: ['claude'] })).toBe(true)
    expect(shouldRegisterRun({ provider: 'claude' }, { ...seen, loggingOffProviders: ['codex'] })).toBe(true)
  })

  it('control: none listed, an empty list, or a value that is no list of text registers as before', () => {
    expect(shouldRegisterRun({ provider: 'claude' }, {})).toBe(true)
    expect(shouldRegisterRun({ provider: 'claude' }, { loggingOffProviders: [] })).toBe(true)
    expect(shouldRegisterRun({ provider: 'claude' }, { loggingOffProviders: 'claude' })).toBe(true)
    expect(shouldRegisterRun({ provider: 'claude' }, { loggingOffProviders: [1, null, { id: 'claude' }] })).toBe(true)
  })
})

describe('providerIndexingOff: the one rule shared by a launch and a running session', () => {
  it('is true for a listed harness only', () => {
    expect(providerIndexingOff({ loggingOffProviders: ['codex'] }, 'codex')).toBe(true)
    expect(providerIndexingOff({ loggingOffProviders: ['codex'] }, 'claude')).toBe(false)
  })

  it('is false for no list, a list that is not a list of text, and a harness that is not named', () => {
    expect(providerIndexingOff({}, 'claude')).toBe(false)
    expect(providerIndexingOff({ loggingOffProviders: undefined }, 'claude')).toBe(false)
    expect(providerIndexingOff({ loggingOffProviders: 'claude' }, 'claude')).toBe(false)
    expect(providerIndexingOff({ loggingOffProviders: ['claude'] }, undefined)).toBe(false)
  })
})
